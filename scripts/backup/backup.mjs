// pnpm backup 的步驟（用法與說明在 run.mjs）。
//
// 執行指令的部分由呼叫端傳進來（run），測試用假的指令跑完整個流程（tests/unit/backup.test.mjs），不連資料庫。

import fs from 'node:fs'
import path from 'node:path'

export const BUCKETS = ['bean-photos', 'brew-photos']

/**
 * 三個 .sql。參數照 Supabase 文件「Backup and Restore using the CLI」，以 `supabase db dump --help`（2.116.0）確認過。
 * data 排除的兩張是 Storage 的內部表，postgres 角色讀不到，不排除的話整個匯出會失敗。
 * expect：檔案裡至少要有的內容。匯出的 .sql 前後會包幾行 SET，「不是 0 位元組」不等於有資料
 */
export const DUMPS = [
  { file: 'roles.sql', args: ['--role-only'] },
  { file: 'schema.sql', args: [], expect: /^CREATE TABLE/m },
  { file: 'data.sql', args: ['--use-copy', '--data-only', '-x', 'storage.buckets_vectors', '-x', 'storage.vector_indexes'], expect: /^(COPY|INSERT INTO) /m },
]

/** 還沒完成的備份的資料夾名稱結尾。全部成功才改成正式的名稱，中途失敗或被中斷時一眼看得出來 */
export const UNFINISHED = '-未完成'

/** 備份最多留幾天：和隱私說明的「備份中的資料最多保留 90 天」同一個數字（pages/privacy.vue） */
export const KEEP_DAYS = 90

class BackupError extends Error {}

