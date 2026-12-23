/* eslint-disable @stylistic/indent */

import { wasmMemory } from 'emscripten:runtime'
import { makeSetValue, from64, makeGetValue } from 'emscripten:parse-tools'
import { emnapiCtx, emnapiEnv } from 'emnapi:shared'
import { $CHECK_NEW_STRING_ARGS } from './macro'

export interface Decoder {
  decode (input: Uint8Array): string
}

/**
 * @__postset
 * ```
 * emnapiString.init();
 * ```
 */
export var emnapiString = {
  utf8Decoder: undefined! as Decoder,
  utf16Decoder: undefined! as Decoder,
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
    let fallbackDecoder: {
      decode(bytes: Uint8Array<ArrayBufferLike>): string;
    }
    if (constexpr('!TEXTDECODER || TEXTDECODER == 1')) {
      fallbackDecoder = {
        decode (bytes: Uint8Array) {
          let inputIndex = 0
          const pendingSize = Math.min(0x1000, bytes.length + 1)
          const pending = new Uint16Array(pendingSize)
          const chunks = []
          let pendingIndex = 0

          for (;;) {
            const more = inputIndex < bytes.length

            if (!more || (pendingIndex >= pendingSize - 1)) {
              const subarray = pending.subarray(0, pendingIndex)
              const arraylike = subarray as unknown as number[]
              chunks.push(String.fromCharCode.apply(null, arraylike))

              if (!more) {
                return chunks.join('')
              }

              bytes = bytes.subarray(inputIndex)
              inputIndex = 0
              pendingIndex = 0
            }

            let codepoint = bytes[inputIndex++]
            if (codepoint & 0x80) {
              // same as TextDecoder: every maximal prefix of an invalid
              // sequence is replaced by one U+FFFD
              let continuationBytes = 0
              let min = 0x80
              let max = 0xbf
              if (codepoint >= 0xc2 && codepoint <= 0xdf) {
                continuationBytes = 1
                codepoint &= 0x1f
              } else if ((codepoint & 0xf0) === 0xe0) {
                continuationBytes = 2
                if (codepoint === 0xe0) min = 0xa0
                if (codepoint === 0xed) max = 0x9f
                codepoint &= 0x0f
              } else if (codepoint >= 0xf0 && codepoint <= 0xf4) {
                continuationBytes = 3
                if (codepoint === 0xf0) min = 0x90
                if (codepoint === 0xf4) max = 0x8f
                codepoint &= 0x07
              } else {
                codepoint = 0xfffd
              }
              for (; continuationBytes > 0; --continuationBytes) {
                const byte = bytes[inputIndex]
                if (!(byte >= min && byte <= max)) {
                  codepoint = 0xfffd
                  break
                }
                inputIndex++
                min = 0x80
                max = 0xbf
                codepoint = (codepoint << 6) | (byte & 0x3f)
              }
              if (codepoint > 0xffff) {
                codepoint -= 0x10000
                pending[pendingIndex++] = (codepoint >>> 10) | 0xd800
                codepoint = 0xdc00 | (codepoint & 0x3ff)
              }
            }
            pending[pendingIndex++] = codepoint
          }
        }
      }
    }
    let utf8Decoder: any
    if (constexpr('!TEXTDECODER')) {
      utf8Decoder = fallbackDecoder!
    } else if (constexpr('TEXTDECODER == 1')) {
      utf8Decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { ignoreBOM: true }) : fallbackDecoder!
    } else if (constexpr('TEXTDECODER == 2')) {
      utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true })
    }
    emnapiString.utf8Decoder = utf8Decoder

    const codeUnitDecoder: Decoder = {
      decode (input: Uint8Array) {
        if (input.byteOffset & 1) input = input.slice()
        const bytes = new Uint16Array(input.buffer, input.byteOffset, input.byteLength / 2)
        if (bytes.length <= 0x1000) {
          return String.fromCharCode.apply(null, bytes as any)
        }
        const chunks = [] as string[]
        let i = 0
        let len = 0
        for (; i < bytes.length; i += len) {
          len = Math.min(0x1000, bytes.length - i)
          chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + len) as any))
        }
        return chunks.join('')
      }
    }
    let textDecoder: Decoder | undefined
    if (constexpr('TEXTDECODER == 1')) {
      textDecoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-16le', { ignoreBOM: true }) : undefined
    } else if (constexpr('TEXTDECODER == 2')) {
      textDecoder = new TextDecoder('utf-16le', { ignoreBOM: true })
    }
    emnapiString.utf16Decoder = textDecoder
      ? {
          decode (input: Uint8Array) {
            const str = textDecoder.decode(input)
            // TextDecoder replaces lone surrogates, which are valid in a
            // JavaScript string: keep the code units as they are
            return str.includes('\ufffd') ? codeUnitDecoder.decode(input) : str
          }
        }
      : codeUnitDecoder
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
      length = end - ptr
      if (length <= 16) {
        let str = ''
        let idx = ptr
        for (; idx < end; ++idx) {
          const ch = HEAPU8[idx]
          if (ch & 0x80) break
          str += String.fromCharCode(ch)
        }
        if (idx === end) return str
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
  UTF16ToString (ptr: number, length: number): string {
    if (!ptr || !length) return ''
    ptr >>>= 0
    let end = ptr
    if (length === -1 || length === 4294967295) {
      let idx = end >>> 1
      const HEAPU16 = emnapiString.getHEAPU16()
      while (HEAPU16[idx]) ++idx
      end = (idx << 1) >>> 0
    } else {
      end = ptr + (length >>> 0) * 2
    }
    if (constexpr('TEXTDECODER != 2')) {
      length = end - ptr
      if (length <= 32) {
        return String.fromCharCode.apply(null, new Uint16Array(wasmMemory.buffer, ptr, length / 2) as any)
      }
    }

    const HEAPU8 = emnapiString.getHEAPU8()
    return emnapiString.utf16Decoder.decode(emnapiString.getHeapViewOrCopy(HEAPU8, ptr, end))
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
        if (!ch) break
        latin1String += convert(ch)
        len++
        str++
      }
    }
    return latin1String
  }
}
