// 輸入欄位取得焦點時的游標位置（2026-12-15，《03》§4.1「輸入欄位的游標」）。
//
// **原因**（WebKit 與 Chromium 都一樣，2026-12-15 用 Playwright 驗過）：表單列的輸入框佔滿整列右側（width: 100%）、文字靠右。
// 點在數字左邊那一大片留白時，瀏覽器把游標放在「離點的位置最近的文字位置」——也就是最前面。
// iPhone 的數字鍵盤只有往回刪，要改值就得一直移游標。點在標籤上、或用程式 focus() 時，游標本來就在最後面。
// 分秒框（置中）點在數字左邊的留白也一樣是最前面。
//
// 兩種規則（plugins/caret.ts 的 v-caret-end）：
//   end        數字欄位：取得焦點時游標一律放在最後面（點、標籤、鍵盤都一樣）
//   outside    單行文字：**直接點在文字上**維持原生（游標在點的位置）；點在標籤、單位、留白處取得焦點時放在最後面。
//              鍵盤（Tab）取得焦點的維持原生
//   已經在輸入中再點：一律原生（要把游標移到中間改字的時候）
//
// iOS 的游標是在點擊的手勢結束之後才放的（比 focus、click 都晚），所以取得焦點之後的一小段時間（GESTURE_MS）
// 裡，游標被放到別處就再搬回最後面。之後的移動是使用者自己的，不管。
//
// **email 欄位做不到**：瀏覽器不允許對 type="email" 設定游標（setSelectionRange 丟 InvalidStateError），登入與註冊的電子郵件維持原生。

/** 取得焦點之後，多久之內的游標變動算是同一個點擊手勢（iOS 的游標在手勢結束之後才放） */
export const GESTURE_MS = 350
/** 點的位置離文字多近算點在文字上（px）：手指沒有那麼準 */
export const TEXT_SLOP = 6

export type CaretMode = 'end' | 'outside'

/** 文字在輸入框裡佔的水平範圍（視窗座標）。文字比框寬時整個框都是文字 */
export function textSpan(
  box: { left: number, right: number, paddingLeft: number, paddingRight: number },
  textWidth: number,
  align: string,
): [number, number] {
  const start = box.left + box.paddingLeft
  const end = box.right - box.paddingRight
  if (textWidth >= end - start) return [start, end]
  if (align === 'right' || align === 'end') return [end - textWidth, end]
  if (align === 'center') {
    const mid = (start + end) / 2
    return [mid - textWidth / 2, mid + textWidth / 2]
  }
  return [start, start + textWidth]
}

/** 點的位置在文字上嗎（左右各放寬 TEXT_SLOP）。沒有文字時一律不算 */
export function pointerOnText(x: number, span: [number, number], textWidth: number): boolean {
  if (textWidth <= 0) return false
  return x >= span[0] - TEXT_SLOP && x <= span[1] + TEXT_SLOP
}

/**
 * 這一次取得焦點，游標要不要搬到最後面。
 *   mode        end／outside
 *   byPointer   這一次是點出來的（點在輸入框、標籤、單位上），不是鍵盤
 *   onText      點在輸入框的文字上（只有點在輸入框本身時才可能是 true）
 */
export function caretToEnd(mode: CaretMode, byPointer: boolean, onText: boolean): boolean {
  if (mode === 'end') return true
  return byPointer && !onText
}

/** 這種輸入框能不能設定游標（email、number 不行） */
function selectable(el: HTMLInputElement | HTMLTextAreaElement): boolean {
  try {
    return el.selectionStart !== null
  }
  catch {
    return false
  }
}

let measureCanvas: HTMLCanvasElement | null = null
function textWidthOf(el: HTMLInputElement): number {
  // 密碼畫成圓點（U+2022）：量圓點的寬度。不是介面文字，用字碼寫，結構檢查才不會當成中間點
  const text = el.type === 'password' ? String.fromCharCode(0x2022).repeat(el.value.length) : el.value
  if (!text) return 0
  measureCanvas ??= document.createElement('canvas')
  const ctx = measureCanvas.getContext('2d')
  if (!ctx) return 0
  const cs = getComputedStyle(el)
  ctx.font = cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  return ctx.measureText(text).width
}

// 最近一次按下（手指或滑鼠）的時間：用來分辨「點標籤、點單位」和「鍵盤 Tab」
let lastPointerDown = -Infinity
let listening = false
function listenPointer() {
  if (listening) return
  listening = true
  document.addEventListener('pointerdown', () => { lastPointerDown = performance.now() }, true)
}

/** 掛上規則，回傳拆掉的函式（plugins/caret.ts） */
export function attachCaret(el: HTMLInputElement, mode: CaretMode): () => void {
  listenPointer()
  let onText = false
  let pressed = false
  let until = 0

  const toEnd = () => {
    if (document.activeElement !== el || !selectable(el)) return
    const n = el.value.length
    if (el.selectionStart !== n || el.selectionEnd !== n) el.setSelectionRange(n, n)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (document.activeElement === el) {
      pressed = false
      return
    }
    pressed = true
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const width = textWidthOf(el)
    const span = textSpan(
      { left: r.left, right: r.right, paddingLeft: Number.parseFloat(cs.paddingLeft) || 0, paddingRight: Number.parseFloat(cs.paddingRight) || 0 },
      width, cs.textAlign,
    )
    onText = pointerOnText(event.clientX, span, width)
  }

  const onFocus = () => {
    const byPointer = pressed || performance.now() - lastPointerDown < 800
    const hitText = pressed && onText
    pressed = false
    onText = false
    if (!caretToEnd(mode, byPointer, hitText)) {
      until = 0
      return
    }
    until = performance.now() + GESTURE_MS
    toEnd()
    setTimeout(toEnd, 0)
  }

  // 點擊的手勢還沒結束（click、iOS 之後才放的游標）：搬回最後面
  const onLate = () => {
    if (performance.now() < until) toEnd()
  }
  const onSelectionChange = () => {
    if (document.activeElement === el && performance.now() < until) toEnd()
  }
  const onBlur = () => { until = 0 }

  el.addEventListener('pointerdown', onPointerDown)
  el.addEventListener('focus', onFocus)
  el.addEventListener('mouseup', onLate)
  el.addEventListener('click', onLate)
  el.addEventListener('blur', onBlur)
  // selectionchange：Chromium 新版發在輸入框上，WebKit 發在 document 上，兩邊都聽
  el.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('selectionchange', onSelectionChange)
  return () => {
    el.removeEventListener('selectionchange', onSelectionChange)
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('focus', onFocus)
    el.removeEventListener('mouseup', onLate)
    el.removeEventListener('click', onLate)
    el.removeEventListener('blur', onBlur)
    document.removeEventListener('selectionchange', onSelectionChange)
  }
}
