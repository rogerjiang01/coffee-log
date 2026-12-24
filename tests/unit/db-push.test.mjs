// pnpm db:check 與 db:push 的流程（scripts/db/db.mjs），以及 .claude/settings.json 的權限規則。
// supabase、docker、open 全部是假的，不連資料庫；輸出照 2.116.0 實際的格式寫
// （2026-12-24 用本機拋棄式的 Postgres 執行過 migration list、db push、db query）。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReport } from '../helpers/report.mjs'
import { VALID_MS, check, push } from '../../scripts/db/db.mjs'

const OLD = '20260101000000_old.sql'
const NEW = '20260202000000_new.sql'
const SAFE = '-- 新的表（《01》§9）。\ncreate table public.b (id int);\n'
const ROW = { 對象: 'b', 角色: null, 問題: '在清單上，但資料庫裡沒有這張表' }

const root = new URL('../../', import.meta.url)
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'laeta-db-push-test-'))
let n = 0

/** 一個假的專案與假的正式庫。applied 是正式庫已經套用的版本，push 之後會變 */
function world({ files = { [OLD]: 'select 1;', [NEW]: SAFE }, applied = ['20260101000000'] } = {}) {
  const home = path.join(temp, `w${n++}`)
  const dir = path.join(home, 'repo/supabase/migrations')
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), sql)
  const w = {
    applied: [...applied], time: new Date(2026, 11, 24, 10, 0, 0).getTime(), platform: 'darwin',
    docker: true, opened: true, bootAfter: 3, dump: 0, list: null, before: [], after: [], audit: null, fail: null, pushed: false,
    write: (name, sql) => fs.writeFileSync(path.join(dir, name), sql),
    remove: name => fs.rmSync(path.join(dir, name)),
    stateFile: path.join(home, 'state/.db-check.json'),
    backups: path.join(home, 'backups'),
  }
  const local = () => fs.readdirSync(dir).sort().map(name => name.split('_')[0])
  const run = (command, args) => {
    w.calls.push([command, ...args].join(' '))
    if (command === 'docker') return { code: w.docker ? 0 : 1, stdout: '' }
    if (command === 'open') return { code: w.opened ? 0 : 1, stdout: '' }
    const rest = args.slice(2)
    const name = rest.slice(0, 2).join(' ')
    if (name === 'migration list') {
      if (w.list) return w.list
      const versions = [...new Set([...local(), ...w.applied])].sort()
      return { code: 0, stdout: JSON.stringify({ migrations: versions.map(v => ({ local: local().includes(v) ? v : '', remote: w.applied.includes(v) ? v : '', time: '' })), message: 'Migrations listed' }) }
    }
    if (name === 'db dump') {
      if (w.dump) return { code: w.dump, stdout: '' }
      fs.writeFileSync(rest[rest.indexOf('-f') + 1], 'CREATE TABLE a ();\nCOPY a FROM stdin;\n')
      return { code: 0, stdout: '' }
    }
    if (rest[0] === 'storage') return { code: 0, stdout: JSON.stringify({ paths: rest[2].startsWith('ss:') ? [] : ['bean-photos/', 'brew-photos/'] }) }
    if (name === 'db query') {
      if (w.audit) return w.audit
      return { code: 0, stdout: JSON.stringify(rest.some(arg => arg.includes('資料表')) ? (w.pushed ? w.after : w.before) : []) }
    }
    if (name === 'db push') {
      const todo = local().filter(v => !w.applied.includes(v))
      w.applied.push(...(w.fail === null ? todo : todo.slice(0, w.fail)))
      w.pushed = true
      return { code: w.fail === null ? 0 : 1, stdout: '' }
    }
    throw new Error(`沒有預期的指令：${args.join(' ')}`)
  }
  const go = (fn, extra) => {
    const lines = []
    w.calls = []
    const result = fn({
      repo: path.join(home, 'repo'), backupRoot: w.backups, stateFile: w.stateFile, platform: w.platform, run,
      now: () => new Date(w.time), log: line => lines.push(line),
      sleep: (ms) => { w.time += ms; if (--w.bootAfter <= 0) w.docker = true },
      ...extra,
    })
    const text = lines.join('\n')
    return { ...result, text, last: text.trimEnd().split('\n').at(-1), called: what => w.calls.some(call => call.includes(what)) }
  }
  w.check = () => go(check)
  w.push = (pr = '26') => go(push, { pr })
  return w
}

