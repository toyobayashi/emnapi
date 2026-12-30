import { convertInPlace, EscapableHandleScope, type HandleScope, type ICallbackInfo } from './HandleScope'
import { Env, EnvNativeBridge, NodeEnv, type IReferenceBinding } from './env'
import {
  version,
  NODE_API_SUPPORTED_VERSION_MAX,
  NAPI_VERSION_EXPERIMENTAL,
  NODE_API_DEFAULT_MODULE_API_VERSION,
  NODE_MODULE_VERSION,
  Features,
  getDylinkMetadata,
  type Resolver,
  type DylinkMetadata
} from './util'

import { NotSupportWeakRefError, NotSupportBufferError } from './errors'
import { Reference, ReferenceOwnership, ReferenceWithData, ReferenceWithFinalizer } from './Reference'
import { ArrayStore } from './Store'
import { TrackedFinalizer } from './TrackedFinalizer'
import { Isolate, type IsolateOptions } from './Isolate'
import type { External } from './External'
import { FunctionTemplate, type Signature } from './FunctionTemplate'

export type CleanupHookCallbackFunction = number | ((arg: number) => void)

const callbackWrapper = (envObject: Env, callback: (env: Env) => napi_value) => {
  const napiValue = envObject.callIntoModule(callback)
  return (!napiValue) ? undefined : envObject.ctx.jsValueFromNapiValue(napiValue)!
}

const withScope = (envObject: Env, thiz: any, args: ArrayLike<any>, data: number | bigint, fn: Function, newTarget: Function | undefined, wrapper: (envObject: Env, callback: (env: Env) => napi_value) => any, callback: (env: Env) => napi_value, template?: FunctionTemplate) => {
  template?.prepareCall(thiz, newTarget)
  const scope = envObject.ctx.openScope(envObject)
  const callbackInfo = scope.callbackInfo
  callbackInfo.data = data
  callbackInfo.args = args
  callbackInfo.thiz = thiz
  callbackInfo.fn = fn
  callbackInfo.newTarget = newTarget
  try {
    return wrapper(envObject, callback)
  } catch (e) {
    if (e !== 'unwind') {
      throw e
    }
  } finally {
    envObject.ctx.closeScope(envObject, scope)
  }
}

class CleanupHookCallback {
  constructor (
    public envObject: Env,
    public fn: CleanupHookCallbackFunction,
    public arg: number
  ) {}
}

class CleanupQueue {
  private static readonly INDEX_THRESHOLD = 16
  private readonly _cleanupHooks = [] as CleanupHookCallback[]
  private _cleanupHookIndex?: WeakMap<Env, Map<CleanupHookCallbackFunction, Set<number>>>

  public empty (): boolean {
    return this._cleanupHooks.length === 0
  }

  public add (envObject: Env, fn: CleanupHookCallbackFunction, arg: number): void {
    if (this._cleanupHookIndex === undefined) {
      for (let i = 0; i < this._cleanupHooks.length; ++i) {
        const hook = this._cleanupHooks[i]
        if (hook.envObject === envObject && hook.fn === fn && hook.arg === arg) {
          throw new Error('Can not add same fn and arg twice')
        }
      }
      this._cleanupHooks.push(new CleanupHookCallback(envObject, fn, arg))
      if (this._cleanupHooks.length > CleanupQueue.INDEX_THRESHOLD) {
        this._createIndex()
      }
      return
    }

    let envHooks = this._cleanupHookIndex.get(envObject)
    if (envHooks === undefined) {
      envHooks = new Map()
      this._cleanupHookIndex.set(envObject, envHooks)
    }
    let args = envHooks.get(fn)
    if (args === undefined) {
      args = new Set()
      envHooks.set(fn, args)
    } else if (args.has(arg)) {
      throw new Error('Can not add same fn and arg twice')
    }
    args.add(arg)
    this._cleanupHooks.push(new CleanupHookCallback(envObject, fn, arg))
  }

  public remove (envObject: Env, fn: CleanupHookCallbackFunction, arg: number): void {
    for (let i = 0; i < this._cleanupHooks.length; ++i) {
      const hook = this._cleanupHooks[i]
      if (hook.envObject === envObject && hook.fn === fn && hook.arg === arg) {
        this._cleanupHooks.splice(i, 1)
        this._deleteIndex(hook)
        return
      }
    }
  }

