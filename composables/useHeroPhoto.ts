/**
 * 主圖（BrewHero）要的縮圖與原圖網址。結算頁與豆子詳情共用，兩頁的取得方式只有這一份。
 *
 * 快取裡現成的先給（同步，不等請求）：從列表、總覽進來時縮圖剛載過，主圖第一格就有東西可畫。
 * 再一次要齊兩個網址（都在快取裡時不發請求），回來補上缺的或換掉過期的。
 *
 * 網址一到就先開始載圖：這兩頁的主圖要等紀錄讀回來才畫，不必讓照片跟著等。
 */
export function useHeroPhoto() {
  const { photoUrls, cachedPhotoUrls } = useBeanPhotos()
  const thumb = ref<string | null>(null)
  const full = ref<string | null>(null)
  let current: string | null = null

  function show(next: { thumb: string | null, full: string | null }) {
    for (const url of [next.thumb, next.full]) if (url) new Image().src = url
    thumb.value = next.thumb
    full.value = next.full
  }

  async function load(path: string | null | undefined) {
    if (!path || path !== current) {
      thumb.value = null
      full.value = null
    }
    current = path ?? null
    if (!path) return
    show(cachedPhotoUrls(path))
    const urls = await photoUrls(path).catch(() => null)
    // 要的途中換了照片（或被移除）：這個結果已經不是現在這張。要不到時留著快取裡那份
    if (current === path && urls && (urls.thumb !== thumb.value || urls.full !== full.value)) show(urls)
  }

  return { thumb, full, load }
}
