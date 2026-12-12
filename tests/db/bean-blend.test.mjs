// 配方豆（20261211100000_bean_blend.sql、《01》§3.4.1）。
//
// 既有的豆子是單品、配方沒有單品的四欄、組成至少要有產國或補充、
// 別人讀不到也掛不上、豆子刪掉組成跟著刪。

import { createDatabase } from '../helpers/pg.mjs'
import { createReport } from '../helpers/report.mjs'

export default async function run() {
  const r = createReport('配方豆（資料庫）')
  const pg = await createDatabase()

  async function attempt(sql) {
    try {
      await pg.exec(sql)
      return null
    }
    catch (error) {
      return error.message
    }
  }
  const denied = message => /permission denied|row-level security/i.test(message ?? '')

  await pg.asSuperuser()
  const A = await pg.createUser('blend-a@test')
  const B = await pg.createUser('blend-b@test')
  const [eth, bra] = (await pg.rows(`select id from countries where iso_code in ('ET','BR') order by iso_code desc`)).map(row => row.id)

  r.section('類型：預設是單品')
  await pg.as(A)
  const single = (await pg.rows(`insert into beans (user_id, name, country_id, region) values ('${A}', '單品', '${eth}', '耶加雪菲') returning id, bean_type`))[0]
  r.check(single.bean_type === 'single_origin', '沒給類型就是單品（既有的豆子由預設值補上，不搬資料）')
  r.check(/null/i.test(await attempt(`insert into beans (user_id, name, bean_type) values ('${A}', 'x', null)`) ?? ''),
    '類型不能是空值（只有兩種，沒有第三態）')

  r.section('配方沒有單品的四欄')
  r.check(/check/i.test(await attempt(`insert into beans (user_id, name, bean_type, country_id) values ('${A}', '配方', 'blend', '${eth}')`) ?? ''),
    '配方帶產國擋下')
  r.check(/check/i.test(await attempt(`insert into beans (user_id, name, bean_type, region) values ('${A}', '配方', 'blend', '西達摩')`) ?? ''),
    '配方帶產區擋下')
  r.check(/check/i.test(await attempt(`update beans set bean_type = 'blend' where id = '${single.id}'`) ?? ''),
    '單品改成配方時沒清掉四欄擋下')
  const blend = (await pg.rows(`insert into beans (user_id, name, bean_type) values ('${A}', 'SPECIAL BLEND', 'blend') returning id`))[0].id
  r.ok('配方只有豆名也能建立')

  r.section('組成：產國或補充至少一個')
  r.check(await attempt(`insert into bean_components (bean_id, user_id, component_index, country_id, note)
    values ('${blend}', '${A}', 1, '${eth}', '日曬'), ('${blend}', '${A}', 2, '${bra}', 'Fazenda Um Mundo Novo')`) === null,
  '兩組（產國＋補充）存得進去')
  r.check(await attempt(`insert into bean_components (bean_id, component_index, note) values ('${blend}', 3, '只有補充')`) === null,
    '只有補充可以（user_id 預設是自己）')
  r.check(await attempt(`insert into bean_components (bean_id, component_index, country_id) values ('${blend}', 4, '${eth}')`) === null,
    '只有產國可以')
  r.check(/check/i.test(await attempt(`insert into bean_components (bean_id, component_index, note) values ('${blend}', 5, '  ')`) ?? ''),
    '兩個都空（補充只有空白）擋下')
  r.check(/unique|duplicate/i.test(await attempt(`insert into bean_components (bean_id, component_index, note) values ('${blend}', 1, '重複')`) ?? ''),
    '同一支豆子的第幾組不能重複')
  r.check(/check/i.test(await attempt(`insert into bean_components (bean_id, component_index, note) values ('${blend}', 0, 'x')`) ?? ''),
    '第幾組從 1 開始')
  const rows = await pg.rows(`select component_index, note from bean_components where bean_id = '${blend}' order by component_index`)
  r.check(rows.map(row => row.component_index).join() === '1,2,3,4' && rows[1].note === 'Fazenda Um Mundo Novo', '讀回來順序與內容一致')

  r.section('別人的組成')
  await pg.as(B)
  r.check((await pg.rows(`select * from bean_components`)).length === 0, 'B 讀不到 A 的組成')
  r.check(denied(await attempt(`insert into bean_components (bean_id, user_id, component_index, note) values ('${blend}', '${A}', 9, '冒名')`)),
    'B 不能以 A 的身分新增')
  r.check(denied(await attempt(`insert into bean_components (bean_id, user_id, component_index, note) values ('${blend}', '${B}', 9, '掛上去')`)),
    'B 不能把自己的組成掛到 A 的豆子上')
  await pg.exec(`delete from bean_components where bean_id = '${blend}'`)
  await pg.asSuperuser()
  r.check((await pg.rows(`select * from bean_components where bean_id = '${blend}'`)).length === 4, 'B 刪不掉 A 的組成')

  r.section('自己的：刪除、不能修改')
  await pg.as(A)
  r.check(denied(await attempt(`update bean_components set note = '改' where bean_id = '${blend}'`)), '不能修改（編輯是整份刪掉再新增）')
  await pg.exec(`delete from bean_components where bean_id = '${blend}' and component_index = 4`)
  r.check((await pg.rows(`select * from bean_components where bean_id = '${blend}'`)).length === 3, '刪得掉自己的組成')

  r.section('匿名')
  await pg.asSuperuser()
  await pg.exec('set role anon')
  r.check(denied(await attempt(`select * from bean_components`)), 'anon 讀不到')

  r.section('豆子刪除時組成跟著刪')
  await pg.as(A)
  await pg.exec(`delete from beans where id = '${blend}'`)
  await pg.asSuperuser()
  r.check((await pg.rows(`select * from bean_components where bean_id = '${blend}'`)).length === 0, '組成一起刪掉')

  await pg.asSuperuser()
  return r.finish()
}
