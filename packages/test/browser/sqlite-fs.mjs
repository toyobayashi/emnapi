import fs from './fs.mjs'
let emscriptenFS
export function setSQLiteFS (value) {
  if (!value) throw new Error('SQLite Emscripten filesystem is unavailable')
  emscriptenFS = value
}
export function makeDirectory (path) {
  if (emscriptenFS) emscriptenFS.mkdir(path)
  else fs.mkdirSync(path, { recursive: true })
}
export function existsSync (path) {
  return emscriptenFS ? emscriptenFS.analyzePath(path).exists : fs.existsSync(path)
}
export function writeFileSync (path, data, options) {
  if (emscriptenFS) emscriptenFS.writeFile(path, data, options)
  else fs.writeFileSync(path, data, options)
}
