// 輸入欄位取得焦點時的游標（utils/caret.ts，2026-12-15，《03》§4.1）。
//
// 原因：輸入框佔滿整列、文字靠右，點在數字左邊的留白時瀏覽器把游標放在最前面（WebKit、Chromium 都一樣）。
// 這裡守住判斷的部分：文字佔的範圍、點的位置在不在文字上、什麼時候搬到最後面。
// 事件的接線（attachCaret）要瀏覽器，2026-12-15 用 Playwright 的 WebKit 驗過（PR 說明）

import { TEXT_SLOP, caretToEnd, pointerOnText, textSpan } from '../../utils/caret.ts'
import { createReport, equal } from '../helpers/report.mjs'

export default function run() {
  const r = createReport('輸入欄位取得焦點時的游標')
  // 粉重那一列的輸入框：視窗座標 100–300、沒有內距，「18」寬 20px
  const box = { left: 100, right: 300, paddingLeft: 0, paddingRight: 0 }

  r.section('文字佔的範圍')
  r.check(equal(textSpan(box, 20, 'right'), [280, 300]), '靠右：在框的右端')
  r.check(equal(textSpan(box, 20, 'center'), [190, 210]), '置中（分秒框）：在框的中間')
  r.check(equal(textSpan(box, 20, 'left'), [100, 120]), '靠左（搜尋框）：在框的左端')
  r.check(equal(textSpan({ ...box, paddingRight: 8 }, 20, 'right'), [272, 292]), '扣掉內距')
  r.check(equal(textSpan(box, 500, 'right'), [100, 300]), '文字比框寬：整個框都是文字')

  r.section('點在文字上嗎')
  const span = textSpan(box, 20, 'right')
  r.check(!pointerOnText(120, span, 20), '點在數字左邊的留白（原本游標跑到最前面的那一下）：不算')
  r.check(pointerOnText(290, span, 20), '點在數字上：算')
  r.check(pointerOnText(280 - TEXT_SLOP, span, 20) && !pointerOnText(280 - TEXT_SLOP - 1, span, 20), `文字左右各放寬 ${TEXT_SLOP}px`)
  r.check(!pointerOnText(300, [300, 300], 0), '沒有文字：一律不算')

  r.section('什麼時候搬到最後面')
  r.check(caretToEnd('end', true, true) && caretToEnd('end', true, false) && caretToEnd('end', false, false), '數字欄位：一律（點在數字上、留白、標籤、鍵盤）')
  r.check(!caretToEnd('outside', true, true), '單行文字、直接點在文字上：維持原生（游標在點的位置）')
  r.check(caretToEnd('outside', true, false), '單行文字、點在標籤、單位、留白處：最後面')
  r.check(!caretToEnd('outside', false, false), '單行文字、鍵盤（Tab）取得焦點：維持原生')

  return r.finish()
}
