// 主圖「捲動前的對比」量測（《03》§4.17）。**只在本機手動跑，不在 pnpm test 裡**：要正式建置與瀏覽器，一輪約三分鐘。
//
// 用法（在專案根目錄）：
//   pnpm hero-contrast                先 nuxt build 再量
//   pnpm hero-contrast --no-build     沿用現有的 .output/（剛 build 過、程式沒有再改的時候）
//
// 第一次要先下載瀏覽器：pnpm exec playwright install webkit
//
// 做什麼：
//   1. 正式建置（nuxt build ＋ nuxt preview，port 3114），不用開發伺服器：
//      開發伺服器在記憶體不足時會一直卡住，畫面上也會出現開發工具的膠囊，跟著被量進去
//   2. 起一個假 Supabase（fake-supabase.mjs，127.0.0.1:54332），**不連正式庫**：建置本身就是正式的那一份，
//      執行時用 NUXT_PUBLIC_SUPABASE_* 蓋掉網址、金鑰與 cookie 名稱；瀏覽器往本機與 Google Fonts 以外的請求一律擋掉，擋到就算失敗
//   3. WebKit，375×667、390×844、320×568，結算頁與豆子詳情，各六種豆子（fake-supabase.mjs 的 BEANS：
//      有照片、沒照片的中深焙與深焙、豆名很長、接近全黑的照片、接近全黑加豆名很長），停在捲動 0
//   4. 主圖標題區與結算頁小數據列的每一行文字：把文字藏起來截圖，取那一行的文字框裡**最差的背景像素**，
//      和文字的顏色算對比。門檻：一般文字 4.5，大字 3（24px 以上，或 18.66px 以上而且字重 700 以上；WCAG 1.4.3）
//   5. 報告寫到 tmp-screenshots/hero-contrast/（已在 .gitignore）：report.md，以及每一種情況一張截圖
//   6. 已知例外（EXCEPTIONS）照樣量、照樣輸出，但不算失敗。其他任何一項沒到門檻、或有該量到的沒量到，結束碼是 1
//
// 不會新增任何路由，不寫任何專案檔案（只寫 .output/ 與 tmp-screenshots/）。

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { webkit } from 'playwright'
import { BEANS, ROASTER, startFakeSupabase } from './fake-supabase.mjs'

// ── 已知例外 ─────────────────────────────────────────
// 每一項都要有日期與原因。拿掉一項，那一項沒到門檻就會讓這支腳本失敗
const EXCEPTIONS = [
  {
    item: '咖啡店名',
    date: '2026-11-30',
    reason: '主圖的漸層整條往下平移 50px（--hero-fade-shift），讓照片多露出一些。標題區第一行（咖啡店名）背後的漸層因此還很淺，使用者決定接受這個取捨',
  },
]

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const OUT = `${ROOT}tmp-screenshots/hero-contrast`
const SB_PORT = 54332
const APP_PORT = 3114
const APP = `http://localhost:${APP_PORT}`
const SB = `http://127.0.0.1:${SB_PORT}`
const COOKIE = 'sb-127-auth-token'

const VIEWPORTS = [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 320, height: 568 }]
const CASE_LABELS = {
  photo: '有照片', 'none-medium-dark': '沒照片（中深焙）', 'none-dark': '沒照片（深焙）', long: '豆名很長', black: '接近全黑的照片', 'black-long': '接近全黑＋豆名很長',
}
const PAGES = [
  {
    label: '結算頁',
    items: ['咖啡店名', '豆名', '本週目標', '日期', '時刻', '收藏', '評分（標籤）', '評分', '養豆（標籤）', '養豆', '紀錄（標籤）', '紀錄', '豆子（標籤）', '豆子'],
    // 結算頁只在新增紀錄存好後出現一次（useSummaryTicket）：直接打開網址會導向紀錄詳情。
    // 先開紀錄詳情，在頁面裡記下 ticket，再用 router 進去——和新增頁存好時走的是同一條路
    open: async (page, bean) => {
      const id = `r-${bean.id}`
      await page.goto(`${APP}/brews/${id}`, { waitUntil: 'networkidle' })
      await page.evaluate(async (brewId) => {
        const nuxt = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt
        nuxt.payload.state['$ssummary-ticket'] = brewId
        await nuxt.$router.push(`/brews/${brewId}/summary`)
      }, id)
    },
  },
  {
    label: '豆子詳情',
    items: ['咖啡店名', '豆名', '養豆（標籤）', '養豆', '沖煮（標籤）', '沖煮', '收藏（標籤）', '收藏'],
    open: (page, bean) => page.goto(`${APP}/beans/${bean.id}`, { waitUntil: 'networkidle' }),
  },
]

