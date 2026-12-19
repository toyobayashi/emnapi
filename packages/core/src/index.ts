export { createAddonModule } from './emnapi/index'
export {
  loadAddon,
  loadAddonSync,
  instantiateAddon,
  instantiateAddonSync
} from './load'

export { MessageHandler } from './worker'

declare const __VERSION__: string
export const version = __VERSION__

export type {
  PointerInfo,
  InitOptions,
  AddonModule,
  NodeBinding,
  CreateWorkerInfo,
  BaseCreateOptions,
  CreateOptions,
  PluginContext,
  EmnapiPlugin,
  PluginFactory
} from './emnapi/index'

export type {
  LoadOptions,
  InstantiateOptions,
  LoadedSource,
  InstantiatedAddonSource
} from './load'

export type {
  MessageHandlerOptions
} from './worker'

export type {
  InputType
} from './util'

export * from '@emnapi/wasi-threads'
