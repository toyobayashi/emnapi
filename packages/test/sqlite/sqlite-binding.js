'use strict'
// The test runner installs the native SQLite binding before loading upstream tests.
module.exports = globalThis[Symbol.for('emnapi.test.sqlite')]
