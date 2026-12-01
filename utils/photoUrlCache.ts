// 豆袋照片簽名網址的快取。
//
// **為什麼要快取**：簽名網址每次重新產生，同一張圖第一次是 ?token=abc、
// 第二次是 ?token=xyz，瀏覽器當成兩個不同資源，HTTP 快取完全失效——
// 每次跳頁圖片都重新下載，看得到它一格一格載進來。
// 網址穩定下來，瀏覽器才認得出「這張我已經有了」。
//
// **這推翻了先前「簽名網址一律不快取」的規則。** 當初的顧慮是對的
//（網址有時效，過期後圖會裂掉），解法是連同過期時間一起存、
// 快過期前換新，而不是每次都換新。
//
// 效期 7 天，剩不到 1 天就重新產生。那一天的緩衝是給「頁面開著放一整天」
// 與使用者裝置時鐘誤差用的——網址在畫面上時過期，圖就裂了。
//
// **存在 localStorage（2026-12-01，原本只放記憶體）。** 主畫面的 App 關掉再打開等於重新載入，
// 記憶體清空、網址重新產生，HTTP 快取又認不得——同一張照片每次打開 App 都整張重抓。
// 「重新整理後重抓一次可以接受」是只有小縮圖的時候定的；現在主圖是滿版的原圖（長邊 1600），看得到它閃一下。
// **只有這一份放 localStorage**，查詢快取（useQueryCache）維持在記憶體。
//
// **存的是什麼、放在哪裡**：7 天內有效的照片連結——在到期之前，拿到連結的人不用登入就看得到那張照片。
// 只放在使用者自己的裝置上，依帳號分區，登出時全部清掉：
// - 一個帳號一個 key（photo-urls:v1:{使用者 id}），目前的帳號由 plugins/query-cache-scope.client.ts 接上，
//   和查詢快取同一套規則：每次存取時現讀；沒登入、登入狀態還在切換時不讀也不寫
// - 登出時清掉所有帳號的（pages/settings.vue）。分區已經保證 B 讀不到 A 的，清除是讓離開的人的連結不留在這台裝置上
// - 網址要了一半、回來時帳號已經換了或登出了：不寫（set 的 scope）
//
// **每次都從 localStorage 現讀，記憶體不另外留一份**：別的分頁換了照片（forget）、登出（clear），這裡立刻就知道。
// 一支豆子兩筆、一筆約 500 bytes，讀一次的成本可以忽略。
// localStorage 不能用時（私密瀏覽、配額滿了）退回記憶體，效果和改版前一樣。
// 讀到的東西格式不對、過期、或到期時間比效期還久（裝置時鐘被往回調過）就丟掉，不會出錯。
//
// **照片載入失敗也丟掉**（forgetUrl，2026-12-01）：簽章金鑰換過的話，還沒到期的網址也會失效。
// 什麼算失敗（離線不算）見 utils/photoLoadFailure.ts。
//
// **換照片必須清掉這一筆**：上傳路徑是 {user_id}/{bean_id}.webp 且 upsert，
// 換照片時路徑不變，快取的網址字串也就不變——瀏覽器會繼續給舊的那張圖。
// 見 useBeanPhotos 的 upload 與 remove。
// 在**別台裝置**換照片時這裡不會知道，會沿用舊網址；Storage 的 cacheControl 是 3600，
// 所以最多一小時後瀏覽器會向伺服器確認，拿到新的照片。

import { cacheKeys } from './cacheKeys.ts'

/** 簽名網址的效期（秒）。Supabase 的 createSignedUrl 吃秒數 */
export const SIGNED_URL_TTL_SECONDS = 7 * 24 * 60 * 60

/** 剩下的時間少於這個值就重新產生 */
export const REFRESH_WITHIN_MS = 24 * 60 * 60 * 1000

/** localStorage 的 key 是這個前綴加使用者 id。v1 是格式的版本：換格式時往上加，並記得清掉舊的 */
export const PHOTO_URL_STORAGE_PREFIX = 'photo-urls:v1:'

export interface CachedPhotoUrl {
  url: string
  /** 毫秒時間戳。以產生當下的本機時鐘推算，所以才需要 REFRESH_WITHIN_MS 的緩衝 */
  expiresAt: number
}

export type PhotoUrlStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>

interface Options {
  /** 目前的帳號；回 null 時整個停用。預設是固定的分區，給沒有 Nuxt 執行環境的單元測試用 */
  scope?: () => string | null
  /** 拿不到時回 null 或丟例外，都退回記憶體 */
  storage?: () => PhotoUrlStorage | null
}

/** 只留格式正確、還沒過期的。任何讀不懂的東西都當作沒有 */
function parseEntries(raw: string | null, now: number): Map<string, CachedPhotoUrl> {
  const entries = new Map<string, CachedPhotoUrl>()
  if (!raw) return entries
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  }
  catch {
    return entries
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return entries
  for (const [key, value] of Object.entries(parsed)) {
    const { url, expiresAt } = (value ?? {}) as Partial<CachedPhotoUrl>
    if (typeof url !== 'string' || !url || typeof expiresAt !== 'number') continue
    const left = expiresAt - now
    // 剩下的時間比效期還長：產生之後裝置的時鐘被往回調過，這個到期時間不能信
    if (!(left > 0 && left <= SIGNED_URL_TTL_SECONDS * 1000)) continue
    entries.set(key, { url, expiresAt })
  }
  return entries
}

