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
//      b 溢出：頁面可以橫向捲動（scrollWidth 大於視窗寬）；**內容或可以操作的元素被任何上層容器的 overflow 裁掉**
//        （2026-12-02 第二版：第一版只看超出視窗，超出卡片、還沒超出視窗的抓不到）；沒被裁、但超出視窗的。
//        會捲動的容器（比較表）裡的、設計上的截斷（ellipsis、line-clamp）、被框裁掉的**純裝飾**（照片、主圖沒有照片時的
//        豆子圖樣：沒有文字、沒有可以操作的東西，《03》§4.17）不算。規則與細節在 inspect.mjs
//      c console 錯誤、未處理的錯誤與 promise rejection、往本機以外的請求（Google Fonts 由本機的快取供應，見 env.mjs）。
//        「Failed to preconnect」不算：那是 <link rel="preconnect"> 的連線，不是請求，只在離線時出現
//      d 文字的顏色（2026-12-15，inspect.mjs 的 textColors）：看得到的文字（含輸入框裡的值）實際的顏色是純黑 rgb(0, 0, 0)，
//        或不是 tokens.css 裡任何一個變數在這一頁算出來的顏色。12-15 抓到 <dialog> 的預設 color: CanvasText
//      已知的照 known.mjs 放行。沒過的寫進報告，結束碼是 1
//      開跑前先自我檢查（self-test.mjs）：溢出檢查與文字顏色檢查的反例與正例、往外的請求會被擋下而且算沒過。不對就直接結束、結束碼 1
//   5. 輸出到 tmp-screenshots/shots/<commit 短碼>/（已在 .gitignore）：
//      頁面_狀態_寬.png（有主圖的另有 頁面_狀態_寬_第一屏.png）、index.html（依頁面分組，390 與 320 並排）、report.md、results.json
//      --only 只重截符合的狀態，index.html 與 report.md 用這個資料夾裡全部的結果重寫
//
// 記憶體有限：一個 preview、一個瀏覽器，狀態依序跑，一次只開一頁。

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { webkit } from 'playwright'
import { PREVIEW_LOG, ROOT, SB, parseArgs, startEnv } from '../verify/env.mjs'
import { STATES, labelOf, openState } from '../verify/states.mjs'
import { applyExceptions } from '../../tests/helpers/rule.mjs'
import { inspect, textColors } from './inspect.mjs'
import { KNOWN } from './known.mjs'
import { selfTest } from './self-test.mjs'

/** 瀏覽器與假資料的「現在」：2026-12-02（週三）10:00，台北 */
export const NOW = Date.parse('2026-12-02T10:00:00+08:00')
const WIDTHS = [{ width: 390, height: 844 }, { width: 320, height: 568 }]
const IMG = fs.readFileSync(`${ROOT}public/splash/v1/cover-1.webp`)
const { only } = parseArgs()
/** tokens.css 裡的每一個變數名稱（文字顏色檢查拿來比對：在頁面裡逐一算出顏色，不是顏色的會被丟掉） */
const TOKEN_NAMES = [...new Set(fs.readFileSync(`${ROOT}assets/css/tokens.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').match(/--[\w-]+(?=\s*:)/g))]

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
const commit = git('rev-parse', '--short', 'HEAD')
const dirty = git('status', '--porcelain', '--untracked-files=no') !== ''
const OUT = `${ROOT}tmp-screenshots/shots/${commit}`
const fileOf = (s, width, suffix = '') => `${`${s.page}_${s.state}`.replace(/[\\/:：?*"<>|\s]+/g, '_')}_${width}${suffix}.png`

fs.mkdirSync(OUT, { recursive: true })
const resultsFile = `${OUT}/results.json`
const results = fs.existsSync(resultsFile) && only ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {}
const started = Date.now()
const env = await startEnv({ now: NOW })
let shots = 0
try {
  const browser = await webkit.launch()
  // 檢查本身先驗一次（self-test.mjs）：溢出檢查的反例、往外的請求會被擋下而且算沒過
  const self = await selfTest(browser, env)
  if (self.problems.length) {
    for (const p of self.problems) console.error(`自我檢查沒過：${p}`)
    await browser.close()
    env.stop()
    process.exit(1)
  }
  console.log(`自我檢查：${self.cases} 項都對`)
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
        const colors = await page.evaluate(textColors, TOKEN_NAMES)
        for (const c of colors.found) {
          issues.push(c.black
            ? ['純黑文字', `${c.el}「${c.text}」${c.color}${c.count > 1 ? `（${c.count} 處）` : ''}`]
            : ['文字顏色不是 token', `${c.el}「${c.text}」${c.color}${c.count > 1 ? `（${c.count} 處）` : ''}`])
        }
        if (s.hero) {
          await page.evaluate(() => scrollTo(0, 0))
          await page.waitForTimeout(300)
          files.push(fileOf(s, viewport.width, '_第一屏'))
          await page.screenshot({ path: `${OUT}/${files[0]}` })
        }
        if (s.screen) {
          files.push(fileOf(s, viewport.width, '_畫面'))
          await page.screenshot({ path: `${OUT}/${files.at(-1)}` })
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
      // 跑到一半 .output/ 被別的建置換掉：頁面要的 /_nuxt/*.js 會 500，從這裡起的結果都不能信
      if (env.outputChanged()) issues.push(['建置被換掉', `.output/ 在 preview 起來之後被重新建置過（伺服器的紀錄：${path.relative(ROOT, PREVIEW_LOG)}）。不要在 shots 跑的時候 build，重跑一次`])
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
