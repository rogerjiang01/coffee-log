// 記下使用者遇到的錯誤（client_errors，《01》§17）。接線在 plugins/client-errors.client.ts。
//
// 三個來源：沒被接住的例外（頁面裡的、error.vue、window 的 error 與 unhandledrejection）、
// 以及 errorText 對不上、畫面上顯示「請截圖回報」的那些。
//
// **不能留下使用者的資料**：只存訊息，存之前拿掉網址的查詢字串、uuid 與電子郵件；
// 不存 stack trace，也不存 Supabase 的 details 與 hint（裡面可能有使用者填的內容）。
// **自己出錯時安靜結束**：這裡丟出去的錯會再被 window 接到，變成記錄自己的錯誤。

import { errorReportCode, isNetworkMessage, REPORT_HINT } from './errorMessage.ts'

/** 各欄位的長度上限，和資料表的 check 一致（tests/db/usage-events.test.mjs 會比對） */
export const ERROR_LIMITS = { code: 40, message: 300, route: 200, user_agent: 500, app_version: 40 }

/** 同一次開啟 App 最多記幾筆 */
export const MAX_ERRORS_PER_SESSION = 10

export interface ClientErrorRow {
  user_id: string
  code: string
  message: string | null
  route: string | null
  user_agent: string | null
  app_version: string | null
}

/** 依字元切，不切在一個 emoji 的中間（半個字元資料庫不收） */
function cut(text: string | null | undefined, max: number): string | null {
  return text ? [...text].slice(0, max).join('') : null
}

/** 訊息裡拿掉網址的 ? 與 # 之後、uuid、電子郵件，最多 300 字 */
export function cleanErrorMessage(message: string): string {
  const cleaned = message
    // 先切一次，下面的比對才不會在很長的訊息上跑太久。比 300 長得多，切到的那一段不會留下來
    .slice(0, 2000)
    // 控制字元（含 \0，Postgres 的 text 不收）
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    // 有 / 的一串就當成網址：完整的網址與 /brews/new?bean=… 都算
    .replace(/([^\s?#"'`<>]*\/[^\s?#"'`<>]*)[?#][^\s"'`<>]*/g, '$1')
    .replace(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi, '[id]')
    .replace(/[\w.+%-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .trim()
  return cut(cleaned, ERROR_LIMITS.message) ?? ''
}

/** 路由的樣式：vue-router 的 /brews/:id()/edit → /brews/[id]/edit */
export function routePattern(path: string | undefined): string | null {
  return path ? path.replace(/:(\w+)(?:\([^)]*\))?[*+?]?/g, '[$1]') : null
}

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error
  const message = (error as { message?: unknown } | null | undefined)?.message
  return typeof message === 'string' ? message : ''
}

/**
 * 連不上網路的錯誤。errorText 認得的那幾種（含已經換成中文的），加上 iOS 的說法，
 * 以及頁面的程式檔下載失敗：離線時換頁就是這個，和「檔案不在了」分不出來。
 */
function isNetworkError(message: string): boolean {
  return isNetworkMessage(message)
    || /network connection was lost|appears to be offline|Importing a module script failed|dynamically imported module|ERR_NETWORK|ERR_CONNECTION/i.test(message)
}

export function createErrorRecorder(deps: {
  /** 沒登入是 null：不記 */
  userId: () => string | null
  online: () => boolean
  context: () => { route: string | null, userAgent: string, appVersion: string | null }
  insert: (row: ClientErrorRow) => PromiseLike<unknown>
}) {
  const seen = new Set<string>()

  /** uncaught：window 接到的。前面已經顯示過「請截圖回報」的（toError 丟出來的）那時就記過了，不再記一次 */
  return function record(error: unknown, { uncaught = false } = {}): void {
    try {
      const userId = deps.userId()
      if (!userId || !deps.online()) return
      if ((error as { statusCode?: unknown } | null | undefined)?.statusCode === 404) return
      const message = messageOf(error)
      if (isNetworkError(message)) return
      // 瀏覽器自己的提示，不是例外
      if (uncaught && (message.includes(REPORT_HINT) || message.startsWith('ResizeObserver loop'))) return

      const code = cut(errorReportCode(typeof error === 'string' ? { message } : error), ERROR_LIMITS.code)!
      if (seen.has(code) || seen.size >= MAX_ERRORS_PER_SESSION) return
      seen.add(code)

      const { route, userAgent, appVersion } = deps.context()
      deps.insert({
        user_id: userId,
        code,
        message: cleanErrorMessage(message) || null,
        route: cut(route, ERROR_LIMITS.route),
        user_agent: cut(userAgent, ERROR_LIMITS.user_agent),
        app_version: cut(appVersion, ERROR_LIMITS.app_version),
      }).then(() => {}, () => {})
    }
    catch {
      // 記錄自己出錯：安靜結束
    }
  }
}

type Recorder = ReturnType<typeof createErrorRecorder>
let recorder: Recorder | null = null

/** 由 plugin 接上。伺服器端沒有接，reportClientError 什麼都不做 */
export function setErrorRecorder(next: Recorder | null) {
  recorder = next
}

export function reportClientError(error: unknown, options?: { uncaught?: boolean }): void {
  recorder?.(error, options)
}
