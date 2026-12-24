// 連結預覽圖（把 laeta.tw 貼到聊天室時出現的那一張，nuxt.config.ts 的 og:image）：node scripts/og-image.mjs
// 1200×630 的 JPEG，照 Figma 3897:5541：首圖三鋪滿寬度、往上移 585，一層 --splash-scrim，logo 置中。
// 需要 pnpm exec playwright install chromium。
//
// 聊天軟體會記住抓過的圖：之後換圖要換版本目錄（scripts/brand.mjs），nuxt.config.ts 的網址跟著改。
import { readFileSync, statSync } from 'node:fs'
import { chromium } from 'playwright'
import { BRAND_DIR, LAUNCH, logoSvg, path, tokenOf } from './brand.mjs'

const WIDTH = 1200
const HEIGHT = 630
const COVER_SHIFT = 585
const LOGO_WIDTH = 513
const LOGO_TOP = 234
const QUALITY = 86
const MAX_BYTES = 300_000
const out = `${BRAND_DIR}/og.jpg`

const cover = `data:image/webp;base64,${readFileSync(path('public/splash/v1/cover-3.webp')).toString('base64')}`

const browser = await chromium.launch(LAUNCH)
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
await page.setContent(`<style>
  body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; position: relative }
  img { position: absolute; left: 0; top: -${COVER_SHIFT}px; width: ${WIDTH}px; height: auto }
  .scrim { position: absolute; inset: 0; background: ${tokenOf('splash-scrim')} }
  svg { position: absolute; left: 50%; top: ${LOGO_TOP}px; width: ${LOGO_WIDTH}px; height: auto; translate: -50% 0 }
</style><img src="${cover}"><div class="scrim"></div>${logoSvg(tokenOf('brand-mark'))}`)
await page.evaluate(() => document.querySelector('img').decode())
await page.screenshot({ path: path(out), type: 'jpeg', quality: QUALITY })
await browser.close()

const { size } = statSync(path(out))
console.log(`${WIDTH}×${HEIGHT}  ${(size / 1000).toFixed(0)} KB  ${out}`)
if (size >= MAX_BYTES) throw new Error(`超過 ${MAX_BYTES / 1000} KB：有些聊天軟體不顯示太大的圖`)
