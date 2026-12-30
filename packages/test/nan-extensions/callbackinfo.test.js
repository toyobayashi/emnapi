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
    assert.strictEqual(constructed.fields, 1)

    const alternate = function Alternate () {}
    const reflected = Reflect.construct(binding.inspect, [], alternate)
    assert.strictEqual(reflected.construct, true)
    assert.strictEqual(reflected.newTarget, alternate)
    assert.strictEqual(reflected.fields, 1)
    assert.strictEqual(Object.getPrototypeOf(reflected.this), alternate.prototype)

    const matchingReceiver = Object.create(binding.inspect.prototype)
    const called = binding.inspect.call(matchingReceiver)
    assert.strictEqual(called.this, matchingReceiver)
    assert.strictEqual(called.construct, false)
    assert.strictEqual(called.newTarget, undefined)
    assert.strictEqual(called.fields, 0)

    const { callable } = binding
    const callableResult = Reflect.apply(callable, receiver, [])
    assert.strictEqual(callableResult.this, callable)
    assert.strictEqual(callableResult.construct, false)
    assert.strictEqual(callableResult.newTarget, undefined)
    assert.strictEqual(callableResult.data, 'callable-data')

    for (const result of [new callable(), Reflect.construct(callable, [], alternate)]) {
      assert.strictEqual(result.this, callable)
      assert.strictEqual(result.construct, true)
      assert.strictEqual(result.newTarget, callable)
    }

    const thing = new binding.Thing()
    const child = Object.create(thing)
    const inherited = child.inspect()
    assert.strictEqual(inherited.this, child)
    assert.strictEqual(inherited.data, 'prototype-data')
    assert.strictEqual(inherited.construct, false)
    assert.strictEqual(inherited.newTarget, undefined)

    const { Thing, earlyThing, signedInspect, templatedThing } = binding
    class Subclass extends Thing {}
    const detached = Object.setPrototypeOf(new Thing(), null)
    for (const instance of [thing, earlyThing, templatedThing, new Subclass(), detached]) {
      const result = signedInspect.call(instance)
      assert.strictEqual(result.this, instance)
      assert.strictEqual(result.data, 'signed-data')
    }
    assert.throws(() => signedInspect.call(Object.create(Thing.prototype)), /Illegal invocation/)
    assert.throws(() => signedInspect.call(new Proxy(thing, {})), /Illegal invocation/)
    assert.strictEqual(new signedInspect().construct, true)

    assert.strictEqual(binding.templateOnlyCall.length, 2)
    assert.strictEqual(binding.functionOnlyCall.length, 3)
    for (const fn of [binding.templateOnlyCall, binding.functionOnlyCall]) {
      const result = fn.call(receiver)
      assert.strictEqual(result.this, receiver)
      assert.strictEqual(result.data, 'non-constructor-data')
      assert.strictEqual(Object.hasOwn(fn, 'prototype'), false)
      assert.throws(() => new fn(), TypeError)
    }
    assert.strictEqual(binding.noCallback.length, 1)
    assert.strictEqual(binding.noCallback.call(receiver), receiver)
    assert.strictEqual(Object.getPrototypeOf(new binding.noCallback()), binding.noCallback.prototype)
  }
}
