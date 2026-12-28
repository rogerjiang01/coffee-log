// 卡片、可以點的列、選項膠囊的按下效果（2026-12-16，《03》§4.29「不是按鈕的東西」）。
//
// 按鈕用 :active（main.css 的 .press-grow、AppButton）；這裡管的是**佔滿畫面的東西**：卡片與列。
// 捲動列表時手指一定會先碰到它們，iOS 一碰到就套用 :active（plugins/active-state.client.ts 的 touchstart 監聽），
// 直接用 :active 的話一路閃。所以這些不用 :active，改由這裡在元素上加 data-pressed，CSS 依它變深（main.css「按下效果」）：
//
//   - 手指按住不動 PRESS_DELAY_MS 才變深；這段時間內開始捲動（pointercancel、scroll、移動超過 PRESS_SLOP_PX）就不出現
//   - 快速點一下（變深之前就放開）：放開的那一刻補上，至少停那一種的停留時間（PRESS_HOLD_BY_KIND）再淡掉——不會因為延遲而完全看不到
//   - 已經變深之後放開：至少停滿停留時間才淡掉（剛變深就放開時不會一閃而過）
//   - 滑鼠（桌面）沒有捲動的問題：按下立刻變深
//
// **延遲只在這裡決定**：元件只標 data-press（是哪一種），不各自寫計時。
//
// data-press 的三種：
//   card  整張可以點的卡片（AppCard 是連結或按鈕時）：卡片自己變深
//   row   可以點的列：下拉與器材欄位的觸發鈕（.sheet-trigger）、SelectField 的膠囊、分段摘要的入口、
//         列表裡的兩行列（TwoLineRow）。變深的是**整列**：最近的 .form-row、.two-line-row 或 .steps-summary（分段摘要，整張卡片），沒有的話是它自己
//   chip  選項膠囊（ChoiceChip）：膠囊自己變深
// 點的是列左邊的標籤（<label for>）時，照標籤指到的控制項找（label.control）：標籤也是那一列的一部分。

/** 按住多久才變深（毫秒）。iOS 的捲動在手指移動約 10px 時接手，一般的捲動手勢在 100ms 內就會移動到那裡 */
export const PRESS_DELAY_MS = 90
/** 變深之後至少停多久（毫秒）：和 --motion-duration（175ms）一樣，顏色過渡走完才開始淡掉。卡片與列用這個 */
export const PRESS_HOLD_MS = 175
/** 選項膠囊（風味標籤）的停留時間：和 --motion-duration-chip（100ms）一樣（2026-12-20） */
export const PRESS_HOLD_CHIP_MS = 100

/**
 * 每一種的停留時間，**只在這裡對照**（2026-12-20）。數字要和那一種的顏色過渡時間一樣（tokens.css）：
 *   card、row  175ms（--motion-duration）
 *   chip       100ms（--motion-duration-chip）：點選要跟手。原本放開時先補上按下的顏色、停 175ms，再花 175ms 淡回選取色，
 *              兩段接起來約 350ms，Roger 實機覺得太慢；而且只有底色有過渡，框線與文字一下就換好，三者不同步
 */
export const PRESS_HOLD_BY_KIND: Record<PressKind, number> = {
  card: PRESS_HOLD_MS,
  row: PRESS_HOLD_MS,
  chip: PRESS_HOLD_CHIP_MS,
}
/** 手指移動超過這個距離就當成捲動（pointercancel 之外的保險；iOS 捲動時會送 pointercancel） */
export const PRESS_SLOP_PX = 10

export type PressKind = 'card' | 'row' | 'chip'

/** 有 closest 的最小介面：讓測試不需要 DOM */
export interface PressNode {
  closest(selector: string): PressNode | null
  getAttribute(name: string): string | null
  matches(selector: string): boolean
  /** <label> 指到的控制項 */
  control?: PressNode | null
}

const ROW_SURFACE = '.form-row, .two-line-row, .steps-summary'

/** 從手指碰到的元素找出要變深的元素；不是這三種（按鈕、輸入框、一般文字）回傳 null */
export function pressSurface(target: PressNode | null): PressNode | null {
  if (!target) return null
  let hit = target.closest('[data-press], label')
  // 標籤本身沒有 data-press：照它指到的控制項找。標籤沒有指到東西時往上一層繼續找
  while (hit && hit.getAttribute('data-press') === null) {
    const control = hit.control
    if (control) {
      hit = control.closest('[data-press]')
      break
    }
    const parent = parentOf(hit)
    hit = parent ? parent.closest('[data-press], label') : null
  }
  if (!hit) return null
  if (hit.matches(':disabled, [aria-disabled="true"]')) return null
  const kind = hit.getAttribute('data-press') as PressKind
  if (kind === 'row') return hit.closest(ROW_SURFACE) ?? hit
  return hit
}

/** 變深的元素是哪一種（決定停留時間）。整列（.form-row、.two-line-row）本身沒有 data-press，是 row */
export function pressKindOf(surface: PressNode): PressKind {
  const kind = surface.getAttribute('data-press')
  return kind === 'card' || kind === 'chip' ? kind : 'row'
}

function parentOf(node: PressNode): PressNode | null {
  return (node as unknown as { parentElement?: PressNode | null }).parentElement ?? null
}

export interface PressClock {
  setTimeout(fn: () => void, ms: number): number
  clearTimeout(id: number): void
  now(): number
}

export interface PressTarget {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

/**
 * 按下效果的狀態：一次只有一個元素是按著的。
 *   down(el, pointerType, kind)  手指或滑鼠按下。kind 決定放開後的停留時間（PRESS_HOLD_BY_KIND），沒給是 row
 *   up()                   放開（點一下）
 *   cancel()               變成捲動、或其他原因不算點擊：立刻拿掉
 */
export function createPressController(clock: PressClock) {
  let current: PressTarget | null = null
  let hold = PRESS_HOLD_MS
  let shownAt: number | null = null
  let showTimer: number | null = null
  let hideTimer: number | null = null

  const clearTimers = () => {
    if (showTimer !== null) clock.clearTimeout(showTimer)
    if (hideTimer !== null) clock.clearTimeout(hideTimer)
    showTimer = null
    hideTimer = null
  }
  const show = (el: PressTarget) => {
    showTimer = null
    el.setAttribute('data-pressed', '')
    shownAt = clock.now()
  }
  const hide = () => {
    clearTimers()
    current?.removeAttribute('data-pressed')
    current = null
    shownAt = null
  }

  return {
    down(el: PressTarget, pointerType: string, kind: PressKind = 'row') {
      hide()
      current = el
      hold = PRESS_HOLD_BY_KIND[kind]
      if (pointerType === 'mouse') show(el)
      else showTimer = clock.setTimeout(() => show(el), PRESS_DELAY_MS)
    },
    up() {
      const el = current
      if (!el) return
      if (showTimer !== null) {
        // 快速點一下：還沒變深就放開，現在補上
        clock.clearTimeout(showTimer)
        show(el)
      }
      const left = hold - (clock.now() - (shownAt ?? clock.now()))
      if (left <= 0) return hide()
      hideTimer = clock.setTimeout(() => {
        if (current === el) hide()
      }, left)
    },
    cancel: hide,
  }
}
