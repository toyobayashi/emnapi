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

  for (const readTarget of [binding.readTargetFunction, binding.readTargetClass]) {
    class Derived extends readTarget {}
    function Alternate () {}

    assert.strictEqual(new readTarget().target, readTarget)
    assert.strictEqual(new Derived().target, Derived)
    assert.strictEqual(Reflect.construct(readTarget, [], Alternate).target, Alternate)
    assert.strictEqual(readTarget().target, null)
    assert.strictEqual(readTarget.call(Object.create(readTarget.prototype)).target, null)
  }
})
