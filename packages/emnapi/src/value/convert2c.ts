import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { SIZE_TYPE, from64, makeGetValue, makeSetValue } from 'emscripten:parse-tools'
import { $emnapiSetValueI64 as emnapiSetValueI64 } from '../util'
import { emnapiString } from '../string'
import { emnapiExternalMemory } from '../memory'
import { $CHECK_ARG, $CHECK_ENV_NOT_IN_GC, $GET_RETURN_STATUS, $PREAMBLE } from '../macro'

/**
 * @__sig ippp
 */
export function napi_get_array_length (env: napi_env, value: napi_value, result: Pointer<uint32_t>): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    let isArray = false
    if (!emnapiCtx.features.hostTypes?.isProxy(jsValue)) {
      try {
        isArray = Array.isArray(jsValue)
      } catch (_) {
        // Without a host brand check, Array.isArray can throw for a revoked Proxy.
      }
    }
    if (!isArray) {
      return envObject.setLastError(napi_status.napi_array_expected)
    }
    from64('result')

    const v = jsValue.length >>> 0
    makeSetValue('result', 0, 'v', 'u32')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ipppp
 */
export function napi_get_arraybuffer_info (env: napi_env, arraybuffer: napi_value, data: void_pp, byte_length: Pointer<size_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, arraybuffer)
  const jsValue = emnapiCtx.jsValueFromNapiValue(arraybuffer)!
  if (!emnapiExternalMemory.isArrayBuffer(jsValue) && !emnapiExternalMemory.isSharedArrayBuffer(jsValue)) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }
  // metadata is read through cached intrinsic getters (internal slots, like
  // native Node-API): no user JS can run inside this call. Only emnapi's own
  // getArrayBufferPointer() can still grow the memory (malloc for the copy of
  // an external buffer), which detaches the previous non-shared buffer, so
  // each value is resolved into a local BEFORE its makeSetValue write (the
  // store target is evaluated before the RHS).
  // read the length before the copy is made: another thread can grow a
  // growable SharedArrayBuffer, and the length must fit in the copy
  const len = emnapiExternalMemory.bufferByteLength(jsValue)
  if (data) {
    from64('data')

    const p = emnapiExternalMemory.getArrayBufferPointer(jsValue, true).address
    makeSetValue('data', 0, 'p', '*')
  }
  if (byte_length) {
    from64('byte_length')

    makeSetValue('byte_length', 0, 'len', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function node_api_set_prototype (env: napi_env, object: napi_value, value: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, object)
    const obj = emnapiCtx.jsValueFromNapiValue(object)
    if (obj == null) {
      envObject.lastException.resetTo(new TypeError('Cannot convert undefined or null to object'))
      return envObject.setLastError(napi_status.napi_object_expected)
    }

    const prototype = emnapiCtx.jsValueFromNapiValue(value)
    if (prototype === null || typeof prototype === 'object' || typeof prototype === 'function') {
      try {
        if (!Reflect.setPrototypeOf(Object(obj), prototype)) {
          return envObject.setLastError(napi_status.napi_generic_failure)
        }
      } catch (_) {
        // V8's SetPrototypeV2 consumes exceptions from Proxy traps.
        return envObject.setLastError(napi_status.napi_generic_failure)
      }
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ippp
 */
export function napi_get_prototype (env: napi_env, value: napi_value, result: Pointer<napi_value>): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    if (jsValue == null) {
      envObject.lastException.resetTo(new TypeError('Cannot convert undefined or null to object'))
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    const type = typeof jsValue
    let v: any
    try {
      v = (type === 'object' && jsValue !== null) || type === 'function' ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')

    // V8's GetPrototypeV2 bypasses the Proxy getPrototypeOf trap.
    const prototype = emnapiCtx.features.hostTypes?.isProxy(v) ? null : Object.getPrototypeOf(v)
    const p = emnapiCtx.napiValueFromJsValue(prototype)
    makeSetValue('result', 0, 'p', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ippppppp
 */
export function napi_get_typedarray_info (
  env: napi_env,
  typedarray: napi_value,
  type: Pointer<napi_typedarray_type>,
  length: Pointer<size_t>,
  data: void_pp,
  arraybuffer: Pointer<napi_value>,
  byte_offset: Pointer<size_t>
): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, typedarray)
  const jsValue = emnapiCtx.jsValueFromNapiValue(typedarray)!
  const intrinsics = emnapiExternalMemory.intrinsics
  if (!intrinsics.isView(jsValue)) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }
  let v: ArrayBufferView = jsValue
  const kind = intrinsics.typedArray.tag.call(v)
  if (kind === undefined) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }
  // all view metadata (kind, buffer, byteOffset, length) is read through
  // cached intrinsic prototype getters: like native Node-API they read the
  // internal slots, never consult user accessors (no user JS can run inside
  // this call) and work for instances from any realm. Only emnapi's own
  // getViewPointer() can still grow the memory (malloc for the copy of an
  // external buffer), which detaches the previous non-shared buffer, so each
  // value is resolved into a local BEFORE its makeSetValue write (the store
  // target is evaluated before the RHS).
  if (type) {
    from64('type')
    let t: napi_typedarray_type
    switch (kind) {
      case 'Int8Array': t = napi_typedarray_type.napi_int8_array; break
      case 'Uint8Array': t = napi_typedarray_type.napi_uint8_array; break
      case 'Uint8ClampedArray': t = napi_typedarray_type.napi_uint8_clamped_array; break
      case 'Int16Array': t = napi_typedarray_type.napi_int16_array; break
      case 'Uint16Array': t = napi_typedarray_type.napi_uint16_array; break
      case 'Int32Array': t = napi_typedarray_type.napi_int32_array; break
      case 'Uint32Array': t = napi_typedarray_type.napi_uint32_array; break
      case 'Float16Array': t = napi_typedarray_type.napi_float16_array; break
      case 'Float32Array': t = napi_typedarray_type.napi_float32_array; break
      case 'Float64Array': t = napi_typedarray_type.napi_float64_array; break
      case 'BigInt64Array': t = napi_typedarray_type.napi_bigint64_array; break
      case 'BigUint64Array': t = napi_typedarray_type.napi_biguint64_array; break
      default:
        return envObject.setLastError(napi_status.napi_generic_failure)
    }
    makeSetValue('type', 0, 't', 'i32')
  }
  v = emnapiExternalMemory.getOrUpdateMemoryView(v)
  if (length) {
    from64('length')

    const len = emnapiExternalMemory.viewLength(v)
    makeSetValue('length', 0, 'len', SIZE_TYPE)
  }
  if (data || arraybuffer) {
    if (data) {
      from64('data')

      const vp = emnapiExternalMemory.getViewPointer(v, true)
      v = vp.view

      const p = vp.address
      makeSetValue('data', 0, 'p', '*')
    }
    if (arraybuffer) {
      from64('arraybuffer')

      const ab = emnapiCtx.napiValueFromJsValue(emnapiExternalMemory.viewBuffer(v))
      makeSetValue('arraybuffer', 0, 'ab', '*')
    }
  }
  if (byte_offset) {
    from64('byte_offset')

    const offset = emnapiExternalMemory.viewByteOffset(v)
    makeSetValue('byte_offset', 0, 'offset', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ipppp
 */
export function napi_get_buffer_info (
  env: napi_env,
  buffer: napi_value,
  data: void_pp,
  length: Pointer<size_t>
): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, buffer)
  const jsValue = emnapiCtx.jsValueFromNapiValue(buffer)
  const intrinsics = emnapiExternalMemory.intrinsics
  if (!intrinsics.isView(jsValue)) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }

  let view = emnapiExternalMemory.getOrUpdateMemoryView(jsValue)
  const isDataView = intrinsics.typedArray.tag.call(view) === undefined
  let unavailable = false
  if (isDataView && (data || length)) {
    try {
      intrinsics.dataView.byteLength.call(view)
    } catch (_) {
      // The JS getter throws for detached or out-of-bounds DataViews.
      unavailable = true
    }
  }

  if (data) {
    from64('data')
    let address: number
    if (unavailable) {
      // Node.js 26 uses a zero byte offset for an out-of-bounds view.
      // A detached backing buffer has no address.
      const backingBuffer = intrinsics.dataView.buffer.call(view)
      address = emnapiExternalMemory.getArrayBufferPointer(backingBuffer, true).address
    } else {
      const pointer = emnapiExternalMemory.getViewPointer(view, true)
      view = pointer.view
      address = pointer.address
    }
    makeSetValue('data', 0, 'address', '*')
  }
  if (length) {
    from64('length')
    const byteLength = unavailable ? 0 : (isDataView
      ? intrinsics.dataView.byteLength.call(view)
      : intrinsics.typedArray.byteLength.call(view))
    makeSetValue('length', 0, 'byteLength', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ipppppp
 */
export function napi_get_dataview_info (
  env: napi_env,
  dataview: napi_value,
  byte_length: Pointer<size_t>,
  data: void_pp,
  arraybuffer: Pointer<napi_value>,
  byte_offset: Pointer<size_t>
): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, dataview)
  const jsValue = emnapiCtx.jsValueFromNapiValue(dataview)!
  // any-realm slot-based classification (see napi_get_buffer_info)
  if (!(emnapiExternalMemory.intrinsics.isView(jsValue)) || emnapiExternalMemory.intrinsics.typedArray.tag.call(jsValue) !== undefined) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }
  let v: ArrayBufferView = emnapiExternalMemory.getOrUpdateMemoryView(jsValue as DataView)
  // all view metadata is read through cached intrinsic prototype getters:
  // like native Node-API they read the internal slots, never consult user
  // accessors (no user JS can run inside this call) and work for instances
  // from any realm. Only emnapi's own getViewPointer() can still grow the
  // memory (malloc for the copy of an external buffer), which detaches the
  // previous non-shared buffer, so each value is resolved into a local
  // BEFORE its makeSetValue write (the store target is evaluated before
  // the RHS).
  let length = 0
  let unavailable = false
  if (byte_length || data || byte_offset) {
    try {
      length = emnapiExternalMemory.viewLength(v)
    } catch (_) {
      // JavaScript getters throw for detached and out-of-bounds views.
      unavailable = true
    }
  }
  if (byte_length) {
    from64('byte_length')

    makeSetValue('byte_length', 0, 'length', SIZE_TYPE)
  }
  if (data || arraybuffer) {
    if (data) {
      from64('data')

      let p: number
      if (unavailable) {
        p = emnapiExternalMemory.getArrayBufferPointer(emnapiExternalMemory.viewBuffer(v), true).address
      } else {
        const vp = emnapiExternalMemory.getViewPointer(v, true)
        v = vp.view
        p = vp.address
      }
      makeSetValue('data', 0, 'p', '*')
    }
    if (arraybuffer) {
      from64('arraybuffer')

      const ab = emnapiCtx.napiValueFromJsValue(emnapiExternalMemory.viewBuffer(v))
      makeSetValue('arraybuffer', 0, 'ab', '*')
    }
  }
  if (byte_offset) {
    from64('byte_offset')

    const offset = unavailable ? 0 : emnapiExternalMemory.viewByteOffset(v)
    makeSetValue('byte_offset', 0, 'offset', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_date_value (env: napi_env, value: napi_value, result: Pointer<double>): napi_status {
  let v: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, result)
    const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
    try {
      v = Date.prototype.getTime.call(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_date_expected)
    }
    from64('result')
    makeSetValue('result', 0, 'v', 'double')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ippp
 */
export function napi_get_value_bool (env: napi_env, value: napi_value, result: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'boolean') {
    return envObject.setLastError(napi_status.napi_boolean_expected)
  }
  from64('result')

  const r = jsValue ? 1 : 0
  makeSetValue('result', 0, 'r', 'i8')
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_value_double (env: napi_env, value: napi_value, result: Pointer<double>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'number') {
    return envObject.setLastError(napi_status.napi_number_expected)
  }
  from64('result')

  const r = jsValue
  makeSetValue('result', 0, 'r', 'double')
  return envObject.clearLastError()
}

/**
 * @__sig ipppp
 */
export function napi_get_value_bigint_int64 (env: napi_env, value: napi_value, result: Pointer<int64_t>, lossless: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  if (!emnapiCtx.features.BigInt) {
    return envObject.setLastError(napi_status.napi_generic_failure)
  }
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  $CHECK_ARG!(envObject, lossless)
  const numberValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof numberValue !== 'bigint') {
    return envObject.setLastError(napi_status.napi_bigint_expected)
  }
  from64('lossless')
  from64('result')
  const int64Value = BigInt.asIntN(64, numberValue)
  const isLossless = int64Value === numberValue ? 1 : 0
  makeSetValue('lossless', 0, 'isLossless', 'i8')

  const low = Number(int64Value & BigInt(0xffffffff))

  const high = Number(int64Value >> BigInt(32))
  makeSetValue('result', 0, 'low', 'i32')
  makeSetValue('result', 4, 'high', 'i32')
  return envObject.clearLastError()
}

/**
 * @__sig ipppp
 */
export function napi_get_value_bigint_uint64 (env: napi_env, value: napi_value, result: Pointer<uint64_t>, lossless: Pointer<bool>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  if (!emnapiCtx.features.BigInt) {
    return envObject.setLastError(napi_status.napi_generic_failure)
  }
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  $CHECK_ARG!(envObject, lossless)
  const numberValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof numberValue !== 'bigint') {
    return envObject.setLastError(napi_status.napi_bigint_expected)
  }
  from64('lossless')
  from64('result')
  const uint64Value = BigInt.asUintN(64, numberValue)
  const isLossless = uint64Value === numberValue ? 1 : 0
  makeSetValue('lossless', 0, 'isLossless', 'i8')

  const low = Number(uint64Value & BigInt(0xffffffff))

  const high = Number(uint64Value >> BigInt(32))
  makeSetValue('result', 0, 'low', 'u32')
  makeSetValue('result', 4, 'high', 'u32')
  return envObject.clearLastError()
}

/**
 * @__sig ippppp
 */
export function napi_get_value_bigint_words (
  env: napi_env,
  value: napi_value,
  sign_bit: Pointer<int>,
  word_count: Pointer<size_t>,
  words: Pointer<uint64_t>
): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  if (!emnapiCtx.features.BigInt) {
    return envObject.setLastError(napi_status.napi_generic_failure)
  }
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, word_count)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'bigint') {
    return envObject.setLastError(napi_status.napi_bigint_expected)
  }
  const isMinus = jsValue < BigInt(0)

  from64('sign_bit')
  from64('words')
  from64('word_count')

  let word_count_int = makeGetValue('word_count', 0, SIZE_TYPE) as number
  from64('word_count_int')

  let wordCount = 0
  const magnitude = isMinus ? -jsValue : jsValue
  let bigintValue = magnitude
  while (bigintValue !== BigInt(0)) {
    wordCount++
    bigintValue = bigintValue >> BigInt(64)
  }
  if (!sign_bit && !words) {
    word_count_int = wordCount
    makeSetValue('word_count', 0, 'word_count_int', SIZE_TYPE)
  } else {
    if (!sign_bit) return envObject.setLastError(napi_status.napi_invalid_arg)
    if (!words) return envObject.setLastError(napi_status.napi_invalid_arg)
    bigintValue = magnitude
    const len = Math.min(word_count_int, wordCount)
    for (let i = 0; i < len; i++) {
      const uint64 = BigInt.asUintN(64, bigintValue)
      const low = Number(uint64 & BigInt(0xffffffff))

      const high = Number(uint64 >> BigInt(32))
      makeSetValue('words', 'i * 8', 'low', 'u32')
      makeSetValue('words', 'i * 8 + 4', 'high', 'u32')
      bigintValue = bigintValue >> BigInt(64)
    }
    makeSetValue('sign_bit', 0, 'isMinus ? 1 : 0', 'i32')
    makeSetValue('word_count', 0, 'wordCount', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_value_external (env: napi_env, value: napi_value, result: void_pp): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (!emnapiCtx.isExternal(jsValue)) {
    return envObject.setLastError(napi_status.napi_invalid_arg)
  }
  from64('result')

  const p = emnapiCtx.getExternalValue(jsValue)
  makeSetValue('result', 0, 'p', '*')
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_value_int32 (env: napi_env, value: napi_value, result: Pointer<int32_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'number') {
    return envObject.setLastError(napi_status.napi_number_expected)
  }
  from64('result')

  const v = jsValue | 0
  makeSetValue('result', 0, 'v', 'i32')
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_value_int64 (env: napi_env, value: napi_value, result: Pointer<int64_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'number') {
    return envObject.setLastError(napi_status.napi_number_expected)
  }
  const numberValue = jsValue
  from64('result')

  if (numberValue === Number.POSITIVE_INFINITY || numberValue === Number.NEGATIVE_INFINITY || isNaN(numberValue)) {
    makeSetValue('result', 0, '0', 'i32')
    makeSetValue('result', 4, '0', 'i32')
  } else if (numberValue < /* INT64_RANGE_NEGATIVE */ -9223372036854776000) {
    makeSetValue('result', 0, '0', 'i32')
    makeSetValue('result', 4, '0x80000000', 'i32')
  } else if (numberValue >= /* INT64_RANGE_POSITIVE */ 9223372036854776000) {
    makeSetValue('result', 0, '0xffffffff', 'u32')
    makeSetValue('result', 4, '0x7fffffff', 'u32')
  } else {
    emnapiSetValueI64(result, Math.trunc(numberValue))
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippppp
 */
export function napi_get_value_string_latin1 (env: napi_env, value: napi_value, buf: char_p, buf_size: size_t, result: Pointer<size_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  from64('result')
  from64('buf')
  from64('buf_size')

  buf_size = buf_size >>> 0
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'string') {
    return envObject.setLastError(napi_status.napi_string_expected)
  }
  if (!buf) {
    if (!result) return envObject.setLastError(napi_status.napi_invalid_arg)
    makeSetValue('result', 0, 'jsValue.length', SIZE_TYPE)
  } else if (buf_size !== 0) {
    const copied = Math.min(jsValue.length, buf_size - 1)
    let v: number
    for (let i = 0; i < copied; ++i) {
      v = jsValue.charCodeAt(i) & 0xff
      makeSetValue('buf', 'i', 'v', 'u8')
    }
    makeSetValue('buf', 'copied', '0', 'u8')
    if (result) {
      makeSetValue('result', 0, 'copied', SIZE_TYPE)
    }
  } else if (result) {
    makeSetValue('result', 0, '0', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippppp
 */
export function napi_get_value_string_utf8 (env: napi_env, value: napi_value, buf: char_p, buf_size: size_t, result: Pointer<size_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  from64('result')
  from64('buf')
  from64('buf_size')

  buf_size = buf_size >>> 0
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'string') {
    return envObject.setLastError(napi_status.napi_string_expected)
  }
  if (!buf) {
    if (!result) return envObject.setLastError(napi_status.napi_invalid_arg)

    const strLength = emnapiString.lengthBytesUTF8(jsValue)
    makeSetValue('result', 0, 'strLength', SIZE_TYPE)
  } else if (buf_size !== 0) {
    const copied = emnapiString.stringToUTF8(jsValue, buf as number, buf_size)
    if (result) {
      makeSetValue('result', 0, 'copied', SIZE_TYPE)
    }
  } else if (result) {
    makeSetValue('result', 0, '0', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippppp
 */
export function napi_get_value_string_utf16 (env: napi_env, value: napi_value, buf: char16_t_p, buf_size: size_t, result: Pointer<size_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  from64('result')
  from64('buf')
  from64('buf_size')

  buf_size = buf_size >>> 0
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'string') {
    return envObject.setLastError(napi_status.napi_string_expected)
  }
  if (!buf) {
    if (!result) return envObject.setLastError(napi_status.napi_invalid_arg)
    makeSetValue('result', 0, 'jsValue.length', SIZE_TYPE)
  } else if (buf_size !== 0) {
    const copied = emnapiString.stringToUTF16(jsValue, buf as number, buf_size * 2)
    if (result) {
      makeSetValue('result', 0, 'copied / 2', SIZE_TYPE)
    }
  } else if (result) {
    makeSetValue('result', 0, '0', SIZE_TYPE)
  }
  return envObject.clearLastError()
}

/**
 * @__sig ippp
 */
export function napi_get_value_uint32 (env: napi_env, value: napi_value, result: Pointer<uint32_t>): napi_status {
  const envObject: Env = $CHECK_ENV_NOT_IN_GC!(env)
  $CHECK_ARG!(envObject, value)
  $CHECK_ARG!(envObject, result)
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)!
  if (typeof jsValue !== 'number') {
    return envObject.setLastError(napi_status.napi_number_expected)
  }
  from64('result')

  const v = jsValue >>> 0
  makeSetValue('result', 0, 'v', 'u32')
  return envObject.clearLastError()
}
