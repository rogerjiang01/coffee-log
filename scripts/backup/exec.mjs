// pnpm backup、db:check、db:push 共用：專案的位置、備份放在哪裡、怎麼執行外部指令。

import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const BACKUP_ROOT = path.join(os.homedir(), 'Laeta-backups')

export function run(command, args, { capture = false, quiet = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    // stdin 接著終端機：supabase 可能會問資料庫密碼
    stdio: quiet ? 'ignore' : ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
  })
  // 指令不存在、被中斷時 status 是 null，也算失敗
  return { code: result.status, stdout: result.stdout ?? '' }
}
