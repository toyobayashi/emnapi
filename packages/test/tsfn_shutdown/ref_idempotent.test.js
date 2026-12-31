'use strict'

const assert = require('assert')
const { fork } = require('child_process')
const common = require('../common')
const { load } = require('../util.mjs')

if (process.argv[2] === 'child') {
  module.exports = load('tsfn_shutdown_ref_idempotent', {
    nodeBinding: require('@emnapi/node-binding')
  }).then((run) => {
    run()
    setTimeout(common.mustNotCall('One unref should allow the process to exit'), 1000).unref()
  })
} else {
  module.exports = new Promise((resolve, reject) => {
    const child = fork(__filename, ['child'])
    child.once('error', reject)
    child.once('close', resolve)
  }).then((code) => {
    assert.strictEqual(code, 0)
  })
}
