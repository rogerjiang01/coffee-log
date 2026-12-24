// pnpm db:check 與 pnpm db:push 的步驟（用法在 check.mjs、push.mjs，整個流程在 .claude/skills/db-push）。
//
// 執行指令、時間、等待都由呼叫端傳進來，測試用假的 supabase 與 docker 跑完整個流程（tests/unit/db-push.test.mjs），不連資料庫。

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { backup } from '../backup/backup.mjs'
import { findIrreversible } from './irreversible.mjs'

/** db:check 通過之後，多久之內可以 db:push */
export const VALID_MS = 60 * 60 * 1000
const ORBSTACK_WAIT_MS = 120_000
const MIGRATIONS = 'supabase/migrations'
const AUDITS = [['函式', 'supabase/queries/函式權限盤點.sql'], ['資料表', 'supabase/queries/資料表權限盤點.sql']]

class Stop extends Error {}

const supabase = (run, args, options) => run('pnpm', ['exec', 'supabase', ...args], options)

/** supabase 加上 --output-format json 時，錯誤也寫在 stdout */
function reason({ code, stdout }) {
  try {
    const { error } = JSON.parse(stdout)
    if (/AuthRequired/.test(error.code)) return '這台電腦沒有登入 Supabase（先執行 supabase login）'
    if (error.message) return error.message.split('\n')[0]
  }
  catch { /* 不是 JSON，錯誤已經印在上面 */ }
  return `結束碼 ${code}`
}

function readMigrations(repo) {
  const dir = path.join(repo, MIGRATIONS)
  return fs.readdirSync(dir).filter(name => name.endsWith('.sql')).sort()
    .map(name => ({ name, sql: fs.readFileSync(path.join(dir, name), 'utf8') }))
}

const fingerprint = files => Object.fromEntries(files.map(({ name, sql }) => [name, createHash('sha256').update(sql).digest('hex')]))

/** 還沒套用的檔案，以及正式庫有、這個分支沒有的版本 */
function listPending(run, files) {
  const result = supabase(run, ['migration', 'list', '--linked', '--output-format', 'json'], { capture: true })
  if (result.code !== 0) throw new Stop(`查不到哪些 migration 還沒套用：${reason(result)}`)
  let rows
  try { rows = JSON.parse(result.stdout).migrations }
  catch { /* 下面一起處理 */ }
  if (!Array.isArray(rows)) throw new Stop('查不到哪些 migration 還沒套用：看不懂 supabase 的輸出')
  const pending = rows.filter(row => row.local && !row.remote).map(({ local }) => {
    const file = files.find(({ name }) => name.startsWith(`${local}_`))
    if (!file) throw new Stop(`找不到版本 ${local} 的 migration 檔`)
    return file.name
  })
  return { pending, remote: rows.filter(row => row.remote).map(row => row.remote), missing: rows.filter(row => row.remote && !row.local).map(row => row.remote) }
}

const describe = row => `${[row.函式 ?? row.對象, row.角色].filter(Boolean).join(' ')}：${row.問題}`

/** 兩支權限盤點，每一列印出來。回傳 [{ label, rows }] */
function audit(run, log) {
  return AUDITS.map(([label, file]) => {
    // --agent no：不加的話，在 Claude 裡執行會多包一層提醒的文字
    const { code, stdout } = supabase(run, ['db', 'query', '--linked', '-f', file, '-o', 'json', '--agent', 'no'], { capture: true })
    let rows
    try { rows = JSON.parse(stdout) }
    catch { /* 下面一起處理 */ }
    if (code !== 0 || !Array.isArray(rows)) throw new Stop(`${label}權限盤點沒有跑成（${code === 0 ? '看不懂 supabase 的輸出' : `結束碼 ${code}`}）`)
    log(`${label}權限盤點：${rows.length} 列`)
    for (const row of rows) log(`  ${describe(row)}`)
    return { label, rows }
  })
}

const counts = audits => audits.map(({ label, rows }) => `${label} ${rows.length} 列`).join('、')

/** 檔案開頭第一行註解，拿掉章節編號 */
function purpose(sql) {
  const first = sql.match(/^\s*--\s*(.+)/)?.[1] ?? ''
  return first.replace(/（[^（）]*《[^（）]*）/g, '').replace(/[。：]\s*$/, '').trim() || '沒有說明'
}

function ensureDocker({ run, sleep, log }) {
  const ready = () => run('docker', ['info'], { quiet: true }).code === 0
  if (ready()) return
  log('OrbStack 沒有開，正在打開')
  if (run('open', ['-a', 'OrbStack']).code !== 0) throw new Stop('打不開 OrbStack')
  for (let waited = 0; waited < ORBSTACK_WAIT_MS; waited += 2000) {
    sleep(2000)
    if (ready()) return
  }
  throw new Stop(`OrbStack 打開了，但等了 ${ORBSTACK_WAIT_MS / 1000} 秒還沒準備好`)
}

const onlyMac = (platform) => {
  if (platform !== 'darwin') throw new Stop('只能在 Roger 的 Mac 執行，雲端不碰資料庫')
}

/**
 * 只讀。通過時把這次檢查的結果寫進 stateFile，db:push 要靠它才能執行。
 * @returns {{ ok: boolean, pending: string[] }}
 */
