// 卡片、可以點的列、選項膠囊的按下效果（utils/pressState.ts，2026-12-16，《03》§4.29）。
//
// 守住兩件事：
//   1. 時機：按住 PRESS_DELAY_MS 才變深、這之前開始捲動就不出現、快速點一下放開時補上並停滿 PRESS_HOLD_MS
//      ——捲動列表時卡片一路閃、或點一下什麼都看不到，都是這裡寫錯
//   2. 要變深的是哪一個元素：列是整列（.form-row／.two-line-row），點標籤照它指到的控制項找，停用的不變深
// 事件的接線（plugins/active-state.client.ts）要瀏覽器，2026-12-16 用 Playwright 的 WebKit 驗過（PR 說明）

import { PRESS_DELAY_MS, PRESS_HOLD_BY_KIND, PRESS_HOLD_CHIP_MS, PRESS_HOLD_MS, createPressController, pressKindOf, pressSurface, type PressNode } from '../../utils/pressState.ts'
import { createReport } from '../helpers/report.mjs'

// ── 假的時鐘 ──
function fakeClock() {
  let t = 0
  let seq = 0
  const timers = new Map<number, { at: number, fn: () => void }>()
  return {
    now: () => t,
    setTimeout(fn: () => void, ms: number) { timers.set(++seq, { at: t + ms, fn }); return seq },
    clearTimeout(id: number) { timers.delete(id) },
    advance(ms: number) {
      const end = t + ms
      for (;;) {
        const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        timers.delete(next[0])
        t = next[1].at
        next[1].fn()
      }
      t = end
    },
  }
}
function fakeTarget() {
  const attrs = new Set<string>()
  return {
    setAttribute: (name: string) => { attrs.add(name) },
    removeAttribute: (name: string) => { attrs.delete(name) },
    get pressed() { return attrs.has('data-pressed') },
  }
}

// ── 假的 DOM：只認這支用到的選擇器（標籤、.class、[attr]、[attr="v"]、:disabled，逗號分開）──
class Node implements PressNode {
  parentElement: Node | null = null
  control?: Node | null
  tag: string
  attrs: Record<string, string>
  classes: string[]
  constructor(tag: string, attrs: Record<string, string> = {}, classes: string[] = []) {
    this.tag = tag
    this.attrs = attrs
    this.classes = classes
  }
  add(child: Node) { child.parentElement = this; return child }
  getAttribute(name: string) { return this.attrs[name] ?? null }
  matches(selector: string): boolean {
    return selector.split(',').map(s => s.trim()).some((part) => {
      const re = /^([a-z]+)?((?:\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:disabled)*)$/
      const m = re.exec(part)
      if (!m) throw new Error(`假的 DOM 不認得 ${part}`)
      if (m[1] && m[1] !== this.tag) return false
      for (const token of m[2]!.match(/\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:disabled/g) ?? []) {
        if (token === ':disabled') { if (!('disabled' in this.attrs)) return false; continue }
        if (token.startsWith('.')) { if (!this.classes.includes(token.slice(1))) return false; continue }
        const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(token)!
        const name = attr[1]!
        const value = attr[2]
        if (!(name in this.attrs)) return false
        if (value !== undefined && this.attrs[name] !== value) return false
      }
      return true
    })
  }
  closest(selector: string): Node | null {
    for (let n: Node | null = this; n; n = n.parentElement) if (n.matches(selector)) return n
    return null
  }
}

