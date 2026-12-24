// 備份正式庫與照片（2026-12-24）。**只在 Roger 的 Mac 執行**：要先 supabase login、supabase link，還要 Docker（OrbStack）。
//
// 用法（在專案根目錄）：
//   pnpm backup
//
// 做什麼：從 linked 專案匯出 roles.sql、schema.sql、data.sql，再下載 bean-photos、brew-photos 兩個 bucket，
// 存到 ~/Laeta-backups/<日期>/。同一天已經有了就加上時間，不覆蓋。只讀正式庫，不改任何東西。
//   - 進行中的資料夾名稱結尾是「-未完成」，全部成功才改成正式的名稱
//   - 任何一步失敗就停下來、結束碼 1
//   - **備份含電子郵件與加密過的密碼**：檔案只有自己讀得到（umask 077），目標在任何 git repo 裡面時拒絕執行
//   - 備份成功後，列出超過 90 天的資料夾、提醒手動刪除（隱私說明寫了最多保留 90 天）。**只列出，不自動刪**
//   - 第一次執行時 supabase 會先下載 Postgres 的 Docker image，要等一下
//
// 備份裡沒有的：auth 與 storage 兩個 schema 的結構（data.sql 有它們的資料）。註冊時建立 profile 的 trigger、
// Storage 的 policy 都在 supabase/migrations/，還原到新專案時要另外套用。migration 的執行紀錄也不在裡面。

import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { backup } from './backup.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

process.umask(0o077)

const { ok } = backup({
  root: path.join(os.homedir(), 'Laeta-backups'),
  now: new Date(),
  log: line => console.log(line),
  run(command, args, { capture = false, quiet = false } = {}) {
    const result = spawnSync(command, args, {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      // stdin 接著終端機：supabase 可能會問資料庫密碼
      stdio: quiet ? 'ignore' : ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
    })
    // 指令不存在、被中斷時 status 是 null，也算失敗
    return { code: result.status, stdout: result.stdout ?? '' }
  },
})
process.exitCode = ok ? 0 : 1
