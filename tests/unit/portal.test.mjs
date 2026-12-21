// 浮層的 teleport 目標。
//
// 這一條是結構檢查，因為它的失效方式在執行期完全安靜：
// 浮層 teleport 到 body、而外層是 showModal() 開的 <dialog> 時，
// 浮層落在 inert 區域——**畫得出來、點不到、沒有 console 錯誤**。
// 而且程式呼叫 element.click() 仍然會觸發（那條路徑不做命中測試），
// 所以連「模擬點擊」的測試都驗不出來，要用 document.elementFromPoint 才抓得到。
//
// 在沒有 DOM 的測試環境裡驗不了那件事，退而求其次：守住「沒有人再寫死 body」。

import { readFileSync, readdirSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

export default function run() {
  const r = createReport('浮層的 teleport 目標')

  const dir = new URL('../../components/', import.meta.url)
  const files = readdirSync(dir).filter(name => name.endsWith('.vue'))
  const sources = files.map(name => [name, readFileSync(new URL(name, dir), 'utf8')])

  r.section('沒有人寫死 to="body"')
  const hardcoded = sources.filter(([, src]) => /<Teleport\s+to="body"/.test(src)).map(([name]) => name)
  r.check(hardcoded.length === 0,
    hardcoded.length ? `這些還寫死 body：${hardcoded.join('、')}` : '全部改用 usePortalTarget')

  r.section('每個 Teleport 都用共用的目標')
  // FormNote 不是浮層：它把小字傳送到同一張卡片下方的 footer（FormCard 提供的元素），
  // 目標和來源在同一個 dialog／頁面裡，沒有 inert 的問題，不適用這一條
  const users = sources.filter(([name, src]) => src.includes('<Teleport') && name !== 'FormNote.vue')
  r.check(users.length >= 3, `有 ${users.length} 個元件用到 Teleport`)
  for (const [name, src] of users) {
    r.check(src.includes('usePortalTarget'), `${name} 用 usePortalTarget 決定目標`)
    r.check(/<Teleport\s+:to="portalTarget"/.test(src), `${name} 綁的是 portalTarget`)
  }

  // 原本這裡還有「器材選擇器（dialog）裡的型號下拉」「下拉浮層第一幀的寬度」「就地新增的取消清掉暫存」三節：
  // 下拉浮層與器材選擇器在 2026-12-20 換成全螢幕的選擇頁（SelectSheet，型號也是自己的一層 dialog，不 teleport），
  // 就地新增的「取消」也拿掉了（‹ 保留內容、存好才清），三節一起刪掉

  r.section('成對按鈕一律次要在左、主要在右')
  // 只看 <button> 的內容：DraftOverlay 的標題就有「繼續填寫」四個字，
  // 拿整份 template 比對會量到標題的位置而不是按鈕的位置。
  const SECONDARY = ['取消', '重新開始']
  const PRIMARY = ['confirmLabel', '繼續填寫', '確定', "'儲存'"]

  for (const name of ['ConfirmDialog.vue', 'DraftOverlay.vue']) {
    const whole = readFileSync(new URL(name, dir), 'utf8')
    const template = whole.slice(whole.indexOf('<template>'))
    const buttons = [...template.matchAll(/<(button|AppButton)\b[\s\S]*?<\/\1>/g)].map(m => m[0])

    const secondaryAt = buttons.findIndex(b => SECONDARY.some(w => b.includes(w)))
    const primaryAt = buttons.findIndex(b => PRIMARY.some(w => b.includes(w)))
    r.check(secondaryAt >= 0 && primaryAt >= 0 && secondaryAt < primaryAt,
      `${name}：次要動作的按鈕排在主要動作前面（第 ${secondaryAt + 1} 顆 vs 第 ${primaryAt + 1} 顆）`)
  }

  return r.finish()
}
