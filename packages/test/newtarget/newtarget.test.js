/* eslint-disable no-new-object */
/* eslint-disable symbol-description */
/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

const p = load('newtarget')
module.exports = p.then(binding => {
  class Class extends binding.BaseClass {
    constructor () {
      super()
      this.method()
    }

    method () {
      this.ok = true
    }
  }

  assert.ok(new Class() instanceof binding.BaseClass)
  assert.ok(new Class().ok)
  assert.ok(binding.OrdinaryFunction())
  assert.ok(
    new binding.Constructor(binding.Constructor) instanceof binding.Constructor)

  const { GetNewTarget } = binding
  class Derived extends GetNewTarget {}
  const newTarget = (fn) => {
    const out = []
    fn(out)
    return out[0]
  }
  assert.strictEqual(newTarget(out => new GetNewTarget(out)), GetNewTarget)
  assert.strictEqual(newTarget(out => new Derived(out)), Derived)
  assert.strictEqual(newTarget(out => Reflect.construct(GetNewTarget, [out], Object)), Object)
  assert.strictEqual(newTarget(out => GetNewTarget(out)), null)
  // an ordinary call, even though `this` is an instance
  assert.strictEqual(newTarget(out => GetNewTarget.call(Object.create(GetNewTarget.prototype), out)), null)
})
