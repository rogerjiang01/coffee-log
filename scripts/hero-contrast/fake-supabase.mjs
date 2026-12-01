// 主圖對比量測用的假 Supabase（《03》§4.17）。只在本機回固定的假資料，**請求不會到正式庫**。
// 只做結算頁與豆子詳情畫得出來需要的那幾件事；寫入一律回空的成功。
// 豆袋照片的路徑決定回哪一張圖：u/black… 是程式產生的接近全黑，其他是 repo 裡的開場首圖。
//
// 用法：由 run.mjs 啟動（startFakeSupabase），不單獨執行。

import http from 'node:http'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const PHOTO = fs.readFileSync(fileURLToPath(new URL('../../public/splash/v1/cover-1.webp', import.meta.url)))
/** 接近全黑的豆袋照片：程式產生，不放圖進 repo */
const BLACK = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><rect width="1600" height="1600" fill="#060606"/></svg>'

export const FAKE_USER_ID = '00000000-0000-4000-8000-000000000001'
const USER = { id: FAKE_USER_ID, aud: 'authenticated', role: 'authenticated', email: 'fake@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }

/** 咖啡店名：每一支豆子都一樣，量測時用它認出「咖啡店名」那一行（已知例外） */
export const ROASTER = '山鳥咖啡'
const SHORT = '衣索比亞 耶加雪菲 科契爾'
const LONG = '哥倫比亞 慧蘭 粉紅波旁 厭氧日曬 阿瓜斯莊園限量批次 第二批'

// 日期都從今天起算：紀錄在本週，結算頁才有「本週 N／G 杯」那一行；烘焙日在過去，才有養豆天數
const DAY = 86_400_000
const now = Date.now()
const ymd = t => new Date(t).toISOString().slice(0, 10)

/** 六種豆子：有照片、沒照片（中深焙、深焙）、豆名很長、接近全黑的照片、接近全黑加豆名很長 */
export const BEANS = [
  ['photo', SHORT, 'u/photo.webp', 'light'],
  ['none-medium-dark', SHORT, null, 'medium_dark'],
  ['none-dark', SHORT, null, 'dark'],
  ['long', LONG, 'u/photo.webp', 'light'],
  ['black', SHORT, 'u/black.svg', 'light'],
  ['black-long', LONG, 'u/black.svg', 'light'],
].map(([id, name, photo_path, roast_level]) => ({
  id, user_id: FAKE_USER_ID, name, photo_path, roast_level, roaster: ROASTER, roast_date: ymd(now - 12 * DAY), region: '產區', official_notes: null,
  is_finished: false, is_sample: false, countries: { name_zh: '衣索比亞' }, processing_methods: { name: '水洗' }, varieties: null,
}))
// 每支豆子一筆紀錄（這支豆子的第一杯：小數據列的四項都有），收藏、有評分
const BREWS = BEANS.map(bean => ({
  id: `r-${bean.id}`, user_id: FAKE_USER_ID, bean_id: bean.id, beans: bean, brewed_at: new Date(now).toISOString(), dose: 15, water_temp: 92, grind_setting: 21,
  total_time: 165, rating: 4, is_favorite: true, is_sample: false, tasting_notes: null, copied_from_brew_id: null, method_id: null, intensity: null,
}))
const STEPS = BREWS.flatMap(brew => [[1, 45, 30, 'bloom'], [2, 240, null, 'pour']]
  .map(([step_index, cumulative_water, hold_seconds, step_type]) => ({ brew_id: brew.id, step_index, cumulative_water, hold_seconds, step_type, note: null })))
const TABLES = {
  beans: BEANS, brews: BREWS, brew_steps: STEPS, profiles: [{ id: FAKE_USER_ID }],
  weekly_goals: [{ id: 'g1', user_id: FAKE_USER_ID, cups: 5, created_at: new Date(now - 60 * DAY).toISOString() }],
}

function filter(rows, params) {
  for (const [key, raw] of params) {
    const [op, ...rest] = raw.split('.')
    const value = rest.join('.')
    if (!['eq', 'is', 'in'].includes(op)) continue
    const allowed = op === 'in' ? value.slice(1, -1).split(',').map(s => s.replace(/"/g, '')) : [value]
    rows = rows.filter(row => !(key in row) || allowed.includes(String(row[key])))
  }
  return rows
}

function handle(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*')
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS,HEAD')
  res.setHeader('Access-Control-Expose-Headers', 'content-range')
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
  const url = new URL(req.url, 'http://x')
  if (url.pathname.startsWith('/storage/v1/object/sign/')) {
    if (req.method === 'GET') {
      const black = /\/black\.(svg|thumb)$/.test(url.pathname)
      res.setHeader('content-type', black ? 'image/svg+xml' : 'image/webp')
      return res.end(black ? BLACK : PHOTO)
    }
    let body = ''
    req.on('data', c => body += c)
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      const { paths } = JSON.parse(body || '{}')
      res.end(JSON.stringify(paths
        ? paths.map(path => ({ path, signedURL: `/object/sign/bean-photos/${path}?token=x`, error: null }))
        : { signedURL: `${url.pathname.slice('/storage/v1'.length)}?token=x` }))
    })
    return
  }
  res.setHeader('content-type', 'application/json')
  if (url.pathname === '/auth/v1/user') return res.end(JSON.stringify(USER))
  const one = (req.headers.accept || '').includes('vnd.pgrst.object')
  if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') {
    const rows = filter(TABLES[url.pathname.slice('/rest/v1/'.length)] ?? [], url.searchParams)
    if (one && !rows.length) { res.writeHead(406); return res.end(JSON.stringify({ code: 'PGRST116', message: 'no rows' })) }
    res.setHeader('content-range', `0-${rows.length - 1}/${rows.length}`)
    return res.end(JSON.stringify(one ? rows[0] : rows))
  }
  res.end(one ? '{}' : '[]')
}

/** 啟動假 Supabase，回傳 server（用完 close）與偽造的登入 cookie（簽章是假的，只有這裡會收到它，不驗） */
export async function startFakeSupabase(port) {
  const server = http.createServer(handle)
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const iat = Math.floor(now / 1000), exp = iat + 3600 * 24 * 365
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: FAKE_USER_ID, aud: 'authenticated', role: 'authenticated', exp, iat, email: USER.email })}.sig`
  const session = { access_token: token, token_type: 'bearer', expires_in: 3600 * 24 * 365, expires_at: exp, refresh_token: 'fake', user: USER }
  return { server, cookieValue: `base64-${b64(session)}` }
}
