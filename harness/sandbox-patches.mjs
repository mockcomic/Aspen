// File-sandbox shims for running vite/rolldown/vitest inside this session.
//
// vite's windowsSafeRealPathSync optimizes itself by spawning `net use` with
// piped stdio; the file sandbox denies named pipes, so that spawn throws
// EPERM and every config resolve fails. vite ships its own escape hatch:
// when fs.realpathSync.native throws EISDIR for the cwd probe, it falls back
// to plain fs.realpathSync and never spawns. These patches trip that hatch.
//
// Import this module BEFORE vite/vitest so the fs patch is in place.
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
