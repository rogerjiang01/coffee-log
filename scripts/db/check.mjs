// 套用資料庫改動之前的檢查與備份。**只讀正式庫，不改任何東西。** 只在 Roger 的 Mac 執行。
//
// 用法（在專案根目錄）：
//   pnpm db:check
//
// 依序：列出還沒套用的 migration（沒有就結束，不備份）→ 找不可逆的操作（有就停）→ 確認 OrbStack 有開 →
// 備份（同 pnpm backup）→ 跑兩支權限盤點 → 印摘要。任何一步沒過就停下來、結束碼 1。
// 通過的結果記在 tmp-screenshots/.db-check.json，1 小時內、migration 檔案沒有變動時 pnpm db:push 才能執行。

import { check } from './db.mjs'
import { options } from './options.mjs'

process.umask(0o077)
process.exitCode = check(options).ok ? 0 : 1
