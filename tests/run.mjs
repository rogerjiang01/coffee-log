// 測試執行器。用 node --experimental-strip-types 直接跑 .ts，
// 不引入測試框架——這些測試的價值在於守住幾條不可回歸的規則。
//
// 執行：pnpm test

const suites = [
  // 第一優先：分段注水的單位轉換。寫反了不會報錯，
  // 只會讓所有既有紀錄的時間資料悄悄失真。
  ['unit/brew-steps.test.ts', '分段注水的單位轉換'],
  ['unit/stopwatch.test.ts', '碼錶的計算'],
  ['unit/stopwatch-keep.test.ts', '填入紀錄之後碼錶還在'],
  ['unit/caret.test.ts', '輸入欄位取得焦點時的游標'],
  ['unit/press-state.test.ts', '卡片與列的按下效果'],
  ['unit/select-sheet.test.ts', '選擇頁的規則'],
  ['unit/select-sheet-wiring.test.mjs', '選擇頁的接線'],
  ['unit/brew-template.test.ts', '手法的分段模板'],
  ['unit/template-trigger.test.ts', '手法模板的重算時機'],
  ['unit/template-trigger-wiring.test.mjs', '模板重算的接線'],
  ['unit/default-equipment.test.ts', '新增紀錄時帶入常用器材'],
  ['unit/default-equipment-wiring.test.mjs', '帶入常用器材的接線'],
  ['unit/brew-diff.test.ts', '差異計算'],
  ['unit/water-temp.test.ts', '水溫一位小數與使用水'],
  ['unit/value-slash.test.ts', '畫面上的斜線（比較區的輸出格式）'],
  ['unit/name-break.test.ts', '名稱的斷行'],
  ['unit/clause-break.test.ts', '對話框內文的斷行'],
  ['unit/compare-feedback.test.ts', '比較對象與回饋句'],
  ['unit/weekly-goal.test.ts', '每週記錄目標與總覽卡片'],
  ['unit/summary.test.ts', '結算頁的第一筆紀錄與第一杯'],
  ['unit/bean-blend.test.ts', '配方豆'],
  ['unit/bean-type-switch.test.ts', '豆子表單：類型與辨識'],
  ['unit/rest-day.test.ts', '養豆天數的寫法'],
  ['unit/brew-card.test.ts', '紀錄卡片'],
  ['unit/form-date.test.ts', '表單膠囊上的日期與時刻'],
  ['unit/hero-fade.test.ts', '結算頁主圖的模糊淡出'],
  ['unit/form-date-wiring.test.mjs', '表單膠囊上的日期與時刻的接線'],
  ['unit/corner-shape.test.mjs', '轉角形狀'],
  ['unit/row-height.test.mjs', '列高兩級'],
  ['unit/dev-corners.test.mjs', '開發用的調整頁'],
  ['unit/summary-wiring.test.mjs', '縮圖佔位與範例標籤的接線'],
  ['unit/bean-detail-wiring.test.mjs', '豆子詳情的接線'],
  ['unit/equipment-list-wiring.test.mjs', '器材列表與設定頁的接線'],
  ['unit/bean-compare.test.ts', '豆子比較表'],
  ['unit/lookup.test.ts', '查表欄位的比對'],
  ['unit/countries.test.ts', '產國的洲別分組'],
  ['unit/grind-scale.test.ts', '刻度四欄制'],
  ['unit/equipment-query.test.mjs', '器材查詢的單一定義'],
  ['unit/last-used.test.ts', '器材的上次使用時間'],
  ['unit/panel.test.ts', '浮層的 teleport 目標（函式）'],
  ['unit/overlay-history.test.ts', '浮層與返回鍵'],
  ['unit/navigation.test.ts', '導覽規則'],
  ['unit/navigation-wiring.test.mjs', '導覽架構的接線'],
  ['unit/safe-area.test.mjs', '安全區'],
  ['unit/load-state.test.ts', '編輯頁的載入狀態'],
  ['unit/load-state-wiring.test.mjs', '載入失敗時的頁面接線'],
  ['unit/draft.test.ts', '表單自動暫存'],
  ['unit/draft-status.test.ts', '暫存狀態指示'],
  ['unit/draft-status-wiring.test.mjs', '暫存狀態指示的接線'],
  ['unit/icon-stroke.test.mjs', '圖示的實際線寬與字級下限'],
  ['unit/dialog-title.test.mjs', '浮層標題的字型'],
  ['unit/function-audit-query.test.mjs', '函式權限盤點查詢的清單'],
  ['unit/table-audit-query.test.mjs', '資料表權限盤點查詢的清單'],
  ['unit/form-draft-unmount.test.ts', '離開表單時的暫存'],
  ['unit/inline-draft.test.ts', '就地新增的暫存'],
  ['unit/cache.test.ts', '客戶端快取'],
  ['unit/query-cache.test.ts', 'SWR 快取'],
  ['unit/photo-url-cache.test.ts', '照片簽名網址的快取'],
  ['unit/photo-preload.test.mjs', '背景先載圖'],
  ['unit/photo-load-failure.test.mjs', '照片載入失敗時丟掉網址'],
  ['unit/error-message.test.ts', '錯誤訊息中文化'],
  ['unit/password-reset.test.ts', '忘記密碼：驗證碼的整理與進度的保存'],
  ['unit/password-reset-wiring.test.mjs', '忘記密碼的接線'],
  ['unit/css.test.mjs', '全域 CSS 的關鍵規則'],
  ['unit/portal.test.mjs', '浮層的 teleport 目標'],
  ['unit/photo-cropper.test.mjs', '照片裁切'],
  ['unit/pinch.test.ts', '雙指縮放的比例換算'],
  ['unit/draft-photos.test.ts', '暫存中的豆袋照片'],
  ['unit/user-isolation.test.ts', '換帳號時的資料隔離'],
  ['unit/user-isolation-wiring.test.mjs', '資料隔離的接線'],
  ['unit/draft-photos-wiring.test.mjs', '照片暫存的接線'],
  ['unit/step-times-toggle.test.mjs', '記錄分段時間的開關'],
  ['unit/compare-table.test.mjs', '比較表的可點擊線索'],
  ['unit/interaction-time.test.ts', '記錄時間的量法'],
  ['unit/interaction-time-wiring.test.mjs', '記錄時間的接線'],
  ['unit/save-event.test.ts', '每次儲存都記一筆耗時'],
  ['unit/form-events.test.mjs', '新增紀錄的打開、第一次改動、存成功'],
  ['unit/client-error.test.mjs', '記下使用者遇到的錯誤'],
  ['unit/sample-badge-wiring.test.mjs', '範例的標示'],
  ['unit/share.test.ts', '分享的用戶端邏輯'],
  ['unit/share-wiring.test.mjs', '分享的接線'],
  ['unit/shared-photo.test.ts', '分享頁的豆袋照片（伺服器端）'],
  ['unit/shared-photo-wiring.test.mjs', '分享頁豆袋照片的接線'],
  ['unit/bean-photo-read.test.ts', '拍豆袋自動填欄位（伺服器端）'],
  ['unit/bean-photo-fill.test.ts', '拍豆袋辨識：填進表單'],
  ['unit/photo-compress.test.ts', '豆袋照片的壓縮：失敗時依原因顯示'],
  ['unit/bean-thumbnail.test.mjs', '豆袋照片的縮圖檔'],
  ['unit/required-placeholder.test.mjs', '必填欄位不顯示「選填」'],
  ['unit/glossary.test.mjs', '介面用詞'],
  ['unit/middle-dot.test.mjs', '中間點串接'],
  ['unit/chevron.test.mjs', '› 只出現在允許的地方'],
  ['unit/color-literal.test.mjs', '色碼只能出現在 tokens.css'],
  ['unit/date-format.test.mjs', '畫面上的日期一律經過 utils/formDate.ts'],
  ['unit/vue-template-dev.test.mjs', '開發模式下的 Vue 範本編譯'],
  ['unit/security-headers.test.mjs', 'vercel.json 的標頭'],
  ['unit/backup.test.mjs', 'pnpm backup'],
  ['unit/app-target.test.mjs', '網頁版與 App 版的設定'],
  ['unit/app-shell.test.mjs', 'iOS App 的外殼'],
  ['unit/db-irreversible.test.mjs', '找 migration 裡不可逆的操作'],
  ['unit/db-push.test.mjs', 'pnpm db:check 與 db:push'],
  ['unit/pour-steps-entry.test.mjs', '分段卡片的入口在標題列'],
  ['unit/auth-email.test.mjs', '登入與註冊互相切換時保留電子郵件'],
  ['unit/privacy.test.mjs', '連結預覽、隱私說明的入口與第一次新增紀錄的提示'],
  ['unit/before-release.test.mjs', '上線前要拿掉的標記'],
  ['unit/ios-scroll-verdict.test.mjs', 'iOS 捲動測試的判讀'],
  ['unit/verify-lock.test.mjs', '驗證工具的鎖（shots 跑到一半被重新建置）'],
  ['unit/video-analyze.test.mjs', 'iPhone 錄影分析的計算'],
  ['db/schema.test.mjs', 'Schema、RLS 與 seed'],
  ['db/sample-data.test.mjs', '新使用者的範例資料'],
  ['db/sample-bean-name.test.mjs', '範例的標示寫在豆名裡'],
  ['db/function-grants.test.mjs', 'public schema 的函式執行權'],
  ['db/table-grants.test.mjs', 'public schema 的資料表權限'],
  ['db/shares.test.mjs', '分享沖煮紀錄（資料庫）'],
  ['db/shared-photo.test.mjs', '分享頁的豆袋照片（資料庫）'],
  ['db/brews.test.mjs', '分段與複製（資料庫）'],
  ['db/brew-save.test.mjs', '新增紀錄：分段失敗後再按儲存'],
  ['db/weekly-goals.test.mjs', '每週記錄目標（資料庫）'],
  ['db/bean-blend.test.mjs', '配方豆（資料庫）'],
  ['db/bean-photo-reads.test.mjs', '拍豆袋辨識的每日上限（資料庫）'],
  ['db/usage-events.test.mjs', '新增紀錄的過程與錯誤（資料庫）'],
  ['db/recruit-metrics.test.mjs', '招募指標盤點'],
]

let totalPass = 0
let totalFail = 0
const failedSuites = []

for (const [file, label] of suites) {
  try {
    const module = await import(`./${file}`)
    const result = await module.default()
    totalPass += result.pass
    totalFail += result.fail
    if (result.fail > 0) failedSuites.push({ label, failures: result.failures })
  }
  catch (error) {
    totalFail++
    failedSuites.push({ label, failures: [`測試檔本身出錯：${error.message}`] })
    console.log(`\n${label}\n    ✘ 測試檔本身出錯：${error.message}`)
  }
}

console.log(`\n${'─'.repeat(52)}`)
console.log(`總計：通過 ${totalPass}，失敗 ${totalFail}`)

if (failedSuites.length) {
  console.log('\n失敗的項目：')
  for (const suite of failedSuites) {
    for (const failure of suite.failures) console.log(`  ${suite.label} → ${failure}`)
  }
  process.exit(1)
}
