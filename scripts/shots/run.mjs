// 截圖組（2026-12-02）：每一輪產出同一套截圖，審的人每次看同一份。**只在本機跑，不在 pnpm test 裡**。
//
// 用法（在專案根目錄）：
//   pnpm shots                         先 nuxt build 再截
//   pnpm shots --no-build              沿用現有的 .output/（建置比程式舊時會印警告）
//   pnpm shots --only "結算頁|豆子詳情"   只跑「頁面 狀態」符合的
//
// 第一次要先下載瀏覽器：pnpm exec playwright install webkit
//
// 做什麼：
//   1. 共用的驗證環境（scripts/verify/env.mjs）：正式建置、假 Supabase、偽造的登入 cookie，**不連正式庫**
//   2. WebKit，390×844 與 320×568，逐一開啟共用的狀態清單（scripts/verify/states.mjs，和 radius-audit 同一份）。
//      瀏覽器的時鐘固定在 NOW（假資料也從 NOW 起算）：「本週」「今天」「養豆 N 天」每天跑都一樣
//   3. 每個狀態一張整頁截圖；有主圖的頁面（結算頁、豆子詳情）另外加一張第一屏
//   4. 每個狀態順便檢查：
//      a 畫面上的文字有資料庫格式的日期（YYYY-MM-DD、ISO 時間）：補上 date-format.test.mjs 靜態檢查看不到的那一類
//      b 頁面橫向溢出：scrollWidth 大於視窗寬，或元素超出視窗右緣、被卡片這類 overflow: hidden 的祖先裁掉
//        （scrollWidth 看不到這一種：頁面不會橫向捲動，但東西被切掉了）。自己會橫向捲動的容器（比較表）裡的不算；
//        被框裁掉的**純裝飾**（照片、主圖沒有照片時的豆子圖樣：沒有文字、沒有可以操作的東西）是裁切，不算（《03》§4.17）
//      c console 錯誤、未處理的錯誤與 promise rejection、往本機以外的請求（Google Fonts 由本機的快取供應，見 env.mjs）。
//        「Failed to preconnect」不算：那是 <link rel="preconnect"> 的連線，不是請求，只在離線時出現
//      已知的照 known.mjs 放行。沒過的寫進報告，結束碼是 1
//   5. 輸出到 tmp-screenshots/shots/<commit 短碼>/（已在 .gitignore）：
//      頁面_狀態_寬.png（有主圖的另有 頁面_狀態_寬_第一屏.png）、index.html（依頁面分組，390 與 320 並排）、report.md、results.json
//      --only 只重截符合的狀態，index.html 與 report.md 用這個資料夾裡全部的結果重寫
//
// 記憶體有限：一個 preview、一個瀏覽器，狀態依序跑，一次只開一頁。

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { webkit } from 'playwright'
import { ROOT, SB, parseArgs, startEnv } from '../verify/env.mjs'
import { STATES, labelOf, openState } from '../verify/states.mjs'
import { applyExceptions } from '../../tests/helpers/rule.mjs'
import { KNOWN } from './known.mjs'

/** 瀏覽器與假資料的「現在」：2026-12-02（週三）10:00，台北 */
export const NOW = Date.parse('2026-12-02T10:00:00+08:00')
const WIDTHS = [{ width: 390, height: 844 }, { width: 320, height: 568 }]
const IMG = fs.readFileSync(`${ROOT}public/splash/v1/cover-1.webp`)
const { only } = parseArgs()

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
const commit = git('rev-parse', '--short', 'HEAD')
const dirty = git('status', '--porcelain', '--untracked-files=no') !== ''
const OUT = `${ROOT}tmp-screenshots/shots/${commit}`
const fileOf = (s, width, suffix = '') => `${`${s.page}_${s.state}`.replace(/[\\/:：?*"<>|\s]+/g, '_')}_${width}${suffix}.png`

