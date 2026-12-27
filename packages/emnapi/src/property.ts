import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { emnapiDefineProperty, emnapiGetPropertyNames, PropertyFilter, KeyCollectionMode, KeyConversionMode } from './internal'
import { $PREAMBLE, $CHECK_ARG, $GET_RETURN_STATUS } from './macro'
import { emnapiString } from './string'
import { POINTER_SIZE, POINTER_WASM_TYPE, from64, makeGetValue, makeSetValue } from 'emscripten:parse-tools'

/** @__sig ippiiip */
export function napi_get_all_property_names (
  env: napi_env,
  object: napi_value,
  key_mode: napi_key_collection_mode,
  key_filter: napi_key_filter,
  key_conversion: napi_key_conversion,
  result: Pointer<napi_value>
): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)

    // CHECK_TO_OBJECT
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)
    if (jsValue == null) {
      envObject.lastException.resetTo(new TypeError('Cannot convert undefined or null to object'))
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    const obj: object = Object(jsValue)

    let filter = PropertyFilter.ALL_PROPERTIES
    if (key_filter & napi_key_filter.napi_key_writable) {
      filter |= PropertyFilter.ONLY_WRITABLE
    }
    if (key_filter & napi_key_filter.napi_key_enumerable) {
      filter |= PropertyFilter.ONLY_ENUMERABLE
    }
    if (key_filter & napi_key_filter.napi_key_configurable) {
      filter |= PropertyFilter.ONLY_CONFIGURABLE
    }
    if (key_filter & napi_key_filter.napi_key_skip_strings) {
      filter |= PropertyFilter.SKIP_STRINGS
    }
    if (key_filter & napi_key_filter.napi_key_skip_symbols) {
      filter |= PropertyFilter.SKIP_SYMBOLS
    }

    let collectionMode: KeyCollectionMode
    switch (key_mode) {
      case napi_key_collection_mode.napi_key_include_prototypes:
        collectionMode = KeyCollectionMode.kIncludePrototypes
        break
      case napi_key_collection_mode.napi_key_own_only:
        collectionMode = KeyCollectionMode.kOwnOnly
        break
      default:
        return envObject.setLastError(napi_status.napi_invalid_arg)
    }

    let conversionMode: KeyConversionMode
    switch (key_conversion) {
      case napi_key_conversion.napi_key_keep_numbers:
        conversionMode = KeyConversionMode.kKeepNumbers
        break
      case napi_key_conversion.napi_key_numbers_to_strings:
        conversionMode = KeyConversionMode.kConvertToString
        break
      default:
        return envObject.setLastError(napi_status.napi_invalid_arg)
    }

    const allPropertyNames = emnapiGetPropertyNames(obj, collectionMode, filter, conversionMode)
    from64('result')
    value = emnapiCtx.napiValueFromJsValue(allPropertyNames)
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippp */
export function napi_get_property_names (env: napi_env, object: napi_value, result: Pointer<napi_value>): napi_status {
  return napi_get_all_property_names(
    env,
    object,
    napi_key_collection_mode.napi_key_include_prototypes,
    napi_key_filter.napi_key_enumerable | napi_key_filter.napi_key_skip_symbols,
    napi_key_conversion.napi_key_numbers_to_strings,
    result
  )
}

/** @__sig ipppp */
export function napi_set_property (env: napi_env, object: napi_value, key: napi_value, value: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, key)
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof jsValue
    if (!((type === 'object' && jsValue !== null) || type === 'function')) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    jsValue[emnapiCtx.jsValueFromNapiValue(key)!] = emnapiCtx.jsValueFromNapiValue(value)!
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_has_property (env: napi_env, object: napi_value, key: napi_value, result: Pointer<bool>): napi_status {
  let r: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, key)
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = (type === 'object' && jsValue !== null) || type === 'function' ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')
    r = (emnapiCtx.jsValueFromNapiValue(key)! in v) ? 1 : 0
    makeSetValue('result', 0, 'r', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_get_property (env: napi_env, object: napi_value, key: napi_value, result: Pointer<napi_value>): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, key)
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = (type === 'object' && jsValue !== null) || type === 'function' ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')

    value = emnapiCtx.napiValueFromJsValue(v[emnapiCtx.jsValueFromNapiValue(key)!])
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_delete_property (env: napi_env, object: napi_value, key: napi_value, result: Pointer<bool>): napi_status {
  let r: boolean

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, key)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof jsValue
    if (!((type === 'object' && jsValue !== null) || type === 'function')) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    const propertyKey = emnapiCtx.jsValueFromNapiValue(key)!
    if (emnapiCtx.features.Reflect) {
      r = emnapiCtx.features.Reflect.deleteProperty(jsValue, propertyKey)
    } else {
      try {
        r = delete jsValue[propertyKey]
      } catch (_) {
        r = false
      }
    }
    if (result) {
      from64('result')
      makeSetValue('result', 0, 'r ? 1 : 0', 'i8')
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_has_own_property (env: napi_env, object: napi_value, key: napi_value, result: Pointer<bool>): napi_status {
  let value: number, r: boolean

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, key)
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = ((type === 'object' && jsValue !== null) || type !== 'function') ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    const prop = emnapiCtx.jsValueFromNapiValue(key)!
    if (typeof prop !== 'string' && typeof prop !== 'symbol') {
      return envObject.setLastError(napi_status.napi_name_expected)
    }
    r = Object.prototype.hasOwnProperty.call(v, emnapiCtx.jsValueFromNapiValue(key)!)
    from64('result')
    makeSetValue('result', 0, 'r ? 1 : 0', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_set_named_property (env: napi_env, object: napi_value, cname: const_char_p, value: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof jsValue
    if (!(((type === 'object' && jsValue !== null) || type === 'function'))) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    if (!cname) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    from64('cname')
    emnapiCtx.jsValueFromNapiValue(object)![emnapiString.UTF8ToString(cname as number, -1)] = emnapiCtx.jsValueFromNapiValue(value)!
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_has_named_property (env: napi_env, object: napi_value, utf8name: const_char_p, result: Pointer<bool>): napi_status {
  let r: boolean

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    if (!utf8name) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = ((type === 'object' && jsValue !== null) || type === 'function') ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('utf8name')
    from64('result')

    r = emnapiString.UTF8ToString(utf8name as number, -1) in v
    makeSetValue('result', 0, 'r ? 1 : 0', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_get_named_property (env: napi_env, object: napi_value, utf8name: const_char_p, result: Pointer<napi_value>): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    if (!utf8name) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = ((type === 'object' && jsValue !== null) || type === 'function') ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('utf8name')
    from64('result')

    value = emnapiCtx.napiValueFromJsValue(v[emnapiString.UTF8ToString(utf8name as number, -1)])
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippip */
export function napi_set_element (env: napi_env, object: napi_value, index: uint32_t, value: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, value)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof jsValue
    if (!(((type === 'object' && jsValue !== null) || type === 'function'))) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    jsValue[index >>> 0] = emnapiCtx.jsValueFromNapiValue(value)!
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippip */
export function napi_has_element (env: napi_env, object: napi_value, index: uint32_t, result: Pointer<bool>): napi_status {
  let r: number

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    let v: any
    const type = typeof jsValue
    try {
      v = ((type === 'object' && jsValue !== null) || type === 'function') ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')
    r = ((index >>> 0) in v) ? 1 : 0
    makeSetValue('result', 0, 'r', 'i8')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippip */
export function napi_get_element (env: napi_env, object: napi_value, index: uint32_t, result: Pointer<napi_value>): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    if (jsValue == null) {
      throw new TypeError('Cannot convert undefined or null to object')
    }
    const type = typeof jsValue
    let v: any
    try {
      v = ((type === 'object' && jsValue !== null) || type === 'function') ? jsValue : Object(jsValue)
    } catch (_) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    from64('result')

    value = emnapiCtx.napiValueFromJsValue(v[index >>> 0])
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ippip */
export function napi_delete_element (env: napi_env, object: napi_value, index: uint32_t, result: Pointer<bool>): napi_status {
  let r: boolean

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, object)
    const jsValue = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof jsValue
    if (!(((type === 'object' && jsValue !== null) || type === 'function'))) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    if (emnapiCtx.features.Reflect) {
      r = emnapiCtx.features.Reflect.deleteProperty(jsValue, index >>> 0)
    } else {
      try {
        r = delete jsValue[index >>> 0]
      } catch (_) {
        r = false
      }
    }
    if (result) {
      from64('result')
      makeSetValue('result', 0, 'r ? 1 : 0', 'i8')
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipppp */
export function napi_define_properties (
  env: napi_env,
  object: napi_value,
  property_count: size_t,
  properties: Const<Pointer<napi_property_descriptor>>
): napi_status {
  let propPtr: number, attributes: number

  return $PREAMBLE!(env, (envObject) => {
    from64('properties')
    from64('property_count')

    property_count = property_count >>> 0

    if (property_count > 0) {
      if (!properties) return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    if (!object) return envObject.setLastError(napi_status.napi_invalid_arg)
    const maybeObject = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof maybeObject
    if (!((type === 'object' && maybeObject !== null) || type === 'function')) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }

    let propertyName: string | symbol

    for (let i = 0; i < property_count; i++) {
      propPtr = properties as number + (i * (POINTER_SIZE * 8))
      const utf8Name = makeGetValue('propPtr', 0, '*')
      const name = makeGetValue('propPtr', POINTER_SIZE, '*')
      const method = makeGetValue('propPtr', POINTER_SIZE * 2, '*')
      const getter = makeGetValue('propPtr', POINTER_SIZE * 3, '*')
      const setter = makeGetValue('propPtr', POINTER_SIZE * 4, '*')
      const value = makeGetValue('propPtr', POINTER_SIZE * 5, '*')
      attributes = makeGetValue('propPtr', POINTER_SIZE * 6, POINTER_WASM_TYPE) as number
      from64('attributes')
      const data = makeGetValue('propPtr', POINTER_SIZE * 7, '*')

      if (utf8Name) {
        propertyName = emnapiString.UTF8ToString(utf8Name, -1)
      } else {
        if (!name) {
          return envObject.setLastError(napi_status.napi_name_expected)
        }
        propertyName = emnapiCtx.jsValueFromNapiValue(name)!
        if (typeof propertyName !== 'string' && typeof propertyName !== 'symbol') {
          return envObject.setLastError(napi_status.napi_name_expected)
        }
      }
      emnapiDefineProperty(envObject, maybeObject, propertyName, method, getter, setter, value, attributes, data)
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipp */
export function napi_object_freeze (env: napi_env, object: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    if (!object) return envObject.setLastError(napi_status.napi_invalid_arg)
    const maybeObject = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof maybeObject
    if (!(((type === 'object' && maybeObject !== null) || type === 'function'))) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    Object.freeze(maybeObject)
    return $GET_RETURN_STATUS!(envObject)
  })
}

/** @__sig ipp */
export function napi_object_seal (env: napi_env, object: napi_value): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    if (!object) return envObject.setLastError(napi_status.napi_invalid_arg)
    const maybeObject = emnapiCtx.jsValueFromNapiValue(object)!
    const type = typeof maybeObject
    if (!(((type === 'object' && maybeObject !== null) || type === 'function'))) {
      return envObject.setLastError(napi_status.napi_object_expected)
    }
    Object.seal(maybeObject)
    return $GET_RETURN_STATUS!(envObject)
  })
}
