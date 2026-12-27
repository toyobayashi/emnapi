import { _free, wasmMemory, _malloc } from 'emscripten:runtime'
import { emnapiCtx } from 'emnapi:shared'
import { from64, to64, makeDynCall, POINTER_SIZE, makeSetValue, makeGetValue } from 'emscripten:parse-tools'

export type ViewConstuctor = new (...args: any[]) => ArrayBufferView

export interface ArrayBufferPointer {
  address: number
  ownership: ReferenceOwnership
  runtimeAllocated: 0 | 1
  // size of the block emnapi malloc'd for its copy (only set when emnapi made
  // the copy). A resizable ArrayBuffer or a growable SharedArrayBuffer can get
  // longer than this block after the copy was made
  capacity?: number
  // how many bytes at the start of that block hold the buffer's data. The
  // rest of the block is room for the buffer to grow into and holds old heap
  // data, so it is not part of the copy
  copied?: number
}

export interface MemoryViewDescriptor extends ArrayBufferPointer {
  Ctor: ViewConstuctor
  length: number
}

export interface ViewPointer<T extends ArrayBufferView> extends ArrayBufferPointer {
  view: T
}

/**
 * @__deps malloc
 * @__deps free
 * @__postset
 * ```
 * emnapiExternalMemory.init();
 * ```
 */
