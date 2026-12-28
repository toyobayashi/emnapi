/* eslint-disable symbol-description */
/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

module.exports = load('object').then(test_object => {
// Test passing NULL to object-related Node-APIs.
  const { testNull } = test_object

  const expectedForProperty = {
    envIsNull: 'Invalid argument',
    objectIsNull: 'Invalid argument',
    keyIsNull: 'Invalid argument',
    valueIsNull: 'Invalid argument'
  }
  assert.deepStrictEqual(testNull.setProperty(), expectedForProperty)
  assert.deepStrictEqual(testNull.getProperty(), expectedForProperty)
  assert.deepStrictEqual(testNull.hasProperty(), expectedForProperty)
  // eslint-disable-next-line no-prototype-builtins
  assert.deepStrictEqual(testNull.hasOwnProperty(), expectedForProperty)
  // It's OK not to want the result of a deletion.
  assert.deepStrictEqual(testNull.deleteProperty(),
    Object.assign({},
      expectedForProperty,
      { valueIsNull: 'napi_ok' }))
  assert.deepStrictEqual(testNull.setNamedProperty(), expectedForProperty)
  assert.deepStrictEqual(testNull.getNamedProperty(), expectedForProperty)
  assert.deepStrictEqual(testNull.hasNamedProperty(), expectedForProperty)

  const expectedForElement = {
    envIsNull: 'Invalid argument',
    objectIsNull: 'Invalid argument',
    valueIsNull: 'Invalid argument'
  }
  assert.deepStrictEqual(testNull.setElement(), expectedForElement)
  assert.deepStrictEqual(testNull.getElement(), expectedForElement)
  assert.deepStrictEqual(testNull.hasElement(), expectedForElement)
  // It's OK not to want the result of a deletion.
  assert.deepStrictEqual(testNull.deleteElement(),
    Object.assign({},
      expectedForElement,
      { valueIsNull: 'napi_ok' }))

  assert.deepStrictEqual(testNull.defineProperties(), {
    envIsNull: 'Invalid argument',
    objectIsNull: 'Invalid argument',
    descriptorListIsNull: 'Invalid argument',
    utf8nameIsNull: 'Invalid argument',
    methodIsNull: 'Invalid argument'
  })

  // `expectedForElement` also works for the APIs below.
  assert.deepStrictEqual(testNull.getPropertyNames(), expectedForElement)
  assert.deepStrictEqual(testNull.getAllPropertyNames(), expectedForElement)
  assert.deepStrictEqual(testNull.getPrototype(), expectedForElement)

  for (const value of [null, undefined]) {
    assert.strictEqual(testNull.getPrototypeCoercionStatus(value), 2)
    const error = testNull.getPropertyNamesCoercionError(value)
    assert.ok(error instanceof TypeError)
    assert.strictEqual(error.message, 'Cannot convert undefined or null to object')
  }
})
