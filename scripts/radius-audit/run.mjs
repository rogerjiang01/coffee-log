// 內外圓角的盤點（《03》§2.3.1）。**只在本機跑，不在 pnpm test 裡**：要正式建置與瀏覽器，一輪約七分鐘（含建置約兩分鐘）。
//
// 用法（在專案根目錄）：
//   pnpm radius-audit                           先 nuxt build 再量
//   pnpm radius-audit --no-build                沿用現有的 .output/（建置比程式舊時會印警告）
//   pnpm radius-audit --only "表單|下拉"         只跑「頁面 狀態」符合的
//
// 第一次要先下載瀏覽器：pnpm exec playwright install chromium
//
// 做什麼：
//   1. 共用的驗證環境（scripts/verify/env.mjs）：正式建置、假 Supabase、偽造的登入 cookie，**不連正式庫**
//      （2026-12-02 以前起 nuxt dev，開發伺服器在記憶體不足時會卡住）
//   2. Chromium（corner-shape 只有 Chromium 畫得出來）、375px，逐一開啟共用的狀態清單（scripts/verify/states.mjs，和 pnpm shots 同一份），
//      在頁面裡跑 measure.js
//   3. 分類、去重，寫到 tmp-screenshots/radius-audit/（已在 .gitignore）：report.md、raw.json、每個狀態一張截圖
//   4. 有「要處理」的組合，或有狀態沒量到時，結束碼是 1
//
// 不會新增任何路由，不寫任何專案檔案（只寫 .output/ 與 tmp-screenshots/）。
//
// 分類（《03》§2.3.1）：
//   A 內層比外層還圓（不論在不在轉角區）
//   B 在轉角區，實際和應為差超過 2px
//   C 形狀由高度決定（膠囊、開關、圓點）
// 判定：
//   符合        在轉角區、差距 ≤ 2px，而且不是 A
//   例外 a      照片與縮圖（維持各自的 token）
//   例外 b      形狀由高度決定、沒有大於外層
//   要處理      其他（A 一律要處理）
// 新增狀態：在 scripts/verify/states.mjs 加一筆。

import fs from 'node:fs'
import { chromium } from 'playwright'
import { ROOT, SB, parseArgs, startEnv } from '../verify/env.mjs'
import { STATES, labelOf, openState } from '../verify/states.mjs'

const OUT = `${ROOT}tmp-screenshots/radius-audit`
const MEASURE = fs.readFileSync(new URL('./measure.js', import.meta.url), 'utf8')
const IMG = fs.readFileSync(`${ROOT}public/splash/v1/cover-1.webp`)
const { only } = parseArgs()

function classify(r) {
  const tags = []
  if (r.kind === 'larger' || r.actual > r.R + 0.5) tags.push('A')
  if (r.kind === 'corner' && Math.abs(r.actual - r.should) > 2) tags.push('B')
  if (r.capsule) tags.push('C')
  let verdict
  if (r.photo) verdict = '例外 a（照片）'
  else if (tags.includes('A')) verdict = '要處理'
  else if (!tags.includes('B')) verdict = '符合'
  else if (r.capsule) verdict = '例外 b（形狀由高度決定）'
  else verdict = '要處理'
  return { tags: tags.join('') || '—', verdict }
}

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const env = await startEnv()

const raw = []
try {
  const browser = await chromium.launch()
  for (const s of STATES) {
    const label = labelOf(s)
    if (only && !only.test(label)) continue
    const { ctx } = await env.context(browser, { viewport: { width: 375, height: 812 }, user: s.user ?? 'main' })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
    const page = await ctx.newPage()
    try {
      await openState(page, s, { img: IMG, sb: SB, setShareMode: env.setShareMode })
      const rows = await page.evaluate(MEASURE)
      for (const r of rows) raw.push({ state: label, ...r })
      await page.screenshot({ path: `${OUT}/${label.replace(/[\\/ ：:]/g, '_')}.png` })
      console.log(`${label}：${rows.length}`)
    }
    catch (e) {
      raw.push({ state: label, error: String(e).slice(0, 300) })
      console.log(`${label}：失敗 ${String(e).split('\n')[0]}`)
    }
    await ctx.close()
  }
  await browser.close()
}
finally {
  env.stop()
}

// ── 去重：同一對元件、同樣的數字只列一次，附上出現的狀態
const groups = new Map()
for (const r of raw.filter(r => !r.error)) {
  const strip = s => s.replace(/「.*」/, '')
  const key = [r.kind, strip(r.outer), strip(r.inner), r.corner, r.R, r.dx, r.dy, r.actual].join('|')
  if (!groups.has(key)) groups.set(key, { ...r, ...classify(r), states: new Set() })
  groups.get(key).states.add(r.state)
}
const order = { '要處理': 0, '例外 a（照片）': 1, '例外 b（形狀由高度決定）': 2, '符合': 3 }
const list = [...groups.values()].sort((a, b) => order[a.verdict] - order[b.verdict])
const errors = raw.filter(r => r.error)
const md = [
  `# 內外圓角盤點（375px，Chromium，正式建置，${new Date().toISOString().slice(0, 10)}）`, '',
  '規則與分類見《03》§2.3.1。間距從外層的外緣量起（外層的框線算在間距裡）。', '',
  '| 判定 | 分類 | 外層 | 內層 | 角 | 外層圓角 | 間距（水平／垂直） | 應為 | 實際 | 狀態 |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...list.map(g => `| ${g.verdict} | ${g.tags} | ${g.outer} | ${g.inner}（${g.innerSize}） | ${g.corner} | ${g.R} | ${g.dx}／${g.dy} | ${g.kind === 'corner' ? g.should : '不在轉角區'} | ${g.actual} | ${[...g.states].join('、')} |`),
  '', errors.length ? `## 沒有量到的狀態\n\n${errors.map(e => `- ${e.state}：${e.error.split('\n')[0]}`).join('\n')}` : '',
].join('\n')
fs.writeFileSync(`${OUT}/report.md`, md)
fs.writeFileSync(`${OUT}/raw.json`, JSON.stringify(raw, null, 1))

const todo = list.filter(g => g.verdict === '要處理')
console.log(`\n組合 ${list.length}：要處理 ${todo.length}、例外 a ${list.filter(g => g.verdict.startsWith('例外 a')).length}、例外 b ${list.filter(g => g.verdict.startsWith('例外 b')).length}、符合 ${list.filter(g => g.verdict === '符合').length}`)
for (const g of todo) console.log(`  要處理 ${g.tags}：${g.outer} ⊃ ${g.inner}（外 ${g.R}、應為 ${g.should ?? '—'}、實際 ${g.actual}）`)
if (errors.length) console.log(`沒有量到 ${errors.length} 個狀態，見 report.md`)
console.log(`報告：${OUT}/report.md`)
process.exit(todo.length || errors.length ? 1 : 0)
