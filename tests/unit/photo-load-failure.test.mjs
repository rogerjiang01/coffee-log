// 豆袋照片載入失敗時丟掉裝置上的簽名網址（utils/photoLoadFailure.ts；《03》§8，2026-12-01）。
//
// 兩個方向都不能錯，而且都很安靜：
//   該丟沒丟  金鑰換過之後照片一直裂到網址到期，重新整理也救不回來
//   不該丟卻丟 在電梯裡打開一次 App，快取裡的照片就全部要重新下載
// 用真的快取（createPhotoUrlCache）接真的判斷，只換掉網路。

import { readFileSync } from 'node:fs'
import { checkPhotoUrl, createPhotoFailureHandler } from '../../utils/photoLoadFailure.ts'
import { createPhotoUrlCache } from '../../utils/photoUrlCache.ts'
import { createReport, equal } from '../helpers/report.mjs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const A = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

class MemoryStorage {
  map = new Map()
  get length() { return this.map.size }
  key(i) { return [...this.map.keys()][i] ?? null }
  getItem(key) { return this.map.get(key) ?? null }
  setItem(key, value) { this.map.set(key, String(value)) }
  removeItem(key) { this.map.delete(key) }
}

function setup() {
  const s = { user: A, online: true, reply: async () => false, checked: [] }
  const cache = createPhotoUrlCache({ scope: () => s.user, storage: (store => () => store)(new MemoryStorage()) })
  const now = Date.now()
  cache.setMany([['A/1.webp', 'url-1'], ['A/1.thumb', 'thumb-1'], ['A/2.webp', 'url-2']], now)
  const failed = createPhotoFailureHandler({
    has: url => cache.hasUrl(url),
    forget: (url, owner) => cache.forgetUrl(url, owner),
    currentScope: () => cache.currentScope(),
    online: () => s.online,
    check: async (url) => { s.checked.push(url); return s.reply() },
  })
  const left = () => [...cache.partition(['A/1.webp', 'A/1.thumb', 'A/2.webp'], Date.now()).fresh.values()].join()
  return { s, cache, failed, left }
}
const ALL = 'url-1,thumb-1,url-2'

