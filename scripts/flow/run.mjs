// 主要流程走一遍（2026-12-24）：登入 → 總覽 → 新增紀錄並儲存 → 開碼錶 → 分享 → 關掉瀏覽器再打開，仍然是登入的。
// **只在本機手動跑，不在 pnpm test 裡**：要正式建置與瀏覽器。改了登入狀態的存放、開場、分享網址或 LAETA_TARGET 之後跑。
//
// 用法（在專案根目錄）：
//   pnpm flow                網頁版：nuxt build ＋ nuxt preview
//   pnpm flow --app          App 版：pnpm build:app 的靜態檔，用本機的靜態伺服器供應（找不到的路徑回 index.html，和 Capacitor 相同）
//   加 --no-build            沿用現有的產物
//
// 同一份步驟跑兩種版本，差別只有四處，兩邊都檢查：登入狀態放哪裡、開場由誰挑、分享連結的網域、有沒有分享頁。
// 資料是假 Supabase（stateful：登得進去、新增會存起來），不連正式庫；往外的請求只放行 Google Fonts。
// 這裡驗的是網頁的部分；裝進 iOS 之後（Keychain、鍵盤、系統的分享選單）在模擬器上驗。

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { ALLOWED_HOSTS, APP, APP_PORT, ROOT, SB, SB_PORT, startEnv } from '../verify/env.mjs'
import { FLOW_PASSWORD, startFakeSupabase } from '../verify/fake-supabase.mjs'
import { SHARE_STEP, isExpectedError } from './expected-errors.mjs'

const isApp = process.argv.includes('--app')
const APP_PUBLIC = path.join(ROOT, '.output-app/public')
const OUT = path.join(ROOT, 'tmp-screenshots/flow', isApp ? 'app' : 'web')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/json' }

/** App 版：靜態檔加上假 Supabase */
async function startApp() {
  if (!process.argv.includes('--no-build')) {
    const built = spawnSync('pnpm', ['build:app'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NUXT_PUBLIC_SUPABASE_URL: SB, NUXT_PUBLIC_SUPABASE_KEY: 'fake' } })
    if (built.status !== 0) throw new Error(`build:app 失敗\n${built.stdout}${built.stderr}`)
  }
  const fake = await startFakeSupabase(SB_PORT, { stateful: true })
  const server = http.createServer((req, res) => {
    const file = path.join(APP_PUBLIC, decodeURIComponent(new URL(req.url, APP).pathname))
    // 和 Capacitor 的 iOS 路由相同：網址沒有副檔名一律回 index.html
    const target = path.extname(file) ? file : path.join(APP_PUBLIC, 'index.html')
    if (!target.startsWith(APP_PUBLIC) || !fs.existsSync(target)) { res.writeHead(404); return res.end() }
    res.setHeader('content-type', TYPES[path.extname(target)] ?? 'application/octet-stream')
    res.end(fs.readFileSync(target))
  })
  await new Promise(resolve => server.listen(APP_PORT, 'localhost', resolve))
  return { stop: () => { server.close(); server.closeAllConnections(); fake.server.close(); fake.server.closeAllConnections() } }
}

let failed = 0
const check = (ok, label) => { console.log(`  ${ok ? '✔' : '✘'} ${label}`); if (!ok) failed++ }

const env = isApp ? await startApp() : await startEnv({ stateful: true })
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'laeta-flow-'))
fs.mkdirSync(OUT, { recursive: true })
/** 走到哪一步：主控台的錯誤連同那一步一起記，放行的只有特定的一步（expected-errors.mjs） */
let step = ''
const errors = []
const note = text => errors.push({ step, text })

/** 同一個使用者資料夾：關掉再開就是「關掉 App 再打開」 */
async function open() {
  const ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Taipei', locale: 'zh-TW' })
  await ctx.route(url => /^https?:$/.test(url.protocol) && ![...ALLOWED_HOSTS, 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname), r => r.abort())
  // 記下每一次開場（<html> 的 class）與分享出去的網址
  await ctx.addInitScript(() => {
    window.__splash = []
    window.__shared = []
    const note = () => { const c = document.documentElement?.className ?? ''; if (c && window.__splash.at(-1) !== c) window.__splash.push(c) }
    new MutationObserver(note).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'], childList: true })
    navigator.share = data => { window.__shared.push(data.url); return Promise.resolve() }
  })
  const page = ctx.pages()[0] ?? await ctx.newPage()
  page.on('pageerror', e => note(e.message))
  // 本機沒有網路時 Google Fonts 載不到，不算
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.location().url)) note(`${m.text()}（${m.location().url.replace(APP, '')}）`) })
  await page.goto(`${APP}/`, { waitUntil: 'load' })
  return { ctx, page }
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) })
const splashed = page => page.evaluate(() => window.__splash.join(' '))
async function stored(ctx, page) {
  return {
    cookie: (await ctx.cookies()).some(c => c.name.startsWith('sb-127-auth-token')),
    local: await page.evaluate(() => localStorage.getItem('sb-127-auth-token') !== null),
  }
}

