// 忘記密碼（pages/forgot-password.vue，《02》§3，2026-12-22）容易被改壞的幾處接線。純函式在 password-reset.test.ts。

import { readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

export default function run() {
  const r = createReport('忘記密碼的接線')

  r.section('頁面')
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  const page = read('pages/forgot-password.vue')
  r.check(!/watchEffect\(/.test(page), '沒有「已登入就導到 /」的 watchEffect：驗證成功的當下會在密碼更新之前被導走')
  r.check(/if \(userId\.value && !resuming\)/.test(page), '到達時已登入、而且沒有進行中的重設，才導到 /')
  const [verify, update, others, home] = ['auth.verifyOtp({', 'auth.updateUser({', "signOut({ scope: 'others' })", "clearResetProgress(storage)\n    await navigateTo('/'"].map(text => page.indexOf(text))
  r.check(verify > 0 && verify < update && update < others && others < home, '順序：驗證 → 更新密碼 → 其他裝置登出 → 清進度、到 /')
  r.check(/autocomplete="one-time-code"/.test(page) && /inputmode="numeric"/.test(page) && /autocomplete="new-password"/.test(page), '驗證碼與新密碼的 autocomplete')
  r.check(/autocomplete="username" :value="email"/.test(page), '隱藏的帳號欄位，值是這個電子郵件')
  r.check(/exclude: \[[^\]]*'\/forgot-password'/.test(read('nuxt.config.ts')), '沒登入也打得開（redirectOptions.exclude）')
  const login = read('pages/login.vue')
  r.check(/to="\/forgot-password"/.test(login) && !/forgot-password\?/.test(login), '登入頁有入口，電子郵件不放在網址裡')

  return r.finish()
}
