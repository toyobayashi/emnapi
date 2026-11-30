/* eslint-disable no-loss-of-precision */
/* eslint-disable symbol-description */
/* eslint-disable camelcase */
'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')
const common = require('../common')

module.exports = load('init_exception').then(common.mustNotCall(), common.mustCall((err) => {
  assert.strictEqual(err.message, 'Error during Init')
}))