try {
  console.log(`\n主要流程（${isApp ? 'App 版' : '網頁版'}）`)
  let { ctx, page } = await open()

  await page.waitForURL('**/login')
  await page.locator('#email').waitFor()
  check(/splash-on/.test(await splashed(page)), '沒登入：到登入頁，演登入的開場')
  const cover = await page.locator('.auth__cover').getAttribute('src')
  check(/^\/splash\/v1\/cover-[1-4]\.webp$/.test(cover ?? ''), `首圖是四張之一（${cover}）`)
  await page.locator('#email').fill('fake@example.test')
  await page.locator('#password').fill(FLOW_PASSWORD)
  await page.waitForTimeout(1200)
  await shot(page, '1-登入')
  await page.getByRole('button', { name: '登入' }).click()

  await page.getByRole('link', { name: '新增紀錄' }).waitFor()
  check(new URL(page.url()).pathname === '/', '登入後在總覽')
  const where = await stored(ctx, page)
  check(isApp ? where.local && !where.cookie : where.cookie && !where.local, `登入狀態放在 ${isApp ? 'localStorage，沒有 cookie' : 'cookie，沒有 localStorage'}`)
  await page.waitForLoadState('networkidle')
  await shot(page, '2-總覽')

  await page.getByRole('link', { name: '新增紀錄' }).click()
  await page.locator('#brew-bean').click()
  await page.getByRole('dialog', { name: '選擇豆子' }).getByText('瓜地馬拉 微微特南果').click()
  await page.getByRole('dialog', { name: '選擇豆子' }).getByRole('button', { name: '完成' }).click()
  await page.getByRole('dialog', { name: '選擇豆子' }).waitFor({ state: 'detached' })
  await page.locator('#brew-dose').fill('17.3')
  await shot(page, '3-新增紀錄')
  await page.getByRole('button', { name: '儲存' }).click()
  await page.waitForURL('**/summary', { timeout: 6000 })
  await page.locator('.brew-hero__text', { hasText: '瓜地馬拉 微微特南果' }).waitFor()
  check(true, '儲存後到結算頁')
  await shot(page, '4-結算頁')
  const brewId = new URL(page.url()).pathname.split('/')[2]

  await page.getByRole('button', { name: '分享' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '分享', exact: true }).click()
  const shared = await page.evaluate(() => window.__shared[0] ?? '')
  check(shared.startsWith(`${isApp ? 'https://laeta.tw' : APP}/s/`), `分享連結的網域（${shared.replace(/\/s\/.*/, '/s/…')}）`)

  await page.goto(`${APP}/brews`, { waitUntil: 'networkidle' })
  check(await page.locator(`a[href="/brews/${brewId}"]`).count() > 0, '紀錄列表有剛存的那一筆')

  await page.goto(`${APP}/brews/new`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '開始沖煮' }).click()
  await page.getByRole('button', { name: /開始注水/ }).click()
  await page.getByRole('button', { name: /開始停水/ }).waitFor({ timeout: 8000 })
  await page.waitForTimeout(1500)
  check(await page.getByText('注水中').isVisible(), '碼錶在計時')
  await shot(page, '5-碼錶')
  await ctx.close()

  ;({ ctx, page } = await open())
  await page.getByRole('link', { name: '新增紀錄' }).waitFor()
  check(new URL(page.url()).pathname === '/', '關掉再打開：仍然是登入的，直接到總覽')
  check(/splash-app/.test(await splashed(page)), '已登入：演總覽的開場')
  await shot(page, '6-重新打開')

  // 分享頁的縮圖網址要伺服器的 secret key 簽，preview 沒有放：這裡回「沒有照片」（shots 也是攔下來）
  await page.route('**/api/shared-photo/**', r => r.fulfill({ json: { thumb: null, full: null } }))
  step = SHARE_STEP
  await page.goto(`${APP}/s/aaaaaaaaaaaaaaaaaaaaaa`, { waitUntil: 'networkidle' })
  const missing = await page.getByText('找不到這個頁面').isVisible()
  step = ''
  check(missing === isApp, isApp ? 'App 沒有分享頁' : '網頁版有分享頁')

  if (isApp) {
    // 還沒有每週記錄目標的人先到目標設定頁：網頁版由伺服器導向（這裡攔不到），App 由裝置在第一次導覽判斷
    await page.route(`${SB}/rest/v1/weekly_goals*`, r => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }))
    await page.goto(`${APP}/`, { waitUntil: 'networkidle' })
    check(new URL(page.url()).pathname === '/goal', '還沒有目標：打開 App 先到目標設定頁')
  }

  const real = errors.filter(e => !isExpectedError({ isApp, ...e })).map(e => e.text)
  check(real.length === 0, `沒有 console 錯誤${real.length ? `：${[...new Set(real)].join('；')}` : ''}`)
  await ctx.close()
}
catch (e) {
  check(false, `流程中斷：${e.message}`)
  if (errors.length) console.log(errors)
}
finally {
  env.stop()
  fs.rmSync(profile, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} 項沒過` : `\n全部通過。截圖在 ${path.relative(ROOT, OUT)}/`)
process.exit(failed ? 1 : 0)