/** 照官方文件的規則比對：* 是任何文字；結尾是「空格 *」、而且只有這一個 * 時，也比對沒有參數的指令 */
function matches(rule, command) {
  const pattern = rule.match(/^Bash\((.*)\)$/)[1]
  if (pattern.endsWith(' *') && pattern.indexOf('*') === pattern.length - 1 && command === pattern.slice(0, -2)) return true
  return new RegExp(`^${pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(command)
}

export default function run() {
  const r = createReport('pnpm db:check 與 db:push')
  try {
    r.section('一切正常：檢查、套用、可以合併')
    {
      const w = world()
      w.before = [ROW]
      const c = w.check()
      r.check(c.ok && fs.existsSync(w.stateFile), '檢查通過，記下結果')
      const summary = c.text.slice(c.text.indexOf('✔ 檢查通過')).split('\n')
      r.check(summary.length <= 5, `摘要不超過五行（${summary.length} 行）`)
      r.check(summary.some(line => line.includes(`${NEW}（新的表）`)), '摘要寫要套用哪幾支、做什麼')
      r.check(summary.some(line => line === '不可逆的操作：沒有'), '摘要寫有沒有不可逆')
      r.check(summary.some(line => line.includes(path.join(w.backups, '2026-12-24'))) && fs.existsSync(path.join(w.backups, '2026-12-24/data.sql')), '摘要寫備份在哪裡，備份真的在')
      r.check(summary.some(line => /函式 0 列、資料表 1 列/.test(line)) && c.text.includes('b：在清單上，但資料庫裡沒有這張表'), '記下推之前的盤點')
      r.check(!c.called('db push'), '檢查時沒有套用任何東西')

      const p = w.push('26')
      r.check(p.ok && p.last === '可以合併 PR #26', '最後一行是「可以合併 PR #26」')
      r.check(w.calls.includes('pnpm exec supabase db push --linked --yes'), '套用的指令')
      r.check(w.calls.filter(call => call.includes('db query') && call.includes('--linked -f supabase/queries/')).length === 2, '套用後兩支盤點都跑了')
      const again = w.push('26')
      r.check(!again.ok && !again.called('db push'), '一次檢查只能推一次')
    }

    r.section('沒有要套用的')
    {
      const w = world({ applied: ['20260101000000', '20260202000000'] })
      const c = w.check()
      r.check(c.ok && /沒有要套用的/.test(c.text), '說明之後結束，不算失敗')
      r.check(!c.called('db dump') && !c.called('docker') && !fs.existsSync(w.backups), '沒有備份')
      const p = w.push()
      r.check(/^不要合併：/.test(p.last) && !p.called('db push'), '這時候不能 db:push')
    }

    r.section('有不可逆的操作')
    {
      const w = world({ files: { [OLD]: 'drop table z;', [NEW]: 'select 1;\nalter table a drop column b;\n' } })
      const c = w.check()
      r.check(!c.ok && c.text.includes(`${NEW} 第 2 行（drop）\`alter table a drop column b;\``), '列出檔名、行號與內容')
      r.check(!c.text.includes(OLD), '已經套用過的不列')
      r.check(!c.called('db dump') && !fs.existsSync(w.stateFile), '停下來，沒有備份、不能推')
      r.check(/^不要合併：還沒有通過 db:check/.test(w.push().last), 'db:push 拒絕')
    }

    r.section('備份失敗')
    {
      const w = world()
      w.dump = 1
      const c = w.check()
      r.check(!c.ok && /檢查沒有通過：備份失敗/.test(c.last) && !c.called('db query') && !fs.existsSync(w.stateFile), '停下來，後面不做')
      r.check(!w.push().called('db push'), '不能推')
    }

    r.section('盤點')
    {
      const w = world()
      w.check()
      w.after = [ROW]
      const p = w.push()
      r.check(!p.ok && /^不要合併：migration 已經套用，但推之後的盤點不是 0 列（函式 0 列、資料表 1 列/.test(p.last), '推之後有列：不要合併，寫清楚已經套用了')
      r.check(p.text.includes('b：在清單上'), '列出是哪些')
      r.check(w.calls.at(-1).includes('db query'), '沒有再做任何修正或回退')
      for (const [label, audit] of [['指令失敗', { code: 1, stdout: '' }], ['輸出不是陣列（不能當成 0 列）', { code: 0, stdout: '{"message":"error"}' }], ['沒有輸出', { code: 0, stdout: '' }]]) {
        const x = world()
        x.check()
        x.audit = audit
        r.check(/^不要合併：migration 已經套用，但.*盤點沒有跑成/.test(x.push().last), `推之後${label}：不要合併`)
        const y = world()
        y.audit = audit
        r.check(!y.check().ok && !fs.existsSync(y.stateFile), `推之前${label}：檢查不通過`)
      }
    }

    r.section('檢查之後檔案又改過')
    for (const [label, change, name] of [
      ['改內容', w => w.write(NEW, `${SAFE}drop table a;`), NEW],
      ['只改空白', w => w.write(NEW, `${SAFE} `), NEW],
      ['改已經套用過的', w => w.write(OLD, 'select 2;'), OLD],
      ['多一支', w => w.write('20260303000000_more.sql', 'drop table a;'), '20260303000000_more.sql'],
      ['少一支', w => w.remove(NEW), NEW],
    ]) {
      const w = world()
      w.check()
      change(w)
      const p = w.push()
      r.check(!p.ok && p.last.startsWith(`不要合併：檢查之後 migration 檔案有變動（${name}）`) && !p.called('supabase'), label)
    }

    r.section('超過 1 小時')
    for (const [label, wait, ok] of [['剛好 1 小時：可以', VALID_MS, true], ['1 小時又 1 毫秒：不行', VALID_MS + 1, false], ['時鐘往回調：不行', -1, false]]) {
      const w = world()
      w.check()
      w.time += wait
      const p = w.push()
      r.check(p.ok === ok && p.called('db push') === ok && (ok || /超過 1 小時/.test(p.last)), label)
    }

    r.section('套用')
    {
      const w = world({ files: { [OLD]: 'select 1;', [NEW]: SAFE, '20260303000000_c.sql': SAFE } })
      w.check()
      w.fail = 1
      const p = w.push()
      r.check(p.last === `不要合併：套用失敗。已經套用的：${NEW}；沒有套用的：20260303000000_c.sql`, '中途失敗：寫清楚哪些進去了、哪些沒有')
      r.check(w.push().last.startsWith('不要合併：還沒有通過 db:check'), '要再推就重新檢查')
      const other = world()
      other.check()
      other.applied.push('20260202000000')
      const q = other.push()
      r.check(!q.ok && !q.called('db push') && /紀錄變了/.test(q.last), '檢查之後別處先套用了：停下')
      for (const pr of [undefined, '', 'abc', '0', '#26']) {
        const x = world()
        x.check()
        const bad = x.push(pr === undefined ? null : pr)
        r.check(/^不要合併：沒有給 PR 號碼/.test(bad.last) && !bad.called('supabase'), `PR 號碼是 ${JSON.stringify(pr)}：不執行`)
      }
    }

    r.section('OrbStack')
    {
      const w = world()
      w.docker = false
      const c = w.check()
      r.check(c.ok && w.calls.filter(call => call === 'open -a OrbStack').length === 1, '沒開：打開，等它準備好再繼續')
      const never = world()
      Object.assign(never, { docker: false, bootAfter: Infinity })
      const start = never.time
      r.check(/還沒準備好/.test(never.check().last) && never.time - start === 120_000, '等 2 分鐘還沒好：停下')
      const missing = world()
      Object.assign(missing, { docker: false, opened: false })
      r.check(/打不開 OrbStack/.test(missing.check().last), '打不開：停下')
    }

    r.section('其他停下來的情況')
    {
      const behind = world({ applied: ['20260101000000', '20260115000000'] })
      r.check(/這個分支沒有的版本：20260115000000/.test(behind.check().last), '正式庫有、這個分支沒有的')
      const early = world({ files: { [OLD]: 'select 1;', [NEW]: SAFE }, applied: ['20260202000000'] })
      r.check(/時間早於正式庫最新的 20260202000000/.test(early.check().last), '檔名的時間比已經套用的早')
      const out = world()
      out.list = { code: 1, stdout: '{"_tag":"Error","error":{"code":"LegacyPlatformAuthRequiredError","message":"Access token not provided."}}' }
      r.check(/沒有登入 Supabase/.test(out.check().last), '沒有登入')
      const odd = world()
      odd.list = { code: 0, stdout: '{}' }
      r.check(!odd.check().ok, '看不懂 migration 的清單：不能當成沒有要套用的')
      const cloud = world()
      cloud.platform = 'linux'
      const c = cloud.check()
      r.check(!c.ok && cloud.calls.length === 0 && !cloud.push().called('supabase'), '不是 Mac（雲端）：什麼指令都不執行')
      const stale = world()
      stale.check()
      stale.dump = 1
      stale.time += 1000
      stale.check()
      r.check(!fs.existsSync(stale.stateFile), '後來的檢查沒過，前一次通過的結果就作廢')
    }

    r.section('權限規則（.claude/settings.json）')
    {
      const { allow, ask } = JSON.parse(fs.readFileSync(new URL('.claude/settings.json', root), 'utf8')).permissions
      const asks = command => ask.some(rule => matches(rule, command))
      const allows = command => !asks(command) && allow.some(rule => matches(rule, command))
      for (const command of ['pnpm db:push 26', 'pnpm db:push', 'pnpm run db:push 26', 'pnpm --dir . db:push 26', 'npm run db:push -- 26', 'node scripts/db/push.mjs 26', 'node ./scripts/db/push.mjs 26',
        'pnpm exec supabase db push', 'pnpm exec supabase db push --linked --yes', 'pnpm supabase db push', 'pnpm dlx supabase@latest db push', 'npx supabase db push', 'npx -y supabase db push', 'pnpx supabase db reset --linked',
        'supabase db push', 'node_modules/.bin/supabase db push', './node_modules/.bin/supabase migration repair', 'node node_modules/supabase/dist/supabase.js db push',
        'pnpm exec supabase db query --linked "select 1"', 'pnpm exec supabase storage rm ss:///bean-photos --linked --experimental']) r.check(asks(command), `要問：${command}`)
      for (const command of ['pnpm backup', 'pnpm backup --if-older 7', 'pnpm db:check']) r.check(allows(command), `不用問：${command}`)
      for (const command of ['pnpm test', 'pnpm typecheck', 'git grep -c "db:push" HEAD -- package.json', 'cat supabase/config.toml', 'git add supabase/migrations', 'node scripts/db/check.mjs']) r.check(!asks(command), `反例，不會多問：${command}`)
      r.check(['git push deploy main', 'git push origin HEAD:main', 'git push'].every(asks), 'push main 的規則還在')
    }

    r.section('接線')
    {
      const read = file => fs.readFileSync(new URL(file, root), 'utf8')
      const { scripts } = JSON.parse(read('package.json'))
      r.check(scripts['db:check'] === 'node scripts/db/check.mjs' && scripts['db:push'] === 'node scripts/db/push.mjs', 'pnpm db:check、pnpm db:push')
      const skill = read('.claude/skills/db-push/SKILL.md')
      r.check(/^disable-model-invocation: true$/m.test(skill), '/db-push 只能由使用者叫用')
      r.check(!/allowed-tools:.*(db:push|supabase)/.test(skill), '/db-push 沒有預先放行會改資料庫的指令')
      r.check(read('.claude/skills/launch/SKILL.md').includes('pnpm backup --if-older 7'), '/launch 開頭檢查備份')
      for (const file of ['supabase/queries/函式權限盤點.sql', 'supabase/queries/資料表權限盤點.sql']) r.check(fs.existsSync(new URL(file, root)) && read('scripts/db/db.mjs').includes(file), file)
    }
  }
  finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
  return r.finish()
}
