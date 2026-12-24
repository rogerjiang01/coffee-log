// 由 public/brand/v2/laeta-logo.svg 產生信件用的 logo：node scripts/email-logo.mjs
// 信件不能用 SVG（Gmail、Outlook 不顯示），所以另外輸出一張 PNG：480×155（信裡顯示 160×52 的 3 倍）、透明底、
// 顏色是 tokens.css 的 --brand-mark。需要 pnpm exec playwright install chromium。
//
// 用在 supabase/templates/recovery.html。之後換 logo 要換版本目錄（scripts/brand.mjs），
// 樣板裡的網址跟著改，並重新貼到 Supabase 後台。
import { chromium } from 'playwright'
import { BRAND_DIR, LAUNCH, logoSvg, path, tokenOf } from './brand.mjs'

const WIDTH = 480
const HEIGHT = 155
const out = `${BRAND_DIR}/laeta-logo-email.png`
const color = tokenOf('brand-mark')

const browser = await chromium.launch(LAUNCH)
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${WIDTH}px;height:${HEIGHT}px}</style>${logoSvg(color)}`)
await page.screenshot({ path: path(out), omitBackground: true })
await browser.close()
console.log(`${WIDTH}×${HEIGHT}  ${color}  ${out}`)
