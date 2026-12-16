import { from64, makeSetValue, makeGetValue, SIZE_TYPE, POINTER_SIZE, makeDynCall } from 'emscripten:parse-tools'

/**
 * @__deps $emnapiCtx
 * @__sig ippppp
 */
export function _v8_get_cb_info (cbinfo: napi_callback_info, argc: Pointer<size_t>, argv: Pointer<napi_value>, this_arg: Pointer<napi_value>, data: void_pp): napi_status {
  if (!cbinfo) return 1
  const cbinfoValue = emnapiCtx.getCallbackInfo(cbinfo)

  from64('argc')
  from64('argv')

  if (argv) {
    if (!argc) return 1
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
    const localData = emnapiCtx.napiValueFromJsValue(cbinfoValue.data)
    makeSetValue('data', 0, 'localData', '*')
  }
  return 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ppppppiiipiii
 */
export function _v8_function_template_new (
  isolate: Pointer<unknown>,
  callback: Pointer<unknown>,
  cb: Pointer<unknown>,
  data: Pointer<unknown>,
  signature: Pointer<unknown>,
  length: number,
  behavior: number,
  side_effect_type: number,
  c_function: Pointer<unknown>,
  instance_type: number,
  allowed_receiver_instance_type_range_start: number,
  allowed_receiver_instance_type_range_end: number
): Pointer<unknown> {
  const jsCb = makeDynCall('ppp', 'callback')
  const tpl = emnapiCtx.isolate.createFunctionTemplate(
    jsCb, cb, emnapiCtx.jsValueFromNapiValue(data),
    emnapiCtx.jsValueFromNapiValue(signature)
  )
  return emnapiCtx.napiValueFromJsValue(tpl)
}

/**
 * @__deps $emnapiCtx
 * @__sig pppppiii
 */
export function _v8_function_new (
  context: Ptr,
  callback: Ptr,
  cb: Ptr,
  data: Ptr,
  length: number,
  behavior: number,
  side_effect_type: number
): Ptr {
  const jsCb = makeDynCall('ppp', 'callback')
  const tpl = emnapiCtx.isolate.createFunctionTemplate(
    jsCb, cb, emnapiCtx.jsValueFromNapiValue(data), undefined)
  const func = tpl.getFunction()
  Object.defineProperty(func, 'length', { value: length, configurable: true })
  return emnapiCtx.napiValueFromJsValue(func)
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_cbinfo_holder (info: napi_callback_info): Pointer<unknown> {
  const cbinfoValue = emnapiCtx.getCallbackInfo(info)
  const { holder } = cbinfoValue

  return emnapiCtx.napiValueFromJsValue(holder)
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_cbinfo_new_target (info: napi_callback_info): Pointer<unknown> {
  const cbinfoValue = emnapiCtx.getCallbackInfo(info)
  const { thiz, fn } = cbinfoValue

  return thiz == null || typeof fn !== 'function'
    ? 0
    : thiz instanceof fn
      ? emnapiCtx.napiValueFromJsValue(fn)
      : 0
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_function_template_get_function (template: Ptr, context: Ptr) {
  const tpl = emnapiCtx.jsValueFromNapiValue<FunctionTemplate>(template)
  if (!tpl) return 0
  return emnapiCtx.napiValueFromJsValue(tpl.getFunction())
}

export function _v8_function_template_set_class_name (template: Ptr, name: Ptr): void {
  const tpl = emnapiCtx.jsValueFromNapiValue<FunctionTemplate>(template)
  const nameValue = emnapiCtx.jsValueFromNapiValue(name)
  if (!tpl || nameValue == null) return
  tpl.setClassName(nameValue)
}

/**
 * @__deps $emnapiCtx
 * @__sig vpppp
 */
export function _v8_function_template_set_call_handler (
  template: Ptr,
  callback_wrap: Ptr,
  callback: Ptr,
  data: Ptr
): void {
  const tpl = emnapiCtx.jsValueFromNapiValue<any>(template)
  if (!tpl) return
  from64('callback_wrap')
  const callbackWrap = makeDynCall('ppp', 'callback_wrap')
  tpl.setCallHandler({
    callbackWrap,
    callback,
    data: emnapiCtx.jsValueFromNapiValue(data)
  })
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_object_template_new (
  isolate: Ptr,
  constructor: Ptr
): Ptr {
  const tpl = emnapiCtx.isolate.createObjectTemplate(emnapiCtx.jsValueFromNapiValue(constructor))
  return emnapiCtx.napiValueFromJsValue(tpl)
}

/**
 * @__deps $emnapiCtx
 * @__sig vpi
 */
export function _v8_object_template_set_internal_field_count (
  tpl: Ptr,
  value: number
): void {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl)
  templateObject.setInternalFieldCount(value)
}

/**
 * @__deps $emnapiCtx
 * @__sig vpppp
 */
export function _v8_object_template_set_call_as_function_handler (
  template: Ptr,
  callback_wrap: Ptr,
  callback: Ptr,
  data: Ptr
): void {
  const tpl = emnapiCtx.jsValueFromNapiValue<any>(template)
  if (!tpl) return
  from64('callback_wrap')
  const callbackWrap = makeDynCall('ppp', 'callback_wrap')
  tpl.setCallAsFunctionHandler({
    callbackWrap,
    callback,
    data: emnapiCtx.jsValueFromNapiValue(data)
  })
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_object_template_new_instance (
  obj_tpl: Ptr,
  context: Ptr
): Ptr {
  if (emnapiCtx.isolate.hasPendingException()) return 1
  const objTemplate = emnapiCtx.jsValueFromNapiValue(obj_tpl)
  return emnapiCtx.napiValueFromJsValue(objTemplate.newInstance(context))
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_signature_new (
  isolate: Ptr,
  receiver: Ptr
): Ptr {
  const rcv = emnapiCtx.jsValueFromNapiValue(receiver)
  const sig = emnapiCtx.isolate.createSignature(rcv)
  return emnapiCtx.napiValueFromJsValue(sig)
}

/**
 * @__deps $emnapiCtx
 * @__sig vpppi
 */
export function _v8_template_set (
  tpl: Ptr,
  name: Ptr,
  value: Ptr,
  attr: number
): void {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl)
  if (!templateObject) return

  const nameValue = emnapiCtx.jsValueFromNapiValue(name)
  const valueValue = emnapiCtx.jsValueFromNapiValue(value)

  if (nameValue == null) return

  templateObject.set(nameValue, valueValue, attr)
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_function_template_instance_template (
  tpl: Ptr
): Ptr {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl)
  if (!templateObject) return 1
  return emnapiCtx.napiValueFromJsValue(templateObject.instanceTemplate())
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_function_template_prototype_template (
  tpl: Ptr
): Ptr {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl)
  if (!templateObject) return 1
  return emnapiCtx.napiValueFromJsValue(templateObject.prototypeTemplate())
}

/**
 * @__deps $emnapiCtx
 * @__sig vpp
 */
export function _v8_get_property_cb_info (
  cbinfo: Ptr,
  args: Ptr
): void {
  if (!cbinfo) return
  const cbinfoValue = emnapiCtx.getCallbackInfo(cbinfo)

  /**
   * static constexpr int kPropertyKeyIndex = 0;
   * static constexpr int kShouldThrowOnErrorIndex = 1;
   * static constexpr int kHolderIndex = 2;
   * static constexpr int kIsolateIndex = 3;
   * static constexpr int kHolderV2Index = 4;
   * static constexpr int kReturnValueIndex = 5;
   * static constexpr int kDataIndex = 6;
   * static constexpr int kThisIndex = 7;
   * static constexpr int kArgsLength = 8;
   */
  from64('args')

  const thiz = emnapiCtx.napiValueFromJsValue(cbinfoValue.thiz)
  const holder = emnapiCtx.napiValueFromJsValue(cbinfoValue.holder)
  makeSetValue('args', '2 * ' + POINTER_SIZE, 'holder', '*')
  makeSetValue('args', '7 * ' + POINTER_SIZE, 'thiz', '*')

  const localData = emnapiCtx.napiValueFromJsValue(cbinfoValue.data)
  makeSetValue('args', '6 * ' + POINTER_SIZE, 'localData', '*')
}

/**
 * @__deps $emnapiCtx
 * @__sig vppppppppppppi
 */
export function _v8_object_template_set_named_property_handler (
  tpl: Ptr,
  getter_wrap: Ptr,
  setter_wrap: Ptr,
  query_wrap: Ptr,
  deleter_wrap: Ptr,
  enumerator_wrap: Ptr,
  getter: Ptr,
  setter: Ptr,
  query: Ptr,
  deleter: Ptr,
  enumerator: Ptr,
  data: Ptr,
  flags: number
): void {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl) as any
  if (!templateObject) return
  from64('getter_wrap')
  from64('setter_wrap')
  from64('query_wrap')
  from64('deleter_wrap')
  from64('enumerator_wrap')
  const getterWrap = getter_wrap ? makeDynCall('pppp', 'getter_wrap') : undefined
  const setterWrap = setter_wrap ? makeDynCall('ppppp', 'setter_wrap') : undefined
  const queryWrap = query_wrap ? makeDynCall('pppp', 'query_wrap') : undefined
  const deleterWrap = deleter_wrap ? makeDynCall('pppp', 'deleter_wrap') : undefined
  const enumeratorWrap = enumerator_wrap ? makeDynCall('ppp', 'enumerator_wrap') : undefined
  templateObject.setNamedPropertyHandler({
    getterWrap,
    setterWrap,
    queryWrap,
    deleterWrap,
    enumeratorWrap,
    getter,
    setter,
    query,
    deleter,
    enumerator,
    data: emnapiCtx.jsValueFromNapiValue(data),
    flags
  })
}

/**
 * @__deps $emnapiCtx
 * @__sig vppppppppppppi
 */
export function _v8_object_template_set_indexed_property_handler (
  tpl: Ptr,
  getter_wrap: Ptr,
  setter_wrap: Ptr,
  query_wrap: Ptr,
  deleter_wrap: Ptr,
  enumerator_wrap: Ptr,
  getter: Ptr,
  setter: Ptr,
  query: Ptr,
  deleter: Ptr,
  enumerator: Ptr,
  data: Ptr,
  flags: number
): void {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl) as any
  if (!templateObject) return
  from64('getter_wrap')
  from64('setter_wrap')
  from64('query_wrap')
  from64('deleter_wrap')
  from64('enumerator_wrap')
  const getterWrap = getter_wrap ? makeDynCall('pppp', 'getter_wrap') : undefined
  const setterWrap = setter_wrap ? makeDynCall('ppppp', 'setter_wrap') : undefined
  const queryWrap = query_wrap ? makeDynCall('pppp', 'query_wrap') : undefined
  const deleterWrap = deleter_wrap ? makeDynCall('pppp', 'deleter_wrap') : undefined
  const enumeratorWrap = enumerator_wrap ? makeDynCall('ppp', 'enumerator_wrap') : undefined
  templateObject.setIndexedPropertyHandler({
    getterWrap,
    setterWrap,
    queryWrap,
    deleterWrap,
    enumeratorWrap,
    getter,
    setter,
    query,
    deleter,
    enumerator,
    data: emnapiCtx.jsValueFromNapiValue(data),
    flags
  })
}

/**
 * @__deps $emnapiCtx
 * @__sig vpppppppiii
 */
export function _v8_object_template_set_native_data_property (
  tpl: Ptr,
  name: Ptr,
  getter_wrap: Ptr,
  setter_wrap: Ptr,
  getter: Ptr,
  setter: Ptr,
  data: Ptr,
  attribute: number,
  getter_side_effect_type: number,
  setter_side_effect_type: number
): void {
  const templateObject = emnapiCtx.jsValueFromNapiValue(tpl)
  if (!templateObject) return

  const nameValue = emnapiCtx.jsValueFromNapiValue(name)

  from64('getter_wrap')
  from64('setter_wrap')
  const getterWrap = makeDynCall('pppp', 'getter_wrap')
  const setterWrap = makeDynCall('ppppp', 'setter_wrap')

  templateObject.setNativeDataProperty(
    nameValue,
    getterWrap,
    setterWrap,
    getter,
    setter,
    emnapiCtx.jsValueFromNapiValue(data),
    attribute,
    getter_side_effect_type,
    setter_side_effect_type
  )
}

/**
 * @__deps $emnapiCtx
 * @__sig vppppi
 */
export function _v8_template_set_accessor_property (tpl: Ptr, name: Ptr, getter: Ptr, setter: Ptr, attr: number): void {
  const t = emnapiCtx.jsValueFromNapiValue<any>(tpl)
  const key = emnapiCtx.jsValueFromNapiValue<string | symbol>(name)
  t.setAccessorProperty(key, getter ? emnapiCtx.jsValueFromNapiValue(getter) : undefined,
    setter ? emnapiCtx.jsValueFromNapiValue(setter) : undefined, attr)
}
