import { load } from '../util.mjs'
import tmpdir from './sqlite-tmpdir.mjs'
import { resetHooks, runCases } from './sqlite-node-test.mjs'
import { setSQLiteFS } from './sqlite-fs.mjs'

export async function loadSQLiteSuite () {
  const wasi = Boolean(globalThis.__EMNAPI_BROWSER_ENV__?.EMNAPI_TEST_WASI)
  const loading = load('sqlite', {
    ...(wasi ? { wasiPreopens: { '/': '/' } } : {})
  })
  const binding = await loading
  if (!wasi) setSQLiteFS(loading.Module.FS)
  tmpdir.refresh()
  globalThis[Symbol.for('emnapi.test.sqlite')] = binding
  const modules = import.meta.glob('../sqlite/test-sqlite*.{js,mjs}')
  const files = [
    'sqlite.js', 'sqlite-data-types.js', 'sqlite-named-parameters.js',
    'sqlite-transactions.js', 'sqlite-typed-array-and-data-view.js',
    'sqlite-statement-sync.js', 'sqlite-statement-sync-columns.js',
    'sqlite-database-sync.js', 'sqlite-config.js', 'sqlite-limits.js',
    'sqlite-custom-functions.js', 'sqlite-aggregate-function.mjs',
    'sqlite-authz.js', 'sqlite-session.js', 'sqlite-serialize.js',
    'sqlite-timeout.js', 'sqlite-backup.mjs', 'sqlite-template-tag.js'
  ]
  for (const file of files) {
    resetHooks()
    await modules['../sqlite/test-' + file]()
  }
  return runCases()
}
