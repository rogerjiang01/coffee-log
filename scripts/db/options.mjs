// db:check 與 db:push 共用的實際環境。測試不經過這裡。

import path from 'node:path'
import { BACKUP_ROOT, ROOT, run } from '../backup/exec.mjs'

export const options = {
  repo: ROOT,
  backupRoot: BACKUP_ROOT,
  // tmp-screenshots/ 在 .gitignore 裡，切換分支時會留著
  stateFile: path.join(ROOT, 'tmp-screenshots/.db-check.json'),
  now: () => new Date(),
  run,
  sleep: ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  log: line => console.log(line),
  platform: process.platform,
}
