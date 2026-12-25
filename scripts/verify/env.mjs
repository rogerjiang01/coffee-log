// 驗證工具共用的環境（radius-audit、hero-contrast、shots；2026-12-02 從 hero-contrast 抽出來）。
//
//   1. **正式建置**（nuxt build ＋ nuxt preview），不用開發伺服器：開發伺服器在記憶體不足時會卡住，
//      畫面上也有開發工具的膠囊，量測與截圖會把它算進去。三支工具共用同一個 .output/
//   2. 假 Supabase（fake-supabase.mjs），**不連正式庫**：建置本身就是正式的那一份，
//      preview 時用 NUXT_PUBLIC_SUPABASE_* 蓋掉網址、金鑰與 cookie 名稱
//   3. 偽造的登入 cookie：用哪一組資料就用那個使用者登入
//   4. 瀏覽器往本機以外的請求一律擋掉，並記下來。Google Fonts（nuxt.config.ts 載入的 Noto Sans TC）由本機的快取供應：
//      第一次從網路下載、存在 tmp-screenshots/.cache/fonts/，之後不再往外（離線也跑得動，每次的字型一樣）
//
// 記憶體有限：一次只起一個 preview；瀏覽器由各工具自己開一個，狀態依序跑。
// 用法：
//   const env = await startEnv({ argv: process.argv })   // 會先 build，--no-build 沿用現有的 .output/
//   const { ctx, blocked } = await env.context(browser, { viewport, user: 'main' })
//   …
//   env.stop()

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeSupabase } from './fake-supabase.mjs'
import { acquireLock, buildStamp } from './lock.mjs'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const SB_PORT = 54332
export const APP_PORT = 3114
export const APP = `http://localhost:${APP_PORT}`
export const SB = `http://127.0.0.1:${SB_PORT}`
const COOKIE = 'sb-127-auth-token'
/** preview 的 stdout 與 stderr。每次起 preview 時清空 */
export const PREVIEW_LOG = path.join(ROOT, 'tmp-screenshots/verify-preview.log')
/** 驗證工具的鎖：一次只能有一支在跑（lock.mjs） */
export const LOCK = path.join(ROOT, 'tmp-screenshots/.verify.lock')
const NITRO_JSON = path.join(ROOT, '.output/nitro.json')
export const ALLOWED_HOSTS = ['localhost', '127.0.0.1']
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']
const FONT_CACHE = path.join(ROOT, 'tmp-screenshots/.cache/fonts')

/** Google Fonts 的請求：有快取就從快取回，沒有就下載一次存起來。離線又沒有快取時擋掉（畫面會退回系統字型） */
async function fromFontCache(route) {
  const url = route.request().url()
  const file = path.join(FONT_CACHE, createHash('sha1').update(url).digest('hex'))
  if (fs.existsSync(file)) {
    const { contentType } = JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'))
    return route.fulfill({ body: fs.readFileSync(file), contentType, headers: { 'access-control-allow-origin': '*' } })
  }
  try {
    const response = await route.fetch()
    fs.mkdirSync(FONT_CACHE, { recursive: true })
    fs.writeFileSync(file, await response.body())
    fs.writeFileSync(`${file}.json`, JSON.stringify({ url, contentType: response.headers()['content-type'] }))
    return route.fulfill({ response })
  }
  catch {
    console.warn(`⚠ Google Fonts 沒有快取、也下載不到（離線？）：${url}`)
    return route.abort()
  }
}

/** 會進到建置裡的東西。比 .output/ 新的話，--no-build 沿用的就是舊的程式 */
const SOURCES = ['components', 'pages', 'composables', 'utils', 'plugins', 'middleware', 'layouts', 'server', 'assets', 'public', 'types',
  'app.vue', 'error.vue', 'nuxt.config.ts', 'app.config.ts', 'pnpm-lock.yaml']

function newest(target) {
  if (!fs.existsSync(target)) return { time: 0, file: null }
  const stat = fs.statSync(target)
  if (!stat.isDirectory()) return { time: stat.mtimeMs, file: target }
  let best = { time: 0, file: null }
  for (const name of fs.readdirSync(target)) {
    const found = newest(path.join(target, name))
    if (found.time > best.time) best = found
  }
  return best
}

/** 建置比程式舊的話，回傳比它新的那個檔案；沒問題回 null */
export function staleBuild() {
  const stamp = path.join(ROOT, '.output/nitro.json')
  if (!fs.existsSync(stamp)) return { file: null, missing: true }
  const built = fs.statSync(stamp).mtimeMs
  for (const source of SOURCES) {
    const found = newest(path.join(ROOT, source))
    if (found.time > built) return { file: path.relative(ROOT, found.file), missing: false }
  }
  return null
}

export function parseArgs(argv = process.argv) {
  const onlyAt = argv.indexOf('--only')
  return { noBuild: argv.includes('--no-build'), only: onlyAt > 0 ? new RegExp(argv[onlyAt + 1]) : null }
}

