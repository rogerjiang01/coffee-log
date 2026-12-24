// 把 migration 套用到正式庫，再跑兩支權限盤點。**會改正式資料庫**：.claude/settings.json 的 ask 規則一定會先問 Roger。
//
// 用法（在專案根目錄，pnpm db:check 通過之後 1 小時內）：
//   pnpm db:push <PR 號碼>
//
// 最後一行只有兩種：「可以合併 PR #N」，或「不要合併：<原因>」。盤點有列時停下，不修正也不回退。
// 一次檢查只能推一次，要再推就重新執行 pnpm db:check。

import { push } from './db.mjs'
import { options } from './options.mjs'

process.exitCode = push({ ...options, pr: process.argv[2] }).ok ? 0 : 1
