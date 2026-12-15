'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

// wasi-libc ETIMEDOUT (share/wasi-sysroot/include/__errno_values.h:76).
// __wasilibc_futex_wait returns 0 or a negated errno; a wait that times out
// must report -ETIMEDOUT. The buggy emnapi hook returned +ETIMEDOUT, so this
// asserts the sign. Against an unfixed build the log shows 73 and the assert
// fails; against the fixed build it shows -73 and passes.
const ETIMEDOUT = 73

module.exports = new Promise((resolve, reject) => {
  load('futex_timeout').then((binding) => {
    const r = binding.futex_timeout()
    console.log('binding.futex_timeout() =', r)
    assert.strictEqual(r, -ETIMEDOUT)
    resolve()
  }).catch(reject)
})