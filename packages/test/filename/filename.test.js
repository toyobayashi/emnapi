'use strict'
const assert = require('assert')
const { pathToFileURL } = require('url')
const { getEntry, load } = require('../util.mjs')

module.exports = load('filename', { filename: __filename }).then(binding => {
  const expected = process.env.EMNAPI_TEST_NATIVE
    ? pathToFileURL(getEntry('filename')).href
    : __filename
  assert.strictEqual(binding.filename(), expected)
})
