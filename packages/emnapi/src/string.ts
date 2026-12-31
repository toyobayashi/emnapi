/* eslint-disable @stylistic/indent */

import { wasmMemory, _malloc, _free } from 'emscripten:runtime'
import { makeSetValue, from64, makeGetValue, to64 } from 'emscripten:parse-tools'
import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { $CHECK_NEW_STRING_ARGS } from './macro'

export interface Decoder {
  decode (input: Uint8Array): string
}

/**
 * @__deps malloc
 * @__deps free
 * @__postset
 * ```
 * emnapiString.init();
 * ```
 */
export var emnapiString = {
  utf8Decoder: undefined! as Decoder,
  cachedMemoryBuffer: undefined as ArrayBufferLike | undefined,
  cachedHEAPU8: undefined as Uint8Array | undefined,
  cachedHEAPU16: undefined as Uint16Array | undefined,
  getHEAPU8 (): Uint8Array {
    const buffer = wasmMemory.buffer
    if (buffer !== emnapiString.cachedMemoryBuffer || emnapiString.cachedHEAPU8?.byteLength !== buffer.byteLength) {
      emnapiString.cachedMemoryBuffer = buffer
      emnapiString.cachedHEAPU8 = new Uint8Array(buffer)
      emnapiString.cachedHEAPU16 = undefined
    }
    return emnapiString.cachedHEAPU8!
  },
  getHEAPU16 (): Uint16Array {
    emnapiString.getHEAPU8()
    if (emnapiString.cachedHEAPU16 === undefined) {
      emnapiString.cachedHEAPU16 = new Uint16Array(emnapiString.cachedMemoryBuffer!)
    }
    return emnapiString.cachedHEAPU16
  },
  getHeapViewOrCopy (heap: Uint8Array, start: number, end: number): Uint8Array {
    const buffer = heap.buffer
    const isShared = Object.prototype.toString.call(buffer) === '[object SharedArrayBuffer]'
    const isResizable = (buffer as ArrayBufferLike & { resizable?: boolean }).resizable === true
    return isShared || isResizable ? heap.slice(start, end) : heap.subarray(start, end)
  },
  init () {
    emnapiString.cachedMemoryBuffer = undefined
    emnapiString.cachedHEAPU8 = undefined
    emnapiString.cachedHEAPU16 = undefined
    let fallbackDecoder: Decoder | undefined
    if (constexpr('!TEXTDECODER || TEXTDECODER == 1')) {
      fallbackDecoder = {
        decode (bytes: Uint8Array) {
          const chunkSize = 0x1000
          // A supplementary code point can add two code units at the boundary.
          const output = new Uint16Array(Math.min(chunkSize + 1, bytes.length + 1))
          const chunks: string[] = []
          let written = 0
          let codePoint = 0
          let remaining = 0
          let lower = 0x80
          let upper = 0xbf

          for (let i = 0; i < bytes.length; i++) {
            const byte = bytes[i]
            if (remaining === 0) {
              if (byte >= 0xc2 && byte <= 0xf4) {
                if (byte < 0xe0) {
                  remaining = 1
                  codePoint = byte & 0x1f
                } else if (byte < 0xf0) {
                  remaining = 2
                  codePoint = byte & 0x0f
                } else {
                  remaining = 3
                  codePoint = byte & 0x07
                }
                // The first continuation byte excludes overlong encodings,
                // surrogate code points, and values beyond U+10FFFF.
                lower = byte === 0xe0 ? 0xa0 : byte === 0xf0 ? 0x90 : 0x80
                upper = byte === 0xed ? 0x9f : byte === 0xf4 ? 0x8f : 0xbf
                continue
              }
              codePoint = byte < 0x80 ? byte : 0xfffd
            } else if (byte < lower || byte > upper) {
              // Replace the incomplete sequence, then retry its rejecting byte.
              codePoint = 0xfffd
              remaining = 0
              i--
            } else {
              codePoint = (codePoint << 6) | (byte & 0x3f)
              lower = 0x80
              upper = 0xbf
              if (--remaining !== 0) continue
            }

            if (codePoint > 0xffff) {
              codePoint -= 0x10000
              output[written++] = 0xd800 | (codePoint >>> 10)
              output[written++] = 0xdc00 | (codePoint & 0x3ff)
            } else {
              output[written++] = codePoint
            }
            if (written >= chunkSize) {
              chunks.push(String.fromCharCode.apply(null, output.subarray(0, written) as any))
              written = 0
            }
          }

          if (remaining !== 0) output[written++] = 0xfffd
          const tail = String.fromCharCode.apply(null, output.subarray(0, written) as any)
          if (chunks.length === 0) return tail
          chunks.push(tail)
          return chunks.join('')
        }
      }
    }
    let utf8Decoder: Decoder
    // Preserve a leading U+FEFF, just like the short-string and fallback decoders.
    if (constexpr('!TEXTDECODER')) {
      utf8Decoder = fallbackDecoder!
    } else if (constexpr('TEXTDECODER == 1')) {
      utf8Decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { ignoreBOM: true }) : fallbackDecoder!
    } else if (constexpr('TEXTDECODER == 2')) {
      utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true })
    }
    emnapiString.utf8Decoder = utf8Decoder!
  },
  lengthBytesUTF8 (str: string): number {
    let c: number
    let len = 0
    for (let i = 0; i < str.length; ++i) {
      c = str.charCodeAt(i)
      if (c <= 0x7F) {
        len++
      } else if (c <= 0x7FF) {
        len += 2
      } else if (c >= 0xD800 && c <= 0xDBFF && (str.charCodeAt(i + 1) & 0xFC00) === 0xDC00) {
        len += 4; ++i
      } else {
        len += 3
      }
    }
    return len
  },
  UTF8ToString (ptr: number, length: int): string {
    if (!ptr || !length) return ''
    ptr >>>= 0
    const HEAPU8 = emnapiString.getHEAPU8()
    let end = ptr
    if (length === -1 || length === 4294967295) {
      for (; HEAPU8[end];) ++end
    } else {
      end = ptr + (length >>> 0)
    }
    if (constexpr('TEXTDECODER != 2')) {
      if (end - ptr <= 16) {
        let str = ''
        let i = ptr
        for (; i < end; i++) {
          const byte = HEAPU8[i]
          if (byte >= 0x80) break
          str += String.fromCharCode(byte)
        }
        if (i === end) return str
      }
    }
    return emnapiString.utf8Decoder.decode(emnapiString.getHeapViewOrCopy(HEAPU8, ptr, end))
  },
  stringToUTF8 (str: string, outPtr: number, maxBytesToWrite: number): number {
    const HEAPU8 = emnapiString.getHEAPU8()
    let outIdx = outPtr
    outIdx >>>= 0
    if (!(maxBytesToWrite > 0)) { return 0 }

    var startIdx = outIdx
    var endIdx = outIdx + maxBytesToWrite - 1
    for (var i = 0; i < str.length; ++i) {
      var u = str.charCodeAt(i)
      if (u >= 0xD800 && u <= 0xDFFF) {
        var u1 = str.charCodeAt(i + 1)
        if (u <= 0xDBFF && (u1 & 0xFC00) === 0xDC00) {
          u = 0x10000 + ((u & 0x3FF) << 10) | (u1 & 0x3FF)
          ++i
        } else {
          // Node.js writes a lone surrogate as U+FFFD.
          u = 0xFFFD
        }
      }
      if (u <= 0x7F) {
        if (outIdx >= endIdx) break
        HEAPU8[outIdx++] = u
      } else if (u <= 0x7FF) {
        if (outIdx + 1 >= endIdx) break
        HEAPU8[outIdx++] = 0xC0 | (u >> 6)
        HEAPU8[outIdx++] = 0x80 | (u & 63)
      } else if (u <= 0xFFFF) {
        if (outIdx + 2 >= endIdx) break
        HEAPU8[outIdx++] = 0xE0 | (u >> 12)
        HEAPU8[outIdx++] = 0x80 | ((u >> 6) & 63)
        HEAPU8[outIdx++] = 0x80 | (u & 63)
      } else {
        if (outIdx + 3 >= endIdx) break
        HEAPU8[outIdx++] = 0xF0 | (u >> 18)
        HEAPU8[outIdx++] = 0x80 | ((u >> 12) & 63)
        HEAPU8[outIdx++] = 0x80 | ((u >> 6) & 63)
        HEAPU8[outIdx++] = 0x80 | (u & 63)
      }
    }
    HEAPU8[outIdx] = 0
    return outIdx - startIdx
  },
  allocateUTF8 (str: string): number {
    const size = emnapiString.lengthBytesUTF8(str) + 1
    let address = _malloc(to64('size')) as number
    from64('address')
    if (!address) return 0

    try {
      emnapiString.stringToUTF8(str, address, size)
      return address
    } catch (err) {
      _free(to64('address'))
      throw err
    }
  },
  UTF16ToString (ptr: number, length: number): string {
    if (!ptr || !length) return ''
    ptr >>>= 0
    let end = ptr
    const aligned = (ptr & 1) === 0
    const HEAPU8 = emnapiString.getHEAPU8()
    if (length === -1 || length === 4294967295) {
      if (aligned) {
        let idx = ptr >>> 1
        const HEAPU16 = emnapiString.getHEAPU16()
        while (HEAPU16[idx]) ++idx
        end = idx * 2
      } else {
        while (HEAPU8[end] || HEAPU8[end + 1]) end += 2
      }
    } else {
      end = ptr + (length >>> 0) * 2
    }
    if (aligned && end - ptr <= 32) {
      return String.fromCharCode.apply(null, new Uint16Array(HEAPU8.buffer, ptr, (end - ptr) / 2) as any)
    }

    // V8 creates the string from UTF-16 code units, preserving BOMs and
    // unpaired surrogates. Decode the same code units in bounded chunks.
    const bytes = aligned ? emnapiString.getHeapViewOrCopy(HEAPU8, ptr, end) : HEAPU8.slice(ptr, end)
    const codeUnits = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    const chunkSize = 0x1000
    if (codeUnits.length <= chunkSize) return String.fromCharCode.apply(null, codeUnits as any)
    const chunks: string[] = []
    for (let i = 0; i < codeUnits.length; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, codeUnits.subarray(i, i + chunkSize) as any))
    }
    return chunks.join('')
  },
  stringToUTF16 (str: string, outPtr: number, maxBytesToWrite: number): number {
    if (maxBytesToWrite === undefined) {
      maxBytesToWrite = 0x7FFFFFFF
    }
    if (maxBytesToWrite < 2) return 0
    maxBytesToWrite -= 2
    var startPtr = outPtr
    var numCharsToWrite = (maxBytesToWrite < str.length * 2) ? (maxBytesToWrite / 2) : str.length
    for (var i = 0; i < numCharsToWrite; ++i) {
      var codeUnit = str.charCodeAt(i)
      makeSetValue('outPtr', 0, 'codeUnit', 'i16')
      outPtr += 2
    }
    makeSetValue('outPtr', 0, '0', 'i16')
    return outPtr - startPtr
  },
  newString (env: napi_env,
    str: number,
    length: size_t,
    result: Pointer<napi_value>,
    stringMaker: (str: number, autoLength: boolean, sizeLength: number) => string
  ) {
    from64('length')
    const {
      autoLength,
      sizelength,
      envObject
    }: {
      autoLength: boolean
      sizelength: number
      envObject: Env
    } = $CHECK_NEW_STRING_ARGS!(env, str, length, result)

    from64('str')
    const strValue = stringMaker(str, autoLength, sizelength)
    from64('result')

    const value = emnapiCtx.napiValueFromJsValue(strValue)
    makeSetValue('result', 0, 'value', '*')
    return envObject.clearLastError()
  },
  newExternalString (
    env: napi_env,
    str: number,
    length: size_t,
    finalize_callback: napi_finalize,
    finalize_hint: void_p,
    result: Pointer<napi_value>,
    copied: Pointer<bool>,
    createApi: (env: napi_env, str: number, length: size_t, result: Pointer<napi_value>) => napi_status,
    stringMaker: (str: number, autoLength: boolean, sizeLength: number) => string
  ) {
    from64('length')
    const {
      envObject
    }: {
      autoLength: boolean
      sizelength: number
      envObject: Env
    } = $CHECK_NEW_STRING_ARGS!(env, str, length, result)

    const status = createApi(env, str, length, result)
    if (status === napi_status.napi_ok) {
      if (copied) {
        makeSetValue('copied', 0, '1', 'i8')
      }
      if (finalize_callback) {
        envObject.callFinalizer(finalize_callback, str, finalize_hint)
      }
    }
    return status
  },
  encode (str: number, autoLength: boolean, sizeLength: number, convert: (c: number) => string) {
    let latin1String = ''
    let len = 0
    if (autoLength) {
      while (true) {
        const ch = makeGetValue('str', 0, 'u8') as number
        if (!ch) break
        latin1String += convert(ch)
        str++
      }
    } else {
      while (len < sizeLength) {
        const ch = makeGetValue('str', 0, 'u8') as number
        latin1String += convert(ch)
        len++
        str++
      }
    }
    return latin1String
  }
}
