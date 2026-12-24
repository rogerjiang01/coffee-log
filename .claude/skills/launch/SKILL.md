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

0. **備份**（2026-12-24）：`pnpm backup --if-older 7`（逾時設 10 分鐘）。上次完成的備份超過 7 天才會備份，沒超過就什麼都不做
   - 說「跳過備份：這台電腦沒有登入 Supabase」（例如雲端）：照常往下做，**回報裡寫這次沒有備份與原因**
   - 說「Docker 沒有在執行」：`open -a OrbStack`，等 `docker info` 成功再執行一次
   - 其他的備份失敗：停下來回報，不要上線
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
   - **實機測試**：叫用 `/launch` 的那則訊息裡附了 iPhone 看過的結果，就照寫進這一次的紀錄（看的是哪個網址、看了什麼、結果）；
     **沒有附就寫「沒有實機測試紀錄」**，不要停下來等
   - **回退方式一律寫成「倒著還原」**：先還原上線紀錄，再還原合併。照這個寫（`<…>` 換成這一次的值）：
     ````
     **出問題時怎麼退回**（合併前的 main 就是上線前的正式站；<有沒有 migration、資料庫要不要動>）：

     1. **最快：Vercel 的 Instant Rollback**。在 Deployments 找到 commit `<上線前的正式站 commit>` 的那一筆 Production 部署，選「Instant Rollback」
     2. **git 這一邊：倒著還原，先還原上線紀錄、再還原合併**
        ```bash
        git checkout main
        git revert <上線紀錄的 commit>
        git revert -m 1 <merge commit>
        git push deploy main
        git fetch origin
        ```
        第一步做完，main 的內容就和合併當下完全相同，所以第二步不會衝突；「最近一次上線」也會跟著退回上一次，正好是退回後的實際狀態。
        做完之後 `git diff <上線前的正式站 commit>` 應該沒有任何輸出。
        之後要再上線：**先還原「還原合併」的那個 commit**（`git revert <它>`），再繼續改；直接再 merge 一次 redesign，git 會認為那些 commit 已經合併過、什麼都不帶
     ````
     **上線紀錄的 commit 寫不進自己的雜湊**（commit 之前還不知道）。紀錄裡的 `<上線紀錄的 commit>` 寫成
     「merge 之後 main 上的下一個 commit，用 `git log --first-parent --reverse --format=%h <merge commit>..origin/main | head -1` 查」，
     實際的雜湊寫在回報裡。CLAUDE.md「最近一次上線」那一行同樣這樣處理
   - 只適用於退回**最近一次**上線：之後 main 上還有別的 commit 的話，要先處理那些
4. **檢查**：合併後的 main 跑 `pnpm typecheck`、`pnpm test`、`pnpm build`（正式建置），都過才 push。
   「上線前拿掉」的標記會在這裡的 `pnpm test` 擋下
   - **再跑一次全套的 `pnpm shots --no-build`**（沿用剛才的建置，約 11 分鐘，2026-12-22）：平常每一輪只截改到的狀態，整站的檢查在這裡補。
     有沒過的就停下來回報，不要 push。**上一次全套之後沒有改畫面就跳過**，回報裡寫跳過與那一次的 commit：
     上一次全套是 `tmp-screenshots/shots/<commit 短碼>/`（資料夾裡是全部的狀態，不是 `--only` 的幾張），
     `git diff --stat <那個 commit> HEAD -- components pages composables utils plugins middleware assets public app.vue error.vue nuxt.config.ts` 沒有輸出就是沒有改畫面
5. **只 push main 一次**，合併與上線紀錄一起推：這樣回退時，前一筆部署就是上線前的版本。
   **main 一律走 `deploy` 這個 remote**：`git push deploy main`，推完 `git fetch origin`（`origin/main` 才會跟著更新，第 6、7 步與回退的查詢都看它）
   （push main 會跳出確認：那是 `.claude/settings.json` 的 ask 規則，預期中的）
   - `deploy` 是只屬於這個 repo 的 deploy key（`~/.ssh/coffee-log-deploy`，ssh 的 Host 別名 `github-coffee-log-deploy`，2026-12-10）。
     GitHub 保護 main 的規則（protect-main）只讓這把 key 略過，規則改好之後 `origin`（https，用使用者的帳號）推 main 會被擋，雲端的 thread 也是用帳號推，所以同樣被擋
   - 被拒絕時不要改用 `origin` 推，也不要改 GitHub 的規則：停下來回報錯誤訊息
6. **正式站確認**：正式站是 **`https://laeta.tw`**。這次新增或改動的檔案回 200，或 curl 正式站的 JS／CSS，找只在新版出現的字串；
   `x-vercel-id` 的函式區域是 `hnd1`（要看頁面的，靜態檔不經過 function。`/` 沒登入會 302，看 `/login`）。不改 Vercel 設定
   - **字串要在 CSS 檔與頁面 HTML 兩邊都找**：全站樣式（例如 `assets/css/tokens.css`）建置時會內嵌進頁面 HTML 的 `<style>`，
     不在 `_nuxt/*.css` 裡。2026-12-09 的 `--crop-scrim` 就只在 `/login` 的 HTML（與入口 JS）裡找得到，CSS 檔裡沒有。
     可以先在本機的 `.output/` 用 `grep -rl` 找那個字串落在哪個檔案，再去正式站對應的地方找
   - push 之後部署要一點時間（2026-12-09 約 30 秒）。還是舊版時等一下再查，不要當成失敗
7. **把 main 合回 redesign，push redesign**

有 migration 時，正常情況在合併 PR 之前就用 `/db-push` 套用過了（報告、備份與前後的權限盤點照 CLAUDE.md「工作方式」）。確認不了有沒有套用就停下來問我，不要在上線途中套用。

做完照 CLAUDE.md「工作方式」回報，回報全文另外寫成 `tmp-screenshots/reports/` 底下的檔案。回報要有 merge commit、上線紀錄的 commit、正式站確認的結果，然後停下來。
