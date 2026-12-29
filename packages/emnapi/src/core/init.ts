/* eslint-disable @stylistic/indent */
import { POINTER_SIZE, from64, makeDynCall, makeSetValue, to64 } from 'emscripten:parse-tools'
import { emnapiString } from '../string'

export interface InitOptions {
  instance: WebAssembly.Instance
  module: WebAssembly.Module
  memory?: WebAssembly.Memory
  table?: WebAssembly.Table
}

export interface IAddonModule {
  imports: {
    env: any
    napi: any
    emnapi: any
  }
  exports: any
  emnapi: any
  loaded: boolean
  filename: string
  childThread: boolean
  envObject?: Env

  init (options: InitOptions): any
  initWorker (arg: number, func: [number, number]): void
  postMessage?: (msg: any) => any

  waitThreadStart: boolean | number
  PThread: ThreadManager

  plugins?: EmnapiPlugin[]
}

declare const process: any

export var ENVIRONMENT_IS_NODE = typeof process === 'object' && process !== null && typeof process.versions === 'object' && process.versions !== null && typeof process.versions.node === 'string'
export var ENVIRONMENT_IS_PTHREAD = Boolean(options.childThread)
export var waitThreadStart = typeof options.waitThreadStart === 'number' ? options.waitThreadStart : Boolean(options.waitThreadStart)

export var wasmInstance: WebAssembly.Instance
export var wasmModule: WebAssembly.Module
export var wasmMemory: WebAssembly.Memory

export var HEAP_DATA_VIEW: DataView | undefined

export function GET_HEAP_DATA_VIEW (): DataView {
  const buffer = wasmMemory.buffer
  return HEAP_DATA_VIEW !== undefined && HEAP_DATA_VIEW.buffer === buffer
    ? HEAP_DATA_VIEW
    : (HEAP_DATA_VIEW = new DataView(buffer))
}

export var wasmTable: WebAssembly.Table

export var _malloc: (size: number | bigint) => void_p
export var _free: (ptr: void_p) => void
export var _emnapi_create_env: (filename?: void_p) => void_p
export var _emnapi_delete_env: (ptr: void_p) => void

export function abort (msg?: string): never {
  if (typeof WebAssembly.RuntimeError === 'function') {
    throw new WebAssembly.RuntimeError(msg)
  }
  throw Error(msg)
}

export function runtimeKeepalivePush (): void {}

export function runtimeKeepalivePop (): void {}

export function getWasmTableEntry (index: number): Function | null {
  return wasmTable.get(index) as Function | null
}

export function setWasmTableEntry (index: number, func: Function | null): void {
  wasmTable.set(index, func)
}

function setLastError (env: napi_env, error_code: napi_status, engine_error_code: uint32_t, engine_reserved: number) {
  from64('env')
  ;(env as number) -= 8
  from64('engine_reserved')
  if (constexpr('MEMORY64')) {
    makeSetValue('env', NapiEnvOffset64.last_error_error_code, 'error_code', 'i32')
    makeSetValue('env', NapiEnvOffset64.last_error_engine_error_code, 'engine_error_code', 'u32')
    makeSetValue('env', NapiEnvOffset64.last_error_engine_reserved, 'engine_reserved', '*')
  } else {
    makeSetValue('env', NapiEnvOffset32.last_error_error_code, 'error_code', 'i32')
    makeSetValue('env', NapiEnvOffset32.last_error_engine_error_code, 'engine_error_code', 'u32')
    makeSetValue('env', NapiEnvOffset32.last_error_engine_reserved, 'engine_reserved', '*')
  }
  return error_code
}

