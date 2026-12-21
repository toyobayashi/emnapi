import childProcess from 'child_process'

export class ChildProcessError extends Error {
  constructor (message, code) {
    super(message)
    this.code = code
    this.name = 'ChildProcessError'
  }
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string=} cwdPath
 * @param {'inherit' | 'pipe' | 'ignore'=} stdio
 * @returns {Promise<void> & { cp: import('child_process').ChildProcess }}
 */
export function spawn (command, args, cwdPath, stdio, env) {
  const argsString = args.map(a => a.indexOf(' ') !== -1 ? ('"' + a + '"') : a).join(' ')
  const cwd = cwdPath || process.cwd()
  console.log(`[spawn] ${cwd}${process.platform === 'win32' ? '>' : '$'} ${command} ${argsString}`)
  const cp = childProcess.spawn(command, args, {
    env: env || process.env,
    cwd,
    stdio: stdio || 'inherit',
    shell: command.endsWith('.bat') || command.endsWith('.bat"')
  })
  const p = new Promise((resolve, reject) => {
    cp.once('exit', (code, reason) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new ChildProcessError(
          `Child process exit: ${code}. Reason: ${reason}\n\n${command} ${argsString}\n`,
          code
        ))
      }
    })
  })
  p.cp = cp
  return p
}

export function spawnSync (command, args, cwdPath) {
  const argsString = args.map(a => a.indexOf(' ') !== -1 ? ('"' + a + '"') : a).join(' ')
  const cwd = cwdPath || process.cwd()
  console.log(`[spawn] ${cwd}${process.platform === 'win32' ? '>' : '$'} ${command} ${argsString}`)
  const result = childProcess.spawnSync(command, args, {
    env: process.env,
    cwd
  })
  if (result.status) {
    throw new ChildProcessError(
      `Child process exit: ${result.status}. Reason: ${result.signal}\n\n${command} ${argsString}\n`,
      result.status
    )
  }
  if (result.error) {
    throw result.error
  }
  return result
}
