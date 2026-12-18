'use strict'
const { load } = require('../util.mjs')
const tmpdir = require('../tmpdir')
const tmp = require('path').dirname(tmpdir.path)
tmpdir.refresh()
module.exports = load('sqlite', { nodeFSRoot: tmp, wasiPreopens: { [tmp]: tmp } }).then(async binding => {
  globalThis[Symbol.for('emnapi.test.sqlite')] = binding
  const files = [
    'data-types', 'named-parameters', 'transactions', 'typed-array-and-data-view',
    'statement-sync', 'statement-sync-columns', 'database-sync', 'config', 'limits',
    'custom-functions', 'aggregate-function', 'authz', 'session', 'serialize',
    'template-tag', 'timeout', 'backup'
  ]
  await import('./test-sqlite.js')
  for (const file of files) {
    const ext = ['aggregate-function', 'backup'].includes(file) ? 'mjs' : 'js'
    await import('./test-sqlite-' + file + '.' + ext)
  }
})
