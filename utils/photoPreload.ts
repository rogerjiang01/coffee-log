// 背景先載圖的排程（plugins/photo-preload.client.ts；《03》§8）。純邏輯放這裡，碰瀏覽器的部分由外面傳進來。

/** 同時最多載幾張 */
export const PRELOAD_CONCURRENCY = 2

/** 瀏覽器沒有 requestIdleCallback（Safari）時，延後多久 */
export const PRELOAD_FALLBACK_MS = 3000

/**
 * 逐張載入，同時最多 limit 張。載不到的跳過，不重試。
 * ready 在**每一張**開始之前都等一次：使用者這時換到別頁，先讓那一頁載完。
 * 它回 false 就整批停掉（登出、換帳號）。
 */
export async function runPreload(
  urls: string[],
  { load, ready, limit = PRELOAD_CONCURRENCY }: {
    load: (url: string) => Promise<unknown>
    ready: () => Promise<boolean>
    limit?: number
  },
) {
  const queue = [...new Set(urls)]
  let stopped = false
  async function worker() {
    while (!stopped) {
      if (!queue.length) return
      if (!(await ready())) {
        stopped = true
        return
      }
      const url = queue.shift()
      if (url === undefined || stopped) return
      await load(url).catch(() => {})
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
}
