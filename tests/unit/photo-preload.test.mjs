// 背景先載圖（utils/photoPreload.ts、plugins/photo-preload.client.ts；《03》§8，2026-12-01）。
// 同時最多兩張、每一張之前都讓畫面先走、登出就停；接線在下半段。

import { readFileSync } from 'node:fs'
import { PRELOAD_CONCURRENCY, runPreload } from '../../utils/photoPreload.ts'
import { createReport, equal } from '../helpers/report.mjs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

export default async function run() {
  const r = createReport('背景先載圖')

  r.section('排程')
  r.check(PRELOAD_CONCURRENCY === 2, '同時最多 2 張')
  const order = []
  let running = 0
  let peak = 0
  await runPreload(['a', 'b', 'c', 'd', 'e', 'a'], {
    ready: async () => true,
    load: async (url) => {
      order.push(url)
      peak = Math.max(peak, ++running)
      await tick()
      running--
    },
  })
  r.check(peak === 2, `同時在載的最多 2 張（量到 ${peak}）`)
  r.check(equal(order, ['a', 'b', 'c', 'd', 'e']), '照順序、重複的只載一次')

  const loaded = []
  await runPreload(['a', 'bad', 'c'], {
    ready: async () => true,
    load: async (url) => {
      if (url === 'bad') throw new Error('404')
      loaded.push(url)
    },
  })
  r.check(equal(loaded, ['a', 'c']), '載不到的跳過，不影響其他張')

  let asked = 0
  let open = false
  const started = []
  const pending = runPreload(['a', 'b', 'c'], {
    ready: async () => {
      asked++
      while (!open) await tick()
      return true
    },
    load: async (url) => { started.push(url) },
  })
  await tick()
  r.check(started.length === 0 && asked === 2, '畫面還沒載完：一張都不開始')
  open = true
  await pending
  r.check(equal(started, ['a', 'b', 'c']) && asked >= 3, '載完之後才開始，而且每一張之前都問一次')

  let alive = true
  const before = []
  await runPreload(['a', 'b', 'c', 'd', 'e', 'f'], {
    ready: async () => alive,
    load: async (url) => {
      before.push(url)
      await tick()
      if (before.length >= 2) alive = false
    },
  })
  r.check(before.length === 2, '登出、換帳號：後面的不再載')

  r.section('接線')
  const plugin = read('plugins/photo-preload.client.ts')
  r.check(/hook\('app:mounted'/.test(plugin) && /requestIdleCallback === 'function'/.test(plugin) && /setTimeout\(resolve, PRELOAD_FALLBACK_MS\)/.test(plugin),
    '掛載之後、趁閒置；不支援 requestIdleCallback 就延後')
  r.check(plugin.indexOf('if (!(await ready())) return') < plugin.indexOf('await idle()') && /querySelector\('\[aria-busy="true"\]'\)/.test(plugin),
    '先等畫面載完，再等閒置')
  r.check(plugin.indexOf(`img.fetchPriority = 'low'`) > 0 && plugin.indexOf(`img.fetchPriority = 'low'`) < plugin.indexOf('img.src = url'),
    '優先度低，而且在 src 之前設')
  r.check((plugin.match(/signedUrls\(paths\)/g) || []).length === 1 && !/signedUrl\(/.test(plugin), '簽名網址一次批次要')
  r.check(/cacheKeys\.beanActive\(\)/.test(plugin) && /useActiveBeans\(\)/.test(plugin), '只載還沒喝完的豆子，沿用總覽的查詢')
  r.check(!/\bfetch\(/.test(plugin), '用 new Image()：和畫面上的 <img> 吃同一份 HTTP 快取')

  return r.finish()
}
