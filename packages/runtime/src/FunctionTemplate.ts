import type { Env } from './env'
import type { HandleScope } from './HandleScope'
import type { Isolate } from './Isolate'
import { ObjectTemplate, findHolder, type CallHandlerConfig } from './ObjectTemplate'
import { Template } from './Template'
import { TryCatch } from './TryCatch'

/** @public */
export class Signature {
  public receiver: FunctionTemplate | undefined

  public constructor (receiver: FunctionTemplate | undefined) {
    this.receiver = receiver
    receiver?.enableInstanceTracking()
  }
}

/** @public */
export interface FunctionTemplateOptions {
  length?: number
  /** V8 ConstructorBehavior: kThrow (0) or kAllow (1). */
  constructorBehavior?: number
  /** @internal */
  env?: Env
  /** @internal */
  name?: string
  /** @internal */
  dynamicExecution?: boolean
}

/** @public */
export class FunctionTemplate extends Template {
  public callback: ((info: napi_callback_info, v8FunctionCallback: Ptr) => Ptr) | undefined
  public v8FunctionCallback: Ptr
  public data: any
  public className: string | undefined
  public signature: Signature | undefined
  public callHandler: CallHandlerConfig | undefined

  private _instanceTemplate: ObjectTemplate | undefined
  private _prototypeTemplate: ObjectTemplate | undefined
  private _cached: [((...args: any[]) => any) | undefined]
  private _instances: WeakSet<object> | undefined
  private _trackInstances: boolean
  private readonly _env: Env | undefined
  private readonly _length: number
  private readonly _constructorBehavior: number | undefined
  private readonly _dynamicExecution: boolean | undefined

  constructor (
    ctx: Isolate,
    callback: ((info: napi_callback_info, v8FunctionCallback: Ptr) => Ptr) | undefined,
    v8FunctionCallback: Ptr,
    data: any,
    signature?: Signature,
    options: FunctionTemplateOptions = {}
  ) {
    super(ctx)
    this.ctx = ctx
    this.callback = callback
    this.v8FunctionCallback = v8FunctionCallback
    this.data = data
    this.className = options.name
    this.signature = signature
    this.callHandler = undefined
    this._cached = [undefined]
    this._env = options.env
    // V8 exposes the length through SharedFunctionInfo's uint16 field.
    this._length = (options.length ?? 0) & 0xffff
    this._constructorBehavior = options.constructorBehavior
    this._dynamicExecution = options.dynamicExecution
    // A V8 API caller can create a signature after constructing instances.
    this._trackInstances = !this._env
  }

  /** @internal */
  enableInstanceTracking (): void {
    this._trackInstances = true
  }

  /** @internal */
  registerInstance (receiver: object): void {
    if (this._trackInstances) {
      (this._instances ??= new WeakSet()).add(receiver)
    }
  }

  setCallHandler (config: CallHandlerConfig): void {
    this.callHandler = config
  }

  setClassName (name: string) {
    this.className = name
  }

  instanceTemplate (): ObjectTemplate {
    if (!this._instanceTemplate) {
      this._instanceTemplate = new ObjectTemplate(this.ctx, Object, this)
    }
    return this._instanceTemplate
  }

  prototypeTemplate (): ObjectTemplate {
    if (!this._prototypeTemplate) {
      this._prototypeTemplate = new ObjectTemplate(this.ctx)
    }
    return this._prototypeTemplate
  }

