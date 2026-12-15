// 讓 :active 在 iOS 上套用（2026-12-15，《03》§4.29「按下狀態」）。
// iOS 的 WebKit 只在頁面上有 touchstart 的監聽時，才在手指按著的時候套用 :active；沒有的話按鈕的按下狀態（變深、頁首按鈕放大）
// 在 iPhone 上完全看不到，桌面的瀏覽器照常。一個什麼都不做的 passive 監聽就夠了，不影響捲動
export default defineNuxtPlugin(() => {
  document.addEventListener('touchstart', () => {}, { passive: true })
})
