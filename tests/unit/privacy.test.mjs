// 連結預覽、隱私說明的兩個入口、第一次新增紀錄的提示（2026-12-24，《02》§3、§9）。
//
// 連結預覽壞掉時 App 本身完全正常，只有貼到聊天室才看得出來，所以在這裡守住標籤與圖。

import { existsSync, readFileSync, statSync } from 'node:fs'
import { FIRST_BREW_HINT, isFirstBrew } from '../../utils/firstBrew.ts'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

/** nuxt.config.ts 的 meta → { 名稱: 內容 }。內容是變數（DESCRIPTION）時換成它的值 */
export function metaOf(config) {
  const description = config.match(/const DESCRIPTION = '([^']+)'/)?.[1]
  return Object.fromEntries([...config.matchAll(/\{ (?:name|property): '([^']+)', content: (?:'([^']*)'|(DESCRIPTION)) \}/g)]
    .map(([, key, text, variable]) => [key, variable ? description : text]))
}

/** 違反規定的地方 */
export function previewProblems(config) {
  const meta = metaOf(config)
  const expected = {
    'description': '用自己的文字，重現每一杯手沖咖啡',
    'og:title': 'Laeta 手沖咖啡紀錄',
    'og:description': '用自己的文字，重現每一杯手沖咖啡',
    'og:site_name': 'Laeta',
    'og:type': 'website',
    'og:locale': 'zh_TW',
    'og:image': 'https://laeta.tw/brand/v2/og.jpg',
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': 'Laeta',
    'twitter:card': 'summary_large_image',
  }
  const wrong = Object.keys(expected).filter(key => meta[key] !== expected[key])
  if ('og:url' in meta) wrong.push('og:url（分享頁會被當成首頁）')
  // og 要用 property：聊天軟體不認 name="og:…"
  if (/name: 'og:/.test(config)) wrong.push('og 標籤要用 property')
  return wrong
}

/** JPEG 的寬高（SOF 區段） */
function jpegSize(bytes) {
  for (let i = 2; i < bytes.length;) {
    const marker = bytes[i + 1]
    if (marker >= 0xC0 && marker <= 0xC3) return `${bytes.readUInt16BE(i + 7)}×${bytes.readUInt16BE(i + 5)}`
    i += 2 + bytes.readUInt16BE(i + 2)
  }
  return null
}

export default async function run() {
  const r = createReport('連結預覽、隱私說明的入口與第一次新增紀錄的提示')

  r.section('連結預覽：寫在 app.head，每一頁伺服器送出的 HTML 都有')
  const config = read('nuxt.config.ts')
  const problems = previewProblems(config)
  r.check(problems.length === 0, `標籤齊全，沒有 og:url${problems.length ? `（不對：${problems.join('、')}）` : ''}`)
  r.check(/title: 'Laeta',/.test(config), '<title> 維持 Laeta')
  const og = new URL('public/brand/v2/og.jpg', root)
  r.check(existsSync(og) && jpegSize(readFileSync(og)) === '1200×630' && statSync(og).size < 300_000, 'og.jpg：1200×630、小於 300 KB')
  r.check(!/og:|useSeoMeta/.test(read('pages/s/[code].vue')) && /content: 'noindex, nofollow'/.test(read('pages/s/[code].vue')), '分享頁不另外放自己的 og 標籤，noindex 照舊')

  r.section('反例')
  r.check(previewProblems(config.replace("{ name: 'twitter:card'", "{ property: 'og:url', content: 'https://laeta.tw' },\n{ name: 'twitter:card'")).length === 1, '加了 og:url：抓得到')
  r.check(previewProblems(config.replace("property: 'og:image',", "name: 'og:image',")).length === 1, 'og 用了 name：抓得到')
  r.check(previewProblems(config.replace('/brand/v2/og.jpg', '/brand/v1/og.jpg')).includes('og:image'), '圖的網址不對：抓得到')

  r.section('logo：BrandLogo 用 v2，BrandWordmark 與已經寄出的信用 v1')
  r.check(/\/brand\/v2\/laeta-logo\.svg/.test(read('components/BrandLogo.vue')) && /\/brand\/v1\/laeta-wordmark\.svg/.test(read('components/BrandWordmark.vue')), '兩個元件各自的版本')
  r.check(['laeta-logo.svg', 'laeta-logo-email.png', 'laeta-wordmark.svg'].every(name => existsSync(new URL(`public/brand/v1/${name}`, root))), 'v1 的檔案都還在')
  r.check(/https:\/\/laeta\.tw\/brand\/v2\/laeta-logo-email\.png" width="160" height="52"/.test(read('supabase/templates/recovery.html')) && existsSync(new URL('public/brand/v2/laeta-logo-email.png', root)), '信件樣板用 v2，160×52')

  r.section('隱私說明的兩個入口')
  const signup = read('pages/signup.vue')
  const note = signup.indexOf('註冊即表示已閱讀<NuxtLink to="/privacy"')
  r.check(note > signup.indexOf('<AppButton') && note < signup.indexOf('已經有帳號？', note) && note > 0, '註冊頁：在註冊按鈕與「已經有帳號？」之間')
  r.check(/onBeforeRouteLeave\(\(to\) => \{ signupEmail\.value = to\.path === '\/privacy' \? email\.value : '' \}\)/.test(signup), '去隱私說明才留電子郵件，去別的頁面就清掉')
  r.check(!/localStorage|sessionStorage|useCookie/.test(read('composables/useSignupEmail.ts')) && !/password/i.test(read('composables/useSignupEmail.ts')), '只放記憶體，不留密碼')
  r.check(/<FormCard pill>\s*<NuxtLink to="\/privacy" data-press="row"/.test(read('pages/settings.vue')), '設定頁：單列膠囊卡片，整列是連結')
  const privacy = read('pages/privacy.vue')
  r.check(/`mailto:\$\{SUPPORT_EMAIL\}`/.test(privacy) && !/@gmail/.test(privacy), '電子郵件用 SUPPORT_EMAIL，沒有寫死')

  r.section('第一次新增紀錄的提示：只在確定沒有自己的紀錄時顯示')
  const never = () => new Promise(() => {})
  const shouldNotRun = () => { throw new Error('不該查') }
  r.check(await isFirstBrew([], shouldNotRun) === true, '記憶體裡有統計、0 筆：顯示，不用查')
  r.check(await isFirstBrew([{}], shouldNotRun) === false, '記憶體裡有統計、有紀錄：不顯示，不用查')
  r.check(await isFirstBrew(null, async () => 0) === true, '查到 0 筆：顯示')
  r.check(await isFirstBrew(null, async () => 1) === false, '查到有：不顯示')
  r.check(await isFirstBrew(null, async () => null) === false, '查詢失敗：不顯示')
  r.check(await isFirstBrew(null, async () => { throw new Error('斷線') }) === false, '查詢丟錯：不顯示，不擋表單')
  r.check(await isFirstBrew(null, never, 5) === false, '一直沒回來：等到時限就不顯示')
  const page = read('pages/brews/new.vue')
  r.check(/firstBrew\.value = await isFirstBrew\([^\n]+\n\s*ready\.value = true/.test(page) && (page.match(/firstBrew\.value =/g) || []).length === 1,
    '答案出來之後表單才出現，之後不再改（不會把表單往下推）')
  r.check(/if \(!copyId\) \{[\s\S]*?firstBrew\.value =[\s\S]*?return\s*\}/.test(page), '複製不查、不顯示')
  r.check(!/FIRST_BREW_HINT/.test(read('pages/brews/[id]/edit.vue')) && FIRST_BREW_HINT === '第一次填寫需要較長時間。豆子與器材只需新增一次，之後可直接選擇。', '編輯不顯示；文字照規格')

  return r.finish()
}
