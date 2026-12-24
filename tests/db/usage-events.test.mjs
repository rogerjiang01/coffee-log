// 新增紀錄的過程與使用者遇到的錯誤（20261224110000、《01》§9.3、§17）：只能新增自己的列，讀不到、改不了、刪不掉。

import { ERROR_LIMITS } from '../../utils/clientError.ts'
import { createDatabase } from '../helpers/pg.mjs'
import { createReport } from '../helpers/report.mjs'

const FORM = '11111111-2222-4333-8444-555555555555'

export default async function run() {
  const r = createReport('新增紀錄的過程與錯誤（資料庫）')
  const pg = await createDatabase()
  const attempt = async (sql) => {
    try { await pg.exec(sql); return null }
    catch (error) { return error.message }
  }
  const denied = message => /permission denied|row-level security/i.test(message ?? '')

  const A = await pg.createUser('usage-a@test')
  const B = await pg.createUser('usage-b@test')

  const insertInto = (table, defaults) => (user, over = {}) => {
    const row = { ...defaults, ...over }
    return `insert into ${table} (user_id, ${Object.keys(row).join(', ')}) values ('${user}', ${Object.values(row).join(', ')})`
  }
  const formEvent = insertInto('brew_form_events', { form_id: `'${FORM}'`, entry: `'blank'`, resumed: 'null', event: `'open'` })
  const clientError = insertInto('client_errors', { code: `'E0-ABC123'`, message: `'壞了'`, route: `'/brews/[id]'` })

  for (const [table, insert, other] of [['brew_form_events', formEvent, { event: `'save'` }], ['client_errors', clientError, {}]]) {
    r.section(table)
    await pg.as(A)
    r.check(await attempt(insert(A)) === null, '記得了自己的一筆')
    r.check(denied(await attempt(insert(B))), '不能寫別人的 user_id')
    r.check(denied(await attempt(insert(A, { ...other, occurred_at: `now() - interval '1 day'` }))), '不能自己指定時間')
    r.check(denied(await attempt(`select * from ${table}`)), '自己也讀不到')
    r.check(denied(await attempt(`update ${table} set user_id = '${A}'`)), '改不了')
    r.check(denied(await attempt(`delete from ${table}`)), '刪不掉')
    await pg.asSuperuser()
    await pg.exec(`select set_config('test.uid', '', false)`)
    await pg.exec('set role anon')
    r.check(denied(await attempt(insert(A))), 'anon 寫不進去')
    r.check(denied(await attempt(`select * from ${table}`)), 'anon 讀不到')
    await pg.asSuperuser()
    await pg.exec('set role service_role')
    r.check(denied(await attempt(`select * from ${table}`)), 'service_role 沒有權限')
    await pg.asSuperuser()
  }

  r.section('brew_form_events 的約束')
  await pg.as(A)
  r.check(await attempt(formEvent(A, { event: `'input'`, resumed: 'false' })) === null
    && await attempt(formEvent(A, { event: `'save'`, resumed: 'true' })) === null, '三種事件共用一個 form_id')
  r.check(/unique|duplicate/i.test(await attempt(formEvent(A)) ?? ''), '同一次的同一種事件只有一筆')
  r.check(/check/i.test(await attempt(formEvent(A, { entry: `'edit'` })) ?? ''), '入口沒有 edit')
  r.check(/check/i.test(await attempt(formEvent(A, { event: `'leave'` })) ?? ''), '事件只有三種')

  r.section('client_errors 的長度上限和 utils/clientError.ts 一致')
  for (const [column, max] of Object.entries(ERROR_LIMITS)) {
    r.check(await attempt(clientError(A, { [column]: `repeat('字', ${max})` })) === null, `${column}：${max} 字可以`)
    r.check(/check/i.test(await attempt(clientError(A, { [column]: `repeat('字', ${max + 1})` })) ?? ''), `${column}：${max + 1} 字擋下`)
  }

  r.section('帳號刪除時一併刪除')
  await pg.asSuperuser()
  const count = async () => (await pg.rows(`select (select count(*) from brew_form_events)::int as f, (select count(*) from client_errors)::int as e`))[0]
  const before = await count()
  await pg.exec(`delete from auth.users where id = '${A}'`)
  const after = await count()
  r.check(before.f === 3 && before.e > 0 && after.f === 0 && after.e === 0, `刪除前 ${before.f}、${before.e} 筆，刪除後都是 0`)

  await pg.close()
  return r.finish()
}
