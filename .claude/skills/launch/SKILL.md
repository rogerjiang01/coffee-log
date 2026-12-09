---
name: launch
description: 把 redesign 上線到正式站（合併到 main、寫上線紀錄、檢查、push main、確認正式站、合回 redesign）。只在使用者叫用 /launch 時執行。
argument-hint: <origin/main 的雜湊> <redesign 的雜湊>
disable-model-invocation: true
---

# 上線流程

**只有我明確允許時才照做。** 這是 2026-11-30 起固定的做法（2026-12-01 寫進來；2026-12-09 從 CLAUDE.md 搬成這個 skill）。
這個 skill 設成只能由我叫用（`disable-model-invocation`），**叫用 `/launch` 就是允許這一次上線**；同一則訊息裡另外寫的指示照做。

這一次的兩個雜湊：

- `origin/main`：**$0**
- `redesign`：**$1**

少了任何一個，或看起來不是 commit 雜湊，就停下來問，不要自己去查來補。

1. **前提確認**：`origin/main` 與 `redesign` 的雜湊是我給的那兩個（$0、$1），工作區乾淨。任何一項不對就停
2. **合併**：合併訊息寫在檔案裡，放 `tmp-screenshots/`，不 commit。用 `git merge --no-ff redesign -F <檔案>`，**不要用 `-F -`**
   - **合併訊息由你整理**，來源是兩樣：
     - `git log --format='%h %s%n%b' $0..$1` 這一段的每一個 commit
     - `tmp-screenshots/reports/` 裡的回報：**第一行列的 commit 短碼落在 $0..$1 裡的那幾份**（第一行是「沒有 commit」的不算）。
       回報是 2026-12-09 才開始寫的，更早的 commit 沒有回報，只看 commit 訊息與 diff
   - 格式照 2026-12-09 那一次（`0c9d52d`）：
     ```
     <這次的主題>上線

     介面：
     - 使用者看得到的改變，一項一行。畫面不變的也寫（例如「……改成 token，畫面不變」）

     工程：
     - 測試、驗證工具、規範與文件的改變，一項一行

     <migration 有沒有>。<package.json 改了什麼、相依套件有沒有變>。<viewport 和 manifest 有沒有變，主畫面的 App 要不要重加>。
     ```
     沒有介面的改變就不寫「介面：」那一段，反過來也一樣。用詞照 `docs/04-詞彙表.md`
   - 最後一段的每一句都要**用 diff 核對過**再寫：`git diff --stat $0 $1 -- supabase vercel.json nuxt.config.ts public/manifest.webmanifest pnpm-lock.yaml app.vue package.json`
     （`supabase/` 有差異就是有 migration，照最下面那一段先停下來報告）
   - 合併訊息最後照常加上 commit 的署名行
3. **上線紀錄**：合併後在 main 上 commit——`docs/改版紀錄/上線準備.md` 新增這一次（日期、merge commit、上線前的正式站 commit、
   回退方式、主畫面的 App 要不要重加），並把 CLAUDE.md「開發階段」開頭的「最近一次上線」換成這一次
4. **檢查**：合併後的 main 跑 `pnpm typecheck`、`pnpm test`、`pnpm build`（正式建置），都過才 push。
   「上線前拿掉」的標記會在這裡的 `pnpm test` 擋下
5. **只 push main 一次**，合併與上線紀錄一起推：這樣回退時，前一筆部署就是上線前的版本。
   （push main 會跳出確認：那是 `.claude/settings.json` 的 ask 規則，預期中的）
6. **正式站確認**：這次新增或改動的檔案回 200，或 curl 正式站的 JS／CSS，找只在新版出現的字串；
   `x-vercel-id` 的函式區域是 `hnd1`（要看頁面的，靜態檔不經過 function）。不改 Vercel 設定
7. **把 main 合回 redesign，push redesign**

有 migration 時，`db push` 之前的報告、備份與前後的權限盤點照 CLAUDE.md「工作方式」。

做完照 CLAUDE.md「工作方式」回報，回報全文另外寫成 `tmp-screenshots/reports/` 底下的檔案。回報要有 merge commit、上線紀錄的 commit、正式站確認的結果，然後停下來。
