import assert from 'assert'

const cases = []
const groups = []
let hooks = []
const unsupported = new Map([
  ['concurrent applyChangeset with workers', 'requires a database shared across workers'],
  ['waits to acquire lock', 'requires shared file locking across workers']
])

export function describe (name, fn) {
  groups.push(name)
  try { fn() } finally { groups.pop() }
}

export const suite = describe

export function beforeEach (fn) { hooks.push(fn) }
export function resetHooks () { hooks = [] }

function mockFunction (fn = () => {}) {
  const calls = []
  function mock (...args) {
    const call = { arguments: args, this: this }
    calls.push(call)
    try {
      call.result = Reflect.apply(fn, this, args)
      return call.result
    } catch (error) {
      call.error = error
      throw error
    }
  }
  Object.defineProperty(mock, 'length', { value: fn.length })
  mock.mock = { calls, callCount: () => calls.length }
  return mock
}

export function test (name, options, fn) {
  if (typeof options === 'function') {
    fn = options
    options = {}
  }
  cases.push({
    name: [...groups, name].join(' / '),
    skip: options?.skip || unsupported.get(name) || false,
    hooks: hooks.slice(),
    fn
  })
}

export const it = test

export async function runCases () {
  const failures = []
  let passed = 0
  let skipped = 0
  const report = line => console.log('[sqlite-test] ' + line)
  for (const entry of cases) {
    await new Promise(resolve => setTimeout(resolve, 0))
    if (entry.skip) {
      skipped++
      report('﹣ ' + entry.name + ' # SKIP' +
        (typeof entry.skip === 'string' ? ' ' + entry.skip : ''))
      continue
    }
    const start = performance.now()
    const after = []
    const context = {
      assert,
      mock: { fn: mockFunction },
      after (fn) { after.push(fn) }
    }
    try {
      try {
        for (const hook of entry.hooks) await hook(context)
        await entry.fn(context)
      } finally {
        for (const cleanup of after) await cleanup()
      }
      passed++
      report('✔ ' + entry.name + ' (' + (performance.now() - start).toFixed(2) + 'ms)')
    } catch (error) {
      report('✖ ' + entry.name)
      failures.push(new Error(entry.name + ': ' + (error?.stack || error)))
    }
  }
  report('ℹ tests ' + cases.length)
  report('ℹ pass ' + passed)
  report('ℹ fail ' + failures.length)
  report('ℹ skipped ' + skipped)
  if (failures.length) {
    throw new Error(failures.map(error => error.message).join('\n\n'))
  }
  if (passed === 0) throw new Error('No SQLite cases were registered')
  return { passed, skipped }
}