  public drain (): void {
    const hooks = this._cleanupHooks.slice()
    for (let i = hooks.length - 1; i >= 0; --i) {
      const cb = hooks[i]
      if (cb.envObject.ctx.isAborted()) return
      if (typeof cb.fn === 'number') {
        cb.envObject.bridge.makeDynCall_vp(cb.fn)(cb.arg)
      } else {
        cb.fn(cb.arg)
      }
      if (cb.envObject.ctx.isAborted()) return
      const lastIndex = this._cleanupHooks.length - 1
      if (this._cleanupHooks[lastIndex] === cb) {
        this._cleanupHooks.pop()
        this._deleteIndex(cb)
      } else {
        const index = this._cleanupHooks.lastIndexOf(cb)
        if (index !== -1) {
          this._cleanupHooks.splice(index, 1)
          this._deleteIndex(cb)
        }
      }
    }
    if (this._cleanupHooks.length === 0) {
      this._cleanupHookIndex = undefined
    }
  }

  private _createIndex (): void {
    const index = new WeakMap<Env, Map<CleanupHookCallbackFunction, Set<number>>>()
    for (let i = 0; i < this._cleanupHooks.length; ++i) {
      const hook = this._cleanupHooks[i]
      let envHooks = index.get(hook.envObject)
      if (envHooks === undefined) {
        envHooks = new Map()
        index.set(hook.envObject, envHooks)
      }
      let args = envHooks.get(hook.fn)
      if (args === undefined) {
        args = new Set()
        envHooks.set(hook.fn, args)
      }
      args.add(hook.arg)
    }
    this._cleanupHookIndex = index
  }

  private _deleteIndex (hook: CleanupHookCallback): void {
    if (this._cleanupHookIndex === undefined) return
    const envHooks = this._cleanupHookIndex.get(hook.envObject)!
    const args = envHooks.get(hook.fn)!
    args.delete(hook.arg)
    if (args.size === 0) envHooks.delete(hook.fn)
    if (envHooks.size === 0) this._cleanupHookIndex.delete(hook.envObject)
  }

  public dispose (): void {
    this._cleanupHooks.length = 0
    this._cleanupHookIndex = undefined
  }
}

class NodejsWaitingRequestCounter {
  private readonly refHandle: { ref?: () => void; unref?: () => void; close?: () => void }
  private count: number

  constructor (MessageChannel: typeof globalThis.MessageChannel) {
    this.refHandle = new MessageChannel().port1 as unknown as import('worker_threads').MessagePort
    this.count = 0
  }

  public increase (): void {
    if (this.count === 0) {
      if (this.refHandle.ref) {
        this.refHandle.ref()
      }
    }
    this.count++
  }

  public decrease (): void {
    if (this.count === 0) return
    if (this.count === 1) {
      if (this.refHandle.unref) {
        this.refHandle.unref()
      }
    }
    this.count--
  }

  public abort (): void {
    this.count = 0
    if (this.refHandle.unref) {
      this.refHandle.unref()
    }
    try {
      this.refHandle.close?.()
    } catch (_) {}
  }
}

export interface ContextOptions extends IsolateOptions {
  /**
   * Whether to automatically destroy the context on the Node.js `beforeExit` event.
   * @defaultValue true
   */
  autoDestroy?: boolean
}

export class Context {
  private _isAborted = false
  private _isStopping = false
  private _canCallIntoJs = true
  private _suppressDestroy = false
  private _beforeExitListener?: () => void
  private readonly _pendingTasks = new Set<() => void>()
  private _activeTaskDepth = 0

  private envStore = new ArrayStore<Env>()
  /** @internal */
  public refStore = new Map<number, Reference>()
  private readonly refCounter?: NodejsWaitingRequestCounter
  private readonly cleanupQueue: CleanupQueue

  public readonly features: Features
  public readonly isolate: Isolate
  /** @internal */
  public readonly objectBindings = new WeakMap<object, IReferenceBinding>()

  public constructor (options?: ContextOptions) {
    this.isolate = new Isolate(options)
    this.features = this.isolate.features
    this.cleanupQueue = new CleanupQueue()
    if (typeof process === 'object' && process !== null && typeof process.once === 'function') {
      if (this.features.MessageChannel) {
        this.refCounter = new NodejsWaitingRequestCounter(this.features.MessageChannel)
      }
      if (options?.autoDestroy !== false) {
        const onBeforeExit = (): void => {
          this._beforeExitListener = undefined
          if (!this._suppressDestroy) {
            this.destroy()
          }
        }
        this._beforeExitListener = onBeforeExit
        process.once('beforeExit', onBeforeExit)
      }
    }
  }