const pad = n => String(n).padStart(2, '0')
const dateOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const timeOf = d => `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

/** 這次的資料夾：<日期>；同一天已經有了（完成或未完成都算）就是 <日期>-<時分秒> */
export function targetDir(root, now) {
  const taken = dir => fs.existsSync(dir) || fs.existsSync(dir + UNFINISHED)
  const dir = path.join(root, dateOf(now))
  if (!taken(dir)) return dir
  const timed = `${dir}-${timeOf(now)}`
  if (taken(timed)) throw new BackupError(`${timed} 已經存在，沒有覆蓋。請再執行一次`)
  return timed
}

/** 備份資料夾與各是幾天前的。日期看資料夾名稱，不看檔案時間（複製、搬移會變）；名稱不是日期的不管 */
function datedBackups(root, now) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .flatMap(({ name }) => {
      const match = name.match(/^(\d{4})-(\d{2})-(\d{2})(?:-\d{6})?(-未完成)?$/)
      if (!match) return []
      const days = Math.round((today - Date.UTC(+match[1], match[2] - 1, +match[3])) / 86_400_000)
      return [{ name, days, finished: !match[4] }]
    })
}

/** 超過 KEEP_DAYS 天的備份，由舊到新。「-未完成」的也算，裡面一樣有個人資料 */
export function expiredBackups(root, now) {
  return datedBackups(root, now)
    .filter(({ days }) => days > KEEP_DAYS)
    .map(({ name, days }) => ({ name, days }))
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name))
}

/** 最近一次**完成**的備份，沒有就是 null */
export function lastBackup(root, now) {
  if (!fs.existsSync(root)) return null
  return datedBackups(root, now).filter(({ finished }) => finished)
    .sort((a, b) => a.days - b.days || b.name.localeCompare(a.name))[0] ?? null
}

/** 上次完成的備份超過 days 天（或從來沒有）才備份。沒有登入 Supabase 時跳過，不算失敗 */
export function backupIfOlder({ days, ...options }) {
  const { root, now, run, log } = options
  const last = lastBackup(root, now)
  const when = last ? `上次備份是 ${last.name}（${last.days} 天前）` : '這台電腦沒有備份過'
  if (last && last.days <= days) {
    log(`${when}，沒有超過 ${days} 天，這次不備份`)
    return { ok: true, dir: null }
  }
  // 只問帳號底下有哪些專案，不連資料庫。沒登入以外的失敗（例如斷線）照樣往下備份，讓備份自己說哪裡失敗
  const { code, stdout } = run('pnpm', ['exec', 'supabase', 'projects', 'list', '--output-format', 'json'], { capture: true })
  if (code !== 0 && /Access token not provided|AuthRequired/.test(stdout)) {
    log(`跳過備份：這台電腦沒有登入 Supabase。${when}`)
    return { ok: true, dir: null }
  }
  log(`${when}，開始備份`)
  return backup(options)
}

/** 這個位置在哪一個 git repo 裡，不在就回 null。資料夾還不存在時從最近的上層開始找；符號連結看實際的位置 */
export function gitRepoOf(target) {
  let dir = path.resolve(target)
  while (!fs.existsSync(dir)) dir = path.dirname(dir)
  dir = fs.realpathSync(dir)
  for (;;) {
    // .git 可能是資料夾，也可能是檔案（worktree、submodule）；第二種是沒有工作目錄的 bare repo
    if (fs.existsSync(path.join(dir, '.git'))) return dir
    if (['HEAD', 'objects', 'refs'].every(name => fs.existsSync(path.join(dir, name)))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

const filesIn = dir => fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name)
  : []

export function formatSize(bytes) {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

/**
 * @param {object} options
 * @param {string} options.root 備份放在哪裡，例如 ~/Laeta-backups
 * @param {Date} options.now
 * @param {(command: string, args: string[], options?: { capture?: boolean, quiet?: boolean }) => { code: number | null, stdout: string }} options.run
 * @param {(line: string) => void} options.log
 * @returns {{ ok: boolean, dir: string | null }}
 */
export function backup({ root, now, run, log }) {
  let work = null

  const supabase = (args, options) => run('pnpm', ['exec', 'supabase', ...args], options)
  // storage 的指令在這個版本還是實驗功能，不加 --experimental 會直接失敗（--help 沒有寫）
  const storage = (args, options) => supabase(['storage', ...args, '--linked', '--experimental'], options)
  const list = (args, what) => {
    const { code, stdout } = storage(['ls', ...args, '--output-format', 'json'], { capture: true })
    if (code !== 0) throw new BackupError(`${what} 失敗（結束碼 ${code}）`)
    try {
      const { paths } = JSON.parse(stdout)
      if (Array.isArray(paths)) return paths
    }
    catch { /* 下面一起處理 */ }
    throw new BackupError(`${what} 失敗：看不懂 supabase 的輸出`)
  }

  const summary = (dir) => {
    for (const { file } of DUMPS) {
      const at = path.join(dir, file)
      log(`  ${file.padEnd(12)}${fs.existsSync(at) ? formatSize(fs.statSync(at).size) : '沒有這個檔案'}`)
    }
    for (const bucket of BUCKETS) {
      if (!fs.existsSync(path.join(dir, bucket))) {
        log(`  ${bucket.padEnd(12)}沒有下載`)
        continue
      }
      const files = filesIn(path.join(dir, bucket))
      const thumbs = files.filter(name => name.endsWith('.thumb')).length
      log(`  ${bucket.padEnd(12)}照片 ${files.length - thumbs} 張${thumbs ? `，另有縮圖 ${thumbs} 張` : ''}`)
    }
  }

  try {
    const repo = gitRepoOf(root)
    if (repo) throw new BackupError(`${root} 在 git repo（${repo}）裡面，沒有執行。備份含電子郵件與加密過的密碼，不能放進版本庫`)

    if (run('docker', ['info'], { quiet: true }).code !== 0) {
      throw new BackupError('Docker 沒有在執行。請打開 OrbStack，等它啟動完成之後再執行一次')
    }

    const dir = targetDir(root, now)
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    fs.mkdirSync(dir + UNFINISHED, { mode: 0o700 })
    work = dir + UNFINISHED

    for (const { file, args, expect } of DUMPS) {
      log(`\n匯出 ${file}`)
      const at = path.join(work, file)
      const { code } = supabase(['db', 'dump', '--linked', ...args, '-f', at])
      if (code !== 0) throw new BackupError(`匯出 ${file} 失敗（結束碼 ${code}）`)
      const text = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : ''
      if (!text.trim()) throw new BackupError(`${file} 是空的`)
      if (expect && !expect.test(text)) throw new BackupError(`${file} 裡沒有任何${file === 'data.sql' ? '資料' : '資料表'}`)
    }

    // 不存在的 bucket 用 ls 列出來也是空的、結束碼 0，所以先確認兩個都在，才能把「空的」當成正常
    log('\n下載照片')
    const buckets = list([], '列出 bucket').map(name => name.replace(/\/$/, ''))
    for (const bucket of BUCKETS) {
      if (!buckets.includes(bucket)) throw new BackupError(`找不到 bucket：${bucket}`)
      const expected = list([`ss:///${bucket}/`, '-r'], `列出 ${bucket} 的檔案`).length
      const at = path.join(work, bucket)
      fs.mkdirSync(at, { mode: 0o700 })
      if (expected === 0) {
        log(`${bucket}：bucket 是空的，沒有東西要下載`)
        continue
      }
      // 目的地是已經存在的資料夾時，CLI 會在裡面建一個和 bucket 同名的資料夾，所以給上一層
      const { code } = storage(['cp', '-r', '-j', '4', `ss:///${bucket}`, work])
      if (code !== 0) throw new BackupError(`下載 ${bucket} 失敗（結束碼 ${code}）`)
      const got = filesIn(at).length
      if (got < expected) throw new BackupError(`${bucket} 應該有 ${expected} 個檔案，只下載了 ${got} 個`)
    }

    fs.renameSync(work, dir)
    log(`\n備份完成：${dir}`)
    summary(dir)
    const expired = expiredBackups(root, now)
    if (expired.length) {
      log(`\n以下 ${expired.length} 個備份超過 ${KEEP_DAYS} 天，請手動刪除（在 ${root}）：`)
      for (const { name, days } of expired) log(`  ${name}（${days} 天前）`)
    }
    return { ok: true, dir }
  }
  catch (error) {
    log(`\n✘ 備份失敗：${error instanceof BackupError ? error.message : error.stack}`)
    if (work) {
      log(`已經匯出的部分留在 ${work}，**不是完整的備份**：`)
      summary(work)
    }
    return { ok: false, dir: work }
  }
}