export const emnapiExternalMemory: {
  registry: FinalizationRegistry<number> | undefined
  table: WeakMap<ArrayBufferLike, ArrayBufferPointer>
  backingStoreTable: Map<Ptr, { data: Ptr; byteLength: size_t; arrayBuffer: ArrayBufferLike }>
  wasmMemoryViewTable: WeakMap<ArrayBufferView, MemoryViewDescriptor>
  cachedMemoryBuffer: ArrayBufferLike | undefined
  cachedHEAPU8: Uint8Array | undefined
  intrinsics: {
    isView: (value: any) => value is ArrayBufferView
    typedArray: {
      buffer: (this: any) => ArrayBufferLike
      byteOffset: (this: any) => number
      byteLength: (this: any) => number
      length: (this: any) => number
      tag: (this: any) => string | undefined
    }
    dataView: {
      buffer: (this: any) => ArrayBufferLike
      byteOffset: (this: any) => number
      byteLength: (this: any) => number
    }
    arrayBuffer: {
      byteLength: (this: any) => number
      maxByteLength: ((this: any) => number) | undefined
      transfer: ((this: any, newLength?: number) => ArrayBuffer) | undefined
    }
    sharedArrayBuffer: {
      byteLength: (this: any) => number
      maxByteLength: ((this: any) => number) | undefined
    } | undefined
    ctors: { [name: string]: ViewConstuctor | undefined }
    // captured once from the runtime Buffer at the first Buffer-descriptor
    // creation (see getBufferFrom): reconstruction must not read a
    // user-replaceable live Buffer.from
    bufferFrom: ((buffer: ArrayBufferLike, byteOffset?: number, length?: number) => ArrayBufferView) | undefined
  }
  init: () => void
  getHEAPU8: () => Uint8Array
  isArrayBuffer: (value: any) => value is ArrayBuffer
  isSharedArrayBuffer: (value: any) => value is SharedArrayBuffer
  isDetachedArrayBuffer: (arrayBuffer: ArrayBufferLike) => boolean
  detachArrayBuffer: (arrayBuffer: ArrayBuffer, useTransfer?: boolean) => void
  bufferByteLength: (buffer: ArrayBufferLike) => number
  bufferMaxByteLength: (buffer: ArrayBufferLike) => number | undefined
  viewBuffer: (view: ArrayBufferView) => ArrayBufferLike
  viewByteOffset: (view: ArrayBufferView) => number
  viewLength: (view: ArrayBufferView) => number
  getBufferFrom: () => (buffer: ArrayBufferLike, byteOffset?: number, length?: number) => ArrayBufferView
  setBackingStore: (backingStore: Ptr, data: Ptr, byteLength: size_t, arrayBuffer: ArrayBufferLike) => void
  getBackingStoreInfo: (backingStore: Ptr) => { data: Ptr; byteLength: size_t; arrayBuffer: ArrayBufferLike } | undefined
  getBackingStoreData: (backingStore: Ptr) => Ptr
  getBackingStoreByteLength: (backingStore: Ptr) => size_t
  deleteBackingStore: (backingStore: Ptr) => void
  registerBackingStore: (buffer: ArrayBuffer, address: number, length: number) => void
  registerBufferAllocation: (buffer: ArrayBufferView, address: number, length: number) => void
  registerMemoryView: (view: ArrayBufferView) => MemoryViewDescriptor
  getMemoryViewDescriptor: (view: ArrayBufferView) => MemoryViewDescriptor | undefined
  getOrUpdateMemoryView: <T extends ArrayBufferView>(view: T) => T
  getArrayBufferPointer: (arrayBuffer: ArrayBufferLike, shouldCopy: boolean) => ArrayBufferPointer
  getViewPointer: <T extends ArrayBufferView>(view: T, shouldCopy: boolean) => ViewPointer<T>
  copyBytesFrom: (arrayBuffer: ArrayBufferLike, byteOffset: number) => number
} = {
  registry: typeof FinalizationRegistry === 'function'
    ? new FinalizationRegistry(function (_pointer) {
      if (emnapiCtx?.isAborted?.()) return
      _free(to64('_pointer') as number)
    })
    : undefined,
  table: new WeakMap(),
  backingStoreTable: new Map(),
  wasmMemoryViewTable: new WeakMap(),
  cachedMemoryBuffer: undefined,
  cachedHEAPU8: undefined,

  // populated by init(): live intrinsic function references must not exist at
  // library definition time — the emscripten jsifier re-serializes this object
  // and native functions do not stringify to parseable source
  intrinsics: undefined!,

  init: function () {
    emnapiExternalMemory.registry = typeof FinalizationRegistry === 'function'
      ? new FinalizationRegistry(function (_pointer) {
        if (emnapiCtx?.isAborted?.()) return
        _free(to64('_pointer') as number)
      })
      : undefined
    emnapiExternalMemory.table = new WeakMap()
    emnapiExternalMemory.backingStoreTable = new Map()
    emnapiExternalMemory.wasmMemoryViewTable = new WeakMap()
    emnapiExternalMemory.cachedMemoryBuffer = undefined
    emnapiExternalMemory.cachedHEAPU8 = undefined

    const arrayBufferTransfer = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'transfer')?.value

    const sharedArrayBufferByteLength = typeof SharedArrayBuffer === 'function'
      ? Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, 'byteLength')?.get
      : undefined
    const sharedArrayBufferMaxByteLength = typeof SharedArrayBuffer === 'function'
      ? Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, 'maxByteLength')?.get
      : undefined

    // cached intrinsic prototype getters and element-type constructors: they
    // read the internal slots directly like native Node-API does, so user
    // accessors and user subclass constructors can never run inside get-info
    // metadata reads, descriptor registration or view reconstruction, and they
    // work for instances from any realm
    emnapiExternalMemory.intrinsics = {
      // ArrayBuffer.isView ignores its `this`, so a bare cached reference is
      // safe and cannot be swapped out by user code replacing the global
      isView: ArrayBuffer.isView,
      typedArray: {
        buffer: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'buffer')!.get!,
        byteOffset: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteOffset')!.get!,
        byteLength: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteLength')!.get!,
        length: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'length')!.get!,
        tag: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!
      },
      dataView: {
        buffer: Object.getOwnPropertyDescriptor(DataView.prototype, 'buffer')!.get!,
        byteOffset: Object.getOwnPropertyDescriptor(DataView.prototype, 'byteOffset')!.get!,
        byteLength: Object.getOwnPropertyDescriptor(DataView.prototype, 'byteLength')!.get!
      },
      arrayBuffer: {
        byteLength: Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!,
        // undefined on engines without resizable ArrayBuffers
        maxByteLength: Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'maxByteLength')?.get,
        // undefined on engines without ES2024 ArrayBuffer.prototype.transfer
        transfer: typeof arrayBufferTransfer === 'function' ? arrayBufferTransfer : undefined
      },
      // a SharedArrayBuffer polyfill may lack the byteLength accessor: degrade
      // to the hidden-global classification path instead of throwing here
      sharedArrayBuffer: sharedArrayBufferByteLength !== undefined
        ? {
            byteLength: sharedArrayBufferByteLength,
            // undefined on engines without growable SharedArrayBuffers
            maxByteLength: sharedArrayBufferMaxByteLength
          }
        : undefined,
      ctors: {
        Int8Array,
        Uint8Array,
        Uint8ClampedArray,
        Int16Array,
        Uint16Array,
        Int32Array,
        Uint32Array,
        Float16Array: typeof Float16Array === 'function' ? Float16Array : undefined,
        Float32Array,
        Float64Array,
        BigInt64Array,
        BigUint64Array
      },
      bufferFrom: undefined
    }
  },

  getHEAPU8: function (): Uint8Array {
    const buffer = wasmMemory.buffer
    if (buffer !== emnapiExternalMemory.cachedMemoryBuffer || emnapiExternalMemory.cachedHEAPU8?.byteLength !== buffer.byteLength) {
      emnapiExternalMemory.cachedMemoryBuffer = buffer
      emnapiExternalMemory.cachedHEAPU8 = new Uint8Array(buffer)
    }
    return emnapiExternalMemory.cachedHEAPU8!
  },

  isArrayBuffer: function (value: any): value is ArrayBuffer {
    if (typeof value !== 'object' || value === null) return false
    // the intrinsic byteLength getter reads the internal slot: it accepts
    // ArrayBuffer instances from any realm (including detached ones) and
    // throws for SharedArrayBuffer, proxies, or anything else, without
    // consulting user-controllable properties
    try {
      emnapiExternalMemory.intrinsics.arrayBuffer.byteLength.call(value)
      return true
    } catch (_) {
      return false
    }
  },

  isSharedArrayBuffer (value: any): value is SharedArrayBuffer {
    const sharedArrayBuffer = emnapiExternalMemory.intrinsics.sharedArrayBuffer
    if (sharedArrayBuffer !== undefined) {
      if (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer) return true
      // the intrinsic byteLength getter reads the internal slot: it accepts
      // SharedArrayBuffer instances from any realm and throws for anything
      // else, without consulting user-controllable properties
      try {
        sharedArrayBuffer.byteLength.call(value)
        return true
      } catch (_) {
        return false
      }
    }
    // hidden-global environment (see #143): the SharedArrayBuffer global was
    // absent at init time, but the engine can still hand out genuine SABs
    // (e.g. a shared WebAssembly.Memory buffer). Reject views and genuine
    // ArrayBuffers via internal-slot checks first so the (spoofable,
    // user-JS-running) toString tag read below never runs on them.
    if (ArrayBuffer.isView(value)) return false
    try {
      emnapiExternalMemory.intrinsics.arrayBuffer.byteLength.call(value)
      return false
    } catch (_) {}
    try {
      return Object.prototype.toString.call(value) === '[object SharedArrayBuffer]'
    } catch (_) {
      return false
    }
  },

  isDetachedArrayBuffer: function (arrayBuffer: ArrayBufferLike): boolean {
    if (emnapiExternalMemory.bufferByteLength(arrayBuffer) === 0) {
      try {
        // eslint-disable-next-line no-new
        new Uint8Array(arrayBuffer)
      } catch (_) {
        return true
      }
    }
    return false
  },

  detachArrayBuffer: function (arrayBuffer: ArrayBuffer, useTransfer?: boolean): void {
    let detachErr: unknown
    if (useTransfer) {
      const transfer = emnapiExternalMemory.intrinsics.arrayBuffer.transfer
      if (transfer !== undefined) {
        try {
          transfer.call(arrayBuffer, 0)
        } catch (err) {
          detachErr = err
        }
        if (emnapiExternalMemory.isDetachedArrayBuffer(arrayBuffer)) {
          return
        }
      }
    }
    let cloneErr: unknown
    if (typeof structuredClone === 'function') {
      try {
        structuredClone(null, { transfer: [arrayBuffer] })
      } catch (err) {
        cloneErr = err
      }
      if (emnapiExternalMemory.isDetachedArrayBuffer(arrayBuffer)) {
        return
      }
    }
    const MessageChannel = emnapiCtx.features.MessageChannel
    if (!MessageChannel) {
      throw cloneErr ?? detachErr ?? new Error('MessageChannel is not supported in this environment')
    }
    const messageChannel = new MessageChannel()
    let postErr: unknown
    try {
      messageChannel.port1.postMessage(null, [arrayBuffer])
    } catch (err) {
      postErr = err
    } finally {
      try {
        messageChannel.port1.close?.()
      } catch (_) {}
      try {
        messageChannel.port2.close?.()
      } catch (_) {}
    }
    if (emnapiExternalMemory.isDetachedArrayBuffer(arrayBuffer)) {
      return
    }
    throw postErr ?? cloneErr ?? detachErr ?? new Error('Failed to detach ArrayBuffer')
  },

  bufferByteLength: function (buffer: ArrayBufferLike): number {
    const intrinsics = emnapiExternalMemory.intrinsics
    try {
      return intrinsics.arrayBuffer.byteLength.call(buffer)
    } catch (err) {
      const sharedArrayBuffer = intrinsics.sharedArrayBuffer
      if (sharedArrayBuffer !== undefined) {
        return sharedArrayBuffer.byteLength.call(buffer)
      }
      // hidden-global environment (see isSharedArrayBuffer): no SAB getter
      // was capturable at init, recover it from the instance's own prototype
      // (for a genuine SAB that is the hidden SharedArrayBuffer.prototype)
      const proto = Object.getPrototypeOf(buffer)
      const get = proto !== null && proto !== undefined
        ? Object.getOwnPropertyDescriptor(proto, 'byteLength')?.get
        : undefined
      if (get === undefined) throw err
      return get.call(buffer)
    }
  },

  // the length a resizable ArrayBuffer or growable SharedArrayBuffer can grow
  // to (byteLength for a fixed-length one); undefined when the engine has no
  // maxByteLength getter
  bufferMaxByteLength: function (buffer: ArrayBufferLike): number | undefined {
    const intrinsics = emnapiExternalMemory.intrinsics
    try {
      return intrinsics.arrayBuffer.maxByteLength?.call(buffer)
    } catch (_) {
      // the ArrayBuffer getter throws for a SharedArrayBuffer
      return intrinsics.sharedArrayBuffer?.maxByteLength?.call(buffer)
    }
  },

  viewBuffer: function (view: ArrayBufferView): ArrayBufferLike {
    const intrinsics = emnapiExternalMemory.intrinsics
    return intrinsics.typedArray.tag.call(view) === undefined
      ? intrinsics.dataView.buffer.call(view)
      : intrinsics.typedArray.buffer.call(view)
  },

  viewByteOffset: function (view: ArrayBufferView): number {
    const intrinsics = emnapiExternalMemory.intrinsics
    return intrinsics.typedArray.tag.call(view) === undefined
      ? intrinsics.dataView.byteOffset.call(view)
      : intrinsics.typedArray.byteOffset.call(view)
  },

  // element count for typed arrays, byteLength for DataViews (the unit used
  // by the napi_get_typedarray_info / napi_get_dataview_info length outputs
  // and by the view constructors at reconstruction)
  viewLength: function (view: ArrayBufferView): number {
    const intrinsics = emnapiExternalMemory.intrinsics
    return intrinsics.typedArray.tag.call(view) === undefined
      ? intrinsics.dataView.byteLength.call(view)
      : intrinsics.typedArray.length.call(view)
  },

  // Buffer descriptors are only ever created by emnapi's own buffer creation
  // paths; capturing Buffer.from the first time one is created snapshots the
  // legitimate function before any later reconstruction, so a user replacing
  // Buffer.from afterwards cannot influence a refreshed view
  getBufferFrom: function () {
    return emnapiExternalMemory.intrinsics.bufferFrom ??
      (emnapiExternalMemory.intrinsics.bufferFrom = emnapiCtx.features.Buffer!.from as any)
  },

  setBackingStore: function (backingStore: Ptr, data: Ptr, byteLength: size_t, arrayBuffer: ArrayBufferLike): void {
    // Keep the source alive while a C++ shared_ptr<BackingStore> exists. Its
    // memory pointer is registered against this ArrayBuffer by
    // getArrayBufferPointer(), so the existing FinalizationRegistry releases
    // the allocation once the last BackingStore and ArrayBuffer reference go.
    emnapiExternalMemory.backingStoreTable.set(backingStore, { data, byteLength, arrayBuffer })
  },

  getBackingStoreInfo: function (backingStore: Ptr) {
    return emnapiExternalMemory.backingStoreTable.get(backingStore)
  },

  getBackingStoreData: function (backingStore: Ptr): Ptr {
    return emnapiExternalMemory.backingStoreTable.get(backingStore)?.data ?? 0
  },

  getBackingStoreByteLength: function (backingStore: Ptr): size_t {
    return emnapiExternalMemory.backingStoreTable.get(backingStore)?.byteLength ?? 0
  },

  deleteBackingStore: function (backingStore: Ptr): void {
    emnapiExternalMemory.backingStoreTable.delete(backingStore)
  },

  // The native BackingStore owns this allocation until the JS buffer is
  // collected. Register it for explicit emnapi_sync_memory calls.
  registerBackingStore: function (buffer: ArrayBuffer, address: number, length: number): void {
    emnapiExternalMemory.table.set(buffer, {
      address,
      ownership: ReferenceOwnership.kRuntime,
      runtimeAllocated: 1,
      capacity: length,
      copied: length
    })
  },

  registerBufferAllocation: function (buffer: ArrayBufferView, address: number, length: number): void {
    const viewDescriptor: MemoryViewDescriptor = {
      Ctor: emnapiCtx.features.Buffer!,
      address,
      length,
      ownership: emnapiExternalMemory.registry ? ReferenceOwnership.kRuntime : ReferenceOwnership.kUserland,
      runtimeAllocated: 1
    }
    emnapiExternalMemory.wasmMemoryViewTable.set(buffer, viewDescriptor)
    emnapiExternalMemory.registry?.register(viewDescriptor, address)
  },

  getArrayBufferPointer: function (arrayBuffer: ArrayBufferLike, shouldCopy: boolean): ArrayBufferPointer {
    const info: ArrayBufferPointer = {
      address: 0,
      ownership: ReferenceOwnership.kRuntime,
      runtimeAllocated: 0
    }
    if (arrayBuffer === wasmMemory.buffer) {
      return info
    }

    const isDetached = emnapiExternalMemory.isDetachedArrayBuffer(arrayBuffer)
    const cachedInfo = emnapiExternalMemory.table.get(arrayBuffer)
    if (cachedInfo !== undefined) {
      if (isDetached) {
        cachedInfo.address = 0
        return cachedInfo
      }
      if (shouldCopy && cachedInfo.runtimeAllocated === 1) {
        const byteLength = emnapiExternalMemory.bufferByteLength(arrayBuffer)
        // without a FinalizationRegistry (kUserland) native code owns the
        // block and may have freed it, so emnapi never writes into it again:
        // a buffer longer than its copy gets a new block
        const userland = cachedInfo.ownership === ReferenceOwnership.kUserland
        if (byteLength > (userland ? cachedInfo.copied! : cachedInfo.capacity!)) {
          // a resizable ArrayBuffer or growable SharedArrayBuffer grew past
          // its copy: copy it into a bigger block. The old block is not freed
          // here, because native code (an earlier data pointer, a
          // v8::BackingStore) may still use it. With a FinalizationRegistry
          // (kRuntime) every block stays registered and is freed when the
          // ArrayBuffer is collected. Without one (kUserland) emnapi never
          // frees a block, and get-info gives native code only the address
          // of the newest one. Doubling the size keeps the number of blocks
          // small when a buffer grows in small steps. A kUserland block is
          // never reused, so it gets the exact size.
          let capacity = userland ? byteLength : cachedInfo.capacity! * 2
          // no bigger than the buffer can grow to, and below 2 GiB: wasm32
          // sbrk takes a signed size and emnapi's emmalloc traps on a request
          // near 2 GiB
          const maxByteLength = emnapiExternalMemory.bufferMaxByteLength(arrayBuffer)
          if (maxByteLength !== undefined && capacity > maxByteLength) capacity = maxByteLength
          if (capacity > 0x7f000000) capacity = 0x7f000000
          if (capacity < byteLength) capacity = byteLength
          // retry with the exact size when malloc returns 0. With
          // ABORTING_MALLOC (on by default in emscripten builds without
          // memory growth) malloc aborts instead, so a bigger block that does
          // not fit aborts even if the exact size would fit
          let pointer = _malloc(to64('capacity'))
          if (!pointer && capacity !== byteLength) {
            capacity = byteLength
            pointer = _malloc(to64('capacity'))
          }
          if (!pointer) throw new Error('Out of memory')
          from64('pointer')
          cachedInfo.address = pointer as number
          cachedInfo.capacity = capacity
          emnapiExternalMemory.registry?.register(arrayBuffer, pointer as number)
          emnapiExternalMemory.getHEAPU8().set(new Uint8Array(arrayBuffer, 0, byteLength), cachedInfo.address)
        } else if (!userland) {
          emnapiExternalMemory.getHEAPU8().set(new Uint8Array(arrayBuffer, 0, byteLength), cachedInfo.address)
        }
        // the block now holds the buffer's data up to byteLength, and no
        // further: after a shrink, the bytes past the new length are not
        // the buffer's data any more
        cachedInfo.copied = byteLength
      }
      return cachedInfo
    }

    const byteLength = emnapiExternalMemory.bufferByteLength(arrayBuffer)
    if (isDetached || (byteLength === 0)) {
      return info
    }

    if (!shouldCopy) {
      return info
    }

    let pointer = _malloc(to64('byteLength'))
    if (!pointer) throw new Error('Out of memory')
    from64('pointer')
    // copy exactly byteLength bytes: another thread can grow a growable
    // SharedArrayBuffer after its length was read
    emnapiExternalMemory.getHEAPU8().set(new Uint8Array(arrayBuffer, 0, byteLength), pointer as number)

    info.address = pointer as number
    info.ownership = emnapiExternalMemory.registry ? ReferenceOwnership.kRuntime : ReferenceOwnership.kUserland
    info.runtimeAllocated = 1
    info.capacity = byteLength
    info.copied = byteLength

    emnapiExternalMemory.table.set(arrayBuffer, info)
    emnapiExternalMemory.registry?.register(arrayBuffer, pointer as number)
    return info
  },

  registerMemoryView: function (view: ArrayBufferView): MemoryViewDescriptor {
    const table = emnapiExternalMemory.wasmMemoryViewTable
    const existing = table.get(view)
    if (existing !== undefined) return existing

    // classify and read the view state through the cached intrinsic
    // prototype getters only: own accessors on the instance could otherwise
    // run user JS that grows (and detaches) a non-shared memory in the
    // middle of registration, poisoning the stored descriptor; the intrinsic
    // reads return primitives from the internal slots and run zero user JS.
    // The @@toStringTag slot getter classifies views from any realm: it
    // returns the element-type name for typed arrays (seeing through user
    // subclasses) and undefined for DataViews
    const intrinsics = emnapiExternalMemory.intrinsics
    const tag = intrinsics.typedArray.tag.call(view)
    const isDataView = tag === undefined
    const descriptor: MemoryViewDescriptor = {
      // Reconstruct typed arrays with their intrinsic constructor. Buffers
      // created by the addon already have a descriptor with the Buffer constructor.
      Ctor: isDataView ? DataView : intrinsics.ctors[tag]!,
      address: isDataView ? intrinsics.dataView.byteOffset.call(view) : intrinsics.typedArray.byteOffset.call(view),
      length: isDataView ? intrinsics.dataView.byteLength.call(view) : intrinsics.typedArray.length.call(view),
      ownership: ReferenceOwnership.kUserland,
      runtimeAllocated: 0
    }
    table.set(view, descriptor)
    return descriptor
  },

  getMemoryViewDescriptor: function (view: ArrayBufferView): MemoryViewDescriptor | undefined {
    const descriptor = emnapiExternalMemory.wasmMemoryViewTable.get(view)
    if (descriptor !== undefined) return descriptor
    if (emnapiExternalMemory.viewBuffer(view) === wasmMemory.buffer) {
      return emnapiExternalMemory.registerMemoryView(view)
    }
    return undefined
  },

  getOrUpdateMemoryView: function<T extends ArrayBufferView> (view: T): T {
    const buffer = emnapiExternalMemory.viewBuffer(view)
    if (buffer === wasmMemory.buffer) {
      emnapiExternalMemory.registerMemoryView(view)
      return view
    }

    const maybeOldWasmMemory = emnapiExternalMemory.isDetachedArrayBuffer(buffer) || emnapiExternalMemory.isSharedArrayBuffer(buffer)
    const oldViewInfo = maybeOldWasmMemory ? emnapiExternalMemory.wasmMemoryViewTable.get(view) : undefined
    if (oldViewInfo !== undefined) {
      const info = oldViewInfo
      const Ctor = info.Ctor
      let newView: ArrayBufferView
      const Buffer = emnapiCtx.features.Buffer
      if (typeof Buffer === 'function' && Ctor === Buffer) {
        // reconstruct through the Buffer.from captured at creation time
        newView = emnapiExternalMemory.getBufferFrom()(wasmMemory.buffer, info.address, info.length)
      } else {
        newView = new Ctor(wasmMemory.buffer, info.address, info.length)
      }
      emnapiExternalMemory.wasmMemoryViewTable.set(newView, info)
      return newView as unknown as T
    }

    return view
  },

  getViewPointer: function<T extends ArrayBufferView> (view: T, shouldCopy: boolean): ViewPointer<T> {
    view = emnapiExternalMemory.getOrUpdateMemoryView(view)
    // getOrUpdateMemoryView() registers every view it finds on the wasm memory
    // or re-creates on it, so ask the table instead of comparing the view's
    // buffer with wasmMemory.buffer again: a memory.grow (in Node.js 24 even of
    // 0 pages) on any thread gives a shared memory a new buffer object on every
    // thread, at any interrupt check, and the old object is still the wasm
    // memory. Taking it for a foreign buffer would copy the whole memory and
    // give native code a pointer into the copy
    const info = emnapiExternalMemory.wasmMemoryViewTable.get(view)
    if (info !== undefined) {
      const { address, ownership, runtimeAllocated } = info
      return { address, ownership, runtimeAllocated, view }
    }
    const buffer = emnapiExternalMemory.viewBuffer(view)
    if (buffer === wasmMemory.buffer) {
      return { address: emnapiExternalMemory.viewByteOffset(view), ownership: ReferenceOwnership.kUserland, runtimeAllocated: 0, view }
    }

    const { address, ownership, runtimeAllocated } = emnapiExternalMemory.getArrayBufferPointer(buffer, shouldCopy)
    return { address: address === 0 ? 0 : (address + emnapiExternalMemory.viewByteOffset(view)), ownership, runtimeAllocated, view }
  },

  // bytes of emnapi's copy of arrayBuffer that start byteOffset bytes into
  // it (the block can be longer than the copy); Infinity when emnapi did not
  // make the copy (no known size)
  copyBytesFrom: function (arrayBuffer: ArrayBufferLike, byteOffset: number): number {
    const copied = emnapiExternalMemory.table.get(arrayBuffer)?.copied
    return copied === undefined ? Infinity : (copied > byteOffset ? copied - byteOffset : 0)
  }
}