export function build({ noBuild }) {
  if (noBuild) {
    const stale = staleBuild()
    if (stale?.missing) throw new Error('沒有 .output/：拿掉 --no-build，先建置一次')
    if (stale) console.warn(`⚠ 建置比程式舊（${stale.file} 比 .output/ 新）：量到的是舊的程式。要量現在的程式，拿掉 --no-build`)
    return
  }
  console.log('nuxt build…')
  const built = spawnSync('pnpm', ['exec', 'nuxt', 'build'], { cwd: ROOT, encoding: 'utf8' })
  if (built.status !== 0) {
    console.error(built.stdout, built.stderr)
    throw new Error('nuxt build 失敗')
  }
}

async function waitFor(url, ms, alive) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (!alive()) throw new Error('preview 沒有起來（port 被占用？另一支驗證工具還在跑？）')
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error(`等不到 ${url}`)
}

/**
 * 建置（或沿用）、起假 Supabase 與 preview。
 * now：假資料從這個時間起算（shots 傳固定的時間）
 * stateful：假 Supabase 能登入、新增會存起來（pnpm flow）
 */
export async function startEnv({ argv = process.argv, now, stateful = false } = {}) {
  // 先拿鎖再建置：建置本身就會換掉另一支正在用的 .output/（見 lock.mjs）
  fs.mkdirSync(path.dirname(LOCK), { recursive: true })
  const release = acquireLock(LOCK)
  process.on('exit', release)
  try { build(parseArgs(argv)) }
  catch (e) { release(); throw e }
  const stamp = buildStamp(NITRO_JSON)
  const fake = await startFakeSupabase(SB_PORT, { now, stateful })
  // 伺服器的輸出（SSR 出錯時的堆疊）寫進檔案：頁面上只看得到 500，原因只在這裡
  fs.mkdirSync(path.dirname(PREVIEW_LOG), { recursive: true })
  const log = fs.openSync(PREVIEW_LOG, 'w')
  const preview = spawn('pnpm', ['exec', 'nuxt', 'preview', '--port', String(APP_PORT)], {
    cwd: ROOT, stdio: ['ignore', log, log], detached: true,
    env: { ...process.env, NUXT_PUBLIC_SUPABASE_URL: SB, NUXT_PUBLIC_SUPABASE_KEY: 'fake', NUXT_PUBLIC_SUPABASE_COOKIE_PREFIX: COOKIE },
  })
  let running = true
  preview.on('exit', () => { running = false })
  const stop = () => { try { process.kill(-preview.pid) } catch {} fake.server.close(); release() }
  process.on('SIGINT', () => { stop(); process.exit(130) })
  try { await waitFor(`${APP}/login`, 60_000, () => running) }
  catch (e) { stop(); throw e }
  /** preview 起來之後 .output/ 被換掉了（手動的 nuxt build 不經過鎖）：之後的 500 不是頁面的問題 */
  const outputChanged = () => buildStamp(NITRO_JSON) !== stamp

  /**
   * 一個瀏覽器 context：登入成 user（false 是沒有登入）、時區台北、擋掉往外的請求。
   * blocked 收集被擋下的來源（擋到就是問題：工具自己決定怎麼報）
   */
  async function context(browser, { viewport, user = 'main', deviceScaleFactor = 1 } = {}) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor, timezoneId: 'Asia/Taipei', locale: 'zh-TW' })
    if (user) await ctx.addCookies([{ name: COOKIE, value: fake.cookieFor(user), domain: 'localhost', path: '/' }])
    const blocked = new Set()
    // 只看 http(s)：blob:（裁切時選的照片）與 data: 是頁面自己產生的，不是往外的請求
    await ctx.route(url => /^https?:$/.test(url.protocol) && !ALLOWED_HOSTS.includes(url.hostname), (r) => {
      if (FONT_HOSTS.includes(new URL(r.request().url()).hostname)) return fromFontCache(r)
      blocked.add(new URL(r.request().url()).origin)
      return r.abort()
    })
    return { ctx, blocked }
  }

  /** 登入成 user 的 cookie（不經過 Playwright 的工具用，例如 ios-scroll 的 WKWebView） */
  const cookie = (user = 'main') => ({ name: COOKIE, value: fake.cookieFor(user), domain: 'localhost', path: '/' })

  return { data: fake.data, context, cookie, stop, outputChanged, setShareMode: mode => fetch(`${SB}/__mode?share=${mode}`) }
}

/**
 * 結算頁只在新增紀錄存好後出現一次（useSummaryTicket）：直接打開網址會導向紀錄詳情。
 * 先開一個頁面，在頁面裡記下 ticket，再用 router 進去——和新增頁存好時走的是同一條路
 */
export async function openSummary(page, brewId, from = `/brews/${brewId}`) {
  if (from) await page.goto(APP + from, { waitUntil: 'networkidle' })
  await page.evaluate(async (id) => {
    const nuxt = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt
    nuxt.payload.state['$ssummary-ticket'] = id
    await nuxt.$router.push(`/brews/${id}/summary`)
  }, brewId)
}