export var addonModule: IAddonModule = {
  imports: {
    env: {},
    napi: {},
    emnapi: {}
  },
  exports: {},
  emnapi: {},
  loaded: false,
  filename: '',
  childThread: ENVIRONMENT_IS_PTHREAD,

  initWorker: undefined!,

  waitThreadStart,
  PThread: undefined!,

  init (options: InitOptions) {
    if (addonModule.loaded) return addonModule.exports
    if (!options) throw new TypeError('Invalid napi init options')
    const instance = options.instance
    if (!instance?.exports) throw new TypeError('Invalid wasm instance')
    wasmInstance = instance
    const exports = instance.exports
    const module = options.module
    const memory = options.memory || exports.memory
    const table = options.table || exports.__indirect_function_table
    if (!isWebAssemblyModule(module)) throw new TypeError('Invalid wasm module')
    if (!isWebAssemblyMemory(memory)) throw new TypeError('Invalid wasm memory')
    if (!isWebAssemblyTable(table)) throw new TypeError('Invalid wasm table')
    wasmModule = module
    wasmMemory = memory as WebAssembly.Memory
    wasmTable = table as WebAssembly.Table
    if (typeof exports.malloc !== 'function') throw new TypeError('malloc is not exported')
    if (typeof exports.free !== 'function') throw new TypeError('free is not exported')
    _malloc = exports.malloc as (size: number | bigint) => void_p
    _free = exports.free as (ptr: void_p) => void
    _emnapi_create_env = exports.emnapi_create_env as typeof _emnapi_create_env
    _emnapi_delete_env = exports.emnapi_delete_env as (ptr: void_p) => void

    if (!addonModule.childThread) {
      // main thread only
      const NODE_MODULE_VERSION = Version.NODE_MODULE_VERSION
      const nodeRegisterModuleSymbol = `node_register_module_v${NODE_MODULE_VERSION}`
      if (typeof instance.exports[nodeRegisterModuleSymbol] === 'function') {
        const scope = emnapiCtx.isolate.openScope()
        const malloc = instance.exports.malloc as (size: number | bigint) => number | bigint
        const free = instance.exports.free as (ptr: number | bigint) => void
        let exportsSlot: number | bigint = 0
        let moduleSlot: number | bigint = 0
        try {
          const exports = addonModule.exports

          const exportsHandle = scope.add(exports)
          const moduleHandle = scope.add(addonModule)
          const size = POINTER_SIZE
          exportsSlot = malloc(to64('size'))
          moduleSlot = malloc(to64('size'))
          from64('exportsSlot')
          from64('moduleSlot')
          try {
            if (!exportsSlot || !moduleSlot) {
              throw new Error('Failed to allocate V8 local handle slots')
            }
            makeSetValue('exportsSlot', 0, 'exportsHandle', '*')
            makeSetValue('moduleSlot', 0, 'moduleHandle', '*')
            instance.exports[nodeRegisterModuleSymbol](to64('exportsSlot'), to64('moduleSlot'), to64('5'))
          } finally {
            if (moduleSlot) free(to64('moduleSlot'))
            if (exportsSlot) free(to64('exportsSlot'))
          }
        } catch (err) {
          if (err !== 'unwind') {
            throw err
          }
        } finally {
          emnapiCtx.isolate.closeScope(scope)
        }
        addonModule.loaded = true
        delete addonModule.envObject
        return addonModule.exports
      }

      const find = Object.keys(instance.exports).filter(k => k.startsWith('node_register_module_v'))
      if (find.length > 0) {
        throw new Error(`The module${addonModule.filename ? ` '${addonModule.filename}'` : ''}
    was compiled against a different Node.js version using
    NODE_MODULE_VERSION ${find[0].slice(22)}. This version of Node.js requires
    NODE_MODULE_VERSION ${NODE_MODULE_VERSION}.`)
      }

      let moduleApiVersion = Version.NODE_API_DEFAULT_MODULE_API_VERSION
      const node_api_module_get_api_version_v1 = instance.exports.node_api_module_get_api_version_v1
      if (typeof node_api_module_get_api_version_v1 === 'function') {
        moduleApiVersion = node_api_module_get_api_version_v1()
      }

      const envObject = addonModule.envObject || (() => {
        const envObject = addonModule.envObject = emnapiEnv = emnapiCtx.createEnv(
          addonModule.filename,
          moduleApiVersion,
          {
            address: () => {
              let address: number
              if (_emnapi_create_env.length === 0) {
                // Older Wasm addons look up the filename through _emnapi_get_filename.
                address = _emnapi_create_env() as number
              } else {
                const filenamePtr = emnapiString.allocateUTF8(addonModule.filename)
                if (!filenamePtr) throw new Error('Failed to allocate env filename')
                address = _emnapi_create_env(to64('filenamePtr')) as number
              }
              from64('address')
              if (!address) {
                throw new Error('Failed to create env')
              }
              address += 8
              return address
            },
            deleteEnv: (ptr) => {
              _emnapi_delete_env((to64('ptr') as number) - (to64('8') as number))
            },
            setLastError,
            makeDynCall_vppp: (cb: Ptr) => makeDynCall('vppp', 'cb'),
            makeDynCall_vp: (cb: Ptr) => makeDynCall('vp', 'cb'),
            abort,
          },
          emnapiNodeBinding
        )
        let address = envObject.address
        if (constexpr('MEMORY64')) {
          makeSetValue('address - 8', NapiEnvOffset64.id, 'envObject.id', 'u32')
        } else {
          makeSetValue('address - 8', NapiEnvOffset32.id, 'envObject.id', 'u32')
        }
        return envObject
      })()

      const scope = emnapiCtx.openScope(envObject)
      try {
        envObject.callIntoModule((_envObject) => {
          const exports = addonModule.exports
          const env = envObject.address
          const exportsHandle = scope.add(exports)
          const napi_register_wasm_v1 = instance.exports.napi_register_wasm_v1 as Function
          const napiValue = napi_register_wasm_v1(to64('env'), to64('exportsHandle'))
          addonModule.exports = (!napiValue) ? exports : emnapiCtx.jsValueFromNapiValue(napiValue)!
        })
      } catch (e) {
        if (e !== 'unwind') {
          throw e
        }
      } finally {
        emnapiCtx.closeScope(envObject, scope)
      }
      addonModule.loaded = true
      delete addonModule.envObject
      return addonModule.exports
    }
  }
}

