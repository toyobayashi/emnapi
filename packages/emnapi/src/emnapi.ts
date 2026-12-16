import { emnapiCtx, emnapiEnv, emnapiNodeBinding } from 'emnapi:shared'
import { wasmMemory } from 'emscripten:runtime'
import { from64, makeSetValue, makeGetValue, POINTER_SIZE } from 'emscripten:parse-tools'
import { type MemoryViewDescriptor, type ArrayBufferPointer, emnapiExternalMemory, emnapiExternalSAB } from './memory'
import { napi_add_finalizer } from './wrap'
import { $CHECK_ARG, $PREAMBLE, $CHECK_ENV, $GET_RETURN_STATUS } from './macro'
import { emnapiString } from './string'

/**
 * @__sig vpippi
 */
export function emnapi_debug (file: number, lineno: number, str: number, ptr: Ptr, type: number) {
  from64('str')
  from64('file')
  const string = str ? emnapiString.UTF8ToString(str, -1) : ''
  const message = `[emnapi_debug] ${emnapiString.UTF8ToString(file, -1)}:${lineno} ${string} ${ptr}`
  const logArgs: any[] = [message]
  if (ptr) {
    logArgs.push(type === 1 ? emnapiCtx.isolate.getRef(ptr) : emnapiCtx.jsValueFromNapiValue(ptr))
  }
  console.log(...logArgs)
  // eslint-disable-next-line no-debugger
  debugger
}

/**
 * @__sig ipippppp
 */