// ── 在頁面裡跑：收集每一行文字 ─────────────────────────────
function collectLines(roaster) {
  const lines = []
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const roots = [document.querySelector('.brew-hero__text'), document.querySelector('.brew-hero ~ div > dl')].filter(Boolean)
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim()
      if (!text) continue
      const el = node.parentElement
      const style = getComputedStyle(el)
      const dt = el.closest('dt'), dd = el.closest('dd')
      const label = (dt ?? dd)?.parentElement.querySelector('dt').textContent.trim()
      const item = dt ? `${label}（標籤）` : dd ? label
        : el.closest('h1') ? '豆名'
          : text === roaster ? '咖啡店名'
            : text.startsWith('本週') ? '本週目標'
              : /^\d{4}\//.test(text) ? '日期'
                : /^\d\d:\d\d$/.test(text) ? '時刻' : text
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = style.color
      canvas.fillRect(0, 0, 1, 1)
      const color = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
      const size = Number.parseFloat(style.fontSize), weight = Number(style.fontWeight)
      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0)
      rects.forEach((r, i) => lines.push({
        item, line: rects.length > 1 ? i + 1 : 0, color, large: size >= 24 || (size >= 18.66 && weight >= 700),
        // **行框的頂端去掉 1px。** 漸層的位置是量出來的標題頂端（--hero-title-top）四捨五入成整數 px，標題實際的頂端有小數
        // （例如 375×667 是 212.77 → 213），所以第一行行框最上面那不到 1px 的背景，屬於標題頂端之上的漸層、比較透明；
        // 那裡沒有筆畫（行高大於字），算進去量到的是取整數的誤差，不是文字看起來的對比
        x: r.left, y: r.top + scrollY + 1, w: r.width, h: r.height - 1,
      }))
    }
  }
  return lines
}

