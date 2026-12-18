import fs from 'node:fs'
import path from 'node:path'

const originalNative = fs.realpathSync.native
const cwd = path.resolve('./')

fs.realpathSync.native = function patchedRealpathSyncNative(target, options) {
  if (typeof target === 'string' && path.resolve(target) === cwd) {
    const error = new Error(
      'EISDIR: illegal operation on a directory, realpath'
    )
    error.code = 'EISDIR'
    error.errno = -4058
    error.syscall = 'realpath'
    error.path = target
    throw error
  }
  return originalNative.call(fs.realpathSync, target, options)
}

export {}