export default function run() {
  const r = createReport('卡片與列的按下效果')

  r.section('時機：手指')
  {
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'touch')
    clock.advance(PRESS_DELAY_MS - 1)
    r.check(!el.pressed, `按下 ${PRESS_DELAY_MS - 1}ms：還沒變深（捲動的手勢在這段時間內就會開始）`)
    clock.advance(1)
    r.check(el.pressed, `按住 ${PRESS_DELAY_MS}ms：變深`)
    clock.advance(1000)
    r.check(el.pressed, '一直按著：維持變深')
    press.up()
    r.check(!el.pressed, '按很久之後放開：立刻開始淡掉')
  }
  {
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'touch')
    clock.advance(40)
    press.cancel()
    clock.advance(500)
    r.check(!el.pressed, '開始捲動（pointercancel）：整段都不出現——捲動列表時不閃')
  }
  {
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'touch')
    clock.advance(30)
    press.up()
    r.check(el.pressed, '快速點一下（30ms 就放開）：放開的那一刻補上')
    clock.advance(PRESS_HOLD_MS - 1)
    r.check(el.pressed, `補上之後停 ${PRESS_HOLD_MS}ms（顏色過渡走完）`)
    clock.advance(1)
    r.check(!el.pressed, '停滿之後淡掉')
  }
  {
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'touch')
    clock.advance(PRESS_DELAY_MS + 20)
    press.up()
    r.check(el.pressed, '剛變深 20ms 就放開：照樣停著')
    clock.advance(PRESS_HOLD_MS - 20 - 1)
    r.check(el.pressed, '從變深算起還沒滿停留時間')
    clock.advance(1)
    r.check(!el.pressed, `從變深算起滿 ${PRESS_HOLD_MS}ms：淡掉`)
  }
  {
    const clock = fakeClock(); const press = createPressController(clock); const a = fakeTarget(); const b = fakeTarget()
    press.down(a, 'touch'); clock.advance(10); press.up()
    press.down(b, 'touch')
    r.check(!a.pressed, '連點兩個：前一個立刻拿掉，一次只有一個是按著的')
    clock.advance(PRESS_DELAY_MS)
    r.check(b.pressed, '後一個照常延遲後變深')
    clock.advance(1000)
    r.check(!a.pressed, '前一個的停留計時不會在之後把它加回來')
  }

  r.section('停留時間：選項膠囊比較短（2026-12-20）')
  {
    r.check(PRESS_HOLD_CHIP_MS < PRESS_HOLD_MS, `選項膠囊 ${PRESS_HOLD_CHIP_MS}ms，比卡片與列的 ${PRESS_HOLD_MS}ms 短（點選要跟手）`)
    r.check(PRESS_HOLD_BY_KIND.card === PRESS_HOLD_MS && PRESS_HOLD_BY_KIND.row === PRESS_HOLD_MS, '卡片、列維持 175ms')
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'touch', 'chip')
    clock.advance(30)
    press.up()
    clock.advance(PRESS_HOLD_CHIP_MS - 1)
    r.check(el.pressed, `快速點風味標籤：補上之後停 ${PRESS_HOLD_CHIP_MS}ms`)
    clock.advance(1)
    r.check(!el.pressed, `停滿 ${PRESS_HOLD_CHIP_MS}ms 就淡掉，不等 ${PRESS_HOLD_MS}ms`)
    // 反例：不傳 kind 是列的停留時間
    const row = fakeTarget()
    press.down(row, 'touch'); clock.advance(30); press.up(); clock.advance(PRESS_HOLD_CHIP_MS)
    r.check(row.pressed, '列（沒有傳 kind）照樣停 175ms')
    // tokens.css 與 ChoiceChip 的時間由 select-sheet-wiring.test.mjs 對照（.ts 的測試讀不了檔案）
  }

  r.section('時機：滑鼠')
  {
    const clock = fakeClock(); const press = createPressController(clock); const el = fakeTarget()
    press.down(el, 'mouse')
    r.check(el.pressed, '滑鼠按下：立刻變深（沒有捲動的問題）')
  }

  r.section('要變深的元素')
  {
    // FormRow > .sheet-row > [label for, button.sheet-trigger[data-press=row] > SheetPill]
    const card = new Node('div', {}, ['app-card'])
    const row = card.add(new Node('div', {}, ['form-row']))
    const sheetRow = row.add(new Node('div', {}, ['sheet-row']))
    const label = sheetRow.add(new Node('label', {}, ['sheet-label']))
    const trigger = sheetRow.add(new Node('button', { 'data-press': 'row' }, ['sheet-trigger']))
    label.control = trigger
    const pill = trigger.add(new Node('span', {}, ['sheet-pill']))
    r.check(pressSurface(pill) === row, '點膠囊：變深的是整列（.form-row），不是觸發鈕')
    r.check(pressSurface(label) === row, '點左邊的標籤：照它指到的控制項，也是整列')

    // SelectField：label.select-field[data-press=row] 包著原生 select
    const row2 = card.add(new Node('div', {}, ['form-row']))
    const field = row2.add(new Node('label', { 'data-press': 'row' }, ['select-field']))
    const select = field.add(new Node('select'))
    r.check(pressSurface(select) === row2, '點原生 select（透明蓋在膠囊上）：整列')

    // 輸入欄位的列：label for → input，沒有 data-press
    const row3 = card.add(new Node('div', {}, ['form-row']))
    const inputLabel = row3.add(new Node('label', {}, ['sheet-label']))
    const input = row3.add(new Node('input'))
    inputLabel.control = input
    r.check(pressSurface(input) === null, '輸入欄位的列：點下去是聚焦，不變深')
    r.check(pressSurface(inputLabel) === null, '輸入欄位的標籤：也不變深')

    const disabled = row.add(new Node('button', { 'data-press': 'row', disabled: '' }))
    r.check(pressSurface(disabled) === null, '停用的觸發鈕（豆子清單讀取中）：不變深')

    // 分段摘要（2026-12-28）：入口在標題列右邊，整張卡片都是它的範圍，變深的是整張
    const summary = card.add(new Node('div', {}, ['steps-summary']))
    const open = summary.add(new Node('div', {}, ['summary-title'])).add(new Node('button', { 'data-press': 'row' }, ['summary-open']))
    r.check(pressSurface(open) === summary, '分段摘要的「新增／編輯」：變深的是整張卡片，不是那兩個字')
    // 不在任何一種整列裡的：變深的是它自己
    const action = card.add(new Node('button', { 'data-press': 'row' }, ['sheet-row']))
    r.check(pressSurface(action.add(new Node('span'))) === action, '不在整列裡的動作列：它自己就是那一列')

    // 列表的兩行列：li.two-line-row > a[data-press=row]
    const li = new Node('li', {}, ['two-line-row'])
    const link = li.add(new Node('a', { 'data-press': 'row' }))
    r.check(pressSurface(link.add(new Node('span'))) === li, '豆子、器材列表的列：變深的是 <li>（分隔線畫在它上面）')

    const linkCard = new Node('a', { 'data-press': 'card' }, ['app-card'])
    r.check(pressSurface(linkCard.add(new Node('span'))) === linkCard, '可以點的卡片：卡片自己')
    const chip = new Node('button', { 'data-press': 'chip' }, ['choice-chip'])
    r.check(pressSurface(chip) === chip, '選項膠囊：膠囊自己')
    r.check(pressKindOf(chip) === 'chip' && pressKindOf(linkCard) === 'card' && pressKindOf(li) === 'row', '停留時間的種類：膠囊、卡片、整列（沒有 data-press 的 <li> 是 row）')
    r.check(pressSurface(card.add(new Node('span'))) === null, '不能點的卡片（本月）：沒有')
    const bare = new Node('label')
    r.check(pressSurface(bare.add(new Node('span'))) === null, '沒有指到東西的標籤：往上找不到就沒有')
  }

  return r.finish()
}
