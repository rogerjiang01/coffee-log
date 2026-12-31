// pnpm flow 裡，哪些主控台的錯誤是預期的。只有一則（2026-12-31，升級 Nuxt 4）：
//
// App 版沒有分享頁，打開 /s/… 是刻意的 404。開場途中的錯誤 Nuxt 一律在主控台印一行：
//   Nuxt 3：「[nuxt] error caught during app initialization … Page not found」
//   Nuxt 4：同一個地方改印代碼 NUXT_E1005，正式建置只有代碼、沒有「找不到頁面」的文字
// 這個代碼是「開場途中出錯」的總稱，不是專指找不到頁面，所以**只放行 App 版、打開 /s/ 那一步**；
// 其他步驟出現就是真的有錯。那一步的畫面是不是「找不到這個頁面」由 run.mjs 另外檢查。

/** 打開分享網址的那一步 */
export const SHARE_STEP = '/s/'

export function isExpectedError({ isApp, step, text }) {
  return isApp && step === SHARE_STEP && /^\[NUXT_E1005\]/.test(text)
}