  private _removeBeforeExitListener (): void {
    const listener = this._beforeExitListener
    if (listener !== undefined) {
      this._beforeExitListener = undefined
      if (typeof process === 'object' && process !== null && typeof process.removeListener === 'function') {
        process.removeListener('beforeExit', listener)
      }
    }
  }

  public getIsolate (): Isolate {
    return this.isolate
  }

  /**
   * Suppress the destroy on `beforeExit` event in Node.js.
   * Call this method if you want to keep the context and
   * all associated {@link Env | Env} alive,
   * this also means that cleanup hooks will not be called.
   * After call this method, you should call
   * {@link Context.destroy | `Context.prototype.destroy`} method manually.
   */
  public suppressDestroy (): void {
    this._suppressDestroy = true
    this._removeBeforeExitListener()
  }

  public getRuntimeVersions () {
    return {
      version,
      NODE_API_SUPPORTED_VERSION_MAX,
      NAPI_VERSION_EXPERIMENTAL,
      NODE_API_DEFAULT_MODULE_API_VERSION,
      NODE_MODULE_VERSION
    }
  }

  public createNotSupportWeakRefError (api: string, message: string): NotSupportWeakRefError {
    return new NotSupportWeakRefError(api, message)
  }

  public createNotSupportBufferError (api: string, message: string): NotSupportBufferError {
    return new NotSupportBufferError(api, message)
  }

  public createReference (
    envObject: Env,
    handle_id: napi_value,
    initialRefcount: uint32_t,
    ownership: ReferenceOwnership
  ): Reference {
    return Reference.create(
      this,
      envObject,
      handle_id,
      initialRefcount,
      ownership
    )
  }

  public createReferenceWithData (
    envObject: Env,
    handle_id: napi_value,
    initialRefcount: uint32_t,
    ownership: ReferenceOwnership,
    data: void_p
  ): Reference {
    return ReferenceWithData.create(
      this,
      envObject,
      handle_id,
      initialRefcount,
      ownership,
      data
    )
  }

  public createReferenceWithFinalizer (
    envObject: Env,
    handle_id: napi_value,
    initialRefcount: uint32_t,
    ownership: ReferenceOwnership,
    finalize_callback: napi_finalize = 0,
    finalize_data: void_p = 0,
    finalize_hint: void_p = 0
  ): Reference {
    return ReferenceWithFinalizer.create(
      this,
      envObject,
      handle_id,
      initialRefcount,
      ownership,
      finalize_callback,
      finalize_data,
      finalize_hint
    )
  }

  public createResolver<T> (): Resolver<T> {
    return this.isolate.createResolver<T>()
  }

  public adjustAmountOfExternalAllocatedMemory (changeInBytes: number | bigint): bigint {
    return this.isolate.adjustAmountOfExternalAllocatedMemory(changeInBytes)
  }

  public createEnv (
    filename: string,
    moduleApiVersion: number,
    bridge: EnvNativeBridge,
    nodeBinding?: any
  ): Env {
    moduleApiVersion = typeof moduleApiVersion !== 'number' ? NODE_API_DEFAULT_MODULE_API_VERSION : moduleApiVersion
    // Validate module_api_version.
    if (moduleApiVersion < NODE_API_DEFAULT_MODULE_API_VERSION) {
      moduleApiVersion = NODE_API_DEFAULT_MODULE_API_VERSION
    } else if (moduleApiVersion > NODE_API_SUPPORTED_VERSION_MAX && moduleApiVersion !== NAPI_VERSION_EXPERIMENTAL) {
      const errorMessage = `${
        filename} requires Node-API version ${
          moduleApiVersion}, but this version of Node.js only supports version ${
            NODE_API_SUPPORTED_VERSION_MAX} add-ons.`
      throw new Error(errorMessage)
    }
    const env = new NodeEnv(this, this.envStore, { ...bridge })
    env.filename = filename
    env.moduleApiVersion = moduleApiVersion
    env.nodeBinding = nodeBinding
    this.addCleanupHook(env, () => { env.unref() }, 0)
    return env
  }