// ── 在頁面裡跑：a 與 b ───────────────────────────────────────
function inspect() {
  const dates = [...new Set(document.body.innerText.match(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g) ?? [])]
  const width = document.documentElement.clientWidth
  const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
  // 超出視窗右緣的元素：只列最外層的那一個（裡面的子元素跟著超出，不重複列）。
  // 在會橫向捲動的容器裡的不算；被 overflow: hidden／clip 的祖先裁掉的照樣列，寫出是誰裁的
  const scroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false }
  const clipper = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/hidden|clip/.test(getComputedStyle(p).overflowX)) return p; return null }
  const describe = el => `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].slice(0, 2).join('.')}` : ''}`
  const out = [...document.body.querySelectorAll('*')].filter((el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.right > width + 0.5 && getComputedStyle(el).visibility !== 'hidden' && !scroller(el)
  })
  // 被框裁掉的純裝飾（照片的 cover、主圖模糊那一份放大、沒有照片時的豆子圖樣）是裁切，不是溢出：
  // 沒有文字，也沒有可以操作的東西
  const decorative = el => !el.textContent.trim() && !el.matches('a, button, input, select, textarea, [role], [tabindex]') && !el.querySelector('a, button, input, select, textarea, [role], [tabindex]')
  const overflow = out.filter(el => !out.includes(el.parentElement) && !(decorative(el) && clipper(el))).map((el) => {
    const name = el.getAttribute('aria-label') || el.closest('[aria-label]')?.getAttribute('aria-label') || el.textContent.trim().replace(/\s+/g, ' ').slice(0, 16)
    const clip = clipper(el)
    return `${describe(el)}「${name}」超出視窗 ${Math.round(el.getBoundingClientRect().right - width)}px${clip ? `，被 ${describe(clip)} 裁掉` : ''}`
  })
  return { dates, scrollWidth, width, overflow }
}

fs.mkdirSync(OUT, { recursive: true })
const resultsFile = `${OUT}/results.json`
const results = fs.existsSync(resultsFile) && only ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {}
const started = Date.now()
const env = await startEnv({ now: NOW })
let shots = 0
try {
  const browser = await webkit.launch()
  for (const s of STATES) {
    const label = labelOf(s)
    if (only && !only.test(label)) continue
    for (const viewport of WIDTHS) {
      const key = `${label} ${viewport.width}`
      const issues = []
      const { ctx, blocked } = await env.context(browser, { viewport, user: s.user ?? 'main', deviceScaleFactor: 2 })
      await ctx.clock.setFixedTime(NOW)
      // WebKit 沒有剪貼簿權限可以給：複製一律成功（「無法複製」那個狀態自己再蓋掉）
      await ctx.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } }))
      const page = await ctx.newPage()
      page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to preconnect/.test(m.text())) issues.push(['console 錯誤', m.text().split('\n')[0].slice(0, 200)]) })
      page.on('pageerror', e => issues.push(['未處理的錯誤', String(e.message ?? e).split('\n')[0].slice(0, 200)]))
      const files = []
      try {
        await openState(page, s, { img: IMG, sb: SB, setShareMode: env.setShareMode })
        await page.waitForFunction(() => [...document.images].every(i => i.complete), null, { timeout: 8000 }).catch(() => {})
        await page.evaluate(() => document.fonts.ready)
        const found = await page.evaluate(inspect)
        for (const d of found.dates) issues.push(['資料庫格式的日期', d])
        if (found.scrollWidth > found.width) issues.push(['橫向溢出', `頁面可以橫向捲動：scrollWidth ${found.scrollWidth}（視窗 ${found.width}）`])
        for (const el of found.overflow) issues.push(['橫向溢出', el])
        if (s.hero) {
          await page.evaluate(() => scrollTo(0, 0))
          await page.waitForTimeout(300)
          files.push(fileOf(s, viewport.width, '_第一屏'))
          await page.screenshot({ path: `${OUT}/${files[0]}` })
        }
        // 整頁：先把視窗拉到整頁的高度再截。WebKit 的 fullPage 會把固定在畫面底部的東西（分頁列、浮動按鈕）
        // 畫在第一屏的位置、壓在內容中間；拉高之後它們落在頁面的最下面，和手機上捲到底時看到的一樣
        let height = viewport.height
        for (let i = 0; i < 3; i++) {
          const full = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))
          if (full <= height) break
          height = full
          await page.setViewportSize({ width: viewport.width, height })
          await page.waitForTimeout(300)
        }
        files.unshift(fileOf(s, viewport.width))
        await page.screenshot({ path: `${OUT}/${files[0]}` })
        await page.setViewportSize(viewport)
        shots += files.length
      }
      catch (e) {
        issues.push(['沒有截到', String(e).split('\n')[0].slice(0, 200)])
      }
      for (const origin of blocked) issues.push(['往外的請求', origin])
      results[key] = { page: s.page, state: s.state, width: viewport.width, files, issues }
      console.log(`${key}${issues.length ? `：${issues.map(([k, v]) => `${k} ${v}`).join('；')}` : ''}`)
      await ctx.close()
    }
  }
  await browser.close()
}
finally {
  env.stop()
}
fs.writeFileSync(resultsFile, JSON.stringify(results, null, 1))

// ── 檢查的結果：已知的照 known.mjs 放行 ─────────────────────────
const hits = Object.entries(results).flatMap(([key, r]) => r.issues.map(([check, detail]) => ({ file: check, line: key, text: `${key}：${detail}` })))
const { violations, badExceptions } = applyExceptions(hits, KNOWN.map(k => ({ ...k, file: k.check })))
// --only 只跑了一部分：例外的數量對不上是正常的，只看寫齊了沒有
const exceptionProblems = only ? badExceptions.filter(p => /沒有寫齊/.test(p)) : badExceptions
const pending = KNOWN.filter(k => k.pending)
const passed = hits.filter(h => !violations.includes(h))
const minutes = ((Date.now() - started) / 60000).toFixed(1)

const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const groups = new Map()
for (const s of STATES) {
  const rows = WIDTHS.map(w => results[`${labelOf(s)} ${w.width}`]).filter(Boolean)
  if (!rows.length) continue
  if (!groups.has(s.page)) groups.set(s.page, [])
  groups.get(s.page).push({ s, rows })
}
const states = [...groups.values()].flat().length
const total = Object.values(results).reduce((n, r) => n + r.files.length, 0)
fs.writeFileSync(`${OUT}/index.html`, `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>截圖組 ${commit}</title>
<style>
body { margin: 0; padding: 16px 24px 64px; font: 14px/1.5 system-ui, sans-serif; background: #f4f4f2; color: #222 }
nav { position: sticky; top: 0; background: #f4f4f2; padding: 8px 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 4px 12px }
h2 { margin: 40px 0 8px; padding-top: 8px; border-top: 2px solid #ccc }
h3 { margin: 24px 0 8px; font-size: 15px }
.row { display: flex; gap: 24px; align-items: flex-start; overflow-x: auto }
figure { margin: 0 } figcaption { font-size: 12px; color: #666 }
img { display: block; border: 1px solid #ccc; background: #fff }
.w390 img { width: 390px } .w320 img { width: 320px }
.issue { color: #b00020; font-size: 13px } .note { color: #8a5a00 }
</style>
<h1>截圖組 ${commit}</h1>
<p>WebKit、整頁截圖（有主圖的頁面另有第一屏），${states} 個狀態、${total} 張；時鐘固定在 2026-12-02 10:00（台北）。${dirty ? '<span class="note">截圖時工作區有還沒 commit 的改動。</span>' : ''}
檢查沒過 ${violations.length} 項、已知 ${passed.length} 項（待決定 ${pending.length} 條）。報告：<a href="report.md">report.md</a></p>
<nav>${[...groups.keys()].map(p => `<a href="#${esc(p)}">${esc(p)}</a>`).join('')}</nav>
${[...groups].map(([p, list]) => `<h2 id="${esc(p)}">${esc(p)}</h2>${list.map(({ s, rows }) => `<h3>${esc(s.state)}</h3>
${rows.flatMap(r => r.issues).map(([k, v]) => `<div class="issue">${esc(k)}：${esc(v)}</div>`).join('')}
<div class="row">${rows.flatMap(r => r.files.map(f => `<figure class="w${r.width}"><figcaption>${esc(f)}</figcaption><a href="${encodeURI(f)}"><img loading="lazy" src="${encodeURI(f)}" alt=""></a></figure>`)).join('')}</div>`).join('')}`).join('')}
`)
fs.writeFileSync(`${OUT}/report.md`, [
  `# 截圖組 ${commit}${dirty ? '（工作區有還沒 commit 的改動）' : ''}`, '',
  `${states} 個狀態、${total} 張截圖${only ? `（這一次只跑了 --only ${only}）` : ''}，${minutes} 分鐘。`, '',
  '## 沒過', '', ...(violations.length ? violations.map(v => `- ${v.text}（${v.file}）`) : ['（沒有）']), '',
  '## 例外清單的問題', '', ...(exceptionProblems.length ? exceptionProblems.map(p => `- ${p}`) : ['（沒有）']), '',
  '## 已知（known.mjs 放行）', '', ...(passed.length ? passed.map(v => `- ${v.text}（${v.file}）`) : ['（沒有）']), '',
  '## 待決定', '', ...(pending.length ? pending.map(k => `- ${k.check}（${k.date}）：${k.reason}（${k.spec}）`) : ['（沒有）']), '',
].join('\n'))

console.log(`\n${states} 個狀態、${total} 張截圖，${minutes} 分鐘${dirty ? '（工作區有還沒 commit 的改動）' : ''}`)
console.log(`檢查：沒過 ${violations.length}、已知 ${passed.length}、例外清單的問題 ${exceptionProblems.length}`)
for (const v of violations) console.log(`  沒過 ${v.file}：${v.text}`)
for (const p of exceptionProblems) console.log(`  例外清單：${p}`)
for (const k of pending) console.log(`  ⚠ 待決定（${k.date}）：${k.check}，${k.reason}`)
console.log(`index：${OUT}/index.html`)
process.exit(violations.length || exceptionProblems.length ? 1 : 0)
