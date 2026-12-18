import { Volume, createFsFromVolume } from 'memfs-browser'

const fs = createFsFromVolume(Volume.fromJSON({ '/': null }))

// memfs-browser checks read access when opening a file but does not check
// write access for O_RDWR. WASI passes numeric flags to openSync.
const openSync = fs.openSync.bind(fs)
fs.openSync = (path, flags, ...args) => {
  if (typeof flags === 'number' &&
      ((flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) ||
       (flags & fs.constants.O_TRUNC))) {
    let stat
    try {
      stat = fs.statSync(path)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (stat && !(stat.mode & 0o222)) {
      throw Object.assign(new Error('EACCES: permission denied, open ' + path), {
        code: 'EACCES', errno: -13, syscall: 'open', path
      })
    }
  }
  return openSync(path, flags, ...args)
}

export const existsSync = fs.existsSync.bind(fs)
export const readFileSync = fs.readFileSync.bind(fs)
export default fs
