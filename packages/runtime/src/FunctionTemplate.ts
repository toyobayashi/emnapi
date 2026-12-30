import type { Env } from './env'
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

  private _prepareCall (receiver: object, newTarget: Function | undefined): void {
    if (newTarget !== undefined) {
      this.registerInstance(receiver)
      return
    }
    const required = this.signature?.receiver
    if (required && !required._instances?.has(receiver) && !required._instanceTemplate?.hasInstance(receiver)) {
      throw new TypeError('Illegal invocation')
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
    const invoke = (receiver: any, args: ArrayLike<any>, newTarget: Function | undefined) => {
      const thiz = receiver == null ? ctx.features.getGlobalThis() : Object(receiver)
      if (newTarget === undefined || !_instanceTemplate) {
        this._prepareCall(thiz, newTarget)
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
        if (!env && (callback || callHandler)) {
          callbackInfo.holder = signature ? callbackThis : findHolder(callbackThis, fn)
        }
        callbackInfo.fn = fn
        callbackInfo.newTarget = newTarget
        if (callHandler) {
          const ret = callHandler.callbackWrap(scope.id, callHandler.callback)
          const retNumber = typeof ret === 'bigint' ? Number(ret) : ret
          if (retNumber === 0) {
            returnValue = 0
          } else {
            const value = ctx.jsValueFromNapiValue(ret)
            returnValue = value === undefined && retNumber !== 1 && retNumber !== 2
              ? retNumber >= 0x100000000 || typeof ret === 'bigint'
                ? Math.trunc(Number(ret) / 0x100000000)
                : Number(ret) >> 1
              : value
          }
        } else if (callback) {
          const ret = callback(scope.id, v8FunctionCallback)
          returnValue = ret ? ctx.jsValueFromNapiValue(ret) : undefined
        } else {
          returnValue = callbackThis
        }
      } catch (err) {
        if (err !== 'unwind') {
          if (env) throw err
          ctx.throwException(err)
        }
      } finally {
        if (env) {
          env.ctx.closeScope(env, scope)
        } else {
          ctx.closeScope(scope)
        }
      }
      if (!env && ctx.hasPendingException()) {
        if (TryCatch.top) {
          TryCatch.top.setError(ctx.getAndClearLastException())
        } else {
          throw ctx.getAndClearLastException()
        }
      }
      return returnValue
    }

    const fn: (...args: any[]) => any = this._constructorBehavior === 0
      ? { [''] (this: any) { return invoke(this, arguments, undefined) } }['']
      : this._createNamedFunction(invoke) ?? function (this: any) {
        return invoke(this, arguments, new.target)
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
