import { from64, makeSetValue } from 'emscripten:parse-tools'

/**
 * @__deps $emnapiCtx
 * @__sig ipp
 */
export function _v8_value_strict_equals (value: Ptr, that: Ptr): int {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  const jsThat = emnapiCtx.jsValueFromNapiValue(that)
  return jsValue === jsThat ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ipppp
 */
export function _v8_value_equals (value: Ptr, _context: Ptr, that: Ptr, result: Ptr): number {
  from64('value')
  from64('that')
  from64('result')
  try {
    const left = emnapiCtx.jsValueFromNapiValue(value)
    const right = emnapiCtx.jsValueFromNapiValue(that)
    // eslint-disable-next-line eqeqeq
    const equals = left == right
    const equalsValue = equals ? 1 : 0
    if (result) makeSetValue('result', 0, 'equalsValue', 'i32')
    return 0
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 1
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_boolean (value: Ptr, isolate: Ptr): Ptr {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  const boolValue = Boolean(jsValue)
  return emnapiCtx.napiValueFromJsValue(boolValue)
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_number (value: Ptr, context: Ptr): Ptr {
  try {
    const number = +emnapiCtx.jsValueFromNapiValue(value)
    return emnapiCtx.napiValueFromJsValue(number)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_string (value: Ptr, context: Ptr): Ptr {
  try {
    const string = `${emnapiCtx.jsValueFromNapiValue(value)}`
    return emnapiCtx.napiValueFromJsValue(string)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_object (value: Ptr, context: Ptr): Ptr {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) {
    emnapiCtx.isolate.throwException(new TypeError('Cannot convert undefined or null to object'))
    return 0
  }
  return emnapiCtx.napiValueFromJsValue(Object(jsValue))
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_integer (value: Ptr, context: Ptr): Ptr {
  try {
    const integer = Math.trunc(+emnapiCtx.jsValueFromNapiValue(value)) || 0
    return emnapiCtx.napiValueFromJsValue(integer)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_uint32 (value: Ptr, context: Ptr): Ptr {
  try {
    const number = +emnapiCtx.jsValueFromNapiValue(value)
    return emnapiCtx.napiValueFromJsValue(number >>> 0)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_int32 (value: Ptr, context: Ptr): Ptr {
  try {
    const number = +emnapiCtx.jsValueFromNapiValue(value)
    return emnapiCtx.napiValueFromJsValue(number | 0)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_value_to_array_index (value: Ptr, context: Ptr): Ptr {
  try {
    const str = `${emnapiCtx.jsValueFromNapiValue(value)}`
    const index = Number(str)
    if (index === (index >>> 0) && index !== 0xffffffff && String(index) === str) {
      return emnapiCtx.napiValueFromJsValue(index)
    }
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
  }
  return 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_function (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) return 0
  const isFunction = typeof jsValue === 'function'
  return isFunction ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_number (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) return 0
  const isFunction = typeof jsValue === 'number'
  return isFunction ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_array_buffer_view (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  return ArrayBuffer.isView(jsValue) ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_object (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  return jsValue !== null &&
    (typeof jsValue === 'object' || typeof jsValue === 'function')
    ? 1
    : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_undefined (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  const isUndefined = jsValue === undefined
  return isUndefined ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_null (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  const isUndefined = jsValue === null
  return isUndefined ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_true (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) return 0
  const isUndefined = jsValue === true
  return isUndefined ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_false (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) return 0
  const isUndefined = jsValue === false
  return isUndefined ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_string (value: Ptr): number {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (jsValue == null) return 0
  const isFunction = typeof jsValue === 'string'
  return isFunction ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_boolean (value: Ptr): int {
  return typeof emnapiCtx.jsValueFromNapiValue(value) === 'boolean' ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_int32 (value: Ptr): int {
  const v = emnapiCtx.jsValueFromNapiValue(value)
  return typeof v === 'number' && (v | 0) === v && !Object.is(v, -0) ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_bigint (value: Ptr): int {
  return typeof emnapiCtx.jsValueFromNapiValue(value) === 'bigint' ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_array (value: Ptr): int {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  if (emnapiCtx.features.hostTypes?.isProxy(jsValue)) return 0
  try {
    return Array.isArray(jsValue) ? 1 : 0
  } catch (_) {
    return 0
  }
}

/**
 * @__deps $emnapiCtx
 * @__deps $emnapiExternalMemory
 * @__sig ip
 */
export function _v8_value_is_uint8array (value: Ptr): int {
  const jsValue = emnapiCtx.jsValueFromNapiValue(value)
  const intrinsics = emnapiExternalMemory.intrinsics
  return intrinsics.isView(jsValue) && intrinsics.typedArray.tag.call(jsValue) === 'Uint8Array' ? 1 : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ip
 */
export function _v8_value_is_promise (value: Ptr): int {
  const promise = emnapiCtx.jsValueFromNapiValue(value)
  return (emnapiCtx.features.hostTypes?.isPromise(promise) ?? (promise instanceof Promise)) ? 1 : 0
}
