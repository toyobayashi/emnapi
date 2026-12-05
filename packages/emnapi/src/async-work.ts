import { makeDynCall } from 'emscripten:parse-tools'
import { emnapiEnv } from 'emnapi:shared'

declare var emnapiCtx: Context
declare var emnapiNodeBinding: NodeBinding | undefined
declare var emnapiAsyncWorkPoolSize: number

export interface AsyncWork {
  id: number
  resource: object
  asyncId: number
  triggerAsyncId: number
  env: napi_env
  data: number
  execute: number
  complete: number
  /**
   * 0: not started
   * 1: queued
   * 2: started
   * 3: completed
   * 4: canceled
  */
  status: 0 | 1 | 2 | 3 | 4
}

/**
 * @__deps $emnapiCtx
 * @__deps $emnapiEnv
 * @__deps $emnapiNodeBinding
 * @__deps $emnapiAsyncWorkPoolSize
 * @__postset
 * ```
 * emnapiAWST.init();
 * ```
 */
export var emnapiAWST = {
  idGen: {} as unknown as {
    nextId: number
    list: number[]
    listHead: number
    generate: () => number
    reuse: (id: number) => void
  },
  values: [undefined] as unknown as AsyncWork[],
  queued: new Set<number>(),
  pending: [] as number[],
  pendingHead: 0,

  init: function () {
    const idGen = {
      nextId: 1,
      list: [] as number[],
      listHead: 0,
      generate: function (): number {
        let id: number
        if (idGen.listHead < idGen.list.length) {
          id = idGen.list[idGen.listHead++]
          if (idGen.listHead === idGen.list.length) {
            idGen.list.length = 0
            idGen.listHead = 0
          }
        } else {
          id = idGen.nextId
          idGen.nextId++
        }
        return id
      },
      reuse: function (id: number) {
        if (idGen.listHead >= 1024 && idGen.listHead * 2 >= idGen.list.length) {
          idGen.list.splice(0, idGen.listHead)
          idGen.listHead = 0
        }
        idGen.list.push(id)
      }
    }
    emnapiAWST.idGen = idGen
    emnapiAWST.values = [undefined!]
    emnapiAWST.queued = new Set<number>()
    emnapiAWST.pending = []
    emnapiAWST.pendingHead = 0
  },

  create: function (env: napi_env, resource: object, resourceName: string, execute: number, complete: number, data: number): number {
    let asyncId = 0
    let triggerAsyncId = 0
    if (emnapiNodeBinding) {
      const asyncContext = emnapiNodeBinding.node.emitAsyncInit(resource, resourceName, -1)
      asyncId = asyncContext.asyncId
      triggerAsyncId = asyncContext.triggerAsyncId
    }

    const id = emnapiAWST.idGen.generate()
    emnapiAWST.values[id] = {
      env,
      id,
      resource,
      asyncId,
      triggerAsyncId,
      status: 0,
      execute,
      complete,
      data
    }
    return id
  },

  callComplete: function (work: AsyncWork, status: napi_status): void {
    if (emnapiCtx?.isAborted?.()) return
    const complete = work.complete
    const env = work.env
    const data = work.data
    const callback = (): void => {
      if (!complete) return
      const envObject = emnapiEnv
      const scope = emnapiCtx.openScope(envObject)
      try {
        (envObject as NodeEnv).callbackIntoModule(true, () => {
          makeDynCall('vpip', 'complete')(env, status, data)
        })
      } finally {
        emnapiCtx.closeScope(envObject, scope)
      }
    }

    if (emnapiNodeBinding) {
      emnapiNodeBinding.node.makeCallback(work.resource, callback, [], {
        asyncId: work.asyncId,
        triggerAsyncId: work.triggerAsyncId
      })
    } else {
      callback()
    }
  },

  queue: function (id: number): void {
    const work = emnapiAWST.values[id]
    if (!work) return
    if (work.status === 0) {
      work.status = 1
      if (emnapiAWST.queued.size >= (Math.abs(emnapiAsyncWorkPoolSize) || 4)) {
        if (emnapiAWST.pendingHead >= 1024 && emnapiAWST.pendingHead * 2 >= emnapiAWST.pending.length) {
          emnapiAWST.pending.splice(0, emnapiAWST.pendingHead)
          emnapiAWST.pendingHead = 0
        }
        emnapiAWST.pending.push(id)
        return
      }
      emnapiAWST.queued.add(id)
      const env = work.env
      const data = work.data
      const execute = work.execute
      work.status = 2
      emnapiCtx.features.setImmediate(() => {
        if (emnapiCtx?.isAborted?.()) return
        makeDynCall('vpp', 'execute')(env, data)
        emnapiAWST.queued.delete(id)
        work.status = 3

        if (emnapiCtx?.isAborted?.()) return
        emnapiCtx.features.setImmediate(() => {
          if (emnapiCtx?.isAborted?.()) return
          emnapiAWST.callComplete(work, napi_status.napi_ok)
        })

        if (emnapiAWST.pendingHead < emnapiAWST.pending.length) {
          const nextWorkId = emnapiAWST.pending[emnapiAWST.pendingHead++]
          if (emnapiAWST.pendingHead === emnapiAWST.pending.length) {
            emnapiAWST.pending.length = 0
            emnapiAWST.pendingHead = 0
          }
          emnapiAWST.values[nextWorkId].status = 0
          emnapiAWST.queue(nextWorkId)
        }
      })
    }
  },

  cancel: function (id: number): napi_status {
    const index = emnapiAWST.pending.indexOf(id, emnapiAWST.pendingHead)
    if (index !== -1) {
      const work = emnapiAWST.values[id]
      if (work && (work.status === 1)) {
        work.status = 4
        emnapiAWST.pending.splice(index, 1)
        if (emnapiAWST.pendingHead === emnapiAWST.pending.length) {
          emnapiAWST.pending.length = 0
          emnapiAWST.pendingHead = 0
        }

        emnapiCtx.features.setImmediate(() => {
          if (emnapiCtx?.isAborted?.()) return
          emnapiAWST.callComplete(work, napi_status.napi_cancelled)
        })

        return napi_status.napi_ok
      } else {
        return napi_status.napi_generic_failure
      }
    }
    return napi_status.napi_generic_failure
  },

  remove: function (id: number): void {
    const work = emnapiAWST.values[id]
    if (!work) return
    if (emnapiNodeBinding) {
      emnapiNodeBinding.node.emitAsyncDestroy({
        asyncId: work.asyncId,
        triggerAsyncId: work.triggerAsyncId
      })
    }
    emnapiAWST.values[id] = undefined!
    emnapiAWST.idGen.reuse(id)
  }
}