export interface ExternalSABInfo {
  external_data: number
  byte_length: number
  finalize_cb: number
  finalize_data: number
  finalize_hint: number
}

/**
 * Metadata layout in wasm shared memory (allocated with _malloc):
 *   offset 0:              refcount     (int32, 4 bytes - for Atomics)
 *   offset POINTER_SIZE:   external_data (pointer)
 *   offset 2*POINTER_SIZE: byte_length   (size_t)
 *   offset 3*POINTER_SIZE: finalize_cb   (pointer)
 *   offset 4*POINTER_SIZE: finalize_data (pointer)
 *   offset 5*POINTER_SIZE: finalize_hint (pointer)
 *   Total: 6 * POINTER_SIZE bytes
 */

/**
 * @__deps $emnapiCtx
 * @__postset
 * ```
 * emnapiExternalSAB.init();
 * ```
 */
export const emnapiExternalSAB: {
  registry: FinalizationRegistry<number> | undefined
  handleTable: WeakMap<SharedArrayBuffer, number>
  init: () => void
  allocMeta: (external_data: number, byte_length: number, finalize_cb: number, finalize_data: number, finalize_hint: number) => number
  readMeta: (metaPtr: number) => ExternalSABInfo
  release: (metaPtr: number) => void
} = {
  registry: undefined,
  handleTable: new WeakMap(),

  init: function () {
    emnapiExternalSAB.handleTable = new WeakMap()
    emnapiExternalSAB.registry = typeof FinalizationRegistry === 'function'
      ? new FinalizationRegistry(function (metaPtr: number) {
        if (emnapiCtx?.isAborted?.()) return
        emnapiExternalSAB.release(metaPtr)
      })
      : undefined
  },

  allocMeta: function (external_data: number, byte_length: number, finalize_cb: number, finalize_data: number, finalize_hint: number): number {
    const size: number = POINTER_SIZE * 6
    let metaPtr = _malloc(to64('size'))
    if (!metaPtr) throw new Error('Out of memory')
    from64('metaPtr')
    // refcount = 1
    Atomics.store(new Int32Array(wasmMemory.buffer, metaPtr as number, 1), 0, 1)
    makeSetValue('metaPtr', POINTER_SIZE, 'external_data', '*')
    makeSetValue('metaPtr', POINTER_SIZE * 2, 'byte_length', '*')
    makeSetValue('metaPtr', POINTER_SIZE * 3, 'finalize_cb', '*')
    makeSetValue('metaPtr', POINTER_SIZE * 4, 'finalize_data', '*')
    makeSetValue('metaPtr', POINTER_SIZE * 5, 'finalize_hint', '*')
    return metaPtr as number
  },

  readMeta: function (metaPtr: number): ExternalSABInfo {
    const external_data = makeGetValue('metaPtr', POINTER_SIZE, '*')
    const byte_length = makeGetValue('metaPtr', POINTER_SIZE * 2, '*')
    const finalize_cb = makeGetValue('metaPtr', POINTER_SIZE * 3, '*')
    const finalize_data = makeGetValue('metaPtr', POINTER_SIZE * 4, '*')
    const finalize_hint = makeGetValue('metaPtr', POINTER_SIZE * 5, '*')
    return { external_data, byte_length, finalize_cb, finalize_data, finalize_hint }
  },

  release: function (metaPtr: number): void {
    const oldRefcount = Atomics.sub(new Int32Array(wasmMemory.buffer, metaPtr, 1), 0, 1)
    if (oldRefcount === 1) {
      // refcount reached 0, we are the last holder
      const info = emnapiExternalSAB.readMeta(metaPtr)
      const finalize_cb = info.finalize_cb
      if (finalize_cb) {
        const finalize_data = info.finalize_data
        const finalize_hint = info.finalize_hint
        makeDynCall('vpp', 'finalize_cb')(finalize_data, finalize_hint)
      }
      _free(to64('metaPtr') as number)
    }
  }
}
