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
]

// ── 320 寬：表單的點選範圍超出卡片與視窗，被卡片裁掉（頁面不會橫向捲動，scrollWidth 看不到）
KNOWN.push(
  {
    check: '橫向溢出', match: /^(新增紀錄|編輯紀錄) .* 320：div\.rating-track\.flex「(酸質|甜感|醇厚|苦味)」超出視窗 4px，被 div\.app-card\.app-card--lg 裁掉$/, count: 32,
    date: '2026-12-02', spec: '《03》§4.3 五點強度選擇器', pending: true,
    reason: '強度的軌道是 5 格 44px 的點選範圍、右邊外推 13px，320 寬時超出視窗 4px（IntensityDisplay 的註解記過「表單在 320px 時軌道會超出卡片」）。四項 × 八個有記錄表單的狀態',
  },
  {
    check: '橫向溢出', match: /^(新增紀錄|編輯紀錄) .* 320：div\.star-track\.flex「評分」超出視窗 8px，被 div\.app-card\.app-card--pill 裁掉$/, count: 8,
    date: '2026-12-02', spec: '《03》§4.1 表單輸入', pending: true,
    reason: '2026-12-02 shots 新發現：表單的星等（StarRating）在 320 寬時點選範圍超出視窗 8px、被單列卡片裁掉。八個有記錄表單的狀態',
  },
)
