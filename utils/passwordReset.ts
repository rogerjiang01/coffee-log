// 忘記密碼（/forgot-password，《02》§3、《03》§6.1，2026-12-22）的純邏輯：驗證碼的整理、進度的保存、重新寄送的倒數。
//
// **進度為什麼要留著**：使用者會切到信箱看驗證碼，主畫面的 App 回來時可能重新載入。沒有留的話會回到步驟一，
// 剛收到的驗證碼沒有地方填，再寄一次又讓手上那一組失效。
//
// 只存電子郵件、寄出時間、是否已驗證。**驗證碼和密碼不能存。**
// 「已驗證」另外要和目前登入的帳號對得上才算數（isVerifiedFor）：updateUser 改的是目前登入的那個帳號，
// 只看存下來的進度的話，換了帳號登入之後會改到別人的密碼。

/** 驗證碼的位數 */
export const RESET_CODE_LENGTH = 6
/** 進度保留多久，從寄出算起。和驗證碼的有效時間相同（信裡寫的「1 小時內有效」） */
export const RESET_TTL_MS = 60 * 60 * 1000
/** 寄出之後多久才能重新寄送 */
export const RESEND_WAIT_MS = 60 * 1000

export const RESET_PROGRESS_KEY = 'password-reset'

export interface ResetProgress {
  email: string
  /** 最近一次寄出的時間（ms） */
  sentAt: number
  /** 驗證碼驗過了，只差設定新密碼 */
  verified: boolean
}

/** 驗證碼只留數字：全形轉半形，空白、連字號與其他字拿掉，最多 6 位 */
export function cleanResetCode(raw: string): string {
  return raw
    .replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xFEE0))
    .replace(/[^0-9]/g, '')
    .slice(0, RESET_CODE_LENGTH)
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * 進度的讀寫。storage 傳函式不傳物件：封鎖網站資料的瀏覽器連讀 `localStorage` 這個屬性都會丟錯，要包在 try 裡才接得住。
 * 存不了就算了——這一頁沒被重新載入的話，走完全程不需要它。
 */
export function saveResetProgress(storage: () => StorageLike, progress: ResetProgress): boolean {
  try {
    const { email, sentAt, verified } = progress
    storage().setItem(RESET_PROGRESS_KEY, JSON.stringify({ email, sentAt, verified }))
    return true
  }
  catch {
    return false
  }
}

export function clearResetProgress(storage: () => StorageLike): void {
  try {
    storage().removeItem(RESET_PROGRESS_KEY)
  }
  catch {}
}

/** 讀回進度。沒有、壞掉、超過 1 小時都是 null（後兩種順便清掉） */
export function readResetProgress(storage: () => StorageLike, now: number): ResetProgress | null {
  let raw: string | null = null
  try {
    raw = storage().getItem(RESET_PROGRESS_KEY)
  }
  catch {
    return null
  }
  if (raw === null) return null

  try {
    const value = JSON.parse(raw) as Partial<ResetProgress> | null
    // 用絕對值：裝置的時鐘被往回調過時，寄出時間會在未來，差太多的一樣不算
    if (value && typeof value.email === 'string' && value.email && typeof value.sentAt === 'number'
      && Math.abs(now - value.sentAt) < RESET_TTL_MS) {
      return { email: value.email, sentAt: value.sentAt, verified: value.verified === true }
    }
  }
  catch {}
  clearResetProgress(storage)
  return null
}

/** 存下來的「已驗證」還算不算數：目前登入的帳號就是驗過的那個電子郵件（Supabase 把電子郵件一律轉小寫） */
export function isVerifiedFor(progress: ResetProgress, signedInEmail: string | null | undefined): boolean {
  return progress.verified && !!signedInEmail && progress.email.trim().toLowerCase() === signedInEmail.trim().toLowerCase()
}

/** 還要幾秒才能重新寄送，0 是可以按了 */
export function resendSeconds(sentAt: number, now: number): number {
  const left = Math.ceil((sentAt + RESEND_WAIT_MS - now) / 1000)
  return Math.min(Math.max(left, 0), RESEND_WAIT_MS / 1000)
}
