import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ModuleKind, ModuleResolutionKind } from 'typescript/sync'
import { ScriptTarget } from 'typescript/ast'
import { createTransformerFactory } from '@emnapi/ts-transform-macro'
import { createLegacyFactory } from '@emnapi/shared/transformer-compat'
import { API } from 'typescript/sync'
import { emitWithTransformer } from '../../shared/test/transformer-harness.js'

const inputDir = join(import.meta.dirname, 'input')
const rootFiles = [
  join(inputDir, 'macros.ts'),
  join(inputDir, 'use-macros.ts'),
  join(inputDir, 'types.d.ts')
]
const compilerOptions = {
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.Node10,
  target: ScriptTarget.ES2021,
  noEmit: false,
  noEmitOnError: false,
  strict: true
}

const cases = [
  { name: 'removes real macro declarations', source: 'macros.ts', output: 'macros.js' },
  { name: 'expands real macro call forms', source: 'use-macros.ts', output: 'use-macros.js' }
]

function transform (fileName) {
  const sourcePath = join(inputDir, fileName)
  return emitWithTransformer({
    rootFiles,
    compilerOptions,
    sourceFileName: sourcePath,
    transformerFactory: createTransformerFactory,
    transformerOptions: {}
  })
}

for (const { name, source, output } of cases) {
  test(`transforms actual emnapi source: ${name}`, () => {
    const actual = transform(source)
    const actualDir = join(import.meta.dirname, 'actual')
    mkdirSync(actualDir, { recursive: true })
    writeFileSync(join(actualDir, output), actual, 'utf8')
    const expected = readFileSync(join(import.meta.dirname, 'expected', output), 'utf8')
    assert.equal(actual.replace(/\r\n/g, '\n'), expected.replace(/\r\n/g, '\n'))
  })
}

test('keeps macro decisions separate for programs sharing a source file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'emnapi-macro-programs-'))
  const file = name => join(dir, name)
  writeFileSync(file('entry.ts'), 'import { $value } from "lib"; export const result = $value(3);')
  writeFileSync(file('macro.ts'), '/** @macro */\nexport const $value = (n: number) => n + 1;')
  writeFileSync(file('normal.ts'), 'export const $value = (n: number) => n + 2;')
  const api = new API({ cwd: dir })
  let snapshot
  try {
    snapshot = api.createSnapshot({ createPrograms: ['macro.ts', 'normal.ts'].map(target => ({
      rootFiles: [file('entry.ts')],
      compilerOptions: { ...compilerOptions, baseUrl: dir, paths: { lib: [file(target)] } }
    })) })
    const outputs = snapshot.operation.createdPrograms.map(program => {
      const transform = createTransformerFactory(program, {})({ factory: createLegacyFactory() })
      return api.printer.printFile(transform(program.getSourceFile(file('entry.ts'))))
    })
    assert.match(outputs[0], /result = 3 \+ 1/)
    assert.match(outputs[1], /result = \$value\(3\)/)
  } finally {
    for (const program of snapshot?.operation.createdPrograms ?? []) program.dispose()
    snapshot?.dispose()
    api.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
