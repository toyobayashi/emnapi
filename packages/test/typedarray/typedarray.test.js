/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

// eslint-disable-next-line camelcase
module.exports = load('typedarray').then(test_typedarray => {
  const byteArray = new Uint8Array(3)
  byteArray[0] = 0
  byteArray[1] = 1
  byteArray[2] = 2
  assert.strictEqual(byteArray.length, 3)

  const doubleArray = new Float64Array(3)
  doubleArray[0] = 0.0
  doubleArray[1] = 1.1
  doubleArray[2] = 2.2
  assert.strictEqual(doubleArray.length, 3)

  const byteResult = test_typedarray.Multiply(byteArray, 3)
  assert.ok(byteResult instanceof Uint8Array)
  assert.strictEqual(byteResult.length, 3)
  assert.strictEqual(byteResult[0], 0)
  assert.strictEqual(byteResult[1], 3)
  assert.strictEqual(byteResult[2], 6)

  const doubleResult = test_typedarray.Multiply(doubleArray, -3)
  assert.ok(doubleResult instanceof Float64Array)
  assert.strictEqual(doubleResult.length, 3)
  assert.strictEqual(doubleResult[0], -0)
  assert.strictEqual(Math.round(10 * doubleResult[1]) / 10, -3.3)
  assert.strictEqual(Math.round(10 * doubleResult[2]) / 10, -6.6)

  const externalResult = test_typedarray.External()
  assert.ok(externalResult instanceof Int8Array)
  assert.strictEqual(externalResult.length, 3)
  assert.strictEqual(externalResult[0], 0)
  assert.strictEqual(externalResult[1], 1)
  assert.strictEqual(externalResult[2], 2)

  // Validate creation of all kinds of TypedArrays
  const buffer = new ArrayBuffer(128)
  const arrayTypes = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array,
    Uint16Array, Int32Array, Uint32Array, Float16Array,
    Float32Array, Float64Array, BigInt64Array, BigUint64Array]

  arrayTypes.forEach((currentType) => {
    const template = Reflect.construct(currentType, [buffer])
    const theArray = test_typedarray.CreateTypedArray(template, buffer)

    assert.ok(theArray instanceof currentType,
      'Type of new array should match that of the template. ' +
            `Expected type: ${currentType.name}, ` +
            `actual type: ${template.constructor.name}`)
    assert.notStrictEqual(theArray, template)
    assert.strictEqual(theArray.buffer, buffer)
  })

  arrayTypes.forEach((currentType) => {
    const template = Reflect.construct(currentType, [buffer])
    assert.throws(() => {
      test_typedarray.CreateTypedArray(template, buffer, 0, 136)
    }, RangeError)
  })

  const nonByteArrayTypes = [Int16Array, Uint16Array, Int32Array, Uint32Array,
    Float16Array, Float32Array, Float64Array,
    BigInt64Array, BigUint64Array]
  nonByteArrayTypes.forEach((currentType) => {
    const template = Reflect.construct(currentType, [buffer])
    assert.throws(() => {
      test_typedarray.CreateTypedArray(template, buffer,
        currentType.BYTES_PER_ELEMENT + 1, 1)
      console.log(`start of offset ${currentType}`)
    }, RangeError)
  })

  // Test detaching
  arrayTypes.forEach((currentType) => {
    const buffer = Reflect.construct(currentType, [8])
    assert.strictEqual(buffer.length, 8)
    assert.ok(!test_typedarray.IsDetached(buffer.buffer))
    test_typedarray.Detach(buffer)
    assert.ok(test_typedarray.IsDetached(buffer.buffer))
    assert.strictEqual(buffer.length, 0)
  })
  assert.strictEqual(test_typedarray.GetTypedArrayLength(new Uint16Array(4)), 4)
  assert.throws(() => test_typedarray.GetTypedArrayLength(new DataView(new ArrayBuffer(8))),
    /Invalid argument/)

  {
    const view = new DataView(new ArrayBuffer(8))
    Object.setPrototypeOf(view, null)
    assert.throws(() => test_typedarray.CreateTypedArray(view, 4), /typedarray/)
  }

  {
    const buffer = test_typedarray.External()
    assert.ok(externalResult instanceof Int8Array)
    assert.strictEqual(externalResult.length, 3)
    assert.strictEqual(externalResult.byteLength, 3)
    assert.ok(!test_typedarray.IsDetached(buffer.buffer))
    test_typedarray.Detach(buffer)
    assert.ok(test_typedarray.IsDetached(buffer.buffer))
    assert.ok(externalResult instanceof Int8Array)
    assert.strictEqual(buffer.length, 0)
    assert.strictEqual(buffer.byteLength, 0)
  }

  {
    const buffer = new ArrayBuffer(128)
    assert.ok(!test_typedarray.IsDetached(buffer))
    assert.strictEqual(test_typedarray.IsDetachedWithPendingException(buffer), false)
  }

  {
    const buffer = test_typedarray.EmptyExternalArrayBuffer()
    assert.strictEqual(test_typedarray.IsDetached(buffer), false)
    assert.strictEqual(new Uint8Array(buffer).length, 0)
  }

  {
    const isNode = typeof process === 'object' && process !== null && typeof process.versions?.node === 'string' && typeof globalThis.__EMNAPI_BROWSER_ENV__ === 'undefined'
    let messagePortsCreated = 0
    let hook
    if (isNode && typeof ArrayBuffer.prototype.transfer === 'function') {
      const asyncHooks = require('async_hooks')
      hook = asyncHooks.createHook({
        init (_asyncId, type) {
          if (type === 'MESSAGEPORT') messagePortsCreated++
        }
      }).enable()
    }
    try {
      const buffer = test_typedarray.NullArrayBuffer()
      assert.ok(buffer instanceof ArrayBuffer)
      assert.strictEqual(buffer.byteLength, 0)
      assert.ok(test_typedarray.IsDetached(buffer))
      if (hook) {
        assert.strictEqual(messagePortsCreated, 0, 'napi_create_external_arraybuffer(0) must not create MessageChannel handles')
      }
    } finally {
      hook?.disable()
    }
  }
})
