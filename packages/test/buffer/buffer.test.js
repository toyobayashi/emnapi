'use strict'
const assert = require('assert')
const common = require('../common')
const { load } = require('../util.mjs')
// const tick = require('util').promisify(require('../tick'))

const loadPromise = load('buffer')

// eslint-disable-next-line camelcase
module.exports = loadPromise.then(async binding => {
  await (async function () {
    assert.strictEqual(binding.newBuffer().toString(), binding.theText)
    assert.strictEqual(binding.newExternalBuffer().toString(), binding.theText)
    assert.strictEqual(binding.getDeleterCallCount(), 0)
    await common.gcUntil(() => binding.getDeleterCallCount() === 1)
    assert.strictEqual(binding.copyBuffer().toString(), binding.theText)
    assert.strictEqual(binding.copyBufferWithResultData().toString(), 'X' + binding.theText.slice(1))
    const emptyCopy = binding.copyBufferEdgeCases()
    assert(emptyCopy instanceof Buffer, 'Expected an empty Buffer')
    assert.strictEqual(emptyCopy.length, 0)

    let buffer = binding.staticBuffer()
    assert.strictEqual(binding.bufferHasInstance(buffer), true)
    assert.strictEqual(binding.bufferInfo(buffer), true)
    buffer = null
    await common.gcUntil(() => binding.getDeleterCallCount() === 2)

    // To test this doesn't crash
    binding.invalidObjectAsBuffer({})

    const testBuffer = binding.bufferFromArrayBuffer()
    assert(testBuffer instanceof Buffer, 'Expected a Buffer')
  })().then(common.mustCall())

  process.externalBuffer = binding.newExternalBuffer()
  assert.strictEqual(process.externalBuffer.toString(), binding.theText)

  let arrayBuffer
  let typedArray
  let dataView

  arrayBuffer = new ArrayBuffer(1)
  assert.deepStrictEqual(binding.getMemoryDataAsArray(arrayBuffer), [0])
  new MessageChannel().port1.postMessage(arrayBuffer, [arrayBuffer])
  assert.deepStrictEqual(binding.getMemoryDataAsArray(arrayBuffer), [])

  for (const view of [
    new Uint8Array(3),
    new Uint16Array(new ArrayBuffer(16), 2, 3),
    new Float64Array(2),
    new BigInt64Array(3),
    new DataView(new ArrayBuffer(16), 4)
  ]) {
    const length = view.byteLength
    Object.defineProperty(view, 'byteLength', {
      get () { throw new Error('Buffer info must read the intrinsic byte length') }
    })
    const info = binding.getBufferInfoOutputs(view)
    assert.strictEqual(info.length, length)
    assert.notStrictEqual(info.data, 0)
  }

  const detachedBuffer = new ArrayBuffer(16)
  const detachedViews = [new Float64Array(detachedBuffer), new DataView(detachedBuffer)]
  new MessageChannel().port1.postMessage(detachedBuffer, [detachedBuffer])
  for (const view of detachedViews) {
    assert.deepStrictEqual(binding.getBufferInfoOutputs(view), { length: 0, data: 0 })
  }

  if (typeof ArrayBuffer.prototype.resize === 'function') {
    const resizable = new ArrayBuffer(16, { maxByteLength: 24 })
    const view = new DataView(resizable, 8, 8)
    resizable.resize(4)
    const out = binding.getBufferInfoOutputs(view)
    assert.strictEqual(out.length, 0)
    assert.notStrictEqual(out.data, 0)
  }

  const wrappedBuffer = binding.newBuffer()
  const subarray = wrappedBuffer.subarray(0, 4)
  const sibling = wrappedBuffer.subarray(0, 4)
  binding.exerciseBufferWrap(wrappedBuffer, view => {
    binding.exerciseBufferWrap(subarray, view => {
      binding.getBufferInfoOutputs(view)
      binding.exerciseBufferWrap(sibling, view => view, true)
      return view
    }, false)
    return view
  }, true)

  arrayBuffer = new ArrayBuffer(6)
  typedArray = new Uint8Array(arrayBuffer)
  dataView = new DataView(arrayBuffer)
  typedArray.fill(66)
  assert.deepStrictEqual(binding.getMemoryDataAsArray(arrayBuffer), Array(6).fill(66))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(typedArray), Array(6).fill(66))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(dataView), Array(6).fill(66))
  typedArray.fill(99)
  assert.deepStrictEqual(binding.getMemoryDataAsArray(arrayBuffer), Array(6).fill(99))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(typedArray), Array(6).fill(99))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(dataView), Array(6).fill(99))

  // A resizable ArrayBuffer or a growable SharedArrayBuffer can get longer
  // after emnapi copied it into wasm memory. A later copy and the reported
  // length must still fit in wasm memory that belongs to the buffer: the
  // Buffers allocated right after the first (small) copy must stay intact.
  const assertIntact = (sentinels, message) => {
    for (const sentinel of sentinels) {
      // napi_get_buffer_info reads the Buffer's own wasm memory, also after
      // the wasm memory grew
      assert.strictEqual(binding.bufferInfo(sentinel), true, message)
    }
  }
  const growables = []
  if (typeof ArrayBuffer.prototype.resize === 'function') {
    growables.push(['ArrayBuffer', () => new ArrayBuffer(4, { maxByteLength: 4096 }), (b, n) => b.resize(n)])
  }
  if (typeof SharedArrayBuffer === 'function' && typeof SharedArrayBuffer.prototype.grow === 'function') {
    growables.push(['SharedArrayBuffer', () => new SharedArrayBuffer(4, { maxByteLength: 4096 }), (b, n) => b.grow(n)])
  }
  const viewsOf = [
    ['the buffer', (b) => b],
    ['Uint8Array', (b) => new Uint8Array(b)],
    ['DataView', (b) => new DataView(b)],
    ['fixed-length Uint8Array', (b) => new Uint8Array(b, 0, 4)]
  ]
  for (const [kind, create, grow] of growables) {
    for (const [name, viewOf] of viewsOf) {
      // getMemoryDataAsArray picks napi_get_arraybuffer_info with napi_is_arraybuffer
      if (kind === 'SharedArrayBuffer' && name === 'the buffer') continue
      const label = `${name} over a growable ${kind}`
      const buf = create()
      const view = viewOf(buf)
      const byteLength = () => ArrayBuffer.isView(view) ? view.byteLength : buf.byteLength
      new Uint8Array(buf).fill(1)
      assert.deepStrictEqual(binding.getMemoryDataAsArray(view), Array(4).fill(1), label)
      const sentinels = Array.from({ length: 8 }, () => binding.newBuffer())
      grow(buf, 4096)
      new Uint8Array(buf).fill(0x77)
      assert.deepStrictEqual(binding.getMemoryDataAsArray(view), Array(byteLength()).fill(0x77), label)
      assertIntact(sentinels, `${label}: wasm memory after the copy was overwritten`)
      if (kind === 'ArrayBuffer' && name !== 'fixed-length Uint8Array') {
        // shrink, then grow back: the copy and the length follow the buffer
        buf.resize(2)
        assert.deepStrictEqual(binding.getMemoryDataAsArray(view), [0x77, 0x77], label)
        buf.resize(4096)
        new Uint8Array(buf).fill(0x78)
        assert.deepStrictEqual(binding.getMemoryDataAsArray(view), Array(4096).fill(0x78), label)
        assertIntact(sentinels, `${label}: wasm memory after the copy was overwritten`)
      }
    }
  }

  // emnapi_sync_memory never copies more than the wasm copy holds: with the
  // default length it stops at the end of the copy, and a longer explicit
  // length is a RangeError
  if (binding.syncMemory && typeof ArrayBuffer.prototype.resize === 'function') {
    for (const viewOf of [(b) => b, (b) => new Uint8Array(b)]) {
      const rab = new ArrayBuffer(4, { maxByteLength: 4096 })
      new Uint8Array(rab).fill(1)
      binding.getMemoryDataAsArray(viewOf(rab))
      const sentinels = Array.from({ length: 8 }, () => binding.newBuffer())
      rab.resize(4096)
      new Uint8Array(rab).fill(0x77)
      binding.syncMemory(false, viewOf(rab), -1)
      assert.deepStrictEqual([...new Uint8Array(rab, 0, 4)], [1, 1, 1, 1])
      assert(new Uint8Array(rab, 4).every((x) => x === 0x77), 'sync copied wasm memory from after the copy')
      binding.syncMemory(true, viewOf(rab), -1)
      assertIntact(sentinels, 'sync wrote past the copy')
      assert.throws(() => binding.syncMemory(false, viewOf(rab), 8), RangeError)
    }
  }

  // a copy that moved to a bigger block fills only the start of it: the rest
  // is room to grow into and holds old heap data. When the buffer grows into
  // that room with no get-info call, emnapi_sync_memory must not copy it to JS
  if (binding.syncMemory && typeof ArrayBuffer.prototype.resize === 'function') {
    for (const viewOf of [(b) => b, (b) => new Uint8Array(b)]) {
      const rab = new ArrayBuffer(16, { maxByteLength: 4096 })
      binding.getMemoryDataAsArray(viewOf(rab))
      rab.resize(17)
      new Uint8Array(rab).fill(2)
      // the copy moves to a block of 32 bytes
      assert.deepStrictEqual(binding.getMemoryDataAsArray(viewOf(rab)), Array(17).fill(2))
      rab.resize(32)
      new Uint8Array(rab, 17).fill(3)
      binding.syncMemory(false, viewOf(rab), -1)
      assert.deepStrictEqual([...new Uint8Array(rab)], [...Array(17).fill(2), ...Array(15).fill(3)],
        'sync copied the rest of the block')
      assert.throws(() => binding.syncMemory(false, viewOf(rab), 32), RangeError)
    }
  }

  // a shrink seen by a get-info call drops the bytes past the new length
  // from the copy. When the buffer grows back with no get-info call, those
  // bytes are zero in JS, and emnapi_sync_memory must not bring the old
  // bytes back from the block (buffer_userland.test.js: the same without a
  // FinalizationRegistry)
  if (binding.syncMemory && typeof ArrayBuffer.prototype.resize === 'function') {
    for (const viewOf of [(b) => b, (b) => new Uint8Array(b)]) {
      const rab = new ArrayBuffer(16, { maxByteLength: 4096 })
      new Uint8Array(rab).fill(0xaa)
      binding.getMemoryDataAsArray(viewOf(rab))
      rab.resize(2)
      assert.deepStrictEqual(binding.getMemoryDataAsArray(viewOf(rab)), [0xaa, 0xaa])
      rab.resize(16)
      binding.syncMemory(false, viewOf(rab), -1)
      assert.deepStrictEqual([...new Uint8Array(rab)], [0xaa, 0xaa, ...Array(14).fill(0)],
        'sync copied bytes the shrink dropped')
      assert.throws(() => binding.syncMemory(false, viewOf(rab), 16), RangeError)
    }
  }

  // a copy that had to move to a bigger block keeps its old block until the
  // ArrayBuffer is collected: native code may still hold the old pointer
  if (loadPromise.Module && typeof ArrayBuffer.prototype.resize === 'function') {
    const rab = new ArrayBuffer(4, { maxByteLength: 4096 })
    const oldData = binding.getInfoOutputs(new Uint8Array(rab)).data
    rab.resize(4096)
    binding.getInfoOutputs(new Uint8Array(rab))
    for (let i = 0; i < 16; ++i) {
      const data = binding.getInfoOutputs(new Uint8Array(new ArrayBuffer(4))).data
      assert.notStrictEqual(data, oldData, 'the old block was freed while the ArrayBuffer is alive')
    }
  }

  const buffer = Buffer.allocUnsafe(6).fill(66)
  arrayBuffer = buffer.buffer
  typedArray = new Uint8Array(arrayBuffer, buffer.byteOffset, buffer.byteLength)
  dataView = new DataView(arrayBuffer, buffer.byteOffset, buffer.byteLength)
  assert.deepStrictEqual(binding.getMemoryDataAsArray(buffer), Array(6).fill(66))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(typedArray), Array(6).fill(66))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(dataView), Array(6).fill(66))
  buffer.fill(99)
  assert.deepStrictEqual(binding.getMemoryDataAsArray(buffer), Array(6).fill(99))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(typedArray), Array(6).fill(99))
  assert.deepStrictEqual(binding.getMemoryDataAsArray(dataView), Array(6).fill(99))

  const wasmMemory = loadPromise.Module && loadPromise.Module.wasmMemory
  const growOnePage = () => {
    // Module.growMemory handles i64-indexed MEMORY64 memories.
    if (loadPromise.Module.growMemory) {
      loadPromise.Module.growMemory(wasmMemory.buffer.byteLength + 65536)
    } else {
      wasmMemory.grow(1)
    }
  }
  if (wasmMemory && !process.env.EMNAPI_TEST_4GB) {
    for (const withReferences of [true, false]) {
      const source = binding.newBuffer()
      const view = withReferences ? source : new Uint16Array(source.buffer, source.byteOffset, 2)
      const offset = view.byteOffset
      const length = view.byteLength
      const oldBuffer = wasmMemory.buffer
      const oldByteLength = oldBuffer.byteLength
      const refreshed = binding.exerciseBufferWrap(view, original => {
        growOnePage()
        assert(wasmMemory.buffer.byteLength > oldByteLength)
        assert.deepStrictEqual(binding.getBufferInfoOutputs(original), { length, data: offset })
        return binding.syncMemory(false, original, -1)
      }, withReferences)
      if (wasmMemory.buffer !== oldBuffer) assert.notStrictEqual(refreshed, view)
      assert.strictEqual(refreshed.buffer, wasmMemory.buffer)
      assert.strictEqual(refreshed.byteOffset, offset)
      assert.strictEqual(refreshed.byteLength, length)
    }
  }
  if (wasmMemory && wasmMemory.buffer instanceof ArrayBuffer && !process.env.EMNAPI_TEST_4GB) {
    // Copying an external source bigger than the whole wasm memory into it must
    // grow (and detach) the non-shared memory inside the get-info call, before
    // the results are written back. The 4GB lane reserves 2GB before each test
    // module is initialized, so a larger-than-memory block cannot fit in wasm32.
    const sources = [
      (size) => Buffer.alloc(size, 44),
      (size) => new Uint8Array(size).fill(45).buffer,
      (size) => new DataView(new Uint8Array(size).fill(46).buffer)
    ]
    for (let i = 0; i < sources.length; ++i) {
      const initialMemoryByteLength = wasmMemory.buffer.byteLength
      assert.strictEqual(binding.getMemoryFirstByte(sources[i](initialMemoryByteLength + 1)), 44 + i)
      assert(wasmMemory.buffer.byteLength > initialMemoryByteLength)
    }

    // Native Node-API reads view metadata from the internal slots and never
    // consults user-installed accessors, so no user JS (which could grow and
    // detach a non-shared memory mid-call) can run inside a get-info call.
    // The blocks below pin that native-parity behavior: accessors are never
    // invoked, the memory does not grow, and the outputs report the true
    // slot values.
    const BYTE_OFFSET = 8
    const LEN = 4

    // own length/byteLength accessor (returning either a number or an
    // object whose valueOf() would grow the memory) must never be consulted
    for (const [Ctor, lengthProp] of [[Uint8Array, 'length'], [DataView, 'byteLength']]) {
      for (const returnValue of [LEN, { valueOf () { growOnePage(); return LEN } }]) {
        const view = new (class extends Ctor {})(wasmMemory.buffer, BYTE_OFFSET, LEN)
        let getterCalls = 0
        Object.defineProperty(view, lengthProp, {
          get () {
            getterCalls++
            growOnePage()
            return returnValue
          }
        })
        const bufferBeforeCall = wasmMemory.buffer
        const r = binding.getInfoOutputs(view)
        assert.strictEqual(getterCalls, 0, `the own ${lengthProp} accessor must not be consulted`)
        assert.strictEqual(wasmMemory.buffer, bufferBeforeCall, 'the memory must not grow during the call')
        assert.strictEqual(r.arraybuffer, wasmMemory.buffer)
        assert.strictEqual(r.byteOffset, BYTE_OFFSET)
        assert.strictEqual(r.length, LEN)
        assert.strictEqual(r.data, BYTE_OFFSET)
      }
    }

    // a lying (non-growing) length accessor is ignored: the outputs report
    // the true slot values, exactly like native Node-API
    {
      const view = new Uint8Array(wasmMemory.buffer, BYTE_OFFSET, LEN)
      let lengthReads = 0
      Object.defineProperty(view, 'length', {
        get () {
          lengthReads++
          return 2 // lie: the true length is 4
        }
      })
      const r = binding.getInfoOutputs(view)
      assert.strictEqual(lengthReads, 0, 'the own length accessor must not be consulted')
      assert.strictEqual(r.length, LEN)
      assert.strictEqual(r.byteOffset, BYTE_OFFSET)
      assert.strictEqual(r.data, BYTE_OFFSET)
    }

    // own byteOffset accessor must never be consulted
    for (const Ctor of [Uint8Array, DataView]) {
      const view = new Ctor(wasmMemory.buffer, BYTE_OFFSET, LEN)
      let byteOffsetReads = 0
      Object.defineProperty(view, 'byteOffset', {
        get () {
          byteOffsetReads++
          growOnePage()
          return BYTE_OFFSET
        }
      })
      const bufferBeforeCall = wasmMemory.buffer
      const r = binding.getInfoOutputs(view)
      assert.strictEqual(byteOffsetReads, 0, 'the own byteOffset accessor must not be consulted')
      assert.strictEqual(wasmMemory.buffer, bufferBeforeCall, 'the memory must not grow during the call')
      assert.strictEqual(r.arraybuffer, wasmMemory.buffer)
      assert.strictEqual(r.byteOffset, BYTE_OFFSET)
      assert.strictEqual(r.length, LEN)
      assert.strictEqual(r.data, BYTE_OFFSET)
    }

    // own buffer accessor (returning a cached buffer it detached by growing)
    // must never be consulted; the arraybuffer output is the real buffer
    for (const Ctor of [Uint8Array, DataView]) {
      const view = new Ctor(wasmMemory.buffer, BYTE_OFFSET, LEN)
      let bufferReads = 0
      let cached = null
      Object.defineProperty(view, 'buffer', {
        get () {
          bufferReads++
          if (cached === null) {
            cached = wasmMemory.buffer
            growOnePage()
          }
          return cached
        }
      })
      const bufferBeforeCall = wasmMemory.buffer
      const r = binding.getInfoOutputs(view)
      assert.strictEqual(bufferReads, 0, 'the own buffer accessor must not be consulted')
      assert.strictEqual(wasmMemory.buffer, bufferBeforeCall, 'the memory must not grow during the call')
      assert.strictEqual(r.arraybuffer, wasmMemory.buffer)
      assert.strictEqual(r.byteOffset, BYTE_OFFSET)
      assert.strictEqual(r.length, LEN)
      assert.strictEqual(r.data, BYTE_OFFSET)
    }

    // own byteLength accessor on an ArrayBuffer must never be consulted by
    // napi_get_arraybuffer_info; the byte_length output is the slot value
    {
      const ab = new ArrayBuffer(8)
      new Uint8Array(ab).fill(66)
      let byteLengthReads = 0
      Object.defineProperty(ab, 'byteLength', {
        get () {
          byteLengthReads++
          return 4 // lie: the true byteLength is 8
        }
      })
      const arr = binding.getMemoryDataAsArray(ab)
      assert.strictEqual(byteLengthReads, 0, 'the own byteLength accessor must not be consulted')
      assert.deepStrictEqual(arr, Array(8).fill(66))
    }

    // cross-realm views over the wasm memory: internal-slot reads and
    // classification are realm-independent (native parity)
    {
      const vm = require('vm')
      const realm = { buffer: wasmMemory.buffer, BYTE_OFFSET, LEN }
      const crossTypedArray = vm.runInNewContext('new Uint16Array(buffer, BYTE_OFFSET, LEN)', realm)
      const rTypedArray = binding.getInfoOutputs(crossTypedArray, true)
      assert.strictEqual(rTypedArray.type, 4 /* napi_uint16_array */)
      assert.strictEqual(rTypedArray.length, LEN)
      assert.strictEqual(rTypedArray.byteOffset, BYTE_OFFSET)
      assert.strictEqual(rTypedArray.data, BYTE_OFFSET)
      assert.strictEqual(rTypedArray.arraybuffer, wasmMemory.buffer)
      assert.deepStrictEqual(binding.getBufferInfoOutputs(crossTypedArray), {
        length: LEN * Uint16Array.BYTES_PER_ELEMENT,
        data: BYTE_OFFSET
      })

      // the routed path (napi_is_dataview is realm-local -> false -> typed
      // array info) covers the tag-rule half
      const crossDataView = vm.runInNewContext('new DataView(buffer, BYTE_OFFSET, LEN)', realm)
      const rDataView = binding.getInfoOutputs(crossDataView)
      assert.strictEqual(rDataView.length, LEN)
      assert.strictEqual(rDataView.byteOffset, BYTE_OFFSET)
      assert.strictEqual(rDataView.data, BYTE_OFFSET)
      assert.strictEqual(rDataView.arraybuffer, wasmMemory.buffer)
      assert.deepStrictEqual(binding.getBufferInfoOutputs(crossDataView), {
        length: LEN,
        data: BYTE_OFFSET
      })

      // and napi_get_dataview_info itself must accept the cross-realm DataView
      // (unconditional entry, no realm-local instanceof guard)
      const rDirect = binding.getDataViewInfoOutputs(crossDataView)
      assert.strictEqual(rDirect.status, 0 /* napi_ok */)
      assert.strictEqual(rDirect.length, LEN)
      assert.strictEqual(rDirect.byteOffset, BYTE_OFFSET)
      assert.strictEqual(rDirect.data, BYTE_OFFSET)
      assert.strictEqual(rDirect.arraybuffer, wasmMemory.buffer)
    }

    // Reconstructing a stale registered view after a growth must not run a
    // user subclass constructor: it would run AFTER the fresh buffer was
    // captured as an argument, so a growth inside it would hand back
    // stale/detached outputs with napi_ok.
    for (const Base of [Uint8Array, DataView]) {
      let armed = false
      let userCtorCalls = 0
      class GrowingView extends Base {
        constructor (...args) {
          super(...args)
          if (armed) {
            userCtorCalls++
            growOnePage()
          }
        }
      }
      const view = new GrowingView(wasmMemory.buffer, BYTE_OFFSET, LEN)
      // register the descriptor while the subclass constructor is inert
      const r1 = binding.getInfoOutputs(view)
      assert.strictEqual(r1.length, LEN)
      // detach the registered view's buffer, then arm the constructor so a
      // (wrong) reconstruction through it would grow and detach again
      growOnePage()
      armed = true
      const bufferBeforeCall = wasmMemory.buffer
      const r = binding.getInfoOutputs(view)
      assert.strictEqual(userCtorCalls, 0, 'emnapi must not invoke the user subclass constructor')
      assert.strictEqual(wasmMemory.buffer, bufferBeforeCall, 'the memory must not grow during the call')
      assert.strictEqual(r.arraybuffer, wasmMemory.buffer)
      assert.strictEqual(r.byteOffset, BYTE_OFFSET)
      assert.strictEqual(r.length, LEN)
      assert.strictEqual(r.data, BYTE_OFFSET)
    }

    // issue #143 / hidden-global realm: a genuine SharedArrayBuffer must be
    // accepted by napi_get_arraybuffer_info even when the SharedArrayBuffer
    // global was deleted before emnapi initialized (the child deletes it
    // before loading the module). Non-shared builds only — on a shared-memory
    // build the threaded worker bootstrap itself needs the global.
    const { spawnSync } = require('child_process')
    const path = require('path')
    const child = spawnSync(process.execPath, [path.join(__dirname, 'hidden-sab-global.js')], {
      env: process.env,
      encoding: 'utf8'
    })
    assert.strictEqual(child.status, 0, `hidden-sab-global child failed\nstdout: ${child.stdout}\nstderr: ${child.stderr}`)
  }

  // sanity pin for the unconditional napi_get_arraybuffer_info helper
  const abInfo = binding.getArrayBufferInfoOutputs(new ArrayBuffer(8))
  assert.strictEqual(abInfo.status, 0 /* napi_ok */)
  assert.strictEqual(abInfo.byteLength, 8)

  // Regression: copy from upper-half (> 2 GiB) wasm32 memory and, where
  // supported (without Emscripten SAFE_HEAP's 32-bit sbrk overflow at 4 GiB),
  // from a range ending exactly at byte 4294967296 (0x100000000).
  if (process.env.EMNAPI_TEST_4GB && !process.env.MEMORY64 && wasmMemory && binding.copyBufferAt) {
    const FOUR_GIB = 4294967296
    const canTestExact4GiB = Boolean(process.env.EMNAPI_TEST_WASI || process.env.NODE_ENV === 'production')
    if (canTestExact4GiB && wasmMemory.buffer.byteLength < FOUR_GIB) {
      try {
        if (loadPromise.Module.growMemory) {
          loadPromise.Module.growMemory(FOUR_GIB)
        } else {
          wasmMemory.grow((FOUR_GIB - wasmMemory.buffer.byteLength) / 65536)
        }
      } catch (_) {}
    }
    const start = wasmMemory.buffer.byteLength - 4
    new Uint8Array(wasmMemory.buffer, start, 4).set([0x55, 0x66, 0x77, 0x88])
    const copied = binding.copyBufferAt(start, 4)
    assert.strictEqual(copied.length, 4)
    assert.deepStrictEqual([...copied], [0x55, 0x66, 0x77, 0x88])
  }
})
