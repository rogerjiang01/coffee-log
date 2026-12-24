// vercel.json 的標頭（2026-12-24）：每個路徑的安全標頭，以及 /fonts、/splash、/brand 的快取。
//
// vercel.json 不能寫註解，理由寫在這裡：
//   - X-Frame-Options 與 frame-ancestors 是同一件事（不讓別的網站把這個 app 放進框架），舊瀏覽器只認前者
//   - CSP 只有 frame-ancestors。完整的 CSP 沒有做
//   - Permissions-Policy 只關三項。**不要加 screen-wake-lock 與 web-share**：
//     碼錶的螢幕常亮（useBrewStopwatch.ts）與系統分享（BrewShare.vue）靠它們的預設值
//   - camera=() 管的是網頁自己開相機（getUserMedia），不管 <input type="file"> 開的系統相機與相簿。
//     所以這裡一起檢查程式裡沒有 getUserMedia：之後要做拍照取景框（CLAUDE.md 的 V2 待辦），要先把 camera 打開

import { readFileSync, readdirSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const SECURITY = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}
const IMMUTABLE = 'public, max-age=31536000, immutable'

/** 一個路徑實際拿到的標頭：每一條符合的規則都套用，同名的後面蓋掉前面（Vercel 的行為） */
function headersFor(config, path) {
  const result = {}
  for (const rule of config.headers ?? []) {
    if (!new RegExp(`^${rule.source}$`).test(path)) continue
    for (const { key, value } of rule.headers) result[key] = value
  }
  return result
}

const securityOk = (config, path) => {
  const actual = headersFor(config, path)
  return Object.entries(SECURITY).every(([key, value]) => actual[key] === value)
}

export default function run() {
  const r = createReport('vercel.json 的標頭')
  const config = JSON.parse(read('vercel.json'))

  r.section('每個路徑都有安全標頭')
  for (const path of ['/', '/login', '/beans/b1/edit', '/s/abc', '/api/bean-photo/read', '/fonts/v1/a.woff2', '/_nuxt/entry.js']) {
    r.check(securityOk(config, path), path)
  }

  r.section('字型、開場與品牌圖的快取還在')
  for (const path of ['/fonts/v1/a.woff2', '/splash/v1/cover-1.webp', '/brand/v1/laeta-logo-email.png', '/brand/v2/og.jpg']) {
    r.check(headersFor(config, path)['Cache-Control'] === IMMUTABLE, path)
  }
  r.check(!('Cache-Control' in headersFor(config, '/login')), '其他路徑沒有加上快取')

  r.section('關掉的瀏覽器功能，程式都沒有用到')
  const sources = ['components', 'composables', 'pages', 'plugins', 'utils', 'middleware'].flatMap(dir =>
    readdirSync(new URL(dir, root), { recursive: true }).filter(f => /\.(vue|ts)$/.test(f)).map(f => `${dir}/${f}`))
  const users = sources.filter(path => /getUserMedia|mediaDevices|navigator\.geolocation/.test(read(path)))
  r.check(sources.length > 0 && users.length === 0,
    users.length ? `用到相機、麥克風或定位：${users.join('、')}。先改 vercel.json 的 Permissions-Policy` : `${sources.length} 個檔案都沒有`)

  r.section('反例：檢查真的會失敗')
  const without = { headers: config.headers.filter(rule => rule.source !== '/(.*)') }
  r.check(!securityOk(without, '/login'), '拿掉整條規則')
  r.check(!securityOk({ headers: [...config.headers, { source: '/login', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] }] }, '/login'),
    '後面的規則把值蓋掉')

  return r.finish()
}
