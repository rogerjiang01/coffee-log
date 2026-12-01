// 豆袋照片的簽名網址快取。
//
// 兩種錯法都很安靜：
//   過期了還拿來用 → 圖裂掉，但只在「頁面開了很久」之後才發生
//   換照片沒清掉   → 一直顯示舊照片，使用者以為沒上傳成功
// 兩者都不會有錯誤訊息。

//
// 2026-12-01 起存在 localStorage：關掉 App 再打開網址要相同，換使用者拿不到別人的，登出清掉，
// 讀到壞掉的內容不能出錯。「重新載入」在這裡是對同一個 storage 再建一個快取。

import {
  createPhotoUrlCache, SIGNED_URL_TTL_SECONDS, REFRESH_WITHIN_MS, PHOTO_URL_STORAGE_PREFIX,
} from '../../utils/photoUrlCache.ts'
import { createReport, equal } from '../helpers/report.mjs'

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.UTC(2026, 8, 10, 12, 0, 0)

const A = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

class MemoryStorage {
  map = new Map<string, string>()
  /** 配額滿了、私密瀏覽：寫入會丟例外 */
  full = false
  get length() { return this.map.size }
  key(i: number) { return [...this.map.keys()][i] ?? null }
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) {
    if (this.full) throw new Error('QuotaExceededError')
    this.map.set(key, String(value))
  }
  removeItem(key: string) { this.map.delete(key) }
}

/** 打開 App 一次：同一台裝置（storage）、某個帳號 */
const open = (storage: MemoryStorage, who: { id: string | null }) =>
  createPhotoUrlCache({ scope: () => who.id, storage: () => storage })

