/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_promise_resolver_new (context: Ptr): Ptr {
  return emnapiCtx.napiValueFromJsValue(emnapiCtx.isolate.createResolver())
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_promise_resolver_promise (resolver: Ptr): Ptr {
  return emnapiCtx.napiValueFromJsValue(emnapiCtx.jsValueFromNapiValue<any>(resolver).promise)
}

/**
 * @__deps $emnapiCtx
 * @__sig ippi
 */
export function _v8_promise_resolver_settle (resolver: Ptr, value: Ptr, reject: int): int {
  const r = emnapiCtx.jsValueFromNapiValue<any>(resolver)
  const v = emnapiCtx.jsValueFromNapiValue(value)
  if (reject) r.reject(v)
  else r.resolve(v)
  return 1
}
