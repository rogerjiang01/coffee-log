// 由 public/brand/v1/laeta-logo.svg 產生信件用的 logo：node scripts/email-logo.mjs
// 信件不能用 SVG（Gmail、Outlook 不顯示），所以另外輸出一張 PNG：420×135（信裡顯示 140×45 的 3 倍）、透明底、
// 顏色是 tokens.css 的 --brand-mark。需要 pnpm exec playwright install chromium。
//
// 用在 supabase/templates/recovery.html。/brand/ 設了一年的不可變快取（vercel.json）：之後換 logo 要換版本目錄（v1 → v2），
// 樣板裡的網址跟著改，並重新貼到 Supabase 後台。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const path = p => fileURLToPath(new URL(`../${p}`, import.meta.url))
const WIDTH = 420
const HEIGHT = 135
const out = 'public/brand/v1/laeta-logo-email.png'

/** 一個 token 的色碼：var() 一路找到底 */
const tokens = readFileSync(path('assets/css/tokens.css'), 'utf8')
function colorOf(name) {
  const value = tokens.match(new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm'))?.[1].trim()
  if (!value) throw new Error(`tokens.css 沒有 --${name}`)
  const ref = value.match(/^var\(--([\w-]+)\)$/)?.[1]
  return ref ? colorOf(ref) : value
}
const color = colorOf('brand-mark')

// 圖檔本身不帶顏色（全部是 #000，畫面上當遮罩用），這裡換成實際的顏色
const svg = readFileSync(path('public/brand/v1/laeta-logo.svg'), 'utf8').replaceAll('fill="#000"', `fill="${color}"`)

// 不指定的話 Chromium 會用螢幕的色彩描述檔，色碼會偏
const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] })
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${WIDTH}px;height:${HEIGHT}px}</style>${svg}`)
await page.screenshot({ path: path(out), omitBackground: true })
await browser.close()
console.log(`${WIDTH}×${HEIGHT}  ${color}  ${out}`)
