// 產生品牌圖片的共用部分（email-logo.mjs、og-image.mjs）：讀 tokens.css 的顏色、把 logo 填上實際的顏色。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const path = p => fileURLToPath(new URL(`../${p}`, import.meta.url))

/** 目前的 logo。/brand/ 設了一年的不可變快取（vercel.json）：之後換圖要換版本目錄，舊的留著——已經寄出的信還在用 */
export const BRAND_DIR = 'public/brand/v2'

const tokens = readFileSync(path('assets/css/tokens.css'), 'utf8')
/** 一個 token 的值：var() 一路找到底 */
export function tokenOf(name) {
  const value = tokens.match(new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm'))?.[1].trim()
  if (!value) throw new Error(`tokens.css 沒有 --${name}`)
  const ref = value.match(/^var\(--([\w-]+)\)$/)?.[1]
  return ref ? tokenOf(ref) : value
}

/** 圖檔本身不帶顏色（全部是 #000，畫面上當遮罩用），這裡換成實際的顏色 */
export const logoSvg = color => readFileSync(path(`${BRAND_DIR}/laeta-logo.svg`), 'utf8').replaceAll('fill="#000"', `fill="${color}"`)

/** 不指定的話 Chromium 會用螢幕的色彩描述檔，色碼會偏 */
export const LAUNCH = { args: ['--force-color-profile=srgb'] }
