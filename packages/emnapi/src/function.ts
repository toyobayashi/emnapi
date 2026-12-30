import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { from64, makeDynCall, makeSetValue, makeGetValue, SIZE_TYPE, POINTER_SIZE } from 'emscripten:parse-tools'
import { emnapiString } from './string'
import { $PREAMBLE, $CHECK_ARG, $CHECK_ENV, $CHECK_ENV_NOT_IN_GC, $GET_RETURN_STATUS } from './macro'

/** @__sig ippppp */
export function _emnapi_create_function (utf8name: Pointer<const_char>, length: size_t, cb: napi_callback, data: void_p, result: Pointer<napi_value>): napi_status {
  from64('length')
  from64('utf8name')

  const name = utf8name && length ? emnapiString.UTF8ToString(utf8name as number, length) : ''
  let dynamicExecution: boolean
  if (constexpr('DYNAMIC_EXECUTION == 0')) {
    dynamicExecution = false
  } else {
    dynamicExecution = true
  }
  const template = emnapiCtx.createFunctionTemplate(emnapiEnv, makeDynCall('ppp', 'cb'), data, name, dynamicExecution)
  const value = emnapiCtx.napiValueFromJsValue(template.getFunction())
  from64('result')

  makeSetValue('result', 0, 'value', '*')
  return $GET_RETURN_STATUS!(emnapiEnv)
}

/** @__sig ipppppp */
export function napi_create_function (env: napi_env, utf8name: Pointer<const_char>, length: size_t, cb: napi_callback, data: void_p, result: Pointer<napi_value>): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, cb)

    return _emnapi_create_function(utf8name, length, cb, data, result)
  })
}

/** @__sig ipppppp */
export function napi_get_cb_info (env: napi_env, cbinfo: napi_callback_info, argc: Pointer<size_t>, argv: Pointer<napi_value>, this_arg: Pointer<napi_value>, data: void_pp): napi_status {
  $CHECK_ENV!(env)
  const envObject = emnapiEnv
  if (!cbinfo) return envObject.setLastError(napi_status.napi_invalid_arg)
  const cbinfoValue = emnapiCtx.getCallbackInfo(cbinfo)

  from64('argc')
  from64('argv')

  if (argv) {
    $CHECK_ARG!(envObject, argc)
    let argcValue = makeGetValue('argc', 0, SIZE_TYPE)
    from64('argcValue')

    const len = cbinfoValue.args.length
    const arrlen = argcValue < len ? argcValue : len
    let i = 0

    for (; i < arrlen; i++) {
      const argVal = emnapiCtx.napiValueFromJsValue(cbinfoValue.args[i])
      makeSetValue('argv', 'i * ' + POINTER_SIZE, 'argVal', '*')
    }
    if (i < argcValue) {
      for (; i < argcValue; i++) {
        makeSetValue('argv', 'i * ' + POINTER_SIZE, '1', '*')
      }
    }
  }
  if (argc) {
    makeSetValue('argc', 0, 'cbinfoValue.args.length', SIZE_TYPE)
  }
  if (this_arg) {
    from64('this_arg')

    const v = emnapiCtx.napiValueFromJsValue(cbinfoValue.thiz)
    makeSetValue('this_arg', 0, 'v', '*')
  }
  if (data) {
    from64('data')
    makeSetValue('data', 0, 'cbinfoValue.data', '*')
  }
  return envObject.clearLastError()
}

/** @__sig ipppppp */
export function napi_call_function (
  env: napi_env,
  recv: napi_value,
  func: napi_value,
  argc: size_t,
  argv: Const<Pointer<napi_value>>,
  result: Pointer<napi_value>
): napi_status {
  let i = 0

  let v: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, recv)

    from64('argc')
    from64('argv')
    from64('result')

    argc = argc >>> 0
    if (argc > 0) {
      if (!argv) return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const v8recv = emnapiCtx.jsValueFromNapiValue(recv)!
    if (!func) return envObject.setLastError(napi_status.napi_invalid_arg)
    const v8func = emnapiCtx.jsValueFromNapiValue(func)! as Function
    if (typeof v8func !== 'function') return envObject.setLastError(napi_status.napi_invalid_arg)
    const args = []
    for (; i < argc; i++) {
      const argVal = makeGetValue('argv', 'i * ' + POINTER_SIZE, '*')
      args.push(emnapiCtx.jsValueFromNapiValue(argVal)!)
    }
    const ret = Function.prototype.apply.call(v8func, v8recv, args)
    if (result) {
      // resolving v BEFORE the write matters: the store target is evaluated
      // before the RHS, so an RHS running user JS could otherwise write
      // through a stale heap view after a growth
      v = emnapiCtx.napiValueFromJsValue(ret)
      makeSetValue('result', 0, 'v', '*')
    }
    return envObject.clearLastError()
  })
}

/** @__sig ippppp */
export function napi_new_instance (
  env: napi_env,
  constructor: napi_value,
  argc: size_t,
  argv: Pointer<napi_value>,
  result: Pointer<napi_value>
): napi_status {
  let i: number

  let v: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, constructor)
    from64('argc')
    from64('argv')
    from64('result')

    argc = argc >>> 0
    if (argc > 0) {
      if (!argv) return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    if (!result) return envObject.setLastError(napi_status.napi_invalid_arg)

    const Ctor: new (...args: any[]) => any = emnapiCtx.jsValueFromNapiValue(constructor)!
    if (typeof Ctor !== 'function') return envObject.setLastError(napi_status.napi_invalid_arg)
    let ret: any
    if (emnapiCtx.features.Reflect) {
      const argList = Array(argc)
      for (i = 0; i < argc; i++) {
        const argVal = makeGetValue('argv', 'i * ' + POINTER_SIZE, '*')
        argList[i] = emnapiCtx.jsValueFromNapiValue(argVal)!
      }
      ret = emnapiCtx.features.Reflect.construct(Ctor, argList, Ctor)
    } else {
      const args = Array(argc + 1) as [undefined, ...any[]]
      args[0] = undefined
      for (i = 0; i < argc; i++) {
        const argVal = makeGetValue('argv', 'i * ' + POINTER_SIZE, '*')
        args[i + 1] = emnapiCtx.jsValueFromNapiValue(argVal)!
      }
      const BoundCtor = Ctor.bind.apply(Ctor, args) as new () => any
      ret = new BoundCtor()
    }
    if (result) {
      // see napi_call_function: resolve v before the write
      v = emnapiCtx.napiValueFromJsValue(ret)
      makeSetValue('result', 0, 'v', '*')
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_get_new_target (
  env: napi_env,
  cbinfo: napi_callback_info,
  result: Pointer<napi_value>
): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, cbinfo)
  $CHECK_ARG!(envObject, result)

  from64('result')

  const { newTarget } = emnapiCtx.getCallbackInfo(cbinfo)
  const value = newTarget === undefined ? 0 : emnapiCtx.napiValueFromJsValue(newTarget)

  makeSetValue('result', 0, 'value', '*')
  return envObject.clearLastError()
}
