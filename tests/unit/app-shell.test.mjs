// iOS App 的外殼（2026-12-24）：Capacitor 設定、登入狀態的存放、建置流程。
// 外殼裡不放產品邏輯，共用的程式也不認識 Capacitor：之後某個畫面改用 Swift 寫，只換那個畫面。
// 真的在模擬器上走一遍的是 .github/workflows/ios.yml（ios/App/AppUITests）。

import { readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'
import { listFiles } from '../helpers/ui-source.mjs'
import { createAuthStorage } from '../../native/authStorage.ts'
import capacitor from '../../capacitor.config.ts'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const CAPACITOR = /from '(@capacitor\/|@aparajita\/capacitor|[^']*native\/)|import\('(@capacitor|@aparajita)/
/** 共用的程式裡用到 Capacitor 的檔案 */
export const capacitorUsers = files => files.filter(({ text }) => CAPACITOR.test(text)).map(({ path }) => path)

export default async function run() {
  const r = createReport('iOS App 的外殼')

  r.section('登入狀態的存放（native/authStorage.ts）')
  const kept = new Map()
  const reports = []
  const working = createAuthStorage({
    getItem: async key => kept.get(key) ?? null,
    setItem: async (key, value) => { kept.set(key, value) },
    removeItem: async (key) => { kept.delete(key) },
  }, action => reports.push(action))
  await working.setItem('sb', 'session')
  r.check(await working.getItem('sb') === 'session', '存進去讀得回來')
  await working.removeItem('sb')
  r.check(await working.getItem('sb') === null && reports.length === 0, '登出後讀不到，沒有錯誤')
  const broken = async () => { throw new Error('locked') }
  const failing = createAuthStorage({ getItem: broken, setItem: broken, removeItem: broken }, (...args) => reports.push(args))
  r.check(await failing.getItem('sb') === null, '讀取失敗：當作沒登入，不丟錯（不然 App 停在開場的底色）')
  await failing.setItem('sb', 'secret-token')
  await failing.removeItem('sb')
  r.check(reports.map(([action]) => action).join() === '讀取,儲存,刪除', '三種失敗都有記下來')
  r.check(!JSON.stringify(reports.map(([a, e]) => [a, e.message])).includes('secret-token'), '記下來的內容沒有登入憑證')
  const plugin = read('native/plugins/auth-storage.client.ts')
  r.check(/setDefaultKeychainAccess\(KeychainAccess\.afterFirstUnlockThisDeviceOnly\)/.test(plugin), '登入憑證只留在這台裝置，不跟著備份到另一支手機')

  // Keychain 不會跟著 App 一起刪掉。真的刪掉再重裝的是 testAfterReinstall（.github/workflows/ios.yml）
  const delegate = read('ios/App/App/AppDelegate.swift')
  const launch = delegate.match(/didFinishLaunchingWithOptions[^{]*\{([^}]*)\}/)?.[1] ?? ''
  r.check(launch.includes('forgetSignInAfterReinstall()') && /SecItemDelete/.test(delegate), '重裝後第一次打開：先清掉上一次安裝留下的登入狀態')
  r.check(/guard UIApplication\.shared\.isProtectedDataAvailable else \{ return \}/.test(delegate), '開機後還沒解鎖過時不判斷，不會把人登出')

  r.section('外殼與共用的程式分開')
  const shared = ['components', 'pages', 'composables', 'utils', 'plugins', 'middleware'].flatMap(dir => listFiles(dir)).filter(path => /\.(vue|ts)$/.test(path))
  const users = capacitorUsers([...shared, 'app.vue', 'error.vue'].map(path => ({ path, text: read(path) })))
  r.check(shared.length > 100 && users.length === 0, `共用的程式沒有用到 Capacitor${users.length ? `：${users.join('、')}。放到 native/，由 nuxt.config.ts 的 isApp 載入` : ''}`)
  r.check(capacitorUsers([{ path: 'x.vue', text: 'import { Share } from \'@capacitor/share\'' }]).length === 1, '反例：在元件裡 import @capacitor/share 會被抓到')

  r.section('Capacitor 與 iOS 專案的設定')
  r.check(capacitor.appId === 'tw.laeta.app' && capacitor.appName === 'Laeta', '識別碼 tw.laeta.app、名稱 Laeta')
  r.check(capacitor.webDir === '.output-app/public' && !('server' in capacitor), '網頁打包在 App 裡，沒有設定直接載入網站')
  const plist = read('ios/App/App/Info.plist')
  r.check(/<key>NSCameraUsageDescription<\/key>\s*<string>[^<]+<\/string>/.test(plist), '有相機的用途說明：沒有的話選「拍照」時 App 會直接關掉')
  r.check(!/NSAppTransportSecurity|NSAllows/.test(plist), '沒有放行未加密的連線（只在 workflow 裡為了假後端加）')

  r.section('建置流程（.github/workflows/ios.yml）')
  const workflow = read('.github/workflows/ios.yml')
  r.check(/^ {2}push:\n {4}branches: \[app-shell\]$/m.test(workflow) && !/pull_request|schedule|workflow_dispatch/.test(workflow), '只在 app-shell 分支觸發')
  r.check(/^ {8}runner: \[macos-26, macos-26-intel\]$/m.test(workflow) && /runs-on: \$\{\{ matrix\.runner \}\}\n/.test(workflow), '標準的 macOS 機器，不是 large、xlarge')
  r.check(!/secrets\./.test(workflow) && /NUXT_PUBLIC_SUPABASE_URL: http:\/\/127\.0\.0\.1:/.test(workflow), '沒有金鑰，連的是本機的假後端')

  return r.finish()
}
