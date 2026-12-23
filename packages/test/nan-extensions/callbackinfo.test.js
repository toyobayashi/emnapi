'use strict'
const assert = require('assert')

module.exports = {
  target: 'nan_ext_callbackinfo',
  test: function (binding) {
    const receiver = { marker: 'ordinary' }
    const ordinary = binding.inspect.call(receiver)
    assert.strictEqual(ordinary.this, receiver)
    assert.strictEqual(ordinary.data, 'direct-data')
    assert.strictEqual(ordinary.construct, false)
    assert.strictEqual(ordinary.newTarget, undefined)

    const constructed = new binding.inspect()
    assert.strictEqual(constructed.construct, true)
    assert.strictEqual(constructed.newTarget, binding.inspect)

    const alternate = function Alternate () {}
    const reflected = Reflect.construct(binding.inspect, [], alternate)
    assert.strictEqual(reflected.construct, true)
    assert.strictEqual(reflected.newTarget, alternate)

    // the instance template also applies to an instance of another new.target
    assert.strictEqual(new binding.Fields().fields, 1)
    const fields = Reflect.construct(binding.Fields, [], alternate)
    assert.strictEqual(fields.fields, 1)
    assert.strictEqual(Object.getPrototypeOf(fields), alternate.prototype)

    assert.strictEqual(binding.callable().construct, false)
    assert.strictEqual(new binding.callable().construct, true)

    const thing = new binding.Thing()
    const child = Object.create(thing)
    const inherited = child.inspect()
    assert.strictEqual(inherited.this, child)
    assert.strictEqual(inherited.data, 'prototype-data')
    assert.strictEqual(inherited.construct, false)
    assert.strictEqual(inherited.newTarget, undefined)
  }
}
