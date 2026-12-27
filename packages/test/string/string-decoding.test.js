'use strict'
const assert = require('assert')
const { load } = require('../util.mjs')

function testDecoding (binding) {
  const malformed = [
    [[0xe2, 0x82, 0xac], 2, '\ufffd'],
    [[0xf0, 0x9f, 0x98, 0x80], 3, '\ufffd'],
    [[0xe2, 0x82, 0xc2, 0xa2], 4, '\ufffd¢'],
    [[0x80, 0x41], 2, '\ufffdA'],
    [[0xc0, 0x80], 2, '\ufffd\ufffd'],
    [[0xed, 0xa0, 0x80], 3, '\ufffd\ufffd\ufffd'],
    [[0xf4, 0x90, 0x80, 0x80], 4, '\ufffd\ufffd\ufffd\ufffd']
  ]
  for (const [bytes, length, expected] of malformed) {
    for (const size of [0, 16 - length, 17 - length, 4095]) {
      const prefix = 'a'.repeat(size)
      const view = new Uint8Array(size + bytes.length)
      view.fill(0x61, 0, size)
      view.set(bytes, size)
      assert.strictEqual(binding.DecodeString(view, size + length), prefix + expected)
    }
  }

  for (const pad of ['', 'a'.repeat(20)]) {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...Array(pad.length).fill(0x61), 0, 0xc2, 0xa2])
    assert.strictEqual(binding.DecodeString(bytes, bytes.length), '\ufeff' + pad + '\0¢')
    for (const str of ['\ufeff' + pad, '\ufeff\ufeff' + pad, '\ud800' + pad, pad + '\udc00', pad + '\ufffd\0\ud83d\ude00']) {
      assert.strictEqual(binding.TestUtf16(str), str)
    }
    assert.strictEqual(binding.TestUtf16AutoLength('\ufeff' + pad + '\ud800'), '\ufeff' + pad + '\ud800')
  }

  const prefix = 'a'.repeat(4095)
  const utf8 = new Uint8Array(prefix.length + 4).fill(0x61)
  utf8.set([0xf0, 0x9f, 0x98, 0x80], prefix.length)
  assert.strictEqual(binding.DecodeString(utf8, utf8.length), prefix + '😀')
  const utf16 = new Uint16Array(prefix.length + 4).fill(0x61)
  utf16[0] = 0xfeff
  utf16.set([0xd83d, 0xde00, 0xd800, 0], prefix.length)
  assert.strictEqual(binding.DecodeString(utf16, utf16.length), '\ufeff' + prefix.slice(1) + '😀\ud800\0')
}

module.exports = (async () => {
  testDecoding(await load('string'))

  // The Node test runner isolates each test file. Instantiate a fresh WASI
  // addon while TextDecoder is unavailable so it selects its JS fallback.
  if (!process.env.EMNAPI_TEST_WASI || typeof process.versions?.node !== 'string') return
  const savedTextDecoder = globalThis.TextDecoder
  try {
    globalThis.TextDecoder = undefined
    testDecoding(await load('string'))
  } finally {
    globalThis.TextDecoder = savedTextDecoder
  }
})()
