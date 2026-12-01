// 背景先載圖（2026-12-01，《03》§8）：打開 App、第一個畫面畫完之後，趁閒置時把
// 「還沒喝完」的豆子的原圖先載好，點進豆子詳情時主圖直接從裝置的快取出來。
//
// - 每次打開 App 一次；登入、換帳號之後對新的帳號再一次。登出就停
// - 豆子清單沿用總覽的查詢（cacheKeys.beanActive，已經查過就不再查），簽名網址一次批次要
// - 載圖用 new Image()，和畫面上的 <img> 是同一種請求，所以吃同一份 HTTP 快取：
//   已經在快取裡的不會重新下載（超過 cacheControl 的一小時會問一次伺服器，回 304）。
//   只載進快取，不 decode，不佔記憶體
// - 不擋畫面：優先度低、同時最多 2 張，而且每一張開始之前都等畫面載完（沒有骨架、沒有還在載的圖）

import { PRELOAD_FALLBACK_MS, runPreload } from '../utils/photoPreload.ts'

const POLL_MS = 250

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** 畫面載完了：沒有骨架（各頁的骨架都標 aria-busy），畫面上的圖也都載完了 */
function screenSettled() {
  return document.readyState === 'complete'
    && !document.querySelector('[aria-busy="true"]')
    && Array.from(document.images).every(img => img.complete)
}

/** 趁閒置。不支援 requestIdleCallback（Safari）就延後幾秒 */
function idle() {
  return new Promise<void>((resolve) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve())
    else setTimeout(resolve, PRELOAD_FALLBACK_MS)
  })
}

function loadLow(url: string) {
  return new Promise<void>((resolve) => {
    const img = new Image()
    // 一定要在 src 之前設，設了 src 就開始要了
    img.fetchPriority = 'low'
    img.decoding = 'async'
    img.onload = () => resolve()
    img.onerror = () => {
      // 不在文件裡，document 的監聽收不到：自己回報，網址不能用的話下次重新要
      void reportPhotoFailure(url)
      resolve()
    }
    img.src = url
  })
}

export default defineNuxtPlugin((nuxtApp) => {
  const userId = useCurrentUserId()
  const cache = useQueryCache()
  const fetchActiveBeans = useActiveBeans()
  const { signedUrls } = useBeanPhotos()

  async function activeBeans() {
    const key = cacheKeys.beanActive()
    let beans = cache.peek<ActiveBean[]>(key)?.data ?? null
    // 還沒查過（第一個畫面不是總覽、紀錄）才查。和頁面共用同一格快取
    if (!beans) await cache.swr(key, fetchActiveBeans, { apply: (rows) => { beans = rows } }).settled
    return beans ?? []
  }

  async function preload(owner: string) {
    const ready = async () => {
      while (userId.value === owner && !screenSettled()) await wait(POLL_MS)
      return userId.value === owner
    }
    if (!(await ready())) return
    await idle()
    // 閒置之前可能又換了一頁
    if (!(await ready())) return
    const paths = (await activeBeans()).map(bean => bean.photo_path).filter((path): path is string => !!path)
    if (!paths.length || userId.value !== owner) return
    const urls = await signedUrls(paths)
    await runPreload(paths.flatMap(path => urls.get(path) ?? []), { load: loadLow, ready })
  }

  nuxtApp.hook('app:mounted', () => {
    watch(userId, (owner) => {
      // 失敗就算了：照片在點進去時照舊會載
      if (owner) preload(owner).catch(e => console.warn('[photo-preload]', e))
    }, { immediate: true })
  })
})
