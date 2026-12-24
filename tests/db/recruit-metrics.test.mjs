// supabase/queries/招募指標盤點.sql：用假資料跑，逐格比對。
//
// 今天固定在 2027-02-10（台灣），這一批是 2027-01-01 到 2027-02-05 註冊的。
// 「我的帳號」從查詢檔裡的 my_email 讀，這裡不另外寫一份。

import { readFileSync } from 'node:fs'
import { createDatabase } from '../helpers/pg.mjs'
import { createReport } from '../helpers/report.mjs'

const read = name => readFileSync(new URL(`../../supabase/queries/${name}`, import.meta.url), 'utf8')
const QUERY = read('招募指標盤點.sql')
const myEmailOf = sql => sql.match(/'([^']+)'\s+as my_email/)?.[1]
const ME = myEmailOf(QUERY)
const [LOCAL, DOMAIN] = ME.split('@')
const EMPTY_LIST = /unnest\(array\[\s*\]::text\[\]\)/

/** 換掉常數、今天與排除名單，和在 SQL Editor 裡改的是同樣的地方 */
function prepared({ from = '2027-01-01', to = '2027-02-05', now = '2027-02-10 12:00+08', excluded = [] } = {}) {
  return QUERY
    .replace(/date '[\d-]+'(\s+as reg_from)/, `date '${from}'$1`)
    .replace(/date '[\d-]+'(\s+as reg_to)/, `date '${to}'$1`)
    .replace('(now() at time zone', `(timestamptz '${now}' at time zone`)
    .replace(EMPTY_LIST, `unnest(array[${excluded.map(e => `'${e}'`).join(', ')}]::text[])`)
}