export default async function run() {
  const r = createReport('照片載入失敗時丟掉網址')

  r.section('伺服器回錯誤：丟掉，下次重新要')
  {
    const { failed, cache, left } = setup()
    await failed('url-1')
    r.check(left() === 'thumb-1,url-2', '只丟失敗的那一個，縮圖與別支豆子的不動')
    r.check(equal(cache.partition(['A/1.webp', 'A/2.webp'], Date.now()).stale, ['A/1.webp']), '下次顯示只有那一張重新要網址')
    await failed('thumb-1')
    r.check(left() === 'url-2', '縮圖失敗丟縮圖的')
  }

  r.section('離線、請求沒有送出去：不算失敗，不丟')
  {
    const { s, failed, left } = setup()
    s.online = false
    await failed('url-1')
    r.check(left() === ALL && s.checked.length === 0, 'navigator.onLine 是 false：不丟，也不發確認的請求')
    s.online = true
    s.reply = async () => { throw new TypeError('Failed to fetch') }
    await failed('url-1')
    r.check(left() === ALL && s.checked.length === 1, '說是在線上、但請求沒有送到（訊號差、被擋）：不丟')
    s.reply = async () => { s.online = false; return false }
    await failed('url-1')
    r.check(left() === ALL, '確認的途中斷線：不丟')
    s.online = true
    s.reply = async () => false
    await failed('url-1')
    r.check(left() === 'thumb-1,url-2', '恢復連線之後真的失敗：照樣丟得掉（前面幾次不會卡住）')
  }

  r.section('伺服器回成功：網址是好的，不丟')
  {
    const { s, failed, left } = setup()
    s.reply = async () => true
    await failed('url-1')
    r.check(left() === ALL, '剛才那一下斷線、現在已經恢復')
  }

  r.section('不是快取裡的網址：略過')
  {
    const { s, failed, left } = setup()
    await failed('/splash/v1/cover-1.webp')
    await failed('/api/shared-photo/abc?v=thumb')
    r.check(left() === ALL && s.checked.length === 0, '首圖、分享頁的照片不發任何請求')
  }

  r.section('同一個網址同時失敗好幾次：只確認一次')
  {
    const { s, failed, left } = setup()
    await Promise.all([failed('url-1'), failed('url-1'), failed('url-1')])
    r.check(s.checked.length === 1 && left() === 'thumb-1,url-2', '清楚與模糊兩份是同一個網址')
  }

  r.section('確認的途中情況變了')
  {
    const { s, cache, failed } = setup()
    s.reply = async () => { cache.set('A/1.webp', 'url-1-new', Date.now()); return false }
    await failed('url-1')
    r.check(cache.get('A/1.webp', Date.now()) === 'url-1-new', '那張照片已經換了新網址：新的不丟')
  }
  {
    const { s, cache, failed, left } = setup()
    s.reply = async () => { s.user = B; cache.set('B/1.webp', 'url-1', Date.now()); return false }
    await failed('url-1')
    r.check(cache.get('B/1.webp', Date.now()) === 'url-1', '換了帳號：不動新帳號的')
    s.user = A
    r.check(left() === ALL, '也不動原本帳號的')
  }
  {
    const { s, failed, left } = setup()
    s.user = null
    await failed('url-1')
    s.user = A
    r.check(left() === ALL && s.checked.length === 0, '沒登入：不讀也不寫')
  }

  r.section('確認用的請求')
  {
    const original = globalThis.fetch
    const calls = []
    const reply = (status) => { globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(null, { status }) } }
    reply(200)
    r.check(await checkPhotoUrl('u') === true, '200：可以用')
    reply(400)
    r.check(await checkPhotoUrl('u') === false, '400（簽章不對、過期）：不能用')
    reply(404)
    r.check(await checkPhotoUrl('u') === false, '404（檔案不在了）：不能用')
    r.check(calls.every(c => c.init.cache === 'no-store'), '不吃快取：要問的是伺服器現在收不收')
    r.check(calls.every(c => c.init.signal.aborted), '拿到狀態碼就中斷，不把整張圖再下載一次')
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
    let threw = false
    await checkPhotoUrl('u').catch(() => { threw = true })
    r.check(threw, '沒送到：丟例外，和「伺服器回錯誤」分得開')
    globalThis.fetch = original
  }

  r.section('接線：主圖、縮圖、背景先載圖')
  const plugin = read('plugins/photo-load-failure.client.ts')
  r.check(/document\.addEventListener\('error', [\s\S]*?HTMLImageElement[\s\S]*?reportPhotoFailure\(img\.src\)[\s\S]*?\}, true\)/.test(plugin),
    '畫面上所有的 <img>（主圖四張、每一處縮圖）：document 的 capture 監聽')
  r.check(/img\.onerror = \(\) => \{[\s\S]*?reportPhotoFailure\(url\)\s+resolve\(\)/.test(read('plugins/photo-preload.client.ts')),
    '背景先載圖：不在文件裡，自己回報')
  r.check(/loader\.onerror = \(\) => \{ void reportPhotoFailure\(full\) \}\s+loader\.src = full/.test(read('components/PhotoZoom.vue')),
    '紀錄詳情預先載的原圖：不在文件裡，自己回報')
  r.check(/online: \(\) => navigator\.onLine,\s+check: checkPhotoUrl,/.test(read('composables/useBeanPhotos.ts')), '離線看 navigator.onLine')
  r.check(/@error="failed = true"/.test(read('components/BrewHero.vue')), '主圖的畫面不變：原圖失敗照舊換成 BrewHeroFallback')

  return r.finish()
}
