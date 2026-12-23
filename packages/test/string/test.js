/* eslint-disable camelcase */
'use strict'
const assert = require('assert')

module.exports = function test (test_string) {
  // The insufficient buffer test case allocates a buffer of size 4, including
  // the null terminator.
  const kInsufficientIdx = 3

  const asciiCases = [
    '',
    'hello world',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
    '?!@#$%^&*()_+-=[]{}/.,<>\'"\\'
  ]

  const latin1Cases = [
    {
      str: '¡¢£¤¥¦§¨©ª«¬­®¯°±²³´µ¶·¸¹º»¼½¾¿',
      utf8Length: 62,
      utf8InsufficientIdx: 1
    },
    {
      str: 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþ',
      utf8Length: 126,
      utf8InsufficientIdx: 1
    }
  ]

  const unicodeCases = [
    {
      str: '\u{2003}\u{2101}\u{2001}\u{202}\u{2011}',
      utf8Length: 14,
      utf8InsufficientIdx: 1
    }
  ]

  function testLatin1Cases (str) {
    assert.strictEqual(test_string.TestLatin1(str), str)
    assert.strictEqual(test_string.TestLatin1AutoLength(str), str)
    assert.strictEqual(test_string.TestLatin1External(str), str)
    assert.strictEqual(test_string.TestLatin1ExternalAutoLength(str), str)
    assert.strictEqual(test_string.TestPropertyKeyLatin1(str), str)
    assert.strictEqual(test_string.TestPropertyKeyLatin1AutoLength(str), str)
    assert.strictEqual(test_string.Latin1Length(str), str.length)

    if (str !== '') {
      assert.strictEqual(test_string.TestLatin1Insufficient(str), str.slice(0, kInsufficientIdx))
    }
  }

  function testUnicodeCases (str, utf8Length, utf8InsufficientIdx) {
    assert.strictEqual(test_string.TestUtf8(str), str)
    assert.strictEqual(test_string.TestUtf16(str), str)
    assert.strictEqual(test_string.TestUtf8AutoLength(str), str)
    assert.strictEqual(test_string.TestUtf16AutoLength(str), str)
    assert.strictEqual(test_string.TestUtf16External(str), str)
    assert.strictEqual(test_string.TestUtf16ExternalAutoLength(str), str)
    assert.strictEqual(test_string.TestPropertyKeyUtf8(str), str)
    assert.strictEqual(test_string.TestPropertyKeyUtf8AutoLength(str), str)
    assert.strictEqual(test_string.TestPropertyKeyUtf16(str), str)
    assert.strictEqual(test_string.TestPropertyKeyUtf16AutoLength(str), str)
    assert.strictEqual(test_string.Utf8Length(str), utf8Length)
    assert.strictEqual(test_string.Utf16Length(str), str.length)

    if (str !== '') {
      assert.strictEqual(test_string.TestUtf8Insufficient(str), str.slice(0, utf8InsufficientIdx))
      assert.strictEqual(test_string.TestUtf16Insufficient(str), str.slice(0, kInsufficientIdx))
    }
  }

  asciiCases.forEach(testLatin1Cases)
  asciiCases.forEach((str) => testUnicodeCases(str, str.length, kInsufficientIdx))
  latin1Cases.forEach((it) => testLatin1Cases(it.str))
  latin1Cases.forEach((it) => testUnicodeCases(it.str, it.utf8Length, it.utf8InsufficientIdx))
  unicodeCases.forEach((it) => testUnicodeCases(it.str, it.utf8Length, it.utf8InsufficientIdx))

  // The result must not depend on the length of the string.
  for (const padding of ['', 'x'.repeat(30)]) {
    // A leading U+FEFF is part of the string.
    for (const str of ['\ufeff' + padding, '\ufeff\ufeffa' + padding]) {
      assert.strictEqual(test_string.TestUtf8(str), str)
      assert.strictEqual(test_string.TestUtf16(str), str)
    }
    // Lone surrogates are kept in UTF-16 strings.
    for (const str of ['\ud800' + padding, padding + '\udc00a', padding + '\ud83d', '\ufffd' + padding + '\ud83d\ude00']) {
      assert.strictEqual(test_string.TestUtf16(str), str)
    }
  }

  // Invalid UTF-8 is replaced by U+FFFD.
  for (const [bytes, expected] of [
    [[0x80], '\ufffd'],
    [[0xc3], '\ufffd'],
    [[0xc3, 0x41], '\ufffdA'],
    [[0xc0, 0x80], '\ufffd\ufffd'],
    [[0xe2, 0x82], '\ufffd'],
    [[0xe2, 0x82, 0x41], '\ufffdA'],
    [[0xe0, 0x80, 0x80], '\ufffd\ufffd\ufffd'],
    [[0xed, 0xa0, 0x80], '\ufffd\ufffd\ufffd'],
    [[0xf0, 0x9f, 0x98], '\ufffd'],
    [[0xf0, 0x9f, 0x98, 0x80], '\ud83d\ude00'],
    [[0xf4, 0x90, 0x80, 0x80], '\ufffd\ufffd\ufffd\ufffd'],
    [[0xff, 0x41], '\ufffdA']
  ]) {
    for (const padding of ['', 'x'.repeat(20)]) {
      assert.strictEqual(
        test_string.TestUtf8Bytes(Uint8Array.from([...Buffer.from(padding), ...bytes])),
        padding + expected)
    }
  }

  assert.throws(() => {
    test_string.TestLargeUtf8()
  }, /^Error: Invalid argument$/)

  assert.throws(() => {
    test_string.TestLargeLatin1()
  }, /^Error: Invalid argument$/)

  assert.throws(() => {
    test_string.TestLargeUtf16()
  }, /^Error: Invalid argument$/)

  test_string.TestMemoryCorruption(' '.repeat(64 * 1024))
  assert.strictEqual(test_string.TestUtf8Large(), 'a'.repeat(256 * 1024 * 1024))
  assert.strictEqual(test_string.TestUtf16Large(), '慡'.repeat(64 * 1024 * 1024))
}
