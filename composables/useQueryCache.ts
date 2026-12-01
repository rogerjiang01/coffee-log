// stale-while-revalidate 的客戶端快取。
//
// 要解決的不是「查詢慢」，是「每次跳頁都得等一趟來回」。
// 到東京的 RTT 約 115ms 是物理距離，減不掉；能減的是來回的次數。
// 命中時畫面立刻出來，同時背景重查，資料真的變了才更新。
//
// **放記憶體不放 localStorage。** 重新整理後重抓一次可以接受，
// 跨分頁一致性要處理的東西（storage 事件、序列化、配額）不值得。
//
// 沒有大小上限：單一使用者的資料量級是幾百 KB（一筆紀錄約 500 bytes，
// 1000 筆也才 500KB），比一張豆袋照片還小。
//
// **照片的簽名網址不在這裡快取**，另有 utils/photoUrlCache.ts（那一份存在 localStorage，理由寫在那裡）。
// 它需要的不是 SWR：過期的網址不能先拿來畫再背景換新，那會先出現一張裂圖。
// 它要的是「還夠新就用，快過期就換」，並且連同過期時間一起存。

// 明寫 import 而不是靠 Nuxt 自動匯入：測試要能直接載入這支檔案，
// 量的才是真正跑在使用者機器上的那段程式，不是一份仿製品。
import { checkCacheShape, invalidationsFor, matchesPattern, type Mutation } from '../utils/cacheKeys.ts'

interface Entry {
  data: unknown
  /** 只有部分欄位。從列表帶進詳情頁時會是 true */
  partial: boolean
}

// 模組層的 Map 在 SSR 時是跨請求共用的，所以伺服器端一律不快取（見 swr）。
// 本專案的資料查詢全部在 onMounted 發生，伺服器端本來就走不到這裡。
//
// **依使用者分區。** 實際存放的 key 是「使用者 id ＋ 分隔字元 ＋ cacheKeys 的 key」。
// 快取在記憶體裡、跨頁面存活，換帳號是站內跳轉、不會重新載入；
// 不分區的話，B 登入後第一個畫面會先用 A 的資料畫出來（命中就同步 apply），
// 等背景重查回來才換掉——那就是「閃一秒上一個帳號」。
// 分區之後 B 的格子是空的，第一次一律未命中、走骨架，不需要任何清除動作；
// 上一個人有沒有正常登出都無所謂。登出時的 clear() 仍然保留，但不是唯一防線。
const store = new Map<string, Entry>()

/** 同一個 key 同時被要兩次時共用一個請求，不發兩次。key 與 store 相同，也是分區過的 */
const inflight = new Map<string, Promise<unknown>>()

const SCOPE_SEPARATOR = '\u0001'

/**
 * 目前的分區，也就是登入者的 id。由 plugins/query-cache-scope.client.ts 接上
 * useCurrentUserId；每次存取時現讀，不在 useQueryCache() 當下取——
 * 元件可能在 A 的時候 setup、在 B 的時候才查詢。
 *
 * 回 null（沒登入、或登入狀態還在切換）時整個快取停用：不讀、不寫，
 * 查詢照常發出。寧可多等一趟來回，也不能把資料放進一個誰都能讀的格子。
 *
 * 預設是固定的分區，給沒有 Nuxt 執行環境的單元測試用。
 */
let currentScope: () => string | null = () => 'test'

export function setQueryCacheScope(scope: () => string | null) {
  currentScope = scope
}

function scoped(key: string): string | null {
  const scope = currentScope()
  return scope ? `${scope}${SCOPE_SEPARATOR}${key}` : null
}

/** 分區過的 key 取回 cacheKeys 的那一段，給失效比對用 */
function unscoped(stored: string) {
  return stored.slice(stored.indexOf(SCOPE_SEPARATOR) + 1)
}

export interface SwrHandlers<T> {
  /** 資料到手時呼叫。命中會呼叫一次，背景重查回來若有變動再呼叫一次 */
  apply: (data: T) => void
  /**
   * 查詢失敗。**只在沒有快取可用時呼叫**——畫面上已經有正確內容時，
   * 背景重新驗證失敗不該把它蓋掉，那只會讓使用者看到莫名其妙的錯誤。
   */
  onError?: (error: unknown) => void
}

