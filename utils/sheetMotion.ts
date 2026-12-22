// 全螢幕浮層的進場與退場（2026-12-20，《03》§6「全螢幕浮層的動畫」）：碼錶與選擇頁共用，**只在這裡決定**。
//
//   第一層（碼錶、選擇頁）  axis 'y'：打開時從下方 40px 往上移到定位、同時淡入；關閉時往下 40px、同時淡出
//   第二層（選擇頁的新增畫面） axis 'x'：從右邊 40px 移入、同時淡入；‹ 往右 40px 退出、同時淡出
//   打開 --motion-duration-sheet（250ms）、--motion-ease（快進、慢停）；關閉 --motion-duration-sheet-out（200ms）、--motion-ease-in（慢起、快離）
//
// 只移 40px、不做整個畫面寬高的位移：Safari 的網頁最多每秒約 60 格，長距離的位移每一格跳得很大，看得到一格一格（2026-12-16 實機確認）。
// 減少動態效果時不動，直接出現與消失（回傳 null）。
// 數值讀 tokens.css 的變數，不在這裡寫第二份；讀不到時（測試、舊瀏覽器）用同樣的預設值。

export type SheetDirection = 'in' | 'out'
export type SheetAxis = 'x' | 'y'

/** 位移的距離（px） */
export const SHEET_OFFSET_PX = 40

/** 關鍵影格：from 是畫面外（位移 40、透明），to 是定位。out 是倒過來 */
export function sheetFrames(direction: SheetDirection, axis: SheetAxis): Keyframe[] {
  const away = axis === 'y' ? `translateY(${SHEET_OFFSET_PX}px)` : `translateX(${SHEET_OFFSET_PX}px)`
  const frames: Keyframe[] = [{ transform: away, opacity: 0 }, { transform: 'none', opacity: 1 }]
  return direction === 'in' ? frames : frames.reverse()
}

/** CSS 的時間值換成毫秒：建置之後 250ms 可能被壓成 .25s */
export function parseDuration(raw: string, fallback: number): number {
  const value = raw.trim()
  if (!value) return fallback
  const number = Number.parseFloat(value)
  if (!Number.isFinite(number)) return fallback
  return value.endsWith('ms') ? number : number * 1000
}

/** 讓元素滑入或滑出。減少動態效果、或瀏覽器不支援 Web Animations 時回傳 null（直接出現與消失） */
export function sheetMotion(el: HTMLElement, direction: SheetDirection, axis: SheetAxis = 'y'): Animation | null {
  if (typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  const root = getComputedStyle(document.documentElement)
  const duration = direction === 'in'
    ? parseDuration(root.getPropertyValue('--motion-duration-sheet'), 250)
    : parseDuration(root.getPropertyValue('--motion-duration-sheet-out'), 200)
  const easing = root.getPropertyValue(direction === 'in' ? '--motion-ease' : '--motion-ease-in').trim()
    || (direction === 'in' ? 'ease-out' : 'ease-in')
  return el.animate(sheetFrames(direction, axis), { duration, easing, fill: direction === 'out' ? 'forwards' : 'none' })
}

/**
 * Vue 的 <Transition :css="false"> 用的兩個鉤子（選擇頁的第二層）。動畫結束才呼叫 done，Vue 那時才拿掉元素
 */
export function sheetTransition(axis: SheetAxis) {
  const run = (el: Element, direction: SheetDirection, done: () => void) => {
    const animation = sheetMotion(el as HTMLElement, direction, axis)
    if (!animation) return done()
    animation.finished.then(done, done)
  }
  return {
    onEnter: (el: Element, done: () => void) => run(el, 'in', done),
    onLeave: (el: Element, done: () => void) => run(el, 'out', done),
  }
}