export function check({ repo, backupRoot, stateFile, now, run, sleep, log, platform }) {
  let pending = []
  // 先清掉上一次的：這次沒過，就不能拿上一次的結果去推
  fs.rmSync(stateFile, { force: true })
  try {
    onlyMac(platform)
    const files = readMigrations(repo)
    const listed = listPending(run, files)
    pending = listed.pending
    if (!pending.length) {
      log('沒有要套用的 migration。沒有備份，也不用執行 db:push')
      return { ok: true, pending }
    }
    log(`還沒套用的 migration：\n${pending.map(name => `  ${name}`).join('\n')}`)

    if (listed.missing.length) {
      throw new Stop(`正式庫已經套用、但這個分支沒有的版本：${listed.missing.join('、')}。先把 redesign 合進這個 PR`)
    }
    const latest = listed.remote.toSorted().at(-1) ?? ''
    const early = pending.filter(name => name.split('_')[0] < latest)
    if (early.length) throw new Stop(`${early.join('、')} 的時間早於正式庫最新的 ${latest}，supabase 會拒絕。先改檔名的時間`)

    const { hits, notes } = findIrreversible(files, pending)
    if (hits.length) {
      log(`\n不可逆的操作：\n${hits.map(hit => `  ${hit.file} 第 ${hit.line} 行（${hit.kind}）\`${hit.text}\``).join('\n')}`)
      throw new Stop(`有 ${hits.length} 處不可逆的操作，沒有備份、也不能用 db:push。照 CLAUDE.md「含不可逆操作的 migration」先報告`)
    }

    ensureDocker({ run, sleep, log })
    const saved = backup({ root: backupRoot, now: now(), run, log })
    if (!saved.ok) throw new Stop('備份失敗')

    log('\n推之前的權限盤點')
    const before = audit(run, log)

    const at = now()
    fs.mkdirSync(path.dirname(stateFile), { recursive: true })
    fs.writeFileSync(stateFile, JSON.stringify({ at: at.toISOString(), pending, files: fingerprint(files), backup: saved.dir }, null, 2))

    const until = new Date(at.getTime() + VALID_MS)
    const sqlOf = name => files.find(file => file.name === name).sql
    log(`\n✔ 檢查通過，${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')} 之前可以執行 db:push`)
    log(`要套用 ${pending.length} 支：${pending.map(name => `${name}（${purpose(sqlOf(name))}）`).join('；')}`)
    log(`不可逆的操作：沒有${notes.length ? `。函式的內容裡有會改資料的（${notes.map(note => `${note.file} 第 ${note.line} 行`).join('、')}），套用時不會執行` : ''}`)
    log(`備份：${saved.dir}`)
    log(`推之前的盤點：${counts(before)}${before.some(({ rows }) => rows.length) ? '（內容在上面，應該都是這次要補上的）' : ''}`)
    return { ok: true, pending }
  }
  catch (error) {
    log(`\n✘ 檢查沒有通過：${error instanceof Stop ? error.message : error.stack}`)
    return { ok: false, pending }
  }
}

function readState(stateFile, files, now) {
  if (!fs.existsSync(stateFile)) throw new Stop('還沒有通過 db:check，或上次的結果已經用過')
  let state
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) }
  catch { throw new Stop('讀不懂 db:check 的結果，請重新執行 db:check') }
  const age = now.getTime() - Date.parse(state.at)
  if (!(age >= 0 && age <= VALID_MS)) throw new Stop('db:check 通過之後超過 1 小時了，請重新執行 db:check')
  const current = fingerprint(files)
  const changed = [...new Set([...Object.keys(current), ...Object.keys(state.files)])].filter(name => current[name] !== state.files[name]).sort()
  if (changed.length) throw new Stop(`檢查之後 migration 檔案有變動（${changed.join('、')}），請重新執行 db:check`)
  return state
}

/**
 * 改正式庫。最後一行只有兩種：「可以合併 PR #N」，或「不要合併：<原因>」。
 * @returns {{ ok: boolean }}
 */
export function push({ pr, repo, stateFile, now, run, log, platform }) {
  try {
    onlyMac(platform)
    if (!/^[1-9]\d*$/.test(pr ?? '')) throw new Stop('沒有給 PR 號碼（pnpm db:push <PR 號碼>），沒有套用')
    const files = readMigrations(repo)
    const state = readState(stateFile, files, now())
    const { pending } = listPending(run, files)
    if (pending.join() !== state.pending.join()) throw new Stop('檢查之後正式庫的 migration 紀錄變了，請重新執行 db:check')

    // 一次檢查只能推一次：不論成功或失敗，要再推都要重新檢查
    fs.rmSync(stateFile, { force: true })
    log(`套用 ${pending.length} 支 migration`)
    const { code } = supabase(run, ['db', 'push', '--linked', '--yes'])

    // 每一支各自套用，中途失敗時前面的已經進去了，所以成功或失敗都再查一次
    let left
    try { left = listPending(run, files).pending }
    catch { throw new Stop(`${code === 0 ? '套用的指令成功了' : '套用失敗'}，但查不到哪些已經套用。先查清楚正式庫的狀態`) }
    if (code !== 0 || left.length) {
      const done = pending.filter(name => !left.includes(name))
      throw new Stop(`套用失敗。已經套用的：${done.join('、') || '沒有'}；沒有套用的：${left.join('、') || '沒有'}`)
    }

    log('\n推之後的權限盤點')
    let after
    try { after = audit(run, log) }
    catch (error) { throw new Stop(`migration 已經套用，但${error.message}。在 SQL Editor 跑兩支盤點，都是 0 列才合併`) }
    if (after.some(({ rows }) => rows.length)) throw new Stop(`migration 已經套用，但推之後的盤點不是 0 列（${counts(after)}，內容在上面）`)

    log(`\n可以合併 PR #${pr}`)
    return { ok: true }
  }
  catch (error) {
    if (!(error instanceof Stop)) log(error.stack)
    log(`\n不要合併：${error instanceof Stop ? error.message : `程式出錯（${error.message.split('\n')[0]}）`}`)
    return { ok: false }
  }
}
