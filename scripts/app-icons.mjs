// 由 design/ 的 SVG 產生 App 圖示的 PNG：node scripts/app-icons.mjs
// 每個尺寸都從向量直接畫，不從大圖縮小。需要 pnpm exec playwright install chromium。
//
// 換圖示時把版本號（v2）往上加，nuxt.config.ts 與 public/manifest.webmanifest 的路徑跟著改。
// 根目錄那兩張沒有版本號，是給不看 <link>、直接要固定路徑的 iOS 與瀏覽器，內容和 v2 的相同。
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = new URL('..', import.meta.url)
const path = p => fileURLToPath(new URL(p, root))
const out = 'public/icons/v2'

const targets = [
  ['design/app-icon.svg', 1024, 'design/app-icon-1024.png'],
  ['design/app-icon.svg', 512, `${out}/icon-512.png`],
  ['design/app-icon.svg', 192, `${out}/icon-192.png`],
  ['design/app-icon.svg', 180, `${out}/apple-touch-icon.png`],
  ['design/app-icon.svg', 32, `${out}/favicon-32.png`],
  ['design/app-icon-maskable.svg', 512, `${out}/icon-512-maskable.png`],
]

mkdirSync(path(out), { recursive: true })
// 不指定的話 Chromium 會用螢幕的色彩描述檔，色碼會偏
const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] })
for (const [src, size, file] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  const svg = readFileSync(path(src), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: path(file) })
  await page.close()
  console.log(`${size}×${size}  ${file}`)
}
await browser.close()

copyFileSync(path(`${out}/apple-touch-icon.png`), path('public/apple-touch-icon.png'))
copyFileSync(path(`${out}/favicon-32.png`), path('public/favicon-32.png'))
