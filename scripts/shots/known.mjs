// pnpm shots 執行期檢查的已知例外（2026-12-02）。規則和 tests/helpers/rule.mjs 相同：
// 每一條寫 check（哪一項檢查）、match（比對「頁面 狀態 寬：內容」）、count（放行幾處）、date、reason、spec（《03》或《04》的章節）。
// 規範沒有明確允許、等使用者決定的加 pending: true。完整跑一次時，數量對不上或已經用不到都算失敗（--only 時不比數量）。

export const KNOWN = [
  // ── 刻意模擬的失敗：狀態本身就是要看失敗時的畫面，瀏覽器會在 console 記下那一個失敗的請求
  {
    check: 'console 錯誤', match: /^紀錄詳情 提示 分享建立失敗 (390|320)：Failed to load resource: the server responded with a status of 500/, count: 2,
    date: '2026-12-02', spec: '《03》§4.13 分享的提示', reason: '這個狀態讓假 Supabase 的 create_brew_share 回 500，截的就是「分享建立失敗」的提示',
  },
  {
    check: 'console 錯誤', match: /^登入 帳密錯誤 (390|320)：Failed to load resource: the server responded with a status of 400/, count: 2,
    date: '2026-12-02', spec: '《03》§5.3 錯誤訊息', reason: '這個狀態讓登入回 400（帳號或密碼錯誤），截的就是那一則錯誤',
  },
  {
    check: 'console 錯誤', match: /^重設密碼 (?:驗證碼錯誤|新舊密碼相同) (390|320)：Failed to load resource: the server responded with a status of (403|422)/, count: 4,
    date: '2026-12-22', spec: '《03》§6.1 忘記密碼', reason: '這兩個狀態讓驗證回 403、更新密碼回 422，截的就是那一則錯誤',
  },
  {
    check: 'console 錯誤', match: /^(?:新增|編輯)豆子 辨識錯誤 (?:未偵測到豆袋|服務暫時無法使用|無法辨識文字|已達每日上限) (390|320)：Failed to load resource: the server responded with a status of (422|429|503)/, count: 8,
    date: '2026-12-10', spec: '《03》§4.26 拍豆袋辨識的錯誤', reason: '這四個狀態讓假的辨識 API 回 422／503／429，截的就是那一則錯誤與按鈕',
  },
  {
    check: 'console 錯誤', match: /^編輯器材 儲存失敗 (390|320)：Failed to load resource: the server responded with a status of 500/, count: 2,
    date: '2026-12-21', spec: '《03》§3「器材頁的 ✓」', reason: '這個狀態把 user_equipment 的修改擋成 500，截的就是表單最上面的「儲存失敗：…」',
  },
  // ── 刻意停在過渡中間：收合區的內容本來就被裁掉一部分
  {
    check: '橫向溢出', match: /^新增紀錄 濾紙與分享壺 (?:展開|收合)到一半 (390|320)：div\.form-row\.card-pad-x「(?:濾紙|分享壺)選填」被 div\.collapsible__content 裁掉：超出下緣/, count: 6,
    date: '2026-12-21', spec: '《03》§4.2 收合區的過渡',
    reason: '這兩個狀態把高度的過渡停在一半，截的就是裁到一半的樣子（看圓角與裁切）。過渡跑完時沒有裁切：「濾紙與分享壺 展開」「展開再收合」都沒有這一條',
  },
]

