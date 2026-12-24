// pnpm backup 的流程（scripts/backup/backup.mjs）。指令全部是假的，不連資料庫、不需要 Docker；
// 檔案寫在系統的暫存資料夾，測完刪掉。假的 supabase storage 照 2.116.0 實際的行為寫（2026-12-24 用本機的假 Storage 對過）。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReport } from '../helpers/report.mjs'
import { BUCKETS, KEEP_DAYS, UNFINISHED, backup, backupIfOlder, gitRepoOf } from '../../scripts/backup/backup.mjs'

const SQL = { 'roles.sql': 'CREATE ROLE "x";\n', 'schema.sql': 'SET a = 1;\nCREATE TABLE IF NOT EXISTS "public"."beans" ();\n', 'data.sql': 'SET a = 1;\nCOPY "public"."beans" ("id") FROM stdin;\n1\n\\.\n' }
const PHOTOS = { 'bean-photos': ['u1/a.webp', 'u1/a.thumb', 'u2/b.jpg'], 'brew-photos': [] }

/** 假的指令。change 改掉其中一部分，用來做每一種失敗 */
function fakeRun({ docker = 0, sql = {}, codes = {}, photos = PHOTOS, buckets = Object.keys(photos), skip = [], lsText, projects = { code: 0, stdout: '{}' } } = {}) {
  const calls = []
  const files = { ...SQL, ...sql }
  const run = (command, args) => {
    calls.push([command, ...args].join(' '))
    if (command === 'docker') return { code: docker, stdout: '' }
    const rest = args.slice(2)
    if (rest[0] === 'projects') return projects
    if (rest[0] === 'db') {
      const at = rest[rest.indexOf('-f') + 1]
      const name = path.basename(at)
      if (codes[name]) return { code: codes[name], stdout: '' }
      if (files[name] !== null) fs.writeFileSync(at, files[name])
      return { code: 0, stdout: '' }
    }
    if (rest[1] === 'ls') {
      if (codes.ls) return { code: codes.ls, stdout: '' }
      if (lsText !== undefined) return { code: 0, stdout: lsText }
      const bucket = rest[2].match(/^ss:\/\/\/(.+)\/$/)?.[1]
      const paths = bucket ? (photos[bucket] ?? []).map(file => `/${bucket}/${file}`) : buckets.map(name => `${name}/`)
      return { code: 0, stdout: JSON.stringify({ paths, message: '' }) }
    }
    // cp -r -j 4 ss:///<bucket> <目的地>
    const bucket = rest[5].replace('ss:///', '')
    for (const file of photos[bucket].filter(name => !skip.includes(name))) {
      const at = path.join(rest[6], bucket, file)
      fs.mkdirSync(path.dirname(at), { recursive: true })
      fs.writeFileSync(at, 'abc')
    }
    return { code: 'cp' in codes ? codes.cp : 0, stdout: '' }
  }
  return { run, calls }
}

