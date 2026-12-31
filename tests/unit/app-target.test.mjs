// 網頁版與 App 版共用一份程式（2026-12-24）：LAETA_TARGET=app 才是 App 版，沒有設定時網頁版的行為和原本相同。
//
// 設定檔直接載入兩次（有設、沒設環境變數）比對實際的值，不比對文字。
// 兩個版本真的走一遍在 pnpm flow（scripts/flow/run.mjs），要瀏覽器，不在這裡。

import { readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'
import { shareUrl } from '../../utils/share.ts'
import { SHARE_STEP, isExpectedError } from '../../scripts/flow/expected-errors.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

/** 用指定的 LAETA_TARGET 載入 nuxt.config.ts（網址加查詢字串，兩次各是新的模組） */
async function loadConfig(target) {
  const before = process.env.LAETA_TARGET
  if (target === undefined) delete process.env.LAETA_TARGET
  else process.env.LAETA_TARGET = target
  globalThis.defineNuxtConfig = config => config
  try {
    return (await import(`${new URL('nuxt.config.ts', root).href}?target=${target ?? 'web'}`)).default
  }
  finally {
    delete globalThis.defineNuxtConfig
    if (before === undefined) delete process.env.LAETA_TARGET
    else process.env.LAETA_TARGET = before
  }
}

/** 跑過設定檔裡的模組之後，正式建置剩下哪些路由 */
function routesOf(config, paths) {
  const pages = paths.map(path => ({ path }))
  const nuxt = { options: { dev: false, rootDir: '' }, hook: (name, fn) => { if (name === 'pages:extend') fn(pages) } }
  for (const module of config.modules) if (typeof module === 'function') module({}, nuxt)
  return pages.map(page => page.path)
}

/** 網頁版的設定和加入 App 版之前相同。回傳不對的項目 */
export function webProblems(config) {
  const out = []
  if (config.ssr !== true) out.push('ssr 要是 true（伺服器算繪）')
  if (config.supabase.useSsrCookies !== true) out.push('登入狀態要放在 cookie')
  if (config.appConfig.shareOrigin !== '') out.push('分享連結要用目前的網域')
  for (const key of ['buildDir', 'nitro', 'spaLoadingTemplate']) if (key in config) out.push(`不能有 ${key}`)
  return out
}

export default async function run() {
  const r = createReport('網頁版與 App 版的設定')
  const web = await loadConfig(undefined)
  const app = await loadConfig('app')
  const ROUTES = ['/', '/login', '/brews', '/s/:code()', '/settings']

  r.section('沒有設定 LAETA_TARGET：網頁版不變')
  const problems = webProblems(web)
  r.check(problems.length === 0, `伺服器算繪、cookie、目前的網域、產物的位置${problems.length ? `：${problems.join('；')}` : ''}`)
  r.check(routesOf(web, ROUTES).join() === ROUTES.join(), '路由一個都沒有少，包含分享頁')
  r.check(webProblems(await loadConfig('ios')).length === 0, '其他的值也是網頁版：只認 app')
  r.check(webProblems(app).length === 6, '反例：拿 App 版的設定來檢查，六項都抓得到')

  r.section('LAETA_TARGET=app：App 版')
  r.check(app.ssr === false, '全部在裝置上算繪')
  r.check(app.supabase.useSsrCookies === false, '登入狀態不放 cookie')
  r.check(app.appConfig.shareOrigin === 'https://laeta.tw', '分享連結固定是正式站')
  r.check(routesOf(app, ROUTES).join() === '/,/login,/brews,/settings', '沒有分享頁，其他路由都在')
  r.check(app.buildDir === '.nuxt-app' && app.nitro.output.dir === '.output-app', '產物不蓋掉網頁版的 .nuxt/、.output/')
  r.check(['.nuxt-app', '.output-app'].every(dir => read('.gitignore').split('\n').includes(dir)), 'App 版的產物不進版本庫')
  r.check(/var\(--splash-bg\)/.test(read(app.spaLoadingTemplate)), '程式載入之前的畫面是開場的深綠')
  r.check(/"build:app": "LAETA_TARGET=app nuxt generate"/.test(read('package.json')) && /"build": "nuxt build"/.test(read('package.json')), 'pnpm build:app 與 pnpm build')

  r.section('分享連結')
  const share = read('components/BrewShare.vue')
  r.check(/shareUrl\(shareOrigin \|\| window\.location\.origin, code\)/.test(share), 'BrewShare：有設定網域就用它，沒有就用目前的網域')
  r.check(shareUrl(app.appConfig.shareOrigin || 'capacitor://localhost', 'abc') === 'https://laeta.tw/s/abc', 'App 裡是 https://laeta.tw/s/…，不是 capacitor://localhost')
  r.check(shareUrl(web.appConfig.shareOrigin || 'https://preview.example', 'abc') === 'https://preview.example/s/abc', '網頁版照目前的網域（預覽網址也對）')

  r.section('pnpm flow 放行的主控台錯誤：App 版打開 /s/ 時的 NUXT_E1005')
  const e1005 = { isApp: true, step: SHARE_STEP, text: '[NUXT_E1005]（/_nuxt/a.js）' }
  r.check(isExpectedError(e1005), 'App 版、/s/ 這一步、這個代碼：放行')
  r.check(!isExpectedError({ ...e1005, isApp: false }), '反例：網頁版')
  r.check(!isExpectedError({ ...e1005, step: '' }), '反例：App 版的其他步驟')
  r.check(!isExpectedError({ ...e1005, text: '[NUXT_E1006]（/_nuxt/a.js）' }), '反例：同一步的其他代碼')
  r.check(!isExpectedError({ ...e1005, text: 'TypeError: x is undefined（/_nuxt/a.js）' }), '反例：同一步的其他錯誤')

  return r.finish()
}