export default async function run() {
  const r = createReport('招募指標盤點')

  r.section('repo 裡的樣子')
  const code = QUERY.replace(/--.*$/gm, '')
  r.check(EMPTY_LIST.test(code), '排除名單是空的')
  r.check(ME === myEmailOf(read('記錄耗時盤點.sql')), '我的帳號和 記錄耗時盤點.sql 的 my_email 相同')
  const emails = new Set(QUERY.match(/[\w.+-]+@[\w-]+\.[\w.]+/g))
  r.check([...emails].every(e => e === ME || e.endsWith('@example.com')), '沒有其他人的電子郵件')
  r.check(!/\b(insert|update|delete|create|drop|alter|grant|truncate)\b/i.test(code) && code.split(';').filter(s => s.trim()).length === 1,
    '只讀，而且只有一句（SQL Editor 只顯示最後一句的結果）')

  const pg = await createDatabase()
  const userId = {}
  async function user(name, email, at) {
    const id = (await pg.rows(`insert into auth.users (email, created_at) values ('${email}', '${at}') returning id`))[0].id
    userId[name] = id
    // 註冊時建立的範例紀錄也放在註冊那一刻：確認它不算
    await pg.exec(`update brews set created_at = '${at}' where user_id = '${id}'`)
  }
  async function brew(name, ...times) {
    const bean = (await pg.rows(`select id from beans where user_id = '${userId[name]}' limit 1`))[0].id
    for (const at of times) await pg.exec(`insert into brews (user_id, bean_id, dose, created_at) values ('${userId[name]}', '${bean}', 15, '${at}')`)
  }
  let forms = 0
  /** events：[事件, resumed]，每個隔一分鐘 */
  async function form(name, at, events, entry = 'blank') {
    const id = `00000000-0000-4000-8000-${String(++forms).padStart(12, '0')}`
    for (const [i, [event, resumed]] of events.entries()) {
      await pg.exec(`insert into brew_form_events (user_id, form_id, entry, resumed, event, occurred_at)
        values ('${userId[name]}', '${id}', '${entry}', ${resumed}, '${event}', timestamptz '${at}' + interval '${i} minutes')`)
    }
  }

  // ── 這一批 ──
  // 滿 28 天、第四週有新增。註冊是台灣 1/1 00:30（UTC 還是前一天），第 28 天是 1/28
  await user('stay', 'stay@test', '2027-01-01 00:30+08')
  await brew('stay', '2027-01-01 09:00+08', '2027-01-07 23:59+08', '2027-01-08 00:00+08', '2027-01-21 12:00+08',
    '2027-01-22 00:00+08', '2027-01-28 23:59+08', '2027-01-29 00:00+08')
  // 滿 28 天、第一杯在第 8 天、第四週沒有
  await user('late', 'late@test', '2027-01-02 10:00+08')
  await brew('late', '2027-01-09 00:00+08')
  // 完全沒有存過
  await user('never', 'never@test', '2027-01-03 10:00+08')
  // 第 24 天，已經在第四週新增過
  await user('early', 'early@test', '2027-01-18 10:00+08')
  await brew('early', '2027-01-20 10:00+08', '2027-02-09 10:00+08')
  // 第 6 天，還沒有存
  await user('new', 'new@test', '2027-02-05 23:59+08')

  // ── 排除的 ──
  await user('me', ME.toUpperCase(), '2027-01-05 10:00+08')
  await user('alias', `${LOCAL}+Test@${DOMAIN}`, '2026-12-01 10:00+08')
  await user('listed', 'Friend@Example.com', '2027-01-05 10:00+08')
  await user('before', 'before@test', '2026-12-31 23:59+08')
  await user('after', 'after@test', '2027-02-06 00:00+08')
  // 像我但不是我：算在「註冊起始日之前」
  await user('similar', `${LOCAL}1@${DOMAIN}`, '2026-12-30 10:00+08')
  for (const name of ['me', 'alias', 'listed', 'before', 'after']) {
    await brew(name, '2027-02-08 10:00+08')
    await form(name, '2027-02-08 10:00+08', [['open', false], ['input', false]])
  }

  // ── 打開新增紀錄 ──
  // stay：直接存（1）；填一半離開 → 重新整理 → 接著存，整串一次（1）；只打開（1）
  await form('stay', '2027-01-01 08:50+08', [['open', false], ['input', false], ['save', false]])
  await form('stay', '2027-01-07 22:00+08', [['open', false], ['input', false]])
  await form('stay', '2027-01-07 22:10+08', [['open', true]])
  await form('stay', '2027-01-07 23:50+08', [['open', true], ['input', true], ['save', true]])
  await form('stay', '2027-01-10 10:00+08', [['open', false]])
  // late：填一半離開；隔天被問，沒回答就走；再隔天選「接著填」存了：一次，有存
  await form('late', '2027-01-07 10:00+08', [['open', false], ['input', false]])
  await form('late', '2027-01-08 10:00+08', [['open', null]])
  await form('late', '2027-01-08 23:50+08', [['open', null], ['save', true]])
  // never：填一半離開；隔天選「重新開始」又填了沒存：兩次，都沒存。另一種入口的不併
  await form('never', '2027-01-04 10:00+08', [['open', false], ['input', false]])
  await form('never', '2027-01-05 10:00+08', [['open', null], ['input', false]])
  await form('never', '2027-01-06 10:00+08', [['open', true]], 'copy')
  // early：複製之後什麼都沒改就存
  await form('early', '2027-01-20 09:59+08', [['open', false], ['save', false]], 'copy')

  // ── 錯誤 ──
  const error = (name, errorCode, message, route, version, at) => pg.exec(`insert into client_errors (user_id, code, message, route, app_version, occurred_at)
    values ('${userId[name]}', '${errorCode}', '${message}', '${route}', ${version ? `'${version}'` : 'null'}, '${at}')`)
  await error('stay', 'E0-AAA', '舊的訊息', '/brews', 'aaa1111', '2027-02-01 10:00+08')
  await error('stay', 'E0-AAA', '訊息', '/brews/new', 'bbb2222', '2027-02-03 00:30+08')
  await error('me', 'E0-AAA', '訊息', '/brews/new', 'bbb2222', '2027-02-02 10:00+08')
  await error('alias', 'E0-BBB', '只有我', '/', null, '2027-02-09 10:00+08')
  await error('before', 'E0-CCC', '這一批以外的人', '/beans/[id]', 'ccc3333', '2027-01-01 10:00+08')

  const rows = await pg.rows(prepared({ excluded: [' friend@example.com ', 'typo@example.com'] }))
  /** 某一段的內容：[[欄1, 欄2, …], …]，後面空的欄拿掉 */
  const segment = (data, seg) => data.filter(row => row['段'] === seg).map((row) => {
    const cells = Object.values(row).slice(1)
    while (cells.length && cells.at(-1) === null) cells.pop()
    return cells
  })
  const same = (label, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected)
    r.check(ok, `${label}${ok ? '' : `（實際 ${JSON.stringify(actual)}）`}`)
  }

  r.section('第一段：每人一列')
  const people = segment(rows, '1')
  const id8 = name => userId[name].slice(0, 8)
  same('欄位名稱', people[0], ['使用者', '註冊日期', '第一杯在第幾天', '紀錄總數', '第 1 週', '第 2 週', '第 3 週', '第 4 週', '打開次數', '有開始填的次數', '有存的次數'])
  same('每週的邊界在台灣的 0 點；範例紀錄不算；接續暫存的併成一次', people[1], [id8('stay'), '2027-01-01', '1', '7', '2', '1', '1', '2', '3', '2', '2'])
  same('隔天才接著填的也是一次，有存', people[2], [id8('late'), '2027-01-02', '8', '1', '0', '1', '0', '0', '1', '1', '1'])
  same('重新開始是新的一次；不同入口不併', people[3], [id8('never'), '2027-01-03', '還沒有', '0', '0', '0', '0', '0', '3', '2', '0'])
  same('沒改就存：有存、沒有開始填', people[4], [id8('early'), '2027-01-18', '3', '2', '1', '0', '0', '1', '1', '0', '1'])
  same('還沒走到的週是 —', people[5], [id8('new'), '2027-02-05', '還沒有', '0', '0', '—', '—', '—', '0', '0', '0'])
  r.check(people.length === 6, '只有這一批的五個人')
  r.check(!JSON.stringify(rows).includes('@'), '結果裡沒有電子郵件')

  r.section('被排除的帳號數與原因')
  same('大小寫、加號別名都對得到；各列加起來是全部', segment(rows, '1b').slice(1), [
    ['排除：我的帳號與別名', '2'], ['排除：在排除名單裡', '1'], ['排除：註冊起始日之前', '2'], ['排除：註冊結束日之後', '1'],
    ['這一批（沒有被排除）', '5'], ['全部帳號', '11'], ['排除名單裡找不到的電子郵件', '1', '不是 0 的話，檢查有沒有打錯字'],
  ])

  r.section('第二段：三個指標')
  same('數值', segment(rows, '2').slice(1).map(row => row[1]), ['5', '2', '2', '1', '2', '2', '2', '50.0%', '2'])
  const notes = segment(rows, '2').slice(1).map(row => row[2])
  r.check(notes[6].includes('其中 1 人已經有新增') && notes[7].startsWith('4 ÷ 8 次') && notes[8].startsWith('有開始填的共 5 次'), `說明裡的數字（${notes[6]}｜${notes[7]}｜${notes[8]}）`)

  r.section('第三段：錯誤，不排除任何人')
  same('依代碼分組，最近的在最上面', segment(rows, '3').slice(1), [
    ['E0-BBB', '1', '1', '是', '2027-02-09 10:00', '/', '不知道', '只有我'],
    ['E0-AAA', '3', '2', '1 次是', '2027-02-03 00:30', '/brews、/brews/new', 'aaa1111、bbb2222', '訊息'],
    ['E0-CCC', '1', '1', '不是', '2027-01-01 10:00', '/beans/[id]', 'ccc3333', '這一批以外的人'],
  ])

  r.section('原封不動也跑得起來')
  r.check((await pg.rows(QUERY)).length > 0, '排除名單是空的')
  const none = await pg.rows(prepared({ from: '2030-01-01', to: '2030-01-31' }))
  r.check(segment(none, '1').length === 1 && segment(none, '2')[8][1] === '—', '一個人都沒有時不會除以零')

  await pg.close()
  return r.finish()
}
