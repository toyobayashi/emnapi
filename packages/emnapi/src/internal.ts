/* eslint-disable @stylistic/indent */

import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { from64, makeDynCall, makeSetValue } from 'emscripten:parse-tools'
import { emnapiString } from './string'
import { emnapiExternalMemory } from './memory'
import { $CHECK_ARG, $GET_RETURN_STATUS, $PREAMBLE } from './macro'

// The V8 enums used by napi_get_all_property_names in Node's src/js_native_api_v8.cc.
export const enum PropertyFilter {
  ALL_PROPERTIES = 0,
  ONLY_WRITABLE = 1,
  ONLY_ENUMERABLE = 2,
  ONLY_CONFIGURABLE = 4,
  SKIP_STRINGS = 8,
  SKIP_SYMBOLS = 16
}

export const enum KeyCollectionMode {
  kOwnOnly,
  kIncludePrototypes
}

export const enum KeyConversionMode {
  kConvertToString,
  kKeepNumbers
}

export function emnapiCreateFunction<F extends (...args: any[]) => any> (envObject: Env, utf8name: Pointer<const_char>, length: size_t, cb: napi_callback, data: void_p, prepareCall?: Parameters<Context['createFunction']>[5]): F {
  from64('utf8name')

  const functionName = (!utf8name || !length) ? '' : (emnapiString.UTF8ToString(utf8name as number, length))

  let dynamicExecution: boolean

  if (constexpr('DYNAMIC_EXECUTION == 0')) {
    dynamicExecution = false
  } else {
    dynamicExecution = true
  }

  return emnapiCtx.createFunction(envObject, makeDynCall('ppp', 'cb'), data, functionName, dynamicExecution, prepareCall) as F
}

export function emnapiDefineProperty (envObject: Env, obj: object, propertyName: string | symbol, method: napi_callback, getter: napi_callback, setter: napi_callback, value: napi_value, attributes: number, data: void_p, instances?: WeakSet<object>): void {
  if (getter || setter) {
    let localGetter: () => any
    let localSetter: (v: any) => void
    if (getter) {
      localGetter = emnapiCreateFunction(envObject, 0, 0, getter, data)
    }
    if (setter) {
      localSetter = emnapiCreateFunction(envObject, 0, 0, setter, data)
    }
    const desc: PropertyDescriptor = {
      configurable: (attributes & napi_property_attributes.napi_configurable) !== 0,
      enumerable: (attributes & napi_property_attributes.napi_enumerable) !== 0,
      get: localGetter!,
      set: localSetter!
    }
    Object.defineProperty(obj, propertyName, desc)
  } else if (method) {
    const localMethod = emnapiCreateFunction(envObject, 0, 0, method, data, instances
      ? ({ thiz, newTarget }) => {
          if (!newTarget && !instances.has(thiz)) throw new TypeError('Illegal invocation')
        }
      : undefined)
    if (instances && typeof propertyName === 'string') {
      emnapiCtx.features.setFunctionName?.(localMethod, propertyName)
    }
    const desc: PropertyDescriptor = {
      configurable: (attributes & napi_property_attributes.napi_configurable) !== 0,
      enumerable: (attributes & napi_property_attributes.napi_enumerable) !== 0,
      writable: (attributes & napi_property_attributes.napi_writable) !== 0,
      value: localMethod
    }
    Object.defineProperty(obj, propertyName, desc)
  } else {
    const desc: PropertyDescriptor = {
      configurable: (attributes & napi_property_attributes.napi_configurable) !== 0,
      enumerable: (attributes & napi_property_attributes.napi_enumerable) !== 0,
      writable: (attributes & napi_property_attributes.napi_writable) !== 0,
      value: emnapiCtx.jsValueFromNapiValue(value)!
    }
    Object.defineProperty(obj, propertyName, desc)
  }
}

// Implements the GetPropertyNames call with IndexFilter::kIncludeIndices.
export function emnapiGetPropertyNames (obj: object, collectionMode: KeyCollectionMode, filter: PropertyFilter, conversionMode: KeyConversionMode): PropertyKey[] {
  const writableOnly = filter & PropertyFilter.ONLY_WRITABLE
  const enumerableOnly = filter & PropertyFilter.ONLY_ENUMERABLE
  const configurableOnly = filter & PropertyFilter.ONLY_CONFIGURABLE
  const checkAttributes = writableOnly || enumerableOnly || configurableOnly
  const skipStrings = filter & PropertyFilter.SKIP_STRINGS
  const skipSymbols = filter & PropertyFilter.SKIP_SYMBOLS
  const keepNumbers = conversionMode === KeyConversionMode.kKeepNumbers
  const seen = collectionMode === KeyCollectionMode.kIncludePrototypes
    ? new Set<string | symbol>()
    : undefined
  const keys: PropertyKey[] = []

  for (let current: object | null = obj; current !== null; current = Object.getPrototypeOf(current)) {
    for (const key of Reflect.ownKeys(current)) {
      const isString = typeof key === 'string'
      if (isString ? skipStrings : skipSymbols) continue

      // A Proxy's ownKeys trap can report keys that have no own descriptor.
      const descriptor = checkAttributes ? Object.getOwnPropertyDescriptor(current, key) : undefined
      if (checkAttributes && descriptor === undefined) continue

      // An existing property shadows the inherited key even when its attributes exclude it.
      if (seen?.has(key)) continue
      seen?.add(key)

      if (descriptor) {
        if (enumerableOnly && !descriptor.enumerable) continue
        if (configurableOnly && !descriptor.configurable) continue
        // Accessors have no writable attribute and pass the writable filter.
        if (writableOnly && Object.prototype.hasOwnProperty.call(descriptor, 'writable') && !descriptor.writable) continue
      }

      if (keepNumbers && isString) {
        const index = Number(key)
        if (index === (index >>> 0) && index !== 0xffffffff && String(index) === key) {
          keys.push(index)
          continue
        }
      }
      keys.push(key)
    }
    if (!seen) break
  }
  return keys
}

