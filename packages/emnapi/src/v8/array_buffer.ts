import { from64, makeSetValue, makeDynCall, SIZE_TYPE } from 'emscripten:parse-tools'

/**
 * @__sig vpppp
 * @__deps $emnapiCtx
 * @__deps $emnapiExternalMemory
 */
export function _v8_backing_store_set (
  backing_store: Ptr,
  buffer: Ptr,
  data: Ptr,
  byte_length: size_t
): void {
  from64('backing_store')
  from64('buffer')
  from64('data')
  from64('byte_length')
  const arrayBuffer = emnapiCtx.jsValueFromNapiValue<ArrayBufferLike>(buffer) as ArrayBufferLike
  emnapiExternalMemory.setBackingStore(backing_store, data, byte_length, arrayBuffer)
}

/**
 * @__sig pp
 * @__deps $emnapiExternalMemory
 */
export function _v8_backing_store_data (backing_store: Ptr): Ptr {
  from64('backing_store')
  return emnapiExternalMemory.getBackingStoreData(backing_store)
}

/**
 * @__sig pp
 * @__deps $emnapiExternalMemory
 */
export function _v8_backing_store_byte_length (backing_store: Ptr): size_t {
  from64('backing_store')
  return emnapiExternalMemory.getBackingStoreByteLength(backing_store)
}

/**
 * @__sig vp
 * @__deps $emnapiExternalMemory
 */
export function _v8_backing_store_delete (backing_store: Ptr): void {
  from64('backing_store')
  emnapiExternalMemory.deleteBackingStore(backing_store)
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_array_buffer_view_buffer (view: Ptr): Ptr {
  const value = emnapiCtx.jsValueFromNapiValue<any>(view)
  if (value == null || !ArrayBuffer.isView(value)) return 0
  return emnapiCtx.napiValueFromJsValue(value.buffer)
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_array_buffer_view_byte_offset (view: Ptr): size_t {
  const value = emnapiCtx.jsValueFromNapiValue<any>(view)
  return value == null || !ArrayBuffer.isView(value) ? 0 : value.byteOffset
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_array_buffer_view_byte_length (view: Ptr): size_t {
  const value = emnapiCtx.jsValueFromNapiValue<any>(view)
  return value == null || !ArrayBuffer.isView(value) ? 0 : value.byteLength
}

/**
 * @__deps $emnapiCtx
 * @__sig pp
 */
export function _v8_array_buffer_byte_length (buffer: Ptr): size_t {
  const value = emnapiCtx.jsValueFromNapiValue<any>(buffer)
  return value == null ? 0 : value.byteLength
}

/**
 * @__deps $emnapiCtx
 * @__deps $emnapiExternalMemory
 * @__sig ppp
 */
export function _v8_array_buffer_get_backing_store (
  buffer: Ptr,
  byte_length: Ptr
): Ptr {
  const value = emnapiCtx.jsValueFromNapiValue<ArrayBufferLike>(buffer)
  if (value == null) return 0
  // read the length before the copy is made (as napi_get_arraybuffer_info
  // does): another thread can grow a growable SharedArrayBuffer, and the
  // length must fit in the copy
  const byteLength = emnapiExternalMemory.bufferByteLength(value as ArrayBufferLike)
  const pointer = emnapiExternalMemory.getArrayBufferPointer(value as ArrayBufferLike, true).address
  from64('byte_length')
  if (byte_length) makeSetValue('byte_length', 0, 'byteLength', SIZE_TYPE)
  return pointer
}

/**
 * @__deps $emnapiCtx
 * @__sig pppi
 */
export function _v8_array_buffer_new (isolate: Ptr, length: size_t, mode: int): Ptr {
  from64('length')
  return emnapiCtx.napiValueFromJsValue(new ArrayBuffer(length))
}

/**
 * @__deps $emnapiCtx
 * @__sig pppp
 */
export function _v8_uint8_array_new (buffer: Ptr, offset: size_t, length: size_t): Ptr {
  from64('offset')
  from64('length')
  const value = emnapiCtx.jsValueFromNapiValue<ArrayBufferLike>(buffer)
  return emnapiCtx.napiValueFromJsValue(new Uint8Array(value!, offset as number, length as number))
}

/**
 * @__deps $emnapiCtx
 * @__deps $emnapiExternalMemory
 * @__sig vp
 */
export function _v8_backing_store_sync (store: Ptr): void {
  from64('store')
  const info = emnapiExternalMemory.getBackingStoreInfo(store)
  if (!info) return
  const heap = emnapiExternalMemory.getHEAPU8()
  const data = Number(info.data)
  const length = Math.min(Number(info.byteLength), emnapiExternalMemory.bufferByteLength(info.arrayBuffer))
  if (length) new Uint8Array(info.arrayBuffer, 0, length).set(heap.subarray(data, data + length))
}

/**
 * @__deps $emnapiCtx
 * @__deps $emnapiExternalMemory
 * @__sig ppppp
 */
export function _v8_array_buffer_from_data (data: Ptr, length: size_t, owner: Ptr, release: Ptr): Ptr {
  from64('data')
  from64('length')
  from64('owner')
  from64('release')
  if (!emnapiCtx.features.finalizer) {
    emnapiCtx.isolate.throwException(new Error('Backing store ownership requires finalizer support'))
    return 0
  }
  try {
    const buffer = new ArrayBuffer(length)
    if (length) {
      const offset = data as number
      new Uint8Array(buffer).set(emnapiExternalMemory.getHEAPU8().subarray(offset, offset + (length as number)))
      emnapiExternalMemory.registerBackingStore(buffer, offset, length as number)
    }
    const call = makeDynCall('vp', 'release')
    const address = emnapiCtx.napiValueFromJsValue(buffer)
    const ref = emnapiCtx.isolate.createReference(buffer)
    try {
      ref.setWeak(owner, value => {
        try {
          if (!emnapiCtx.isAborted()) call(value)
        } finally {
          ref.dispose()
        }
      })
    } catch (err) {
      ref.dispose()
      throw err
    }
    // The finalizer owns the native reference only after setWeak succeeds.
    return address
  } catch (err) {
    emnapiCtx.isolate.throwException(err)
    return 0
  }
}
