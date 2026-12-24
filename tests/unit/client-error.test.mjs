// 記下使用者遇到的錯誤（utils/clientError.ts、《01》§17）。
//
// 守住三件事：存下來的訊息沒有使用者的資料、同一個錯誤只記一次、記錄自己出錯時不會再觸發記錄。

import { readFileSync } from 'node:fs'
import {
  cleanErrorMessage, createErrorRecorder, MAX_ERRORS_PER_SESSION, reportClientError, routePattern, setErrorRecorder,
} from '../../utils/clientError.ts'
import { errorReportCode, errorText, onUnknownError, toError } from '../../utils/errorMessage.ts'
import { createReport } from '../helpers/report.mjs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const UUID = '5f0b0c6e-1234-4abc-8def-0123456789ab'

function setup(over = {}) {
  const rows = []
  const record = createErrorRecorder({
    userId: () => 'me',
    online: () => true,
    context: () => ({ route: '/brews/[id]', userAgent: 'UA', appVersion: 'abc1234' }),
    insert: (row) => { rows.push(row); return Promise.resolve({ error: null }) },
    ...over,
  })
  return { rows, record }
}

export default async function run() {
  const r = createReport('記下使用者遇到的錯誤')
  const same = (actual, expected, label) => r.check(actual === expected, `${label}${actual === expected ? '' : `（實際「${actual}」）`}`)

  r.section('訊息：拿掉網址的查詢字串、uuid、電子郵件')
  same(cleanErrorMessage('GET https://x.supabase.co/rest/v1/beans?name=eq.我的豆子&id=1 failed'), 'GET https://x.supabase.co/rest/v1/beans failed', '完整的網址')
  same(cleanErrorMessage('at /confirm#access_token=abc.def'), 'at /confirm', '# 之後也拿掉（登入的憑證會放在那裡）')
  same(cleanErrorMessage('No match for "/brews/new?bean=abc"'), 'No match for "/brews/new"', '站內的路徑')
  same(cleanErrorMessage(`brew ${UUID} and ${UUID.toUpperCase()} at /brews/${UUID}`), 'brew [id] and [id] at /brews/[id]', 'uuid，大小寫都算，路徑裡的也算')
  same(cleanErrorMessage('使用者some.one+tag@mail.example.com。找不到'), '使用者[email]。找不到', '電子郵件，前後緊接中文')
  same(cleanErrorMessage('u=some.one%40example.com'), 'u=[email]', '編碼過的電子郵件')
  same(cleanErrorMessage('Cannot read properties of undefined (reading \'name\')'), 'Cannot read properties of undefined (reading \'name\')', '一般的訊息不動')
  r.check([...cleanErrorMessage('😀'.repeat(400))].length === 300, '最多 300 字，不切在一個字的中間')
  r.check(!cleanErrorMessage(`${'x'.repeat(290)} some.one@example.com`).includes('some'), '電子郵件跨在 300 字的邊界上：先拿掉再切')
  r.check(!/[\u0000]/.test(cleanErrorMessage('a\u0000b')), '拿掉資料庫不收的字元')

  r.section('頁面存路由的樣式')
  same(routePattern('/brews/:id()/edit') ?? '', '/brews/[id]/edit', '有參數')
  same(routePattern('/s/:code()') ?? '', '/s/[code]', '分享頁')
  same(routePattern('/') ?? '', '/', '沒有參數')
  r.check(routePattern(undefined) === null, '沒有對到路由：null')

  r.section('存下來的一筆')
  const one = setup()
  const failure = Object.assign(new Error(`壞了 ${UUID}`), { details: '心得筆記的內容', hint: '提示' })
  one.record(failure)
  r.check(JSON.stringify(one.rows) === JSON.stringify([{
    user_id: 'me', code: errorReportCode(failure), message: '壞了 [id]', route: '/brews/[id]', user_agent: 'UA', app_version: 'abc1234',
  }]), '代碼和畫面上的相同；沒有 stack、details、hint')

  r.section('同一次開啟 App：同一個代碼一次，最多 10 筆')
  one.record(new Error(`壞了 ${UUID}`))
  r.check(one.rows.length === 1, '同一個錯誤再發生一次：不記')
  for (let i = 0; i < 20; i++) one.record(new Error(`第 ${i} 個`))
  r.check(one.rows.length === MAX_ERRORS_PER_SESSION && MAX_ERRORS_PER_SESSION === 10, `不同的錯誤最多 ${one.rows.length} 筆`)

  r.section('不記的')
  let userId = null
  const skip = setup({ userId: () => userId })
  skip.record(new Error('未登入'))
  r.check(skip.rows.length === 0, '未登入')
  userId = 'me'
  skip.record({ statusCode: 404, message: 'Page not found: /x' })
  for (const message of ['Failed to fetch', 'TypeError: Load failed', 'NetworkError when attempting to fetch resource.', '無法連線到伺服器，請檢查網路',
    'The network connection was lost.', 'The Internet connection appears to be offline.', 'Importing a module script failed.']) skip.record(new Error(message))
  skip.record('ResizeObserver loop completed with undelivered notifications.', { uncaught: true })
  r.check(skip.rows.length === 0, `404、連不上網路、ResizeObserver${skip.rows.length ? `（多記了：${skip.rows.map(x => x.message).join('、')}）` : ''}`)
  const offline = setup({ online: () => false })
  offline.record(new Error('離線時的其他錯誤'))
  r.check(offline.rows.length === 0, '離線')
  skip.record(new Error('未登入'))
  r.check(skip.rows.length === 1, '不記的不佔名額：登入之後同一個錯誤照記')

  r.section('記錄自己出錯：安靜結束')
  const rejections = []
  const onRejection = reason => rejections.push(reason)
  process.on('unhandledRejection', onRejection)
  let threw = false
  try {
    setup({ insert: () => { throw new Error('送不出去') } }).record(new Error('a'))
    setup({ insert: () => Promise.reject(new Error('送不出去')) }).record(new Error('a'))
    setup({ context: () => { throw new Error('沒有路由') } }).record(new Error('a'))
    setup().record({ get message() { throw new Error('讀不到') } })
    setup().record(null)
    setup().record(undefined)
  }
  catch { threw = true }
  await new Promise(resolve => setTimeout(resolve, 10))
  process.off('unhandledRejection', onRejection)
  r.check(!threw && rejections.length === 0, '不丟例外，也沒有沒接住的 rejection（那會再觸發一次記錄）')

  r.section('errorText 對不上的那些')
  const shown = setup()
  setErrorRecorder(shown.record)
  onUnknownError(error => reportClientError(error))
  errorText({ code: 'invalid_credentials', message: 'x' })
  errorText({ message: 'Failed to fetch' })
  errorText('已經是中文')
  r.check(shown.rows.length === 0, '對得上的、連不上網路的、自己寫的中文：不記')
  const wrapped = toError({ code: 'PGRST204', message: `column "x" of ${UUID} not found`, details: '內容' })
  r.check(shown.rows.length === 1 && shown.rows[0].message === 'column "x" of [id] not found', '顯示「請截圖回報」的記一筆')
  errorText(wrapped)
  reportClientError(wrapped, { uncaught: true })
  r.check(shown.rows.length === 1, '同一個錯誤往上丟、最後沒人接：不再記一次')
  errorText({})
  r.check(shown.rows.length === 2 && shown.rows[1].message === null, '沒有訊息的也記，message 是 null')
  setErrorRecorder(null)
  onUnknownError(null)
  r.check(errorText({ message: 'weird' }) === 'weird。請截圖回報', '沒有接上時（伺服器端）照常顯示')

  r.section('接線')
  const plugin = read('plugins/client-errors.client.ts').replace(/\/\/.*/g, '')
  r.check(['\'vue:error\'', '\'error\'', '\'unhandledrejection\'', 'onUnknownError('].every(part => plugin.includes(part)), '四個來源都接了')
  r.check(!/\.select\(/.test(plugin), 'insert 之後不接 .select()')
  r.check(/onMounted\(\(\) => reportClientError\(props\.error\)\)/.test(read('error.vue')), 'error.vue 自己記')
  r.check(/VERCEL_GIT_COMMIT_SHA/.test(read('nuxt.config.ts')), '版本是建置時的 commit')

  return r.finish()
}