export function emnapiGetHandle (js_object: napi_value): { status: napi_status; value?: any } {
  let jsValue = emnapiCtx.jsValueFromNapiValue(js_object)!
  const type = typeof jsValue
  if (!((type === 'object' && jsValue !== null) || type === 'function')) {
    return { status: napi_status.napi_invalid_arg }
  }

  if (typeof emnapiExternalMemory !== 'undefined' && emnapiExternalMemory.intrinsics.isView(jsValue)) {
    jsValue = emnapiExternalMemory.getMemoryViewDescriptor(jsValue) ?? jsValue
  }

  return { status: napi_status.napi_ok, value: jsValue }
}

export function emnapiWrap (env: napi_env, js_object: napi_value, native_object: void_p, finalize_cb: napi_finalize, finalize_hint: void_p, result: Pointer<napi_ref>): napi_status {
  let referenceId: number
  return $PREAMBLE!(env, (envObject) => {
    if (!emnapiCtx.features.finalizer) {
      if (finalize_cb) {
        throw emnapiCtx.createNotSupportWeakRefError('napi_wrap', 'Parameter "finalize_cb" must be 0(NULL)')
      }
      if (result) {
        throw emnapiCtx.createNotSupportWeakRefError('napi_wrap', 'Parameter "result" must be 0(NULL)')
      }
    }
    $CHECK_ARG!(envObject, js_object)

    const handleResult = emnapiGetHandle(js_object)
    if (handleResult.status !== napi_status.napi_ok) {
      return envObject.setLastError(handleResult.status)
    }
    const v = handleResult.value!
    const binding = envObject.getObjectBinding(v)

    if (binding.wrapped !== 0) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }

    // A returned napi_ref refers to the original JS object. Runtime-owned
    // references keep the wrap alive across replacement WASM views.
    const id = result ? js_object : emnapiCtx.napiValueFromJsValue(v)
    let reference: Reference
    if (result) {
      if (!finalize_cb) return envObject.setLastError(napi_status.napi_invalid_arg)
      reference = emnapiCtx.createReferenceWithFinalizer(envObject, id, 0, ReferenceOwnership.kUserland as any, finalize_cb, native_object, finalize_hint)
      from64('result')
      referenceId = reference.id
      makeSetValue('result', 0, 'referenceId', '*')
    } else if (finalize_cb) {
      reference = emnapiCtx.createReferenceWithFinalizer(envObject, id, 0, ReferenceOwnership.kRuntime as any, finalize_cb, native_object, finalize_hint)
    } else {
      reference = emnapiCtx.createReferenceWithData(envObject, id, 0, ReferenceOwnership.kRuntime as any, native_object)
    }

    reference.setWrapBinding(binding)
    return $GET_RETURN_STATUS!(envObject)
  })
}

export function emnapiUnwrap (env: napi_env, js_object: napi_value, result: void_pp, action: UnwrapAction): napi_status {
  let data: void_p
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, js_object)
    if (action === UnwrapAction.KeepWrap) {
      if (!result) return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const handleResult = emnapiGetHandle(js_object)
    if (handleResult.status !== napi_status.napi_ok) {
      return envObject.setLastError(handleResult.status)
    }
    const binding = envObject.getObjectBinding(handleResult.value!)
    const referenceId = binding.wrapped
    const ref = emnapiCtx.getRef(referenceId)
    if (!ref) return envObject.setLastError(napi_status.napi_invalid_arg)
    if (result) {
      from64('result')

      data = ref.data()
      makeSetValue('result', 0, 'data', '*')
    }
    if (action === UnwrapAction.RemoveWrap) {
      ref.clearWrapBinding()
      if ((ref.ownership() as unknown as ReferenceOwnership) === ReferenceOwnership.kUserland) {
        // When the wrap is been removed, the finalizer should be reset.
        ref.resetFinalizer()
      } else {
        ref.dispose()
      }
    }
    return $GET_RETURN_STATUS!(envObject)
  })
}
