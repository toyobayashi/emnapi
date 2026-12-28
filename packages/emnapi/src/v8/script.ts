/**
 * @__deps $emnapiCtx
 * @__sig pppii
 */
export function _v8_script_compiler_compile_unbound_script (
  isolate: Ptr,
  sourceString: Ptr,
  options: number,
  reason: number
): Ptr {
  const str = emnapiCtx.jsValueFromNapiValue(sourceString)
  if (typeof str !== 'string') return 1
  try {
    const compileScript = emnapiCtx.features.compileScript
    return emnapiCtx.napiValueFromJsValue(compileScript ? compileScript(str) : str)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 1
  }
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_unbound_script_bind_to_current_context (
  unboundScript: Ptr
): Ptr {
  return unboundScript
}

/**
 * @__deps $emnapiCtx
 * @__sig ppp
 */
export function _v8_script_run (script: Ptr, context: Ptr): Ptr {
  if (emnapiCtx.isolate.hasPendingException()) return 1
  const code = emnapiCtx.jsValueFromNapiValue(script)
  const g = emnapiCtx.jsValueFromNapiValue<typeof globalThis>(context)!
  let ret: any
  try {
    ret = typeof code === 'function' ? code() : g.eval(code)
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 1
  }
  return emnapiCtx.napiValueFromJsValue(ret)
}