export function createPhotoUrlCache({ scope = () => 'test', storage = () => null }: Options = {}) {
  /** localStorage 不能用時的退路。內容和寫進 localStorage 的一樣（storage key → JSON） */
  const memory = new Map<string, string>()

  function tryStorage<T>(action: (store: PhotoUrlStorage) => T): T | null {
    try {
      const store = storage()
      return store ? action(store) : null
    }
    catch {
      return null
    }
  }

  const keyOf = (owner: string) => PHOTO_URL_STORAGE_PREFIX + owner

  function read(owner: string, now: number) {
    const key = keyOf(owner)
    // 寫不進 localStorage 的那一份在記憶體裡，比 localStorage 的新
    return parseEntries(memory.get(key) ?? tryStorage(store => store.getItem(key)), now)
  }

  function write(owner: string, entries: Map<string, CachedPhotoUrl>) {
    const key = keyOf(owner)
    const raw = JSON.stringify(Object.fromEntries(entries))
    const saved = tryStorage((store) => {
      if (entries.size) store.setItem(key, raw)
      else store.removeItem(key)
      return true
    })
    if (saved) {
      memory.delete(key)
      return
    }
    memory.set(key, raw)
    // 寫不進去時，裡面那份已經是舊的（可能有剛被 forget 的網址）：能刪就刪
    tryStorage(store => store.removeItem(key))
  }

  const usable = (entry: CachedPhotoUrl | undefined, now: number) =>
    entry && entry.expiresAt - now > REFRESH_WITHIN_MS ? entry.url : null

  /** 還夠新就回網址，否則回 null（不存在、快過期、已過期都一樣） */
  function get(path: string, now: number): string | null {
    const owner = scope()
    return owner ? usable(read(owner, now).get(cacheKeys.photoUrl(path)), now) : null
  }

  /** 一次存一批。owner 是發出請求當下的 currentScope()：回來時帳號已經不是同一個就不寫 */
  function setMany(urls: Iterable<[path: string, url: string]>, now: number, owner = scope()) {
    if (!owner || owner !== scope()) return
    const entries = read(owner, now)
    for (const [path, url] of urls) {
      entries.set(cacheKeys.photoUrl(path), { url, expiresAt: now + SIGNED_URL_TTL_SECONDS * 1000 })
    }
    write(owner, entries)
  }

  function set(path: string, url: string, now: number, owner = scope()) {
    setMany([[path, url]], now, owner)
  }

  /** 換照片或刪照片時呼叫。路徑不變但內容變了，舊網址不能再用 */
  function forget(path: string, now = Date.now()) {
    const owner = scope()
    if (!owner) return
    const entries = read(owner, now)
    entries.delete(cacheKeys.photoUrl(path))
    // 就算這裡沒讀到也照樣寫回去：可能是時鐘對不上被當成過期，原本那一筆還躺在 localStorage 裡
    write(owner, entries)
  }

  /** 這個網址是不是目前帳號的快取裡那一個 */
  function hasUrl(url: string, now = Date.now()) {
    const owner = scope()
    return !!owner && [...read(owner, now).values()].some(entry => entry.url === url)
  }

  /**
   * 照片載入失敗時呼叫。**用網址找，不用路徑**：那張照片已經換了新網址的話，不能把新的丟掉。
   * owner 是失敗當下的 currentScope()：之後換了帳號或登出就不動
   */
  function forgetUrl(url: string, owner = scope(), now = Date.now()) {
    if (!owner || owner !== scope()) return
    const entries = read(owner, now)
    const found = [...entries].filter(([, entry]) => entry.url === url)
    if (!found.length) return
    for (const [key] of found) entries.delete(key)
    write(owner, entries)
  }

  /**
   * 列表用：把一批路徑分成「快取裡有且夠新」與「需要重新產生」兩堆，
   * 只為後者發請求。重複與空值在這裡去掉。
   */
  function partition(paths: (string | null | undefined)[], now: number) {
    const owner = scope()
    const entries = owner ? read(owner, now) : new Map<string, CachedPhotoUrl>()
    const fresh = new Map<string, string>()
    const stale: string[] = []
    for (const path of new Set(paths.filter((p): p is string => !!p))) {
      const url = usable(entries.get(cacheKeys.photoUrl(path)), now)
      if (url) fresh.set(path, url)
      else stale.push(path)
    }
    return { fresh, stale }
  }

  /** 登出時呼叫：所有帳號的都清掉。只動自己前綴的 key */
  function clear() {
    memory.clear()
    tryStorage((store) => {
      const found: string[] = []
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i)
        if (key?.startsWith(PHOTO_URL_STORAGE_PREFIX)) found.push(key)
      }
      // 邊走邊刪會讓 index 錯位，收集完再刪
      for (const key of found) store.removeItem(key)
    })
  }

  return { get, set, setMany, forget, hasUrl, forgetUrl, partition, clear, currentScope: () => scope() }
}
