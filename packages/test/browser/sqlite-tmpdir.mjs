import { makeDirectory } from './sqlite-fs.mjs'

export const path = '/sqlite-tests'
let initialized = false
export function refresh () {
  if (initialized) return
  initialized = true
  makeDirectory(path)
}
export default { path, refresh }
