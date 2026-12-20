// 按下狀態（《03》§4.29）。
//
// 1. 讓 :active 在 iOS 上套用（2026-12-15）。
//    iOS 的 WebKit 只在頁面上有 touchstart 的監聽時，才在手指按著的時候套用 :active；沒有的話按鈕的按下狀態（變深、頁首按鈕放大）
//    在 iPhone 上完全看不到，桌面的瀏覽器照常。一個什麼都不做的 passive 監聽就夠了，不影響捲動
//
// 2. 卡片、可以點的列、選項膠囊的按下效果（2026-12-16）：延遲、捲動時取消、快速點一下的補上，規則與數值在 utils/pressState.ts。
//    元件只標 data-press，這裡是唯一決定什麼時候加上 data-pressed 的地方。監聽都是 passive，不擋捲動
import { PRESS_SLOP_PX, createPressController, pressKindOf, pressSurface, type PressNode } from '~/utils/pressState'

export default defineNuxtPlugin(() => {
  document.addEventListener('touchstart', () => {}, { passive: true })

  const press = createPressController({
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: id => window.clearTimeout(id),
    now: () => performance.now(),
  })
  let start: { id: number, x: number, y: number } | null = null
  const opts = { passive: true, capture: true }

  document.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return
    const surface = pressSurface(event.target instanceof Element ? event.target as unknown as PressNode : null)
    if (!surface) return
    start = { id: event.pointerId, x: event.clientX, y: event.clientY }
    press.down(surface as unknown as HTMLElement, event.pointerType, pressKindOf(surface))
  }, opts)
  document.addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > PRESS_SLOP_PX) {
      start = null
      press.cancel()
    }
  }, opts)
  document.addEventListener('pointerup', (event) => {
    if (!start || event.pointerId !== start.id) return
    start = null
    press.up()
  }, opts)
  // 捲動開始時 iOS 送 pointercancel；scroll（含捲動容器裡的捲動）是保險
  const cancel = () => {
    start = null
    press.cancel()
  }
  document.addEventListener('pointercancel', cancel, opts)
  document.addEventListener('scroll', () => { if (start) cancel() }, opts)
  window.addEventListener('pagehide', cancel)
})
