import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { from64, makeSetValue } from 'emscripten:parse-tools'
import { emnapiExternalMemory } from './memory'
import { $CHECK_ENV_NOT_IN_GC, $CHECK_ARG, $PREAMBLE, $GET_RETURN_STATUS } from './macro'

/** @__sig ippp */
export function napi_typeof (env: napi_env, value: napi_value, result: Pointer<napi_valuetype>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const v = emnapiCtx.jsValueFromNapiValue(value)!
  const type = typeof v
  from64('result')
  let r: napi_valuetype
  if (type === 'number') {
    r = napi_valuetype.napi_number
  } else if (type === 'bigint') {
    r = napi_valuetype.napi_bigint
  } else if (type === 'string') {
    r = napi_valuetype.napi_string
  } else if (type === 'function') {
  // This test has to come before IsObject because IsFunction
  // implies IsObject
    r = napi_valuetype.napi_function
  } else if (emnapiCtx.isExternal(v)) {
  // This test has to come before IsObject because IsExternal
  // implies IsObject
    r = napi_valuetype.napi_external
  } else if (type === 'object' && v !== null) {
    r = napi_valuetype.napi_object
  } else if (type === 'boolean') {
    r = napi_valuetype.napi_boolean
  } else if (type === 'undefined') {
    r = napi_valuetype.napi_undefined
  } else if (type === 'symbol') {
    r = napi_valuetype.napi_symbol
  } else if (v === null) {
    r = napi_valuetype.napi_null
  } else {
  // Should not get here unless V8 has added some new kind of value.
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }

  makeSetValue('result', 0, 'r', 'i32')

  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_coerce_to_bool (env: napi_env, value: napi_value, result: Pointer<napi_value>): napi_status {
  let v: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    from64('result')

    v = jsValue ? Constant.TRUE : Constant.FALSE
    makeSetValue('result', 0, 'v', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_coerce_to_number (env: napi_env, value: napi_value, result: Pointer<napi_value>): napi_status {
  let v: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    let number: number
    try {
      number = +jsValue
    } catch (err) {
      envObject.lastException.resetTo(err)
      return envObject.setLastError(napi_status.napi_number_expected)
    }
    from64('result')

    v = emnapiCtx.napiValueFromJsValue(number)
    makeSetValue('result', 0, 'v', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_coerce_to_object (env: napi_env, value: napi_value, result: Pointer<napi_value>): napi_status {
  let v: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    if (jsValue == null) {
      envObject.lastException.resetTo(new TypeError('Cannot convert undefined or null to object'))
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')

    v = emnapiCtx.napiValueFromJsValue(Object(jsValue))
    makeSetValue('result', 0, 'v', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_coerce_to_string (env: napi_env, value: napi_value, result: Pointer<napi_value>): napi_status {
  let v: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    if (typeof jsValue === 'symbol') {
      throw new TypeError('Cannot convert a Symbol value to a string')
    }
    from64('result')

    v = emnapiCtx.napiValueFromJsValue(String(jsValue))
    makeSetValue('result', 0, 'v', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_instanceof (env: napi_env, object: napi_value, constructor: napi_value, result: Pointer<bool>): napi_status {
  let r: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, object)
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, constructor)
    from64('result')
    makeSetValue('result', 0, '0', 'i8')
    const ctor = emnapiCtx.jsValueFromNapiValue(constructor)
    if (ctor == null) {
      envObject.lastException.resetTo(new TypeError('Cannot convert undefined or null to object'))
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    if (typeof ctor !== 'function') {
      const error = Object.assign(new TypeError('Constructor must be a function'), {
        code: 'ERR_NAPI_CONS_FUNCTION'
      })
      envObject.lastException.resetTo(error)
      return envObject.setLastError(napi_status.napi_function_expected)
    }
    const val = emnapiCtx.jsValueFromNapiValue(object)
    try {
      r = val instanceof ctor ? 1 : 0
    } catch (err) {
      envObject.lastException.resetTo(err)
      return envObject.setLastError(napi_status.napi_generic_failure)
    }
    makeSetValue('result', 0, 'r', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_is_array (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  let r = 0
  if (!emnapiCtx.features.hostTypes?.isProxy(jsValue)) {
    try {
      r = Array.isArray(jsValue) ? 1 : 0
    } catch (_) {
      // Array.isArray throws on a revoked Proxy without a host brand check.
    }
  }
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_arraybuffer (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const r = emnapiExternalMemory.isArrayBuffer(h) ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function node_api_is_sharedarraybuffer (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const r = emnapiExternalMemory.isSharedArrayBuffer(h) ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_date (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  let r = 0
  try {
    Date.prototype.getTime.call(h)
    r = 1
  } catch (_) {}
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_error (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const val = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const isError = emnapiCtx.features.hostTypes?.isNativeError ??
    (Error as ErrorConstructor & { isError?: (value: unknown) => boolean }).isError
  const r = (isError ? isError(val) : val instanceof Error) ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_typedarray (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const intrinsics = emnapiExternalMemory.intrinsics
  const r = intrinsics.isView(h) && intrinsics.typedArray.tag.call(h) !== undefined ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_buffer (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const r = emnapiExternalMemory.intrinsics.isView(h) ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_dataview (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(value)!
  from64('result')

  const intrinsics = emnapiExternalMemory.intrinsics
  const r = intrinsics.isView(h) && intrinsics.typedArray.tag.call(h) === undefined ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/** @__sig ipppp */
export function napi_strict_equals (env: napi_env, lhs: napi_value, rhs: napi_value, result: Pointer<bool>): napi_status {
  let r: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, lhs)
    $CHECK_ARG!(envObject, rhs)
    $CHECK_ARG!(envObject, result)
    const lv = emnapiCtx.jsValueFromNapiValue(lhs)!
    const rv = emnapiCtx.jsValueFromNapiValue(rhs)!
    from64('result')
    r = (lv === rv) ? 1 : 0
    makeSetValue('result', 0, 'r', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipp */
export function napi_detach_arraybuffer (env: napi_env, arraybuffer: napi_value): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, arraybuffer)
  const value = emnapiCtx.jsValueFromNapiValue(arraybuffer)!
  if (!emnapiExternalMemory.isArrayBuffer(value)) {
    if (emnapiExternalMemory.isSharedArrayBuffer(value)) {
      return envObject.setLastError(napi_status.napi_detachable_arraybuffer_expected)
    }
    return envObject.setLastError(napi_status.napi_arraybuffer_expected)
  }

  try {
    emnapiExternalMemory.detachArrayBuffer(value)
  } catch (_) {
    return envObject.setLastError(napi_status.napi_generic_failure)
  }
  return envObject.clearLastError()
}

/** @__sig ippp */
export function napi_is_detached_arraybuffer (env: napi_env, arraybuffer: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, arraybuffer)
  $CHECK_ARG!(envObject, result)
  const h = emnapiCtx.jsValueFromNapiValue(arraybuffer)!
  from64('result')
  const detached = emnapiExternalMemory.isArrayBuffer(h) && emnapiExternalMemory.isDetachedArrayBuffer(h)
  makeSetValue('result', 0, 'detached ? 1 : 0', 'i8')
  return envObject.clearLastError()
}
