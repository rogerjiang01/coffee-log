// 上線前要拿掉的標記，在 main 上擋下（CLAUDE.md「工作方式」，2026-12-01）。
//
// 暫時的除錯程式碼、臨時路由、hero-debug 這類開關，註解裡一律寫「上線前拿掉」。
// 有標記時：main 上失敗，其他分支只印警告。上線流程在合併後的 main 跑 pnpm test，所以會在 push 之前擋下。
// 寫成「上線前移除」「上線前要刪掉」也認：標記寫錯字就漏掉的話，等於沒有這道檢查。
//
// 分支用 git 讀（symbolic-ref），不看環境變數：本機與 worktree 都讀得到，也不會被留在 shell 裡的變數騙到。
// **讀不到就當成 main**：沒有 git、不在版本庫裡、detached HEAD（例如直接 checkout main 的 commit 來驗）。
// 誤擋只要看一眼訊息就知道原因，漏擋就是把除錯程式碼推上正式站。

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createReport } from '../helpers/report.mjs'
import { listFiles, read } from '../helpers/ui-source.mjs'

const root = new URL('../../', import.meta.url)
// 標記本身分兩段寫，這個檔案才不會掃到自己（tests/ 本來就不掃，多一層保險）
const MARKER = new RegExp('上線前' + '(?:要|再|記得)?(?:拿掉|移除|刪掉|刪除)')

/** 會部署或會影響部署的程式與設定。docs、tests、design 不掃：那裡會提到這個標記 */
const DIRS = ['components', 'pages', 'composables', 'utils', 'plugins', 'middleware', 'layouts', 'server', 'dev', 'types', 'assets', 'public', 'scripts', 'supabase']
const ROOT_FILES = ['app.vue', 'error.vue', 'nuxt.config.ts', 'app.config.ts', 'vercel.json', 'package.json']
const TEXT = /\.(?:vue|ts|mts|js|mjs|cjs|css|html|json|webmanifest|svg|sql|toml|txt|py|sh)$/

export function markersIn(file, text) {
  return text.split('\n').flatMap((line, i) => (MARKER.test(line) ? [`${file}:${i + 1}`] : []))
}

const gitBranch = () => execFileSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

/** 目前的分支；讀不到是 null */
export function currentBranch(run = gitBranch) {
  try {
    return run().trim() || null
  }
  catch {
    return null
  }
}

/** 'ok' 沒有標記、'warn' 有標記但不在 main、'fail' 有標記而且在 main（或讀不到分支） */
export function verdict(markers, branch) {
  if (!markers.length) return 'ok'
  return branch === null || branch === 'main' ? 'fail' : 'warn'
}

export default function run() {
  const r = createReport('上線前要拿掉的標記')

  r.section('現在的程式')
  const files = [...DIRS.filter(dir => existsSync(new URL(`${dir}/`, root))).flatMap(dir => listFiles(dir, TEXT)), ...ROOT_FILES.filter(file => existsSync(new URL(file, root)))]
  const branch = currentBranch()
  const markers = files.flatMap(file => markersIn(file, read(file)))
  const result = verdict(markers, branch)
  const branchText = branch ?? '讀不到分支（當成 main）'
  r.check(files.length > 150, `掃了 ${files.length} 個檔案，目前的分支：${branchText}`)
  if (result === 'warn') console.log(`    ⚠ 有 ${markers.length} 處上線前要拿掉的標記：${markers.join('、')}。在 main 上 pnpm test 會失敗`)
  r.check(result !== 'fail', result === 'fail'
    ? `違反 CLAUDE.md「上線流程」：${branchText} 上還有上線前要拿掉的標記：${markers.join('、')}。改法：把那一段暫時的程式碼拿掉（連同標記），不要 push`
    : result === 'ok' ? '程式裡沒有上線前要拿掉的標記' : '有標記，但不在 main 上：只警告、不失敗')

  r.section('反例與正例')
  const word = '上線前' + '拿掉'
  for (const [name, text] of [
    ['// 註解', `const debug = true // ${word}：hero-debug`],
    ['<!-- 註解 -->', `<!-- ${word} --><DebugPanel />`],
    ['CSS 註解', `/* ${word} */ .a { outline: 1px solid }`],
    ['SQL 註解', `-- ${word}`],
    ['寫成「上線前要移除」', `// ${'上線前' + '要移除'}`],
  ]) {
    const found = markersIn('components/X.vue', `第一行\n${text}`)
    r.check(found.join() === 'components/X.vue:2' && verdict(found, 'main') === 'fail', `反例會被擋下：${name}，在 main 上失敗，指出是第幾行`)
    r.check(verdict(found, 'redesign') === 'warn', `${name}：在其他分支只警告`)
  }
  r.check(verdict(['x:1'], currentBranch(() => { throw new Error('git: command not found') })) === 'fail', '反例會被擋下：讀不到 git 時當成 main')
  r.check(verdict(['x:1'], currentBranch(() => '')) === 'fail', '反例會被擋下：detached HEAD 當成 main')
  r.check(verdict(['x:1'], currentBranch(() => 'main\n')) === 'fail', '反例會被擋下：git 回 main（含換行）')
  r.check(verdict(['x:1'], 'main-fix') === 'warn', '名稱只是開頭像 main 的分支不算 main')
  r.check(verdict([], 'main') === 'ok' && verdict([], null) === 'ok', '沒有標記：main 上、讀不到分支時都通過')
  r.check(markersIn('a.ts', '// 2026-11-17 上線前的修正').length === 0, '不誤判：只是提到上線前')

  return r.finish()
}