export default function run() {
  const r = createReport('照片簽名網址的快取')

  r.section('效期與換新門檻')
  r.check(SIGNED_URL_TTL_SECONDS === 7 * 24 * 60 * 60, '效期 7 天')
  r.check(REFRESH_WITHIN_MS === DAY, '剩不到 1 天就換新')

  r.section('同一張圖拿到同一個網址')
  // 這是整件事的目的：網址穩定，瀏覽器才認得出「這張我已經有了」
  const c = createPhotoUrlCache()
  c.set('u1/a.webp', 'https://x/a?token=abc', T0)
  r.check(c.get('u1/a.webp', T0) === 'https://x/a?token=abc', '剛存進去')
  r.check(c.get('u1/a.webp', T0 + DAY) === 'https://x/a?token=abc', '一天後仍是同一個網址')
  r.check(c.get('u1/a.webp', T0 + 5 * DAY) === 'https://x/a?token=abc', '五天後仍是同一個網址')

  r.section('快過期就換新，不拿快過期的網址冒險')
  r.check(c.get('u1/a.webp', T0 + 6 * DAY - 1) === 'https://x/a?token=abc',
    '剩一天多一點：還能用')
  r.check(c.get('u1/a.webp', T0 + 6 * DAY) === null,
    '剩剛好一天：換新——那一天是給「頁面開一整天」與裝置時鐘誤差的緩衝')
  r.check(c.get('u1/a.webp', T0 + 7 * DAY) === null, '已過期：換新')
  r.check(c.get('u1/a.webp', T0 + 30 * DAY) === null, '過期很久：換新')
  r.check(c.get('u1/沒存過.webp', T0) === null, '沒存過：換新')

  r.section('換照片與刪照片必須清掉')
  // 上傳路徑是 {user_id}/{bean_id}.webp 且 upsert——換照片時路徑不變，
  // 不清的話網址字串也不變，瀏覽器會繼續給舊的那張圖。
  const d = createPhotoUrlCache()
  d.set('u1/bean-1.webp', 'https://x/old?token=1', T0)
  d.forget('u1/bean-1.webp')
  r.check(d.get('u1/bean-1.webp', T0) === null, '清掉之後下次會產生新網址')
  d.set('u1/bean-1.webp', 'https://x/new?token=2', T0)
  r.check(d.get('u1/bean-1.webp', T0) === 'https://x/new?token=2', '換上新網址')

  r.section('列表：只為缺的與快過期的發請求')
  const e = createPhotoUrlCache()
  e.set('u1/b.webp', 'url-b', T0 - 6.5 * DAY) // 快過期
  e.set('u1/a.webp', 'url-a', T0)
  const { fresh, stale } = e.partition(
    ['u1/a.webp', 'u1/b.webp', 'u1/c.webp', null, undefined, 'u1/a.webp'], T0)
  r.check(equal([...fresh.keys()], ['u1/a.webp']), '夠新的直接用')
  r.check(fresh.get('u1/a.webp') === 'url-a', '拿到的是快取裡那一個')
  r.check(equal(stale, ['u1/b.webp', 'u1/c.webp']), '快過期的與沒存過的要重新產生')
  r.check(!stale.includes('u1/a.webp'), '重複的路徑不重複請求')

  const allCached = e.partition(['u1/a.webp'], T0)
  r.check(allCached.stale.length === 0, '全部都在快取裡時一趟都不用發')

  r.section('每個實例各自獨立')
  const f = createPhotoUrlCache()
  const g = createPhotoUrlCache()
  f.set('u1/a.webp', 'url-f', T0)
  r.check(g.get('u1/a.webp', T0) === null, '互不影響——測試之間不會互相污染')

  r.section('關掉 App 再打開：網址相同')
  const device = new MemoryStorage()
  const who: { id: string | null } = { id: A }
  open(device, who).set('A/1.webp', 'https://x/1?token=abc', T0)
  r.check(open(device, who).get('A/1.webp', T0 + DAY) === 'https://x/1?token=abc',
    '重新載入後是同一個網址——瀏覽器的 HTTP 快取才認得出「這張我已經有了」')
  open(device, who).setMany([['A/1.thumb', 't1'], ['A/2.webp', 'u2']], T0)
  r.check(equal([...open(device, who).partition(['A/1.webp', 'A/1.thumb', 'A/2.webp'], T0).fresh.values()],
    ['https://x/1?token=abc', 't1', 'u2']), '一批一起存，先前的不會被蓋掉')
  r.check(device.map.size === 1, '一個帳號一個 key')

  r.section('重新載入之後，快過期照樣換新')
  r.check(open(device, who).get('A/1.webp', T0 + 6 * DAY - 1) !== null, '剩一天多一點：還能用')
  r.check(open(device, who).get('A/1.webp', T0 + 6 * DAY) === null, '剩剛好一天：換新')
  r.check(equal(open(device, who).partition(['A/1.webp'], T0 + 8 * DAY).stale, ['A/1.webp']), '已過期：要重新產生')
  open(device, who).set('A/3.webp', 'u3', T0 + 8 * DAY)
  r.check(Object.keys(JSON.parse(device.map.get(PHOTO_URL_STORAGE_PREFIX + A)!)).length === 1, '寫入時順便丟掉過期的，不會越積越多')
  r.check(open(device, who).get('A/3.webp', T0) === null,
    '到期時間比效期還久（裝置的時鐘被往回調過）：不採信，重新產生')

  r.section('換照片、刪照片：重新載入後也不會回來')
  const device2 = new MemoryStorage()
  open(device2, who).setMany([['A/1.webp', 'old'], ['A/2.webp', 'keep']], T0)
  open(device2, who).forget('A/1.webp', T0)
  r.check(open(device2, who).get('A/1.webp', T0) === null, '清掉的不在了')
  r.check(open(device2, who).get('A/2.webp', T0) === 'keep', '別張不受影響')
  const tab1 = open(device2, who)
  const tab2 = open(device2, who)
  tab1.set('A/9.webp', 'old', T0)
  r.check(tab2.get('A/9.webp', T0) === 'old', '另一個分頁讀得到')
  tab2.forget('A/9.webp', T0)
  r.check(tab1.get('A/9.webp', T0) === null, '別的分頁換了照片，這個分頁立刻知道（記憶體不留另一份）')

  r.section('換使用者拿不到別人的')
  const shared = new MemoryStorage()
  const user: { id: string | null } = { id: A }
  const app = open(shared, user)
  app.set('x/1.webp', 'url-of-A', T0)
  user.id = B
  r.check(app.get('x/1.webp', T0) === null, '同一個路徑、沒有登出就換帳號：B 讀不到 A 的')
  r.check(open(shared, { id: B }).get('x/1.webp', T0) === null, '重新載入後也讀不到')
  r.check(app.partition(['x/1.webp'], T0).fresh.size === 0, '列表也一樣')
  app.set('x/1.webp', 'url-of-B', T0)
  app.forget('x/1.webp', T0)
  user.id = A
  r.check(app.get('x/1.webp', T0) === 'url-of-A', 'B 的寫入與清除不會動到 A 的')
  user.id = null
  app.set('x/2.webp', 'nobody', T0)
  r.check(app.get('x/1.webp', T0) === null && shared.map.size === 1, '沒登入、登入狀態還在切換：不讀也不寫')

  r.section('網址還在路上時換了帳號或登出：不寫')
  user.id = A
  const owner = app.currentScope()
  user.id = B
  app.set('x/3.webp', 'late', T0, owner)
  app.setMany([['x/4.webp', 'late']], T0, owner)
  r.check(app.get('x/3.webp', T0) === null && app.get('x/4.webp', T0) === null, '不會寫進新的帳號')
  user.id = A
  r.check(app.get('x/3.webp', T0) === null, '也不會寫回原本的帳號')

  r.section('登出會清掉')
  user.id = B
  app.set('x/5.webp', 'url-of-B', T0)
  shared.map.set('draft:brew:new', 'keep')
  shared.map.set('collapsible', 'true')
  user.id = null // 登出之後才清
  app.clear()
  r.check(![...shared.map.keys()].some(k => k.startsWith(PHOTO_URL_STORAGE_PREFIX)), '所有帳號的都清掉')
  r.check(shared.map.has('draft:brew:new') && shared.map.has('collapsible'), '只清自己前綴的 key')
  user.id = A
  r.check(app.get('x/1.webp', T0) === null, '再登入也沒有了')

  r.section('讀到壞掉的內容：當作沒有，不出錯')
  const good = { url: 'ok', expiresAt: T0 + 5 * DAY }
  for (const [label, raw] of [
    ['不是 JSON', '{oops'], ['空字串', ''], ['null', 'null'], ['陣列', '[1,2]'], ['數字', '7'], ['字串', '"x"'],
  ] as const) {
    const s = new MemoryStorage()
    s.map.set(PHOTO_URL_STORAGE_PREFIX + A, raw)
    const broken = open(s, { id: A })
    r.check(broken.get('A/1.webp', T0) === null, `${label}：當作沒有`)
    broken.set('A/1.webp', 'u', T0)
    r.check(open(s, { id: A }).get('A/1.webp', T0) === 'u', `${label}：照樣存得進去`)
  }
  const mixed = new MemoryStorage()
  mixed.map.set(PHOTO_URL_STORAGE_PREFIX + A, JSON.stringify({
    'photo-url:ok': good,
    'photo-url:null': null,
    'photo-url:str': 'https://x',
    'photo-url:nourl': { expiresAt: good.expiresAt },
    'photo-url:numurl': { url: 1, expiresAt: good.expiresAt },
    'photo-url:strexp': { url: 'u', expiresAt: 'soon' },
    'photo-url:nanexp': { url: 'u', expiresAt: null },
  }))
  const some = open(mixed, { id: A }).partition(['ok', 'null', 'str', 'nourl', 'numurl', 'strexp', 'nanexp'], T0)
  r.check(equal([...some.fresh], [['ok', 'ok']]) && some.stale.length === 6, '一筆壞掉只丟那一筆，其他的照用')

  r.section('localStorage 不能用時退回記憶體')
  const throwing = createPhotoUrlCache({ scope: () => A, storage: () => { throw new Error('SecurityError') } })
  throwing.set('A/1.webp', 'mem', T0)
  r.check(throwing.get('A/1.webp', T0) === 'mem', '讀不到 localStorage（私密瀏覽）：這一次打開期間照樣有效')
  throwing.clear()
  r.check(throwing.get('A/1.webp', T0) === null, '登出照樣清掉')
  const quota = new MemoryStorage()
  const q = open(quota, { id: A })
  q.set('A/1.webp', 'old', T0)
  quota.full = true
  q.set('A/2.webp', 'new', T0)
  r.check(q.get('A/1.webp', T0) === 'old' && q.get('A/2.webp', T0) === 'new', '配額滿了：存在記憶體，先前的也還在')
  q.forget('A/1.webp', T0)
  r.check(q.get('A/1.webp', T0) === null && open(quota, { id: A }).get('A/1.webp', T0) === null,
    '配額滿了也 forget 得掉，重新載入不會拿到舊照片的網址')

  return r.finish()
}