export function emnapi_create_memory_view (
  env: napi_env,
  typedarray_type: emnapi_memory_view_type,
  external_data: void_p,
  byte_length: size_t,
  finalize_cb: napi_finalize,
  finalize_hint: void_p,
  result: Pointer<napi_value>
): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    from64('byte_length')
    from64('external_data')
    from64('result')

    byte_length = byte_length >>> 0

    if (!external_data) {
      byte_length = 0
    }

    if (byte_length > 2147483647) {
      throw new RangeError('Cannot create a memory view larger than 2147483647 bytes')
    }
    if ((external_data as number + byte_length) > wasmMemory.buffer.byteLength) {
      throw new RangeError('Memory out of range')
    }
    if (!emnapiCtx.features.finalizer && finalize_cb) {
      throw emnapiCtx.createNotSupportWeakRefError('emnapi_create_memory_view', 'Parameter "finalize_cb" must be 0(NULL)')
    }

    let viewDescriptor: MemoryViewDescriptor
    switch (typedarray_type) {
      case emnapi_memory_view_type.emnapi_int8_array:
        viewDescriptor = { Ctor: Int8Array, address: external_data as number, length: byte_length, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_uint8_array:
        viewDescriptor = { Ctor: Uint8Array, address: external_data as number, length: byte_length, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_uint8_clamped_array:
        viewDescriptor = { Ctor: Uint8ClampedArray, address: external_data as number, length: byte_length, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_int16_array:
        viewDescriptor = { Ctor: Int16Array, address: external_data as number, length: byte_length >> 1, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_uint16_array:
        viewDescriptor = { Ctor: Uint16Array, address: external_data as number, length: byte_length >> 1, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_int32_array:
        viewDescriptor = { Ctor: Int32Array, address: external_data as number, length: byte_length >> 2, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_uint32_array:
        viewDescriptor = { Ctor: Uint32Array, address: external_data as number, length: byte_length >> 2, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_float32_array:
        viewDescriptor = { Ctor: Float32Array, address: external_data as number, length: byte_length >> 2, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_float64_array:
        viewDescriptor = { Ctor: Float64Array, address: external_data as number, length: byte_length >> 3, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_bigint64_array:
        viewDescriptor = { Ctor: BigInt64Array, address: external_data as number, length: byte_length >> 3, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_biguint64_array:
        viewDescriptor = { Ctor: BigUint64Array, address: external_data as number, length: byte_length >> 3, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_data_view:
        viewDescriptor = { Ctor: DataView, address: external_data as number, length: byte_length, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_float16_array:
        if (typeof Float16Array !== 'function') {
          return envObject.setLastError(napi_status.napi_invalid_arg)
        }
        viewDescriptor = { Ctor: Float16Array, address: external_data as number, length: byte_length >> 1, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      case emnapi_memory_view_type.emnapi_buffer: {
        if (!emnapiCtx.features.Buffer) {
          throw emnapiCtx.createNotSupportBufferError('emnapi_create_memory_view', '')
        }
        viewDescriptor = { Ctor: emnapiCtx.features.Buffer!, address: external_data as number, length: byte_length, ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0 }
        break
      }
      default: return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const Ctor = viewDescriptor.Ctor
    const typedArray = typedarray_type === emnapi_memory_view_type.emnapi_buffer
      // capture Buffer.from at creation so a later refreshed view uses it
      ? emnapiExternalMemory.getBufferFrom()(wasmMemory.buffer, viewDescriptor.address, viewDescriptor.length)
      : new Ctor(wasmMemory.buffer, viewDescriptor.address, viewDescriptor.length)
    value = emnapiCtx.napiValueFromJsValue(typedArray)
    emnapiExternalMemory.wasmMemoryViewTable.set(typedArray, viewDescriptor)
    if (finalize_cb) {
      const status = napi_add_finalizer(env, value, external_data, finalize_cb, finalize_hint, /* NULL */ 0)
      if (status === napi_status.napi_pending_exception) {
        const err = envObject.lastException.deref()
        envObject.clearLastError()
        envObject.lastException.reset()
        throw err
      } else if (status !== napi_status.napi_ok) {
        return envObject.setLastError(status)
      }
    }
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ipppp
 */
export function emnapi_create_arraybuffer_copy (
  env: napi_env,
  data: void_p,
  byte_length: size_t,
  result: Pointer<napi_value>
): napi_status {
  let value: napi_value

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, result)
    from64('data')
    from64('byte_length')
    from64('result')

    if (constexpr('!MEMORY64')) {
      byte_length = byte_length >>> 0
    } else {
      if (!(byte_length >= 0)) {
        throw new RangeError('Memory out of range')
      }
    }

    let heap: Uint8Array | undefined
    if (byte_length > 0) {
      $CHECK_ARG!(envObject, data)
      heap = emnapiExternalMemory.getHEAPU8()
      if ((data as number) < 0 || (data as number) + byte_length > heap.byteLength) {
        throw new RangeError('Memory out of range')
      }
    }

    const arrayBuffer = new ArrayBuffer(byte_length)
    if (byte_length > 0) {
      new Uint8Array(arrayBuffer).set(
        new Uint8Array(heap!.buffer, data as number, byte_length)
      )
    }

    value = emnapiCtx.napiValueFromJsValue(arrayBuffer)
    makeSetValue('result', 0, 'value', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig i
 */
export function emnapi_is_support_weakref (): int {
  return emnapiCtx.features.finalizer ? 1 : 0
}

/**
 * @__sig i
 */
export function emnapi_is_support_bigint (): int {
  return emnapiCtx.features.BigInt ? 1 : 0
}

/**
 * @__sig i
 */
export function emnapi_is_node_binding_available (): int {
  return emnapiNodeBinding ? 1 : 0
}

/**
 * Synchronize data between the wasm memory and an ArrayBuffer / view.
 *
 * Note: when a non-shared wasm memory has grown, a view over the detached
 * old buffer is re-created over the current buffer through the intrinsic
 * base-class constructor, so for view inputs the returned view may be a
 * base-class instance (e.g. `Uint8Array` or `DataView`) instead of the
 * subclass that was passed in.
 */
export function $emnapiSyncMemory<T extends ArrayBufferLike | ArrayBufferView> (
  js_to_wasm: boolean,
  arrayBufferOrView: T,
  offset?: number,
  len?: int
): T extends ArrayBufferView ? ArrayBufferView : T {
  offset = offset ?? 0
  offset = offset >>> 0
  let view: Uint8Array
  if (emnapiExternalMemory.isArrayBuffer(arrayBufferOrView) || emnapiExternalMemory.isSharedArrayBuffer(arrayBufferOrView)) {
    // Empty buffers have no wasm allocation to synchronize.
    if (emnapiExternalMemory.bufferByteLength(arrayBufferOrView) === 0 && offset === 0 &&
        (len === undefined || len === 0 || len === -1 || len === 4294967295) &&
        !emnapiExternalMemory.isDetachedArrayBuffer(arrayBufferOrView)) {
      return arrayBufferOrView as (T extends ArrayBufferView ? ArrayBufferView : T)
    }
    const pointer = emnapiExternalMemory.getArrayBufferPointer(arrayBufferOrView, false).address
    if (!pointer) throw new Error('Unknown ArrayBuffer address')
    // a resizable or growable buffer can be longer than emnapi's copy of it
    const copyBytes = emnapiExternalMemory.copyBytesFrom(arrayBufferOrView, 0)
    if (typeof len !== 'number' || len === -1 || len === 4294967295) {
      len = Math.min(arrayBufferOrView.byteLength - offset, copyBytes)
    }
    len = len >>> 0
    if (len === 0) return arrayBufferOrView as (T extends ArrayBufferView ? ArrayBufferView : T)
    view = new Uint8Array(arrayBufferOrView, offset, len)
    if (len > copyBytes) throw new RangeError('The range is larger than the wasm copy of the buffer')

    const wasmMemoryU8 = emnapiExternalMemory.getHEAPU8()
    if (!js_to_wasm) {
      view.set(wasmMemoryU8.subarray(pointer as number, pointer as number + len))
    } else {
      wasmMemoryU8.set(view, pointer as number)
    }

    return arrayBufferOrView as (T extends ArrayBufferView ? ArrayBufferView : T)
  }

  if (ArrayBuffer.isView(arrayBufferOrView)) {
    const viewPointerInfo = emnapiExternalMemory.getViewPointer(arrayBufferOrView, false)
    const latestView = viewPointerInfo.view
    const pointer = viewPointerInfo.address
    if (!pointer) throw new Error('Unknown ArrayBuffer address')
    // a resizable or growable buffer can be longer than emnapi's copy of it
    const copyBytes = emnapiExternalMemory.copyBytesFrom(emnapiExternalMemory.viewBuffer(latestView), emnapiExternalMemory.viewByteOffset(latestView))
    if (typeof len !== 'number' || len === -1 || len === 4294967295) {
      len = Math.min(latestView.byteLength - offset, copyBytes)
    }
    len = len >>> 0
    if (len === 0) return latestView as (T extends ArrayBufferView ? ArrayBufferView : T)
    view = new Uint8Array(latestView.buffer, latestView.byteOffset + offset, len)
    if (len > copyBytes) throw new RangeError('The range is larger than the wasm copy of the buffer')

    const wasmMemoryU8 = emnapiExternalMemory.getHEAPU8()
    if (!js_to_wasm) {
      view.set(wasmMemoryU8.subarray(pointer as number, pointer as number + len))
    } else {
      wasmMemoryU8.set(view, pointer as number)
    }

    return latestView as (T extends ArrayBufferView ? ArrayBufferView : T)
  }
  throw new TypeError('emnapiSyncMemory expect ArrayBuffer or ArrayBufferView as first parameter')
}

/**
 * @__sig ipippp
 */
export function emnapi_sync_memory (env: napi_env, js_to_wasm: bool, arraybuffer_or_view: Pointer<napi_value>, offset: size_t, len: size_t): napi_status {
  if (!env) {
    return syncMemory()
  }

  return $PREAMBLE!(env, (envObject) => {
    const status = syncMemory()
    if (status !== napi_status.napi_ok) return envObject.setLastError(status)
    return $GET_RETURN_STATUS!(envObject)
  })

  function syncMemory (): napi_status {
    if (!arraybuffer_or_view) return napi_status.napi_invalid_arg
    let v: napi_value
    from64('arraybuffer_or_view')
    from64('offset')
    from64('len')

    const id = makeGetValue('arraybuffer_or_view', 0, '*')

    const jsValue = emnapiCtx.jsValueFromNapiValue<ArrayBufferLike | ArrayBufferView>(id)!
    const isArrayBuffer = emnapiExternalMemory.isArrayBuffer(jsValue)
    const isDataView = jsValue instanceof DataView
    const isTypedArray = ArrayBuffer.isView(jsValue) && !isDataView
    if (!isArrayBuffer && !isTypedArray && !isDataView && !emnapiExternalMemory.isSharedArrayBuffer(jsValue)) {
      return napi_status.napi_invalid_arg
    }
    const ret = $emnapiSyncMemory(Boolean(js_to_wasm), jsValue, offset, len)

    if (jsValue !== ret) {
      from64('arraybuffer_or_view')
      v = emnapiCtx.napiValueFromJsValue(ret)
      makeSetValue('arraybuffer_or_view', 0, 'v', '*')
    }

    return napi_status.napi_ok
  }
}

export function $emnapiGetMemoryAddress (arrayBufferOrView: ArrayBufferLike | ArrayBufferView): ArrayBufferPointer {
  const isArrayBuffer = emnapiExternalMemory.isArrayBuffer(arrayBufferOrView)
  const isView = !isArrayBuffer && ArrayBuffer.isView(arrayBufferOrView)
  const isSharedArrayBuffer = !isArrayBuffer && !isView && emnapiExternalMemory.isSharedArrayBuffer(arrayBufferOrView)
  if (!isArrayBuffer && !isView && !isSharedArrayBuffer) {
    throw new TypeError('emnapiGetMemoryAddress expect ArrayBuffer or ArrayBufferView as first parameter')
  }

  let info: ArrayBufferPointer
  if (isArrayBuffer || isSharedArrayBuffer) {
    info = emnapiExternalMemory.getArrayBufferPointer(arrayBufferOrView as ArrayBufferLike, false)
  } else {
    info = emnapiExternalMemory.getViewPointer(arrayBufferOrView as ArrayBufferView, false)
  }
  return {
    address: info.address,
    ownership: info.ownership,
    runtimeAllocated: info.runtimeAllocated
  }
}

/**
 * @__sig ipppp
 */
export function emnapi_get_memory_address (env: napi_env, arraybuffer_or_view: napi_value, address: Pointer<void_pp>, ownership: Pointer<int>, runtime_allocated: Pointer<bool>): napi_status {
  let p: number, runtimeAllocated: number, ownershipOut: number
  let info: ArrayBufferPointer

  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, arraybuffer_or_view)
    if (!address && !ownership && !runtime_allocated) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }

    const value = emnapiCtx.jsValueFromNapiValue<ArrayBufferLike | ArrayBufferView>(arraybuffer_or_view)!
    info = $emnapiGetMemoryAddress(value)

    p = info.address
    if (address) {
      from64('address')
      makeSetValue('address', 0, 'p', '*')
    }
    if (ownership) {
      from64('ownership')
      ownershipOut = info.ownership
      makeSetValue('ownership', 0, 'ownershipOut', 'i32')
    }
    if (runtime_allocated) {
      from64('runtime_allocated')
      runtimeAllocated = info.runtimeAllocated
      makeSetValue('runtime_allocated', 0, 'runtimeAllocated', 'i8')
    }

    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * @__sig ipp
 */
export function emnapi_get_runtime_version (env: napi_env, version: number): napi_status {
  $CHECK_ENV!(env)
  const envObject = emnapiEnv
  $CHECK_ARG!(envObject, version)

  let runtimeVersion: string
  try {
    runtimeVersion = emnapiCtx.getRuntimeVersions().version
  } catch (_) {
    return envObject.setLastError(napi_status.napi_generic_failure)
  }

  const versions = runtimeVersion.split('.')
    .map((n: string) => Number(n)) as [number, number, number]

  from64('version')

  makeSetValue('version', 0, 'versions[0]', 'u32')
  makeSetValue('version', 4, 'versions[1]', 'u32')
  makeSetValue('version', 8, 'versions[2]', 'u32')

  return envObject.clearLastError()
}

/**
 * Get the handle for an external SharedArrayBuffer.
 * Must be called on the emnapi main thread.
 * @__sig ippp
 */
export function emnapi_get_external_sharedarraybuffer_handle (env: napi_env, sharedarraybuffer: napi_value, handle: Pointer<void_p>): napi_status {
  return $PREAMBLE!(env, (envObject) => {
    $CHECK_ARG!(envObject, sharedarraybuffer)
    $CHECK_ARG!(envObject, handle)

    from64('handle')

    const jsValue = emnapiCtx.jsValueFromNapiValue(sharedarraybuffer)
    if (!emnapiExternalMemory.isSharedArrayBuffer(jsValue)) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    const metaPtr = emnapiExternalSAB.handleTable.get(jsValue as SharedArrayBuffer)
    if (metaPtr === undefined) {
      return envObject.setLastError(napi_status.napi_invalid_arg)
    }
    let p: number = metaPtr
    makeSetValue('handle', 0, 'p', '*')
    return $GET_RETURN_STATUS!(envObject)
  })
}

/**
 * Acquire a reference to an external SharedArrayBuffer.
 * Can be called on any thread.
 * @__sig vp
 */
export function emnapi_acquire_external_sharedarraybuffer (handle: void_p): void {
  from64('handle')
  Atomics.add(new Int32Array(wasmMemory.buffer, handle as number, 1), 0, 1)
}

/**
 * Release a reference to an external SharedArrayBuffer.
 * Can be called on any thread.
 * @__sig vp
 */
export function emnapi_release_external_sharedarraybuffer (handle: void_p): void {
  from64('handle')
  emnapiExternalSAB.release(handle as number)
}

/**
 * Acquire a reference to an external SharedArrayBuffer on the current thread.
 * Can be called on any thread. Increments refcount and registers in
 * the current thread's FinalizationRegistry.
 * Exposed as Module.emnapiAcquireExternalSharedArrayBuffer (emscripten) or
 * addonModule.emnapi.acquireExternalSharedArrayBuffer (core).
 */
export function $emnapiAcquireExternalSharedArrayBuffer (handle: number, sab?: SharedArrayBuffer): SharedArrayBuffer {
  if (sab != null && !emnapiExternalMemory.isSharedArrayBuffer(sab)) {
    throw new TypeError('Expected a SharedArrayBuffer')
  }
  if (!emnapiExternalSAB.registry) {
    throw new Error('FinalizationRegistry is not supported in this environment')
  }
  from64('handle')
  const meta = emnapiExternalSAB.readMeta(handle)
  let external_data = meta.external_data
  from64('external_data')

  if (sab == null) {
    sab = new SharedArrayBuffer(meta.byte_length)
    new Uint8Array(sab).set(emnapiExternalMemory.getHEAPU8().subarray(external_data, external_data + meta.byte_length))
  } else {
    if (emnapiExternalSAB.handleTable.has(sab)) {
      return sab
    }
  }

  // Increment refcount atomically
  Atomics.add(new Int32Array(wasmMemory.buffer, handle, 1), 0, 1)

  // Register in emnapiExternalMemory.table for emnapi_sync_memory support
  if (!emnapiExternalMemory.table.has(sab)) {
    if (external_data) {
      emnapiExternalMemory.table.set(sab, {
        address: external_data as number,
        ownership: ReferenceOwnership.kUserland,
        runtimeAllocated: 0
      })
    }
  }

  // Register in handleTable and FinalizationRegistry for this thread
  emnapiExternalSAB.handleTable.set(sab, handle)
  emnapiExternalSAB.registry.register(sab, handle)
  return sab
}
// emnapiImplementHelper('$emnapiGetMemoryAddress', undefined, emnapiGetMemoryAddress, ['$emnapiExternalMemory'], 'getMemoryAddress')