  /** @internal */
  public createFunctionTemplate (
    envObject: Env,
    napiCallback: (env: napi_env, info: napi_callback_info) => void_p,
    data: number | bigint,
    name: string,
    dynamicExecution: boolean,
    signature?: Signature
  ): FunctionTemplate {
    return new FunctionTemplate(this.isolate, undefined, 0, undefined, signature,
      (template) => this.createFunction(envObject, napiCallback, data, name, dynamicExecution, template))
  }

  public createFunction (
    envObject: Env,
    napiCallback: (env: napi_env, info: napi_callback_info) => void_p,
    data: number | bigint,
    name: string,
    dynamicExecution: boolean,
    template?: FunctionTemplate
  ) {
    if (envObject.ctx !== this) {
      throw new Error(`The napi_env (${envObject.address}) is not created by this context`)
    }

    const callback = (envObject: Env) => {
      return napiCallback(envObject.address, envObject.ctx.getCurrentScope()!.id)
    }

    // A function called "arguments" cannot refer to itself by name inside its body.
    if (dynamicExecution && this.features.makeDynamicFunction && name !== 'arguments' && /^[_$a-zA-Z][_$a-zA-Z0-9]*$/.test(name)) {
      // Give the factory parameters a different first character from the function name.
      const prefix = name.startsWith('$') ? '_' : '$'
      try {
        const makeWrapper = this.features.makeDynamicFunction(
          `${prefix}withScope`, `${prefix}envObject`, `${prefix}data`, `${prefix}callbackWrapper`, `${prefix}callback`, `${prefix}template`,
          `return function ${name}() {
            return ${prefix}withScope(${prefix}envObject, this, arguments, ${prefix}data, ${name}, new.target, ${prefix}callbackWrapper, ${prefix}callback, ${prefix}template);
          };`
        )
        return makeWrapper(withScope, envObject, data, callbackWrapper, callback, template) as (...args: any[]) => any
      } catch (_) {
        // Fall back to a static wrapper when dynamic function creation fails.
      }
    }

    const makeStaticWrapper = () => function (this: any) {
      const receiver = this == null ? envObject.ctx.features.getGlobalThis() : Object(this)
      return withScope(envObject, receiver, arguments, data, fn, new.target, callbackWrapper, callback, template)
    }
    const fn = makeStaticWrapper()
    if (name) {
      this.features.setFunctionName?.(fn, name)
    }
    return fn
  }

  public createTrackedFinalizer (
    envObject: Env,
    finalize_callback: napi_finalize,
    finalize_data: void_p,
    finalize_hint: void_p
  ): TrackedFinalizer {
    return TrackedFinalizer.create(envObject, finalize_callback, finalize_data, finalize_hint)
  }

  public getCurrentScope (): HandleScope {
    return this.isolate.getCurrentScope()
  }

  public isEscapableScope (scope: HandleScope): scope is EscapableHandleScope {
    return EscapableHandleScope.isEscapable(scope)
  }

  public toEscapableScope (scope: HandleScope): void {
    convertInPlace(scope, true)
  }

  public openScope (envObject: Env, escapable = false): HandleScope {
    const scope = this.isolate.openScope(escapable)
    envObject.openHandleScopes++
    return scope
  }

  public closeScope (envObject: Env, scope?: HandleScope): void {
    this.isolate.closeScope(scope)
    envObject.openHandleScopes--
  }

  public getEnv (env: napi_env): Env | undefined {
    return this.envStore.deref(env)
  }

  public getRef (ref: napi_ref): Reference | undefined {
    return this.refStore.get(Number(ref))
  }

  public getHandleScope (scope: napi_handle_scope): HandleScope | undefined {
    return this.isolate.getHandleScope(scope)
  }

  public getCallbackInfo (info: napi_callback_info): ICallbackInfo {
    return this.isolate.getCallbackInfo(info)
  }

  public napiValueFromJsValue (value: unknown): number | bigint {
    return this.isolate.napiValueFromJsValue(value)
  }

  public jsValueFromNapiValue<T = any> (napiValue: number | bigint): T | undefined {
    return this.isolate.jsValueFromNapiValue(napiValue)
  }

  public createExternal (data: number | bigint): External {
    return this.isolate.createExternal(data)
  }

  public getExternalValue (external: External): number | bigint {
    return this.isolate.getExternalValue(external)
  }

