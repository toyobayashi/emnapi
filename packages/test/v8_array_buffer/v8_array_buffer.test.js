'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

module.exports = load('v8_array_buffer').then(async binding => {
  assert.deepStrictEqual([...new Uint8Array(binding.makeBackingStore())], [1, 2, 3, 4])
  const source = new Uint8Array([9, 8]).buffer
  const reused = binding.reuseBackingStore(source)
  assert.notStrictEqual(reused, source)
  assert.deepStrictEqual([...new Uint8Array(source)], [42, 8])
  assert.deepStrictEqual([...new Uint8Array(reused)], [42, 8])
  let external = binding.makeExternalBackingStore()
  assert.deepStrictEqual([...new Uint8Array(external)], [5, 6, 7, 8])
  new Uint8Array(external)[1] = 99
  assert.deepStrictEqual([...new Uint8Array(binding.reuseBackingStore(external))], [42, 99, 7, 8])
  const released = binding.releasedStores()
  assert.strictEqual(released, 0)
  external = null
  for (let i = 0; i < 100 && binding.releasedStores() === released; i++) {
    global.gc()
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.strictEqual(binding.releasedStores(), released + 1)

  if (!process.env.EMNAPI_TEST_NATIVE) {
    const { getDefaultContext } = await import('@emnapi/runtime')
    const handles = getDefaultContext().isolate.globalHandleStore
    const handleCount = () => handles._values.filter(Boolean).length
    const before = handleCount()
    const releasedBefore = binding.releasedStores()
    for (let i = 0; i < 20; i++) binding.makeExternalBackingStore()
    for (let i = 0; i < 100 && binding.releasedStores() < releasedBefore + 20; i++) {
      global.gc()
      await new Promise(resolve => setImmediate(resolve))
    }
    assert.strictEqual(binding.releasedStores(), releasedBefore + 20)
    assert.ok(handleCount() <= before, 'finalized backing stores must release their persistent handles')

    const ArrayBufferConstructor = globalThis.ArrayBuffer
    const failure = new Error('ArrayBuffer allocation failed')
    const releasedOnFailure = binding.releasedStores()
    try {
      globalThis.ArrayBuffer = new Proxy(ArrayBufferConstructor, {
        construct () { throw failure }
      })
      assert.throws(() => binding.makeExternalBackingStore(), err => err === failure)
    } finally {
      globalThis.ArrayBuffer = ArrayBufferConstructor
    }
    assert.strictEqual(binding.releasedStores(), releasedOnFailure + 1)
  }

  const data = Uint8Array.from({ length: 8 }, (_, i) => i + 1)
  assert.deepStrictEqual([...binding.copyContents(data, 3)], [1, 2, 3])
  assert.deepStrictEqual([...binding.copyContents(new Uint8Array(data.buffer, 2, 4), 16)], [3, 4, 5, 6])

  // CopyContents reads the copy of the buffer that GetBackingStore made in
  // wasm memory. A growable SharedArrayBuffer can grow after that copy was
  // made (another thread can grow it at any time; here an own byteLength
  // accessor grows it when the view's length is read), and CopyContents must
  // not read past the copy
  // The remaining checks exercise emnapi backing-store copies.
  if (process.env.EMNAPI_TEST_NATIVE) return

  const typedArrayByteLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteLength').get
  const growables = []
  if (typeof SharedArrayBuffer === 'function' && typeof SharedArrayBuffer.prototype.grow === 'function') {
    growables.push(['SharedArrayBuffer', new SharedArrayBuffer(4, { maxByteLength: 64 }), (b) => b.grow(64)])
  }
  if (typeof ArrayBuffer.prototype.resize === 'function') {
    growables.push(['ArrayBuffer', new ArrayBuffer(4, { maxByteLength: 64 }), (b) => b.resize(64)])
  }
  for (const [kind, buf, grow] of growables) {
    new Uint8Array(buf).fill(1)
    const view = new Uint8Array(buf, 1)
    Object.defineProperty(view, 'byteLength', {
      get () {
        grow(buf)
        return typedArrayByteLength.call(this)
      }
    })
    assert.deepStrictEqual([...binding.copyContents(view, 64)], [1, 1, 1], kind)
  }
})
