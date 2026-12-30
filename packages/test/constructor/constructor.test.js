/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')
const getterOnlyErrorRE =
  /^TypeError: Cannot set property .* of #<.*> which has only a getter$/

module.exports = load('constructor').then(TestConstructor => {
  assert.strictEqual(TestConstructor.name, 'MyObject')
  // Testing api calls for a constructor that defines properties
  const test_object = new TestConstructor()

  assert.strictEqual(test_object.echo('hello'), 'hello')
  const echo = TestConstructor.prototype.echo
  assert.strictEqual(echo.name, 'echo')
  assert.throws(() => echo.call({}, 'hello'), /Illegal invocation/)
  assert.throws(() => Object.create(TestConstructor.prototype).echo('hello'), /Illegal invocation/)
  assert.throws(() => echo.call(new Proxy(test_object, {}), 'hello'), /Illegal invocation/)
  class Subclass extends TestConstructor {}
  assert.strictEqual(new Subclass().echo('hello'), 'hello')
  const detached = Object.setPrototypeOf(new TestConstructor(), null)
  assert.strictEqual(echo.call(detached, 'hello'), 'hello')
  const alternate = function Alternate () {}
  assert.strictEqual(echo.call(Reflect.construct(TestConstructor, [], alternate), 'hello'), 'hello')
  assert.throws(() => echo.call(Reflect.construct(alternate, [], TestConstructor), 'hello'), /Illegal invocation/)

  test_object.readwriteValue = 1
  assert.strictEqual(test_object.readwriteValue, 1)
  test_object.readwriteValue = 2
  assert.strictEqual(test_object.readwriteValue, 2)

  assert.throws(() => { test_object.readonlyValue = 3 },
    /^TypeError: Cannot assign to read only property 'readonlyValue' of object '#<\S+>'$/)

  assert.ok(test_object.hiddenValue)

  // Properties with napi_enumerable attribute should be enumerable.
  const propertyNames = []
  for (const name in test_object) {
    propertyNames.push(name)
  }
  assert.ok(propertyNames.includes('echo'))
  assert.ok(propertyNames.includes('readwriteValue'))
  assert.ok(propertyNames.includes('readonlyValue'))
  assert.ok(!propertyNames.includes('hiddenValue'))
  assert.ok(!propertyNames.includes('readwriteAccessor1'))
  assert.ok(!propertyNames.includes('readwriteAccessor2'))
  assert.ok(!propertyNames.includes('readonlyAccessor1'))
  assert.ok(!propertyNames.includes('readonlyAccessor2'))

  // The napi_writable attribute should be ignored for accessors.
  test_object.readwriteAccessor1 = 1
  assert.strictEqual(test_object.readwriteAccessor1, 1)
  assert.strictEqual(test_object.readonlyAccessor1, 1)
  assert.throws(() => { test_object.readonlyAccessor1 = 3 }, getterOnlyErrorRE)
  test_object.readwriteAccessor2 = 2
  assert.strictEqual(test_object.readwriteAccessor2, 2)
  assert.strictEqual(test_object.readonlyAccessor2, 2)
  assert.throws(() => { test_object.readonlyAccessor2 = 3 }, getterOnlyErrorRE)

  // Validate that static properties are on the class as opposed
  // to the instance
  assert.strictEqual(TestConstructor.staticReadonlyAccessor1, 10)
  assert.strictEqual(test_object.staticReadonlyAccessor1, undefined)

  // Verify that passing NULL to napi_define_class() results in the correct
  // error.
  assert.deepStrictEqual(TestConstructor.TestDefineClass(), {
    envIsNull: 'Invalid argument',
    nameIsNull: 'Invalid argument',
    cbIsNull: 'Invalid argument',
    cbDataIsNull: 'napi_ok',
    propertiesIsNull: 'Invalid argument',
    resultIsNull: 'Invalid argument'
  })
})
