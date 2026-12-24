---
name: db-push
description: 把一個 PR 的 migration 套用到正式資料庫（檢查、備份、套用、權限盤點），最後說能不能合併。只在使用者叫用 /db-push 時執行。
argument-hint: <PR 號碼>
disable-model-invocation: true
allowed-tools: Bash(git status *) Bash(git branch --show-current) Bash(git rev-parse *) Bash(git fetch origin *) Bash(git checkout --detach *) Bash(git switch *) Bash(git grep *) Bash(gh pr view *)
---

# 套用資料庫改動

**只在 Roger 的 Mac 執行，而且只能由我叫用**（`disable-model-invocation`）。雲端的 thread 不能碰資料庫：在雲端就停下來說明，什麼都不做。

這一次的 PR：**#$0**。沒有給、或不是數字，就停下來問，不要自己去查來補。

**不合併 PR，不改 migration，不修正也不回退資料庫。** 每一個指令單獨執行，不要用 `&&` 串起來，也不要接 `| tail`：權限規則看的是整行指令，輸出也要看得到全部。

1. **確認工作區乾淨**：`git status --porcelain` 沒有任何輸出。有的話停下來，列出是哪些檔案，不要 stash
   - 記下現在的分支：`git branch --show-current`。是空的（不在分支上）就記 `git rev-parse HEAD`
2. **切到 PR 的最新 commit**
   - `gh pr view $0 --json state,title,headRefOid,baseRefName`。`state` 不是 `OPEN` 就停下來告訴我
   - `git fetch origin pull/$0/head`，再 `git checkout --detach <headRefOid>`
   - 確認這個 commit 有這套工具：`git grep -c "db:push" HEAD -- package.json .claude/settings.json` 要列出**兩個檔案**。
     少一個就是 PR 的分支比這個指令舊：跳到第 6 步，告訴我先把 redesign 合進那個 PR。
     **不要改用 `supabase db push`**，那個版本的權限設定也不會先問我
3. **檢查**：`pnpm db:check`（逾時設 10 分鐘，備份要下載照片）
   - 說「沒有要套用的 migration」：跳到第 6 步，回報沒有要套用的，沒有備份
   - 有不可逆的操作：跳到第 6 步，照 CLAUDE.md「含不可逆操作的 migration」寫那三項報告。**這種 PR 不能用這個指令套用**
   - 其他沒有通過的：跳到第 6 步，回報原因
4. **顯示摘要**：把 `✔ 檢查通過` 之後的內容原樣貼在訊息裡，不超過五行。**先貼出來，再執行下一步**，我按允許之前要看得到
5. **套用**：`pnpm db:push $0`（逾時設 10 分鐘）。會跳出確認，那是 `.claude/settings.json` 的 ask 規則，預期中的
   - 我按了拒絕：不要再試，跳到第 6 步，回報沒有套用
   - 最後說「不要合併」：停下來回報，**不要自己修正、重跑或回退**
6. **切回原本的分支**：`git switch <第 1 步的分支>`（原本不在分支上就 `git checkout --detach <commit>`）。前面不論成功或失敗都要做

## 回報

照 CLAUDE.md「工作方式」，全文另外寫成 `tmp-screenshots/reports/` 底下的檔案（這一輪沒有 commit）。要有：

- 套用了哪幾支、備份在哪裡、推之前與推之後的盤點各幾列（有列的話列出內容）
- 現在在哪個分支
- **最後一行照抄 `db:push` 的結論**：「可以合併 PR #$0」，或「不要合併：<原因>」。結束碼不是 0 時 pnpm 會在後面多印一行 `ELIFECYCLE`，那一行不算。
  沒有執行 `db:push` 時，最後一行寫「不要合併：<原因>」；沒有要套用的 migration 時寫「PR #$0 沒有要套用的 migration，資料庫這邊不影響合併」