export var emnapiCtx: Context
export var emnapiEnv: Env
export var emnapiNodeBinding: NodeBinding
export var onCreateWorker: (info: { type: 'thread' | 'async-work'; name: string }) => any = undefined!
export var out: (str: string) => void
export var err: (str: string) => void

if (!ENVIRONMENT_IS_PTHREAD) {
  const context = options.context
  if (typeof context !== 'object' || context === null) {
    throw new TypeError("Invalid `options.context`. Use `import { getDefaultContext } from '@emnapi/runtime'`")
  }
  emnapiCtx = context
} else {
  emnapiCtx = options?.context

  const postMsg = typeof options.postMessage === 'function'
    ? options.postMessage
    : typeof postMessage === 'function'
      ? postMessage
      : undefined
  if (typeof postMsg !== 'function') {
    throw new TypeError('No postMessage found')
  }
  addonModule.postMessage = postMsg
}

if (typeof options.filename === 'string') {
  addonModule.filename = options.filename
}

if (typeof options.onCreateWorker === 'function') {
  onCreateWorker = options.onCreateWorker
}
if (typeof options.print === 'function') {
  out = options.print
} else {
  out = console.log.bind(console)
}
if (typeof options.printErr === 'function') {
  err = options.printErr
} else {
  err = console.warn.bind(console)
}

if ('nodeBinding' in options) {
  const nodeBinding = options.nodeBinding
  if (typeof nodeBinding !== 'object' || nodeBinding === null) {
    throw new TypeError('Invalid `options.nodeBinding`. Use @emnapi/node-binding package')
  }
  emnapiNodeBinding = nodeBinding
}

export var emnapiAsyncWorkPoolSize = 0
if ('asyncWorkPoolSize' in options) {
  if (typeof options.asyncWorkPoolSize !== 'number') {
    throw new TypeError('options.asyncWorkPoolSize must be a integer')
  }
  emnapiAsyncWorkPoolSize = options.asyncWorkPoolSize >> 0
  if (emnapiAsyncWorkPoolSize > 1024) {
    emnapiAsyncWorkPoolSize = 1024
  } else if (emnapiAsyncWorkPoolSize < -1024) {
    emnapiAsyncWorkPoolSize = -1024
  }
}
export var singleThreadAsyncWork = ENVIRONMENT_IS_PTHREAD ? false : (emnapiAsyncWorkPoolSize <= 0)

export function _emnapi_async_work_pool_size (): number {
  return Math.abs(emnapiAsyncWorkPoolSize)
}

addonModule.imports.env._emnapi_async_work_pool_size = _emnapi_async_work_pool_size

// ------------------------------ pthread -------------------------------

function emnapiAddSendListener (worker: any): boolean {
  if (!worker) return false
  if (worker._emnapiSendListener) return true
  const handler = function (e: any): void {
    const data = ENVIRONMENT_IS_NODE ? e : e.data
    const __emnapi__ = data.__emnapi__
    if (__emnapi__ && __emnapi__.type === 'async-send') {
      if (ENVIRONMENT_IS_PTHREAD) {
        const postMessage = addonModule.postMessage!
        postMessage({ __emnapi__ })
      } else {
        if (emnapiCtx?.isAborted?.()) return
        const { type, callback, data } = __emnapi__.payload
        const call = (): void => {
          if (emnapiCtx?.isAborted?.()) return
          makeDynCall('vp', 'callback')(data)
        }
        switch (type) {
          case 0:
            if (typeof emnapiCtx.scheduleImmediate === 'function') {
              emnapiCtx.scheduleImmediate(call)
            } else {
              emnapiCtx.features.setImmediate(call)
            }
            break
          case 1:
            if (typeof emnapiCtx.scheduleMicrotask === 'function') {
              emnapiCtx.scheduleMicrotask(call)
            } else {
              Promise.resolve().then(call)
            }
            break
          default: break
        }
      }
    }
  }
  const dispose = function (): void {
    if (ENVIRONMENT_IS_NODE) {
      worker.off('message', handler)
    } else {
      worker.removeEventListener('message', handler, false)
    }
    delete worker._emnapiSendListener
  }
  worker._emnapiSendListener = { handler, dispose }
  if (ENVIRONMENT_IS_NODE) {
    worker.on('message', handler)
  } else {
    worker.addEventListener('message', handler, false)
  }
  return true
}

addonModule.emnapi.addSendListener = emnapiAddSendListener

export var PThread = new ThreadManager(
  ENVIRONMENT_IS_PTHREAD
    ? {
        printErr: err,
        childThread: true
      }
    : {
        printErr: err,
        beforeLoad: (worker) => {
          emnapiAddSendListener(worker)
        },
        reuseWorker: options.reuseWorker,
        onCreateWorker: onCreateWorker as ThreadManagerOptionsMain['onCreateWorker']
      }
)

addonModule.PThread = PThread

export * from './addfunction'
