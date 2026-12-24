// 備份正式庫與照片（2026-12-24）。**只在 Roger 的 Mac 執行**：要先 supabase login、supabase link，還要 Docker（OrbStack）。
//
// 用法（在專案根目錄）：
//   pnpm backup
//   pnpm backup --if-older 7    上次完成的備份超過 7 天才備份；這台電腦沒有登入 Supabase 時跳過、結束碼 0（/launch 用）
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

import { backup, backupIfOlder } from './backup.mjs'
import { BACKUP_ROOT, run } from './exec.mjs'

process.umask(0o077)

const args = process.argv.slice(2)
const options = { root: BACKUP_ROOT, now: new Date(), run, log: line => console.log(line) }
const days = args[0] === '--if-older' ? Number(args[1]) : null

if (args.length && !(args.length === 2 && Number.isInteger(days) && days > 0)) {
  console.log('用法：pnpm backup，或 pnpm backup --if-older <天數>')
  process.exitCode = 1
}
else {
  const { ok } = days ? backupIfOlder({ ...options, days }) : backup(options)
  process.exitCode = ok ? 0 : 1
}
