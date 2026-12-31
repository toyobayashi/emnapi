/* eslint-disable no-new-object */
/* eslint-disable no-new-wrappers */
/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

const loadPromise = load('dataview')

module.exports = loadPromise.then(test_dataview => {
  // Test for creating dataview with ArrayBuffer
  {
    const buffer = new ArrayBuffer(128)
    const template = Reflect.construct(DataView, [buffer])

    const theDataview = test_dataview.CreateDataViewFromJSDataView(template)
    assert.ok(theDataview instanceof DataView,
            `Expect ${theDataview} to be a DataView`)
  }

  {
    const view = new DataView(new ArrayBuffer(8))
    Object.setPrototypeOf(view, null)
    const cloned = test_dataview.CreateDataViewFromJSDataView(view)
    assert.strictEqual(cloned.byteLength, 8)
  }

  // Test for creating dataview with SharedArrayBuffer
  {
    const buffer = new SharedArrayBuffer(128)
    const template = new DataView(buffer)

    const theDataview = test_dataview.CreateDataViewFromJSDataView(template)
    assert.ok(theDataview instanceof DataView,
              `Expect ${theDataview} to be a DataView`)

    assert.strictEqual(template.buffer, theDataview.buffer)
  }

  // Test for creating dataview with invalid range
  {
    const buffer = new ArrayBuffer(128)
    assert.throws(() => {
      test_dataview.CreateDataView(buffer, 10, 200)
    }, RangeError)
  }

  // Test for creating dataview with SharedArrayBuffer and invalid range
  {
    const buffer = new SharedArrayBuffer(128)
    assert.throws(() => {
      test_dataview.CreateDataView(buffer, 10, 200)
    }, RangeError)
  }

  if (typeof ArrayBuffer.prototype.transfer === 'function') {
    const buffer = new ArrayBuffer(8)
    const view = new DataView(buffer, 2, 4)
    assert.deepStrictEqual(test_dataview.GetInfo(view), [4, 2, true, buffer])
    buffer.transfer()
    assert.deepStrictEqual(test_dataview.GetInfo(view), [0, 0, false, buffer])
  }

  if (typeof ArrayBuffer.prototype.resize === 'function') {
    const buffer = new ArrayBuffer(8, { maxByteLength: 16 })
    const view = new DataView(buffer, 4, 4)
    buffer.resize(2)
    const [length, , hasData, backing] = test_dataview.GetInfo(view)
    assert.strictEqual(length, 0)
    assert.strictEqual(hasData, true)
    assert.strictEqual(backing, buffer)
  }

  if (loadPromise.Module && loadPromise.Module.wasmMemory) {
    const binding = test_dataview
    const wasmMemory = loadPromise.Module.wasmMemory
    const before = wasmMemory.buffer
    const view = binding.CreateDataView(before, 0, 4)
    if (loadPromise.Module.growMemory) {
      loadPromise.Module.growMemory(before.byteLength + 65536)
    } else {
      wasmMemory.grow(1)
    }

    const after = wasmMemory.buffer
    const cloned = binding.CreateDataViewFromJSDataView(view)

    const result = {
      trackedViewUsesCurrentBuffer: view.buffer === before,
      bufferIdentityChangedAfterGrow: before !== after,
      oldBufferLength: before.byteLength,
      newBufferLength: after.byteLength,
      returnedViewUsesOldBuffer: cloned.buffer === before,
      returnedViewUsesNewBuffer: cloned.buffer === after
    }
    console.log(result)
    assert.strictEqual(result.returnedViewUsesOldBuffer, false)
    assert.strictEqual(result.returnedViewUsesNewBuffer, true)
  }
})