  getFunction () {
    if (this._cached[0]) {
      return this._cached[0]
    }
    const { ctx, callback, v8FunctionCallback, data, signature, _instanceTemplate, callHandler, _env: env } = this
    const resolveHolder = !env && (callback || callHandler)
    // Select scope cleanup and callback dispatch once to keep the wrapper small enough to inline.
    const closeScope = env
      ? (scope: HandleScope) => env.ctx.closeScope(env, scope)
      : (scope: HandleScope) => ctx.closeScope(scope)
    const call = callHandler
      ? (scopeId: napi_callback_info) => invokeCallHandler(ctx, callHandler, scopeId)
      : callback
        ? (scopeId: napi_callback_info) => {
            const ret = callback(scopeId, v8FunctionCallback)
            return ret ? ctx.jsValueFromNapiValue(ret) : undefined
          }
        : undefined
    const invoke = (thiz: any, args: ArrayLike<any>, newTarget: Function | undefined) => {
      if (newTarget === undefined) {
        const required = this.signature?.receiver
        if (required && !required._instances?.has(thiz) && !required._instanceTemplate?.hasInstance(thiz)) {
          throw new TypeError('Illegal invocation')
        }
      } else if (!_instanceTemplate) {
        this.registerInstance(thiz)
      }
      const scope = env ? env.ctx.openScope(env) : ctx.openScope()
      const callbackInfo = scope.callbackInfo
      let returnValue: any
      try {
        const callbackThis = _instanceTemplate && newTarget !== undefined
          ? _instanceTemplate.applyToInstance(thiz)
          : thiz
        callbackInfo.data = callHandler ? callHandler.data : data
        callbackInfo.args = args
        callbackInfo.thiz = callbackThis
        if (resolveHolder) {
          callbackInfo.holder = signature ? callbackThis : findHolder(callbackThis, fn)
        }
        callbackInfo.fn = fn
        callbackInfo.newTarget = newTarget
        returnValue = call ? call(scope.id) : callbackThis
      } catch (err) {
        if (err !== 'unwind') {
          if (env) throw err
          ctx.throwException(err)
        }
      } finally {
        closeScope(scope)
      }
      if (!env && ctx.hasPendingException()) {
        forwardPendingException(ctx)
      }
      return returnValue
    }

    const fn: (...args: any[]) => any = this._constructorBehavior === 0
      ? {
          [''] (this: any) {
            return invoke(normalizeReceiver(ctx, this), arguments, undefined)
          }
        }['']
      : this._createNamedFunction(invoke) ?? function (this: any) {
        return invoke(normalizeReceiver(ctx, this), arguments, new.target)
      }
    if (typeof this.className === 'string') {
      ctx.features.setFunctionName?.(fn, this.className)
    }
    if (this._length !== fn.length) {
      Object.defineProperty(fn, 'length', { value: this._length, configurable: true })
    }
    if (this._prototypeTemplate && fn.prototype !== undefined) {
      this._prototypeTemplate.applyToInstance(fn.prototype)
    }
    this._addPropertiesToInstance(fn)
    this._cached[0] = fn
    return fn
  }

  private _createNamedFunction (invoke: (receiver: any, args: ArrayLike<any>, newTarget: Function | undefined) => any): ((...args: any[]) => any) | undefined {
    const name = this.className
    const { features } = this.ctx
    if (!this._dynamicExecution || !features.makeDynamicFunction || !name || !/^[_$a-zA-Z][_$a-zA-Z0-9]*$/.test(name)) {
      return undefined
    }
    const invokeName = name.startsWith('$') ? '_invoke' : '$invoke'
    try {
      const makeWrapper = features.makeDynamicFunction(
        invokeName,
        `return function ${name}() { return ${invokeName}(this, arguments, new.target); };`
      )
      return makeWrapper(invoke)
    } catch (_) {
      return undefined
    }
  }
}

function invokeCallHandler (ctx: Isolate, handler: CallHandlerConfig, scopeId: napi_callback_info): any {
  const ret = handler.callbackWrap(scopeId, handler.callback)
  const retNumber = typeof ret === 'bigint' ? Number(ret) : ret
  if (retNumber === 0) return 0

  const value = ctx.jsValueFromNapiValue(ret)
  if (value !== undefined || retNumber === 1 || retNumber === 2) return value

  return retNumber >= 0x100000000 || typeof ret === 'bigint'
    ? Math.trunc(retNumber / 0x100000000)
    : retNumber >> 1
}

function forwardPendingException (ctx: Isolate): void {
  const handler = TryCatch.top
  const exception = ctx.getAndClearLastException()
  if (handler) {
    handler.setError(exception)
  } else {
    throw exception
  }
}

function normalizeReceiver (ctx: Isolate, receiver: any): object {
  if (receiver == null) return ctx.features.getGlobalThis()
  return typeof receiver === 'object' || typeof receiver === 'function' ? receiver : Object(receiver)
}