export function useQueryCache() {
  function peek<T>(key: string): { data: T, partial: boolean } | null {
    const full = scoped(key)
    const entry = full ? store.get(full) : undefined
    return entry ? { data: entry.data as T, partial: entry.partial } : null
  }

  /**
   * 先放進去一份不完整的資料。用在「列表已經查到的欄位，
   * 別讓詳情頁再要一次」——例如豆子列表已有豆名、照片路徑、烘焙日期。
   *
   * 已經有完整資料時不覆蓋：部分蓋過完整是退步。
   *
   * 這裡刻意不做欄位集合檢查——半成品的欄位本來就比較少，那是設計而非錯誤。
   */
  function prime<T>(key: string, data: T) {
    const full = scoped(key)
    if (!full) return
    const existing = store.get(full)
    if (existing && !existing.partial) return
    store.set(full, { data, partial: true })
  }

  /** 寫進指定的分區。查詢回來時用發出當下的分區，不是回來當下的 */
  function write(full: string, data: unknown) {
    // 開發模式才檢查：同一個 key 被不同欄位的查詢共用時會靜默壞掉，
    // 說明見 utils/cacheKeys.ts 的「同一個 key 的欄位集合必須一致」
    if (import.meta.dev) {
      const warning = checkCacheShape(unscoped(full), data)
      if (warning) console.warn(warning)
    }
    store.set(full, { data, partial: false })
  }

  function set<T>(key: string, data: T) {
    const full = scoped(key)
    if (full) write(full, data)
  }

  /**
   * 清掉符合任一樣式的 key。樣式結尾的 `*` 是前綴比對。
   * 所有分區一起清：寫入只可能來自目前的使用者，但多清別人的格子沒有壞處，
   * 少清則要多想一條規則。
   */
  function invalidate(patterns: string[]) {
    const hit = (full: string) => patterns.some(pattern => matchesPattern(unscoped(full), pattern))
    for (const key of [...store.keys()]) {
      if (hit(key)) store.delete(key)
    }
    // 正在飛的請求也要作廢，否則它回來會把舊資料寫回去
    for (const key of [...inflight.keys()]) {
      if (hit(key)) inflight.delete(key)
    }
  }

  /** 寫入之後呼叫。對應關係定義在 utils/cacheKeys.ts */
  function invalidateAfter(mutation: Mutation) {
    invalidate(invalidationsFor(mutation))
  }

  async function run<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const full = scoped(key)
    // 沒有分區（沒登入、登入狀態切換中）：直接查，不共用、不留下
    if (!full) return await fetcher()

    const pending = inflight.get(full) as Promise<T> | undefined
    if (pending) return await pending

    const promise = fetcher()
      .then((data) => {
        // 這中間可能被 invalidate 或 clear 掉了。還在 inflight 裡才代表這份結果仍然有效
        if (inflight.get(full) === promise) write(full, data)
        return data
      })
      .finally(() => {
        if (inflight.get(full) === promise) inflight.delete(full)
      })

    inflight.set(full, promise)
    return await promise
  }

  /**
   * 快取命中就立刻 apply 並在背景重查；未命中就等查詢回來再 apply。
   *
   * 回傳 `hit`：呼叫端用它決定要不要顯示骨架。命中時同步就 apply 過了，
   * 骨架連一幀都不該出現。
   */
  function swr<T>(key: string, fetcher: () => Promise<T>, handlers: SwrHandlers<T>): {
    hit: boolean
    settled: Promise<void>
  } {
    if (import.meta.server) {
      return {
        hit: false,
        settled: fetcher().then(handlers.apply).catch(e => handlers.onError?.(e)),
      }
    }

    const cached = peek<T>(key)

    if (cached) {
      handlers.apply(cached.data)
      const settled = run(key, fetcher)
        .then((fresh) => {
          // 只有真的變了才動畫面：無謂的重繪會讓捲動位置與輸入焦點跳掉
          if (JSON.stringify(fresh) !== JSON.stringify(cached.data)) handlers.apply(fresh)
        })
        // 背景重新驗證失敗不蓋掉畫面上已經正確的內容，只留線索
        .catch(e => console.warn(`[cache] 背景重新驗證失敗：${key}`, e))
      return { hit: true, settled }
    }

    const settled = run(key, fetcher)
      .then(handlers.apply)
      .catch((e) => { handlers.onError?.(e) })
    return { hit: false, settled }
  }

  /**
   * 登出時整個清空，所有分區。分區已經保證 B 讀不到 A 的格子，
   * 這一步是讓離開的人的資料不再留在這台裝置的記憶體裡。
   * 飛行中的請求一起作廢，回來時 run 會發現自己已不在 inflight 而不寫入。
   */
  function clear() {
    store.clear()
    inflight.clear()
  }

  return { swr, peek, prime, set, invalidate, invalidateAfter, clear }
}

/** 測試用：清空整個快取 */
export function __resetQueryCache() {
  store.clear()
  inflight.clear()
}