export default function run() {
  const r = createReport('pnpm backup')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'laeta-backup-test-'))
  const NOW = new Date(2026, 11, 24, 9, 5, 7)
  let n = 0
  const go = (options = {}, { root = path.join(temp, `r${n++}`), now = NOW } = {}) => {
    const lines = []
    const { run, calls } = fakeRun(options)
    const result = backup({ root, now, run, log: line => lines.push(line) })
    return { ...result, root, calls, text: lines.join('\n') }
  }

  try {
    r.section('一切正常')
    const ok = go()
    r.check(ok.ok && ok.dir === path.join(ok.root, '2026-12-24'), '存到 <日期>')
    r.check(fs.readdirSync(ok.root).join() === '2026-12-24', '沒有留下「未完成」的資料夾')
    r.check(['roles.sql', 'schema.sql', 'data.sql'].every(file => fs.readFileSync(path.join(ok.dir, file), 'utf8') === SQL[file]), '三個 .sql 都在')
    r.check(/roles\.sql\s+17 B/.test(ok.text) && /data\.sql\s+\d+ B/.test(ok.text), '列出每個檔案的大小')
    r.check(/bean-photos\s*照片 2 張，另有縮圖 1 張/.test(ok.text) && /brew-photos\s*照片 0 張/.test(ok.text), '列出照片張數')
    r.check(fs.existsSync(path.join(ok.dir, 'bean-photos/u1/a.webp')) && !fs.existsSync(path.join(ok.dir, 'bean-photos/bean-photos')), '照片放在 <bucket>/ 底下，沒有多一層')
    r.check(!ok.text.includes('失敗'), '空的 brew-photos 不算失敗')
    r.check((fs.statSync(ok.dir).mode & 0o077) === 0, '資料夾只有自己讀得到')
    r.check(ok.calls[0] === 'docker info', '最先檢查 Docker')
    r.check(ok.calls.filter(call => call.includes('supabase')).every(call => call.startsWith('pnpm exec supabase ') && call.includes('--linked')),
      '用 repo 裡的 CLI，都指定 --linked')
    r.check(ok.calls.filter(call => call.includes(' storage ')).every(call => call.includes('--experimental')), 'storage 的指令都有 --experimental')
    r.check(!ok.calls.some(call => / (rm|mv|push|reset|repair) /.test(call)), '沒有會改動正式庫的指令')

    r.section('同一天第二次：加上時間，不覆蓋')
    fs.writeFileSync(path.join(ok.dir, 'roles.sql'), '第一次的')
    const second = go({}, { root: ok.root })
    r.check(second.ok && second.dir === path.join(ok.root, '2026-12-24-090507'), '存到 <日期>-<時分秒>')
    r.check(fs.readFileSync(path.join(ok.dir, 'roles.sql'), 'utf8') === '第一次的', '第一次的沒有動')
    const third = go({}, { root: ok.root })
    r.check(!third.ok && /已經存在，沒有覆蓋/.test(third.text), '同一秒再一次：失敗，不覆蓋')

    r.section('目標在 git repo 裡面：拒絕，什麼都不執行')
    const repo = path.join(temp, 'repo')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    fs.symlinkSync(repo, path.join(temp, 'link'))
    const worktree = path.join(temp, 'worktree')
    fs.mkdirSync(worktree)
    fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: /somewhere')
    const bare = path.join(temp, 'bare.git')
    for (const name of ['objects', 'refs']) fs.mkdirSync(path.join(bare, name), { recursive: true })
    fs.writeFileSync(path.join(bare, 'HEAD'), 'ref: refs/heads/main')
    for (const [label, root] of [['repo 底下還不存在的資料夾', path.join(repo, 'a/b')], ['經過符號連結', path.join(temp, 'link/backups')],
      ['worktree（.git 是檔案）', path.join(worktree, 'backups')], ['bare repo', path.join(bare, 'backups')]]) {
      const refused = go({}, { root })
      r.check(!refused.ok && /git repo/.test(refused.text) && refused.calls.length === 0 && !fs.existsSync(root), label)
    }
    r.check(gitRepoOf(new URL('.', import.meta.url).pathname) !== null, '這個專案本身認得出來')
    r.check(gitRepoOf(path.join(temp, 'plain')) === null, '反例：一般的資料夾不會被擋')

    r.section('Docker 沒有在執行')
    for (const [label, docker] of [['docker info 失敗', 1], ['沒有 docker 指令', null]]) {
      const stopped = go({ docker })
      r.check(!stopped.ok && /打開 OrbStack/.test(stopped.text) && stopped.calls.length === 1 && !fs.existsSync(stopped.root), `${label}：提示打開 OrbStack，沒有建立資料夾`)
    }

    r.section('任何一步失敗都明確顯示失敗，資料夾標成未完成')
    const failures = [
      ...['roles.sql', 'schema.sql', 'data.sql'].flatMap(file => [
        [`${file} 匯出失敗`, { codes: { [file]: 1 } }, new RegExp(`匯出 ${file} 失敗`)],
        [`${file} 是 0 位元組`, { sql: { [file]: '' } }, new RegExp(`${file} 是空的`)],
        [`${file} 只有空白`, { sql: { [file]: '\n \n' } }, new RegExp(`${file} 是空的`)],
        [`${file} 沒有產生`, { sql: { [file]: null } }, new RegExp(`${file} 是空的`)],
      ]),
      ['data.sql 只有開頭與結尾、沒有資料', { sql: { 'data.sql': 'SET session_replication_role = replica;\nRESET ALL;\n' } }, /data\.sql 裡沒有任何資料/],
      ['schema.sql 沒有資料表', { sql: { 'schema.sql': 'SET a = 1;\n' } }, /schema\.sql 裡沒有任何資料表/],
      ['被中斷（結束碼 null）', { codes: { cp: null } }, /下載 bean-photos 失敗/],
      ['列出 bucket 失敗', { codes: { ls: 1 } }, /列出 bucket 失敗/],
      ['看不懂列出來的東西', { lsText: 'bean-photos/' }, /看不懂/],
      ['bucket 不存在（不能當成空的）', { buckets: ['bean-photos'] }, /找不到 bucket：brew-photos/],
      ['下載失敗', { codes: { cp: 1 } }, /下載 bean-photos 失敗/],
      ['少下載了一張', { skip: ['u2/b.jpg'] }, /應該有 3 個檔案，只下載了 2 個/],
    ]
    for (const [label, options, pattern] of failures) {
      const failed = go(options)
      const left = fs.readdirSync(failed.root)
      r.check(!failed.ok && /✘ 備份失敗/.test(failed.text) && pattern.test(failed.text) && !failed.text.includes('備份完成')
        && left.length === 1 && left[0] === `2026-12-24${UNFINISHED}`, label)
    }
    const partial = go({ codes: { 'data.sql': 1 } })
    r.check(/不是完整的備份/.test(partial.text) && /data\.sql\s+沒有這個檔案/.test(partial.text) && /bean-photos\s*沒有下載/.test(partial.text), '列出留下了什麼、少了什麼')
    const retry = go({}, { root: partial.root })
    r.check(retry.ok && retry.dir.endsWith('2026-12-24-090507') && fs.existsSync(partial.dir), '失敗之後再跑一次：另外存，未完成的留著')

    r.section('超過 90 天的備份：只列出，不刪')
    {
      const root = path.join(temp, 'old')
      // 2026-12-24 往回：9/25 是 90 天前（還在期限內）、9/24 是 91 天前
      const names = ['2026-09-25', '2026-09-24', '2026-09-24-101500', '2026-06-01-未完成', '照片', '2026-01-01 複本']
      for (const name of names) fs.mkdirSync(path.join(root, name), { recursive: true })
      fs.writeFileSync(path.join(root, '2026-01-02'), '檔案，不是資料夾')
      const listed = text => text.split('\n').flatMap(line => line.match(/^  (\S+)（(\d+) 天前）$/)?.slice(1, 3).join(':') ?? [])
      const run = go({}, { root })
      r.check(listed(run.text).join() === '2026-06-01-未完成:206,2026-09-24:91,2026-09-24-101500:91', '列出超過 90 天的，由舊到新；未完成的也算')
      r.check(/請手動刪除/.test(run.text) && !/2026-09-25（/.test(run.text), '剛好 90 天的不列；名稱不是日期的、不是資料夾的也不列')
      r.check(names.every(name => fs.existsSync(path.join(root, name))), '一個都沒有刪')
      r.check(!/請手動刪除/.test(go({ codes: { cp: 1 } }, { root }).text), '備份失敗時不提醒（舊的可能是唯一完整的一份）')
      r.check(!/請手動刪除/.test(ok.text), '沒有過期的就不寫')
      r.check(KEEP_DAYS === 90 && fs.readFileSync(new URL('../../pages/privacy.vue', import.meta.url), 'utf8').includes(`備份中的資料最多保留 ${KEEP_DAYS} 天`), '天數和隱私說明一致')
    }

    r.section('--if-older 7：上次完成的備份超過 7 天才備份')
    {
      // 沒有登入時 supabase 2.116.0 實際的輸出（2026-12-24 用空的 HOME 執行過）
      const LOGGED_OUT = { code: 1, stdout: '{"_tag":"Error","error":{"code":"LegacyPlatformAuthRequiredError","message":"Access token not provided. Supply an access token by running `supabase login` or setting the SUPABASE_ACCESS_TOKEN environment variable."}}' }
      const older = (names, options = {}) => {
        const root = path.join(temp, `older${n++}`)
        for (const name of names) fs.mkdirSync(path.join(root, name), { recursive: true })
        const lines = []
        const { run, calls } = fakeRun(options)
        const result = backupIfOlder({ days: 7, root, now: NOW, run, log: line => lines.push(line) })
        return { ...result, calls, text: lines.join('\n') }
      }
      const recent = older(['2026-12-17', '2026-10-01'])
      r.check(recent.ok && recent.calls.length === 0 && /2026-12-17（7 天前），沒有超過 7 天/.test(recent.text), '剛好 7 天：不備份，什麼指令都不執行')
      r.check(/備份完成/.test(older(['2026-12-16']).text), '8 天：備份')
      r.check(/沒有備份過，開始備份[^]*備份完成/.test(older([]).text), '從來沒有備份過：備份')
      r.check(/備份完成/.test(older(['2026-12-16', '2026-12-23-未完成']).text), '沒有完成的不算上次的備份')
      const out = older(['2026-12-01'], { projects: LOGGED_OUT })
      r.check(out.ok && out.calls.length === 1 && /跳過備份：這台電腦沒有登入 Supabase/.test(out.text), '沒有登入 Supabase：跳過，不算失敗')
      const offline = older(['2026-12-01'], { projects: { code: 1, stdout: '{"_tag":"Error","error":{"message":"network"}}' }, codes: { 'roles.sql': 1 } })
      r.check(!offline.ok && /備份失敗/.test(offline.text), '其他原因查不到登入狀態：不跳過，照樣備份，失敗就算失敗')
    }

    r.section('接線')
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    r.check(pkg.scripts.backup === 'node scripts/backup/run.mjs', 'pnpm backup')
    r.check(BUCKETS.join() === 'bean-photos,brew-photos', '兩個 bucket')
  }
  finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
  return r.finish()
}
