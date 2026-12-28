'use strict'
const assert = require('assert')

module.exports = {
  target: 'nan_ext_handlescope',
  test: function (binding) {
    const escaped = binding.escapeTwice()
    if (process.env.EMNAPI_TEST_NATIVE) {
      assert.deepStrictEqual(escaped, { firstEmpty: false })
    } else {
      assert.deepStrictEqual(escaped, { firstEmpty: false, secondEmpty: true })
    }
    assert.deepStrictEqual(binding.escapeKeepsHandles(), [1, 2, 2])
    assert.deepStrictEqual(binding.escapeThroughCaughtException(), { answer: 42 })
  }
}