// ── 在頁面裡跑：每一行的文字框裡最差的背景像素 ──────────────────
async function worstPixels({ png, lines }) {
  const img = new Image()
  img.src = `data:image/png;base64,${png}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0)
  const k = img.width / innerWidth
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return lines.map((line) => {
    const x0 = Math.floor(line.x * k), y0 = Math.floor(line.y * k), x1 = Math.ceil((line.x + line.w) * k), y1 = Math.ceil((line.y + line.h) * k)
    // 文字框有一部分不在截圖裡就不能算量到
    if (x0 < 0 || y0 < 0 || x1 > img.width || y1 > img.height) return { ...line, ratio: null }
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data
    const text = luminance(line.color)
    let ratio = Infinity, pixel = null
    for (let i = 0; i < data.length; i += 4) {
      const rgb = [data[i], data[i + 1], data[i + 2]]
      const back = luminance(rgb)
      const value = (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05)
      if (value < ratio) { ratio = value; pixel = rgb }
    }
    return { ...line, ratio, pixel }
  })
}

async function waitFor(url, ms, alive) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (!alive()) throw new Error('preview 沒有起來（port 被占用？）')
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error(`等不到 ${url}`)
}

// ── 建置與伺服器 ───────────────────────────────────────
if (!process.argv.includes('--no-build')) {
  console.log('nuxt build…')
  const built = spawnSync('pnpm', ['exec', 'nuxt', 'build'], { cwd: ROOT, encoding: 'utf8' })
  if (built.status !== 0) {
    console.error(built.stdout, built.stderr)
    process.exit(1)
  }
}
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const { server: sb, cookieValue } = await startFakeSupabase(SB_PORT)
const preview = spawn('pnpm', ['exec', 'nuxt', 'preview', '--port', String(APP_PORT)], {
  cwd: ROOT, stdio: 'ignore', detached: true,
  env: { ...process.env, NUXT_PUBLIC_SUPABASE_URL: SB, NUXT_PUBLIC_SUPABASE_KEY: 'fake', NUXT_PUBLIC_SUPABASE_COOKIE_PREFIX: COOKIE },
})
let running = true
preview.on('exit', () => { running = false })
const stopAll = () => { try { process.kill(-preview.pid) } catch {} sb.close() }
process.on('SIGINT', () => { stopAll(); process.exit(130) })

const rows = []
const errors = []
try {
  await waitFor(`${APP}/login`, 60_000, () => running)
  const browser = await webkit.launch()
  for (const viewport of VIEWPORTS) {
    for (const target of PAGES) {
      for (const bean of BEANS) {
        const where = `${viewport.width}×${viewport.height} ${target.label} ${CASE_LABELS[bean.id]}`
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, timezoneId: 'Asia/Taipei', locale: 'zh-TW' })
        await ctx.addCookies([{ name: COOKIE, value: cookieValue, domain: 'localhost', path: '/' }])
        const blocked = new Set()
        await ctx.route(url => !['localhost', '127.0.0.1', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname),
          (r) => { blocked.add(new URL(r.request().url()).origin); return r.abort() })
        const page = await ctx.newPage()
        try {
          await target.open(page, bean)
          await page.waitForSelector('.brew-hero__text h1', { timeout: 20_000 })
          // 照片：清楚與模糊兩份、各有縮圖與原圖，四張都要載完、顯示出來（載入失敗會變成沒有照片的樣子，量到的就不是這一種情況）
          await page.waitForFunction(n => document.querySelectorAll('.brew-hero__photo img').length === n
            && [...document.querySelectorAll('.brew-hero__photo img')].every(i => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1'), bean.photo_path ? 4 : 0, { timeout: 20_000 })
          await page.evaluate(() => document.fonts.ready)
          // 目標環的動畫、字型換完之後重新量的漸層位置
          await page.waitForTimeout(2500)
          await page.screenshot({ path: `${OUT}/${where.replace(/[ ＋]/g, '_')}.png` })
          const lines = await page.evaluate(collectLines, ROASTER)
          for (const item of target.items) if (!lines.some(l => l.item === item)) errors.push(`${where}：找不到「${item}」`)
          for (const line of lines) if (!target.items.includes(line.item)) errors.push(`${where}：多了沒列在 items 的「${line.item}」`)
          if (await page.evaluate(() => scrollY) !== 0) errors.push(`${where}：不在捲動 0`)
          // 藏掉文字，以及固定在畫面上、疊在文字上面的按鈕與分頁列（主圖的背景層不藏）
          await page.evaluate(() => {
            for (const el of document.querySelectorAll('.brew-hero__text, .brew-hero ~ div > dl')) el.style.setProperty('visibility', 'hidden', 'important')
            for (const el of document.querySelectorAll('body *')) {
              if (getComputedStyle(el).position === 'fixed' && !el.matches('.brew-hero__bg')) el.style.setProperty('visibility', 'hidden', 'important')
            }
          })
          await page.waitForTimeout(300)
          // 整頁截圖：矮螢幕（320×568）的小數據列在第一屏之下，也要量到
          const png = (await page.screenshot({ fullPage: true })).toString('base64')
          for (const r of await page.evaluate(worstPixels, { png, lines })) {
            if (r.ratio === null) { errors.push(`${where}：「${r.item}」的文字框超出截圖，沒有量到`); continue }
            const need = r.large ? 3 : 4.5
            const exception = EXCEPTIONS.find(e => e.item === r.item)
            rows.push({ ...r, where, need, verdict: r.ratio >= need ? '過' : exception ? '例外' : '沒過' })
          }
          if (blocked.size) errors.push(`${where}：擋到往外的請求 ${[...blocked].join('、')}`)
          const bad = rows.filter(r => r.where === where && r.verdict !== '過')
          console.log(`${where}：${rows.filter(r => r.where === where).length} 行${bad.map(r => `，${r.verdict} ${r.item} ${r.ratio.toFixed(2)}`).join('')}`)
        }
        catch (e) {
          errors.push(`${where}：${String(e).split('\n')[0]}`)
          console.log(errors.at(-1))
        }
        await ctx.close()
      }
    }
  }
  await browser.close()
}
finally {
  stopAll()
}

// ── 輸出：每一項在每一種情況的值，再給每一項的最低值 ────────────────
const name = r => (r.line ? `${r.item} 第 ${r.line} 行` : r.item)
const lowest = new Map()
for (const r of rows) {
  const key = `${r.where.split(' ')[1]}｜${r.item}`
  if (!lowest.has(key) || r.ratio < lowest.get(key).ratio) lowest.set(key, r)
}
const summary = [...lowest].map(([key, r]) => `| ${key.replace('｜', ' | ')} | ${r.ratio.toFixed(2)} | ${r.need} | ${r.verdict} | ${r.where}${r.line ? `，第 ${r.line} 行` : ''} |`)
const summaryHead = ['| 頁面 | 項目 | 最低的對比 | 門檻 | 結果 | 出現在 |', '|---|---|---|---|---|---|']
const excepted = rows.filter(r => r.verdict === '例外')
fs.writeFileSync(`${OUT}/report.md`, [
  `# 主圖捲動前的對比（WebKit，${new Date().toLocaleDateString('sv', { timeZone: 'Asia/Taipei' })}）`, '',
  '方法、門檻見 scripts/hero-contrast/run.mjs 與《03》§4.17。', '', '## 已知例外', '',
  ...EXCEPTIONS.map(e => `- ${e.item}（${e.date}）：${e.reason}`), '',
  '## 每一項的最低值', '', ...summaryHead, ...summary, '', '## 全部', '',
  '| 情況 | 項目 | 對比 | 門檻 | 結果 | 最差的背景像素 |', '|---|---|---|---|---|---|',
  ...rows.map(r => `| ${r.where} | ${name(r)} | ${r.ratio.toFixed(2)} | ${r.need} | ${r.verdict} | rgb(${r.pixel.join(', ')}) |`),
  ...(errors.length ? ['', '## 沒有量到的', '', ...errors.map(e => `- ${e}`)] : []), '',
].join('\n'))

const failed = rows.filter(r => r.verdict === '沒過')
console.log(`\n每一項的最低值：\n${[...summaryHead, ...summary].join('\n')}`)
console.log(`\n${rows.length} 行：過 ${rows.filter(r => r.verdict === '過').length}、例外 ${excepted.length}、沒過 ${failed.length}`)
for (const e of EXCEPTIONS) console.log(`  已知例外 ${e.item}（${e.date}）：${e.reason}`)
for (const r of failed) console.log(`  沒過 ${r.where} ${name(r)}：${r.ratio.toFixed(2)}，門檻 ${r.need}`)
for (const e of errors) console.log(`  沒有量到 ${e}`)
console.log(`報告：${OUT}/report.md`)
process.exit(failed.length || errors.length || !rows.length ? 1 : 0)
