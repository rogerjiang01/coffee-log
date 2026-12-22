// iOS 捲動測試（2026-12-02）：在 Mac Catalyst 的 WKWebView 裡用合成觸控拖曳，逐格記下 scrollY。**只在本機跑，不在 pnpm test 裡**。
//
// 用法（在專案根目錄）：
//   pnpm ios-scroll                     先 nuxt build 再測
//   pnpm ios-scroll --no-build          沿用現有的 .output/（建置比程式舊時會印警告）
//   pnpm ios-scroll --only "resize|結算頁"  只跑 id 或名稱符合的情境
//
// 做什麼：
//   1. 共用的驗證環境（scripts/verify/env.mjs）：正式建置、假 Supabase（不連正式庫）、偽造的登入 cookie
//   2. build.sh 編 App（ScrollTest.m，只用 Command Line Tools；原始碼沒變就跳過）。設定寫進 App 的 Resources/config.json
//   3. App 依序跑 scenarios.mjs 的情境，每一個寫一份逐格的 CSV（t_ms、phase、scroll_y）與 JSON
//   4. 這裡讀回來判讀（verdict.mjs）：正常停住、彈回、被推走、捲不動。不符合情境的 expect 時結束碼是 1
//   5. 輸出到 tmp-screenshots/ios-scroll/<commit 短碼>/：<id>.csv、<id>.json、report.md、index.html（每個情境一張折線圖）
//
// 時鐘：WKWebView 沒有 Playwright 的 setFixedTime。App 在每一頁開頭把 Date 平移到 NOW（照樣往前走）；
// 捲動與動畫用的 performance.now、requestAnimationFrame 不動。
//
// 這個工具驗得到與驗不到的，見 CLAUDE.md「測試」的 iOS 捲動測試。
//
// 記憶體有限：一個 preview、一個 App，情境依序跑。和 shots、radius-audit、hero-contrast 共用 port，不要同時跑。

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { APP as ORIGIN, ROOT, parseArgs, startEnv } from '../verify/env.mjs'
import { SCENARIOS } from './scenarios.mjs'
import { judge, parseSamples } from './verdict.mjs'

/** 和 shots 同一個「現在」：2026-12-02（週三）10:00，台北 */
const NOW = Date.parse('2026-12-02T10:00:00+08:00')
const VIEWPORT = { width: 390, height: 844 }
const { only } = parseArgs()

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
const commit = git('rev-parse', '--short', 'HEAD')
const dirty = git('status', '--porcelain', '--untracked-files=no') !== ''
const OUT = `${ROOT}tmp-screenshots/ios-scroll/${commit}`
const BUNDLE = `${ROOT}tmp-screenshots/ios-scroll/ScrollTest.app`

const scenarios = SCENARIOS.filter(s => !only || only.test(`${s.id} ${s.label}`))
if (!scenarios.length) { console.error('沒有符合 --only 的情境'); process.exit(1) }

const started = Date.now()
execFileSync('bash', [`${ROOT}scripts/ios-scroll/build.sh`], { stdio: 'inherit' })
fs.mkdirSync(OUT, { recursive: true })
for (const s of scenarios) for (const ext of ['csv', 'json']) fs.rmSync(`${OUT}/${s.id}.${ext}`, { force: true })
fs.rmSync(`${OUT}/done`, { force: true })

const env = await startEnv({ now: NOW })
try {
  const config = { ...VIEWPORT, origin: ORIGIN, cookie: env.cookie('main'), now: NOW, out: OUT, scenarios }
  fs.writeFileSync(`${BUNDLE}/Contents/Resources/config.json`, JSON.stringify(config))
  execFileSync('codesign', ['-f', '-s', '-', BUNDLE], { stdio: 'ignore' })  // 改了 Resources，重新簽（ad-hoc）
  // -W 等 App 結束；-n 每次開新的一份；-g 不搶前景。每個情境最多約 30 秒
  const limit = 60_000 + scenarios.length * 30_000
  await new Promise((resolve, reject) => {
    const app = spawn('open', ['-n', '-W', '-g', BUNDLE], { stdio: 'inherit' })
    const timer = setTimeout(() => { try { execFileSync('pkill', ['-f', `${BUNDLE}/Contents/MacOS/ScrollTest`]) } catch {} reject(new Error(`App 超過 ${limit / 1000} 秒沒有結束`)) }, limit)
    app.on('exit', () => { clearTimeout(timer); resolve() })
  })
  if (!fs.existsSync(`${OUT}/done`)) throw new Error('App 結束了，但沒有寫完（沒有 done）：可能當掉了，看 ~/Library/Logs/DiagnosticReports/ScrollTest-*')
}
finally {
  env.stop()
}

