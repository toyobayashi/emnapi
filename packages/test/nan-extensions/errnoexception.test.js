'use strict'
const assert = require('assert')

module.exports = {
  target: 'nan_ext_errnoexception',
  test: function (binding) {
    const error = binding.create()
    assert.strictEqual(error.name, 'Error')
    if (process.env.EMNAPI_TEST_NATIVE) {
      assert.match(error.message, /ENOENT.*\/tmp\/missing/)
    } else {
      assert.match(error.message, /ENOENT: .*open .*\/tmp\/missing/)
    }
    assert.strictEqual(error.errno, process.env.EMNAPI_TEST_NATIVE ? 2 : -2)
    assert.strictEqual(error.code, 'ENOENT')
    assert.strictEqual(error.syscall, 'open')
    assert.strictEqual(error.path, '/tmp/missing')
  }
}
