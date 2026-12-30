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

  constructor (
    ctx: Isolate,
    callback: ((info: napi_callback_info, v8FunctionCallback: Ptr) => Ptr) | undefined,
    v8FunctionCallback: Ptr,
    data: any,
    signature?: Signature,
    private readonly _functionFactory?: (template: FunctionTemplate) => (...args: any[]) => any
  ) {
    super(ctx)
    this.ctx = ctx
    this.callback = callback
    this.v8FunctionCallback = v8FunctionCallback
    this.data = data
    this.className = undefined
    this.signature = signature
    this.callHandler = undefined
    this._cached = [undefined]
    // A V8 API caller can create a signature after constructing instances.
    this._trackInstances = !_functionFactory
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

  /** @internal */
  prepareCall (receiver: object, newTarget: Function | undefined): void {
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
    const fn = this._functionFactory ? this._functionFactory(this) : this._createV8Function()
    if (typeof this.className === 'string') {
      this.ctx.features.setFunctionName?.(fn, this.className)
    }
    if (this._prototypeTemplate) {
      this._prototypeTemplate.applyToInstance(fn.prototype)
    }
    this._addPropertiesToInstance(fn)
    this._cached[0] = fn
    return fn
  }

  private _createV8Function () {
    const template = this
    const { ctx, callback, v8FunctionCallback, data, signature, _instanceTemplate } = this
    const callHandler = this.callHandler
    function _ (this: any) {
      const newTarget = new.target
      if (newTarget === undefined || !_instanceTemplate) {
        template.prepareCall(this, newTarget)
      }
      const scope = ctx.openScope()
      const callbackInfo = scope.callbackInfo
      let returnValue: any
      try {
        const callbackThis = _instanceTemplate && newTarget !== undefined
          ? _instanceTemplate.applyToInstance(this)
          : this
        callbackInfo.data = callHandler ? callHandler.data : data
        callbackInfo.args = arguments
        callbackInfo.thiz = callbackThis
        callbackInfo.holder = signature ? callbackThis : (findHolder(callbackThis, _) || callbackThis)
        callbackInfo.fn = _
        callbackInfo.newTarget = newTarget
        const ret = callHandler
          ? callHandler.callbackWrap(ctx.getCurrentScope()!.id, callHandler.callback)
          : callback
            ? callback(ctx.getCurrentScope()!.id, v8FunctionCallback)
            : 0
        if (callHandler) {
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
        } else {
          returnValue = ret ? ctx.jsValueFromNapiValue(ret) : undefined
        }
      } catch (err) {
        if (err !== 'unwind') {
          ctx.throwException(err)
        }
      } finally {
        ctx.closeScope(scope)
      }
      if (ctx.hasPendingException()) {
        if (TryCatch.top) {
          TryCatch.top.setError(ctx.getAndClearLastException())
        } else {
          throw ctx.getAndClearLastException()
        }
      }
      return returnValue
    }
    return _
  }
}
