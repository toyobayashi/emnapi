import {
  ThreadMessageHandler,
  type ThreadMessageHandlerOptions,
  type LoadPayload,
  type WorkerMessageEvent,
  type WorkerMessageType
} from '@emnapi/wasi-threads'
import type { AddonModule } from './emnapi/index'
import type { InstantiatedAddonSource } from './load'

export type { ThreadMessageHandlerOptions, LoadPayload }

/** @public */
export interface MessageHandlerOptions extends ThreadMessageHandlerOptions {
  onLoad: (data: LoadPayload) => InstantiatedAddonSource | PromiseLike<InstantiatedAddonSource>
}

/** @public */
export class MessageHandler extends ThreadMessageHandler {
  public addonModule: AddonModule | undefined

  public constructor (options: MessageHandlerOptions) {
    if (typeof options.onLoad !== 'function') {
      throw new TypeError('options.onLoad is not a function')
    }
    const userOnError = options.onError
    super({
      ...options,
      onError: (err, type) => {
        if (typeof userOnError === 'function') {
          userOnError(err, type)
        } else {
          throw err
        }
      }
    })
    this.addonModule = undefined
  }

  protected override beforeReportError (_error: Error, _type: WorkerMessageType | 'async-worker-init'): void {
    const emnapi_thread_crashed = this.instance?.exports.emnapi_thread_crashed as () => void
    if (typeof emnapi_thread_crashed === 'function') {
      emnapi_thread_crashed()
    } /* else {
      tryWakeUpPthreadJoin(this.instance!)
    } */
  }

  public override instantiate (data: LoadPayload): InstantiatedAddonSource | PromiseLike<InstantiatedAddonSource> {
    const source = this.onLoad!(data) as InstantiatedAddonSource | PromiseLike<InstantiatedAddonSource>
    const then = (source as PromiseLike<InstantiatedAddonSource>).then
    if (typeof then === 'function') {
      return (source as PromiseLike<InstantiatedAddonSource>).then((result) => {
        this.setAddonModule(result)
        return result
      })
    }
    this.setAddonModule(source as InstantiatedAddonSource)
    return source
  }

  private setAddonModule (source: InstantiatedAddonSource): void {
    this.addonModule = source.addonModule
  }

  public override handle (e: WorkerMessageEvent): void {
    super.handle(e)
    if (e?.data?.__emnapi__) {
      const type = e.data.__emnapi__.type
      const payload = e.data.__emnapi__.payload
      try {
        if (type === 'async-worker-init') {
          this.handleAfterLoad(e, () => {
            this.addonModule!.initWorker(payload.arg, payload.func)
          })
        }
      } catch (err) {
        this.reportError(err, 'async-worker-init')
      }
    }
  }
}

// function tryWakeUpPthreadJoin (instance: WebAssembly.Instance): void {
//   // https://github.com/WebAssembly/wasi-libc/blob/574b88da481569b65a237cb80daf9a2d5aeaf82d/libc-top-half/musl/src/thread/pthread_join.c#L18-L21
//   const pthread_self = instance.exports.pthread_self as () => number
//   const memory = instance.exports.memory as WebAssembly.Memory
//   if (typeof pthread_self === 'function') {
//     const selfThread = pthread_self()
//     if (selfThread && memory) {
//       // https://github.com/WebAssembly/wasi-libc/blob/574b88da481569b65a237cb80daf9a2d5aeaf82d/libc-top-half/musl/src/internal/pthread_impl.h#L45
//       const detatchState = new Int32Array(memory.buffer, selfThread + 7 * 4 /** detach_state */, 1)
//       Atomics.store(detatchState, 0, 0)
//       Atomics.notify(detatchState, 0, Infinity)
//     }
//   }
// }
