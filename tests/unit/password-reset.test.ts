// 忘記密碼（utils/passwordReset.ts，《02》§3，2026-12-22）：驗證碼的整理、進度的保存與過期、重新寄送的倒數。
// 頁面的接線在 password-reset-wiring.test.mjs。

import {
  cleanResetCode, clearResetProgress, isRecentlySent, isVerifiedFor, readResetProgress, resendSeconds, saveResetProgress, shouldResume,
  RESET_PROGRESS_KEY, RESET_TTL_MS,
} from '../../utils/passwordReset.ts'
import { createReport } from '../helpers/report.mjs'

const NOW = Date.UTC(2026, 11, 22, 2, 0, 0)
const MINUTE = 60 * 1000

function memory() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
  }
}

export default function run() {
  const r = createReport('忘記密碼：驗證碼的整理與進度的保存')

  r.section('驗證碼只留數字，最多 6 位')
  r.check(cleanResetCode('123456') === '123456', '原樣')
  r.check(cleanResetCode(' 123 456 ') === '123456', '前後與中間的空白')
  r.check(cleanResetCode('123\u00A0456\n') === '123456', '不斷行空格、換行')
  r.check(cleanResetCode('１２３４５６') === '123456', '全形轉半形')
  r.check(cleanResetCode('１２３　４５６') === '123456', '全形數字加全形空白')
  r.check(cleanResetCode('1234567890') === '123456', '超過 6 位：留前 6 位')
  r.check(cleanResetCode('12 34 56 78') === '123456', '先拿掉空白再算位數，不會少留')
  r.check(cleanResetCode('驗證碼 123-456，1 小時內有效') === '123456', '整句貼上')
  r.check(cleanResetCode('012345') === '012345', '開頭的 0 留著')
  r.check(cleanResetCode('abc') === '' && cleanResetCode('') === '', '沒有數字：空的')

  r.section('進度的保存')
  const store = memory()
  const storage = () => store
  const progress = { email: 'a@b.test', sentAt: NOW, verified: false }
  r.check(readResetProgress(storage, NOW) === null, '沒有存過：null')
  r.check(saveResetProgress(storage, progress), '存得進去')
  r.check(JSON.stringify(readResetProgress(storage, NOW + MINUTE)) === JSON.stringify(progress), '讀回來一致')
  saveResetProgress(storage, { ...progress, verified: true })
  r.check(readResetProgress(storage, NOW)?.verified === true, '已驗證的狀態留著')
  const leaky = { ...progress, code: '123456', password: 'secret1' }
  saveResetProgress(storage, leaky)
  r.check(Object.keys(JSON.parse(store.map.get(RESET_PROGRESS_KEY)!)).join() === 'email,sentAt,verified', '只存三項：驗證碼與密碼就算傳進來也不存')
  clearResetProgress(storage)
  r.check(store.map.size === 0, '清得掉')

  r.section('1 小時過期')
  saveResetProgress(storage, progress)
  r.check(readResetProgress(storage, NOW + RESET_TTL_MS - 1) !== null, '59 分 59 秒：還在')
  r.check(readResetProgress(storage, NOW + RESET_TTL_MS) === null, '滿 1 小時：過期')
  r.check(store.map.size === 0, '過期的順便清掉')
  saveResetProgress(storage, progress)
  r.check(readResetProgress(storage, NOW - 2000) !== null, '時鐘往回調兩秒：還算數')
  r.check(readResetProgress(storage, NOW - RESET_TTL_MS) === null, '寄出時間在一小時之後：不算')

  r.section('壞掉的內容與不可用的 localStorage')
  for (const bad of ['', '{', 'null', '[]', '"x"', '{"email":"a@b.test"}', '{"sentAt":1}', `{"email":"","sentAt":${NOW}}`, `{"email":"a@b.test","sentAt":"${NOW}"}`]) {
    store.map.set(RESET_PROGRESS_KEY, bad)
    r.check(readResetProgress(storage, NOW) === null, `讀到 ${JSON.stringify(bad)}：當作沒有`)
  }
  const blocked = () => { throw new Error('SecurityError') }
  const full = () => ({ ...memory(), setItem: () => { throw new Error('QuotaExceededError') } })
  r.check(readResetProgress(blocked, NOW) === null, '連 localStorage 都讀不到：null，不丟錯')
  r.check(saveResetProgress(blocked, progress) === false && saveResetProgress(full, progress) === false, '存不進去：回 false，不丟錯')
  let threw = false
  try { clearResetProgress(blocked) }
  catch { threw = true }
  r.check(!threw, '清不掉也不丟錯')

  r.section('「已驗證」要和目前登入的帳號對得上')
  const done = { ...progress, email: 'Me@B.test', verified: true }
  r.check(isVerifiedFor(done, 'me@b.test'), '同一個帳號（大小寫不同也算）')
  r.check(!isVerifiedFor(done, 'other@b.test'), '換了帳號登入：不算，否則會改到別人的密碼')
  r.check(!isVerifiedFor(done, null) && !isVerifiedFor(done, ''), '沒有登入：不算，要重新驗證')
  r.check(!isVerifiedFor({ ...done, verified: false }, 'me@b.test'), '還沒驗證')

  r.section('從登入頁帶過來的電子郵件和存下來的進度')
  r.check(shouldResume(progress, ''), '沒有帶過來：接著上次的走')
  r.check(shouldResume(progress, ' A@B.test '), '帶過來的是同一個（空白、大小寫不算）：接著走')
  r.check(!shouldResume(progress, 'other@b.test'), '帶過來的是另一個：從步驟一開始，不進舊信箱的驗證碼那一步')
  r.check(!shouldResume({ ...progress, verified: true }, 'other@b.test'), '已驗證的進度也一樣')
  r.check(!shouldResume(null, '') && !shouldResume(null, 'a@b.test'), '沒有進度：步驟一')

  r.section('60 秒內不重寄')
  r.check(isRecentlySent(progress, 'a@b.test', NOW + MINUTE - 1), '同一個電子郵件、59 秒：不重寄')
  r.check(isRecentlySent(progress, 'A@b.test ', NOW), '大小寫與空白不同：算同一個')
  r.check(!isRecentlySent(progress, 'a@b.test', NOW + MINUTE), '滿 60 秒：重寄')
  r.check(!isRecentlySent(progress, 'other@b.test', NOW), '換了電子郵件：馬上寄')
  r.check(!isRecentlySent({ email: '', sentAt: 0 }, '', NOW) && !isRecentlySent({ email: '', sentAt: 0 }, 'a@b.test', NOW), '還沒寄過：寄')

  r.section('重新寄送：60 秒')
  r.check(resendSeconds(NOW, NOW) === 60, '剛寄出：60')
  r.check(resendSeconds(NOW, NOW + 59_001) === 1, '最後一秒：1')
  r.check(resendSeconds(NOW, NOW + MINUTE) === 0 && resendSeconds(NOW, NOW + 10 * MINUTE) === 0, '60 秒之後：0')
  r.check(resendSeconds(NOW, NOW - 10 * MINUTE) === 60, '時鐘往回調：最多 60')

  return r.finish()
}