  public isExternal (value: unknown): boolean {
    return this.isolate.isExternal(value)
  }

  public addCleanupHook (envObject: Env, fn: CleanupHookCallbackFunction, arg: number): void {
    if (this._isAborted) return
    this.cleanupQueue.add(envObject, fn, arg)
  }

  public removeCleanupHook (envObject: Env, fn: CleanupHookCallbackFunction, arg: number): void {
    this.cleanupQueue.remove(envObject, fn, arg)
  }

  public runCleanup (): void {
    if (this._isAborted) return
    while (!this._isAborted && !this.cleanupQueue.empty()) {
      this.cleanupQueue.drain()
    }
  }

  public increaseWaitingRequestCounter (): void {
    if (this._isAborted) return
    this.refCounter?.increase()
  }

  public decreaseWaitingRequestCounter (): void {
    if (this._isAborted) return
    this.refCounter?.decrease()
  }

  public setCanCallIntoJs (value: boolean): void {
    this._canCallIntoJs = value
  }

  public setStopping (value: boolean): void {
    this._isStopping = value
  }

  public canCallIntoJs (): boolean {
    return this._canCallIntoJs && !this._isStopping && !this._isAborted
  }

  public isAborted (): boolean {
    return this._isAborted
  }

  /** @internal */
  public registerPendingTask (task: () => void): () => void {
    if (this._isAborted) {
      return () => {}
    }
    this._pendingTasks.add(task)
    return () => {
      this._pendingTasks.delete(task)
    }
  }

  /** @internal */
  public scheduleImmediate (callback: () => void): void {
    if (this._isAborted) return
    let done = false
    const run = (): void => {
      if (done) return
      done = true
      cancel()
      if (this._isAborted) return
      this._activeTaskDepth++
      try {
        callback()
      } finally {
        this._activeTaskDepth--
      }
    }
    const cancel = this.registerPendingTask(run)
    try {
      this.features.setImmediate(run)
    } catch (err) {
      done = true
      cancel()
      throw err
    }
  }

  /** @internal */
  public scheduleMicrotask (callback: () => void): void {
    if (this._isAborted) return
    let done = false
    const run = (): void => {
      if (done) return
      done = true
      cancel()
      if (this._isAborted) return
      this._activeTaskDepth++
      try {
        callback()
      } finally {
        this._activeTaskDepth--
      }
    }
    const cancel = this.registerPendingTask(run)
    Promise.resolve().then(run)
  }

  public hasPendingWork (): boolean {
    return !this._isAborted && this._pendingTasks.size > 0
  }

  public flush (): void {
    if (this._activeTaskDepth > 0) return
    this._activeTaskDepth++
    try {
      while (!this._isAborted && this._pendingTasks.size > 0) {
        const task = this._pendingTasks.values().next().value as () => void
        this._pendingTasks.delete(task)
        task()
      }
    } finally {
      this._activeTaskDepth--
    }
  }

  public async drain (): Promise<void> {
    while (!this._isAborted) {
      this.flush()
      if (this._isAborted) return
      await Promise.resolve()
      if (this._isAborted || this._pendingTasks.size === 0) return
    }
  }

  /**
   * Permanently abort the context after a fatal error without running
   * cleanup hooks or re-entering WebAssembly.
   */
  public abort (): void {
    if (this._isAborted) return
    this._isAborted = true
    this._isStopping = true
    this._canCallIntoJs = false
    this._suppressDestroy = true
    this._removeBeforeExitListener()
    this.refCounter?.abort()
    this.cleanupQueue.dispose()
    this._pendingTasks.clear()
  }

  public getDylinkMetadata (binary: WebAssembly.Module | Uint8Array): DylinkMetadata {
    return getDylinkMetadata(binary)
  }

  /**
   * Destroy the context and call cleanup hooks.
   * Associated {@link Env | Env} will be destroyed.
   */
  public destroy (): void {
    if (this._isAborted) return
    this.setStopping(true)
    this.setCanCallIntoJs(false)
    this.runCleanup()
    this._removeBeforeExitListener()
  }
}

let defaultContext: Context

export function createContext (options?: ContextOptions): Context {
  return new Context(options)
}

export function getDefaultContext (): Context {
  if (!defaultContext) {
    defaultContext = createContext()
  }
  return defaultContext
}
