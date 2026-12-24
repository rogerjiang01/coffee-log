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
  r.check(/if \(!shouldResume\(progress, carriedEmail\)\)/.test(page) && /if \(isRecentlySent\(lastSent\.value, email\.value, now\.value\)\) saveProgress\(false\)\s*else \{\s*const failed = await requestCode\(\)/.test(page), '帶過來的電子郵件不同時從步驟一開始；60 秒內不重寄')
  r.check(/@complete="verify"/.test(page) && /if \(busy\.value \|\| code\.value\.length < RESET_CODE_LENGTH\) return/.test(page), '填滿 6 位自動驗證，驗證期間不重複送出')
  r.check(/isVerifiedFor\(progress, signedInEmail\) \? 'password' : 'code'/.test(page), '已驗證（而且帳號對得上）直接在步驟三')
  r.check(/autocomplete="new-password"/.test(page), '新密碼的 autocomplete')
  r.check(/autocomplete="username" :value="email"/.test(page), '隱藏的帳號欄位，值是這個電子郵件')
  r.check(/exclude: \[[^\]]*'\/forgot-password'/.test(read('nuxt.config.ts')), '沒登入也打得開（redirectOptions.exclude）')
  const input = read('components/ResetCodeInput.vue')
  const inputTemplate = input.slice(input.indexOf('\n<template>'), input.indexOf('\n<style'))
  r.check((inputTemplate.match(/<input\b/g) || []).length === 1, '驗證碼只有一個 input，六格只是顯示')
  r.check(/autocomplete="one-time-code"/.test(inputTemplate) && /inputmode="numeric"/.test(inputTemplate) && /aria-label="驗證碼"/.test(inputTemplate) && /cleanResetCode\(/.test(input), '數字鍵盤、自動填入、無障礙名稱、整理貼上的內容')
  r.check(!/\b(readonly|disabled)\b/.test(inputTemplate), '驗證中不停用輸入框：焦點與鍵盤要留著')
  const shell = read('components/AuthStepShell.vue')
  r.check(/\.auth-step__body \{[^}]*background: var\(--bg\);/.test(shell) && /\.auth-step__fade \{[^}]*flex: 1;/.test(shell), '內容底下是不透明的 --bg，首圖只露在下面的剩餘空間')
  const login = read('pages/login.vue')
  r.check(/to="\/forgot-password"/.test(login) && !/forgot-password\?/.test(login), '登入頁有入口，電子郵件不放在網址裡')

  return r.finish()
}
