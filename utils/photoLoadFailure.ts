// 豆袋照片載入失敗時，丟掉裝置上的那個簽名網址，下次顯示重新要（2026-12-01，《03》§8）。
//
// **為什麼需要**：簽名網址存在 localStorage、最多沿用 6 天（utils/photoUrlCache.ts）。
// Supabase 的簽章金鑰換過，還沒到期的網址也會失效；不丟的話照片會一直裂到到期，重新整理也救不回來。
//
// **離線、請求沒有送出去不算失敗**，不丟：網址沒有壞，丟了只會讓裝置快取裡的照片白白重新下載。
// <img> 的 error 事件分不出「伺服器拒絕」和「沒連上」，所以另外發一次不吃快取的請求確認：
//   navigator.onLine 是 false   不丟（也不發確認的請求）
//   確認的請求沒有送到（丟例外） 不丟
//   伺服器回了錯誤（400、404…） 丟
//   伺服器回成功                網址是好的（剛才斷線、或那一刻才恢復），不丟
// 當下的畫面不因此改變；這裡只管下次拿到的是哪個網址。

interface Deps {
  /** 這個網址是不是目前帳號的快取裡那一個。不是（分享頁、已經換過）就什麼都不做 */
  has: (url: string) => boolean
  /** 丟掉。確認的途中換了帳號、登出，或那張照片已經換了新網址，都不能動到 */
  forget: (url: string, owner: string | null) => void
  currentScope: () => string | null
  online: () => boolean
  /** 伺服器回成功是 true、回錯誤是 false；沒送到就丟例外 */
  check: (url: string) => Promise<boolean>
}

export function createPhotoFailureHandler({ has, forget, currentScope, online, check }: Deps) {
  /** 同一個網址同時在好幾個 <img> 上（清楚與模糊兩份、列表與卡片）：只確認一次 */
  const checking = new Map<string, Promise<void>>()

  async function run(url: string) {
    const owner = currentScope()
    if (!online() || !has(url)) return
    let ok: boolean
    try {
      ok = await check(url)
    }
    catch {
      return
    }
    // 回應到了才斷線，前面那次失敗也不能確定是網址的問題
    if (ok || !online()) return
    forget(url, owner)
  }

  return function onPhotoFailed(url: string): Promise<void> {
    const pending = checking.get(url)
    if (pending) return pending
    const promise = run(url).finally(() => checking.delete(url))
    checking.set(url, promise)
    return promise
  }
}

/** 只看伺服器收不收這個網址：不吃快取，拿到狀態碼就中斷，不下載內容 */
export async function checkPhotoUrl(url: string): Promise<boolean> {
  const controller = new AbortController()
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
    return response.ok
  }
  finally {
    controller.abort()
  }
}