// ── 判讀 ────────────────────────────────────────────────────
/** 浮層裡的捲動容器（情境的 inner，2026-12-20）：expectInner 'moves' ＝ 至少捲了 INNER_MOVED_PX；'still' ＝ 不到 2px */
const INNER_MOVED_PX = 50
function innerVerdict(s, meta) {
  if (!s.inner) return null
  const { innerBefore: before, innerAfter: after } = meta
  if (typeof before !== 'number' || typeof after !== 'number') return { ok: false, text: `浮層的捲動容器找不到（${s.inner}）` }
  const moved = Math.round(after - before)
  const kind = Math.abs(moved) >= INNER_MOVED_PX ? 'moves' : Math.abs(moved) < 2 ? 'still' : 'little'
  const text = `浮層裡 ${Math.round(before)} → ${Math.round(after)}（${moved >= 0 ? '+' : ''}${moved}）`
  return { ok: !s.expectInner || s.expectInner === kind, text: s.expectInner ? `${text}，預期${s.expectInner === 'moves' ? '要捲' : '不動'}` : text }
}
const results = []
for (const s of scenarios) {
  const meta = JSON.parse(fs.readFileSync(`${OUT}/${s.id}.json`, 'utf8'))
  if (meta.error) { results.push({ s, meta, error: meta.error, ok: false }); continue }
  const rows = parseSamples(fs.readFileSync(`${OUT}/${s.id}.csv`, 'utf8'))
  const verdict = judge(rows, { distance: s.distance ?? 400, maxScroll: meta.maxScroll, releases: meta.releases })
  const inner = innerVerdict(s, meta)
  results.push({ s, meta, rows, verdict, inner, ok: (!s.expect || s.expect.includes(verdict.kind)) && (!inner || inner.ok) })
}
const seconds = Math.round((Date.now() - started) / 1000)

const line = r => r.error ? `✗ ${r.s.label}：${r.error}` : `${r.ok ? '✓' : '✗'} ${r.s.label}：${r.verdict.text}${r.inner ? `；${r.inner.text}` : ''}`
const head = `iOS 捲動測試 ${commit}${dirty ? '（工作區有沒 commit 的修改）' : ''}，${VIEWPORT.width}×${VIEWPORT.height}，${results.length} 個情境，${seconds} 秒`
fs.writeFileSync(`${OUT}/report.md`, [
  `# ${head}`, '',
  'Mac Catalyst 的 WKWebView 加合成觸控。驗得到與驗不到的，見 CLAUDE.md「測試」。', '',
  ...results.flatMap(r => [`## ${r.s.label}`, '', line(r), '',
    r.meta.page ? `- 視窗 ${r.meta.page.innerWidth}×${r.meta.page.innerHeight}，起點 (${r.meta.start.x}, ${r.meta.start.y})，手指往上 ${r.s.distance}px、${r.s.duration}ms、停 ${r.s.hold ?? 0}ms${r.s.count > 1 ? `、${r.s.count} 次` : ''}；可捲到 ${Math.round(r.meta.maxScroll)}（scrollHeight ${r.meta.page.scrollHeight}）；最後 scrollY ${r.meta.finalScrollY}` : '',
    r.s.perturb ? `- 擾動：放開後 ${r.s.perturb.at}ms，${r.s.perturb.js}` : '',
    `- 逐格：${r.s.id}.csv`, '']),
].filter(l => l !== '').join('\n').replace(/\n## /g, '\n\n## ') + '\n')

/** 一張折線圖：x 是時間、y 是 scrollY（往下是捲得越多）；虛線是可捲範圍的兩端，直線是放開與擾動 */
function chart(r) {
  if (!r.rows?.length) return ''
  const W = 640, H = 220, P = 36
  const tMax = r.rows.at(-1).t || 1
  const ys = r.rows.map(p => p.y).concat([0, r.meta.maxScroll])
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1
  const X = t => P + (t / tMax) * (W - P - 8), Y = y => 8 + ((y - lo) / span) * (H - P - 8)
  const path = r.rows.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.y).toFixed(1)}`).join('')
  const vline = (t, cls, label) => `<line class="${cls}" x1="${X(t)}" x2="${X(t)}" y1="8" y2="${H - P}"/><text x="${X(t) + 3}" y="18">${label}</text>`
  const hline = (y, label) => `<line class="bound" x1="${P}" x2="${W - 8}" y1="${Y(y)}" y2="${Y(y)}"/><text x="2" y="${Y(y) + 4}">${label}</text>`
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${r.s.label} 的 scrollY">
${hline(0, '0')}${hline(r.meta.maxScroll, Math.round(r.meta.maxScroll))}
${r.meta.releases.map(t => vline(t, 'mark', '放開')).join('')}${r.meta.perturbAt ? vline(r.meta.perturbAt, 'poke', '擾動') : ''}
<path d="${path}"/><text x="${W - 60}" y="${H - 12}">${Math.round(tMax)}ms</text></svg>`
}

fs.writeFileSync(`${OUT}/index.html`, `<!doctype html><meta charset="utf-8"><title>iOS 捲動測試 ${commit}</title>
<style>
body { font: 14px/1.5 -apple-system, sans-serif; margin: 24px; max-width: 720px; color: #222; background: #fff }
h2 { font-size: 15px; margin: 28px 0 4px } .bad { color: #b3261e } .ok { color: #2e6b30 }
svg { width: 100%; height: auto; background: #fafafa; border: 1px solid #ddd }
svg path { fill: none; stroke: #2e6b30; stroke-width: 1.5 } svg text { font-size: 10px; fill: #666 }
svg .bound { stroke: #bbb; stroke-dasharray: 3 3 } svg .mark { stroke: #888 } svg .poke { stroke: #b3261e }
</style>
<h1>${head}</h1><p>縱軸是 scrollY（往下是捲得越多），虛線是可捲範圍的兩端（0 與最底）。逐格的數字在同一個資料夾的 CSV。</p>
${results.map(r => `<h2>${r.s.label}</h2><p class="${r.ok ? 'ok' : 'bad'}">${line(r)}</p>${chart(r)}`).join('\n')}
`)

console.log(head)
for (const r of results) console.log(`  ${line(r)}`)
console.log(`報告：${OUT}/index.html`)
process.exit(results.every(r => r.ok) ? 0 : 1)
