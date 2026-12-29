// 登入與註冊互相切換時保留電子郵件（2026-12-28，《02》§3）。
//
// 只帶電子郵件、只放在記憶體、用過一次就清掉。密碼不帶，網址裡不能有電子郵件（會留在瀏覽紀錄與伺服器的紀錄裡）。
// 離開頁面時的處理直接從頁面抽出來執行，不是只比對文字。

import { existsSync, readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

/** 執行頁面開頭「讀進來、清掉、離開時帶走」那一段。state 是記憶體裡的三格 */
function openPage(source, state) {
  const start = source.indexOf('const loginEmail = useLoginEmail()')
  const guard = source.indexOf('onBeforeRouteLeave(', start)
  const end = source.indexOf('\n\n', guard)
  const code = source.slice(start, end)
  const cell = key => ({ get value() { return state[key] }, set value(v) { state[key] = v } })
  let leave
  const email = new Function('useLoginEmail', 'useSignupEmail', 'ref', 'onBeforeRouteLeave', `${code}\nreturn email`)(
    () => cell('login'), () => cell('signup'), value => ({ value }), (fn) => { leave = fn })
  return { email, leave: path => leave({ path }) }
}

/** 違反規定的地方：從一頁帶到另一頁、去別的頁面、用過一次 */
export function carryProblems(login, signup) {
  const wrong = []
  const fresh = () => ({ login: '', signup: '' })
  for (const [name, from, to, path] of [['登入 → 註冊', login, signup, '/signup'], ['註冊 → 登入', signup, login, '/login']]) {
    const state = fresh()
    const first = openPage(from, state)
    if (first.email.value !== '') wrong.push(`${name}：沒有帶過來時不是空的`)
    first.email.value = '  a@example.com '
    first.leave(path)
    const second = openPage(to, state)
    if (second.email.value !== 'a@example.com') wrong.push(`${name}：沒有帶過去，或沒有去掉前後空白`)
    if (state.login || state.signup) wrong.push(`${name}：用過之後沒有清掉`)
    second.leave('/')
    if (openPage(to, state).email.value !== '') wrong.push(`${name}：去別的頁面之後還在`)
  }
  const state = fresh()
  const page = openPage(signup, state)
  page.email.value = 'a@example.com'
  page.leave('/privacy')
  if (state.login) wrong.push('去隱私說明時帶到了登入頁')
  if (openPage(signup, state).email.value !== 'a@example.com') wrong.push('隱私說明往返之後不見了')
  return wrong
}

/** 帶過去的那幾行有沒有碰到密碼，或把電子郵件放進網址、寫進裝置 */
export function leakProblems(source) {
  const wrong = []
  const carry = source.split('\n').filter(line => /\b(?:login|signup|forgot)Email\b/.test(line)).join('\n')
  if (/password/.test(carry.replace(/forgot-password|useForgotPasswordEmail/g, ''))) wrong.push('帶了密碼')
  if (/[?&]email=|\bquery\b/.test(source)) wrong.push('網址裡有電子郵件')
  if (/localStorage|sessionStorage|useCookie/.test(source)) wrong.push('存進了裝置')
  return wrong
}

export default function run() {
  const r = createReport('登入與註冊互相切換時保留電子郵件')
  const login = read('pages/login.vue')
  const signup = read('pages/signup.vue')

  r.section('雙向帶過去，用過一次就清掉')
  const problems = carryProblems(login, signup)
  r.check(problems.length === 0, `登入 ⇄ 註冊、隱私說明往返、去別的頁面${problems.length ? `（不對：${problems.join('、')}）` : ''}`)
  r.check(/to="\/signup">註冊</.test(login) && (signup.match(/to="\/login"/g) || []).length === 2, '三個連結的網址都只有路徑（「去登入」有兩處）')
  r.check(/@click="forgotEmail = email\.trim\(\)">忘記密碼/.test(login), '忘記密碼維持原本的帶法')

  r.section('密碼不帶、網址裡沒有電子郵件、不存進裝置')
  for (const path of ['pages/login.vue', 'pages/signup.vue', 'composables/useLoginEmail.ts', 'composables/useSignupEmail.ts']) {
    const leaks = existsSync(new URL(path, root)) ? leakProblems(read(path)) : ['找不到檔案']
    r.check(leaks.length === 0, `${path}${leaks.length ? `（不對：${leaks.join('、')}）` : ''}`)
  }

  r.section('反例')
  r.check(carryProblems(login.replace("? email.value.trim() : ''", "? '' : ''"), signup).length > 0, '登入頁沒帶：抓得到')
  r.check(carryProblems(login.replace("loginEmail.value = ''\n", ''), signup).some(p => /清掉/.test(p)), '用過沒清：抓得到')
  r.check(leakProblems(login.replace('? email.value.trim()', '? password.value')).includes('帶了密碼'), '帶了密碼：抓得到')
  r.check(leakProblems(login.replace('to="/signup"', ':to="`/signup?email=${email}`"')).includes('網址裡有電子郵件'), '放進網址：抓得到')

  return r.finish()
}
