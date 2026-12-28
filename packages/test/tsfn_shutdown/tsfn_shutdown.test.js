'use strict'
const common = require('../common')
const { load } = require('../util.mjs')
const assert = require('assert')
const { fork } = require('child_process')

module.exports = new Promise((resolve, reject) => {
  load('tsfn_shutdown', { nodeBinding: require('@emnapi/node-binding') }).then((binding) => {
    if (process.argv[2] === 'child') {
      binding();
      setTimeout(() => {}, 100);
    } else if (process.argv[2] === 'ref-twice') {
      binding.refTwiceAndUnref();
      setTimeout(common.mustNotCall('one unref should allow the process to exit'), 1000).unref();
    } else {
      for (const scenario of ['child', 'ref-twice']) {
        const child = fork(__filename, [scenario]);
        child.on('close', common.mustCall((code) => {
          assert.strictEqual(code, 0, scenario);
        }));
      }
    }
  }).catch(reject)
})
