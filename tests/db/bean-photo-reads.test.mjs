// 拍豆袋辨識的每日上限（20261224100000_bean_photo_reads.sql、《01》§16）。
//
// 第 15 次可以、第 16 次擋下、台灣時間 0 點換日、兩個帳號分開計、使用者改不了紀錄、上限和訊息裡的數字一致。
//
// **同時送出**：PGlite 只有一條連線，做不出真的兩個交易同時跑。這裡驗的是讓它成立的三件事——
// 呼叫之後這個使用者的鎖一直握到交易結束、鎖在數次數之前拿、函式是 volatile（拿到鎖之後看得到別人剛寫的列）。

import { readFileSync } from 'node:fs'
import { createDatabase } from '../helpers/pg.mjs'
import { createReport } from '../helpers/report.mjs'
import { BEAN_PHOTO_DAILY_LIMIT, BEAN_PHOTO_ERRORS } from '../../utils/beanPhotoMessages.ts'
import { MAX_PHOTOS } from '../../server/utils/beanPhotoRead.ts'

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261224100000_bean_photo_reads.sql', import.meta.url), 'utf8')
/** 台灣時間今天的 0 點 */
const DAY_START = `(date_trunc('day', clock_timestamp() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei')`

export default async function run() {
  const r = createReport('拍豆袋辨識的每日上限（資料庫）')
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
  const read = async (photos = 1) => (await pg.rows(`select public.record_bean_photo_read(${photos}) as ok`))[0].ok
  const countOf = async (userId) => {
    await pg.asSuperuser()
    return (await pg.rows(`select count(*)::int as n from bean_photo_reads where user_id = '${userId}'`))[0].n
  }
  /** 以超級使用者準備 n 筆紀錄，時間是 SQL 運算式 */
  const seed = async (userId, n, at) => {
    await pg.asSuperuser()
    await pg.exec(`delete from bean_photo_reads where user_id = '${userId}'`)
    await pg.exec(`insert into bean_photo_reads (user_id, photo_count, created_at) select '${userId}', 1, ${at} from generate_series(1, ${n})`)
  }

  await pg.asSuperuser()
  const A = await pg.createUser('read-a@test')
  const B = await pg.createUser('read-b@test')

  r.section('第 15 次可以，第 16 次擋下')
  await pg.as(A)
  const results = []
  for (let i = 0; i < 16; i++) results.push(await read(i % 4 + 1))
  r.check(results.slice(0, 15).every(ok => ok === true), '前 15 次都可以')
  r.check(results[15] === false, '第 16 次擋下')
  r.check(await read() === false, '再試一次還是擋下')
  r.check(await countOf(A) === 15, '擋下的那幾次沒有留下紀錄')
  const rows = await pg.rows(`select photo_count, count(*)::int as n, bool_and(clock_timestamp() - created_at between interval '0' and interval '1 minute') as recent
    from bean_photo_reads where user_id = '${A}' group by photo_count order by photo_count`)
  r.check(rows.map(row => `${row.photo_count}:${row.n}`).join() === '1:4,2:4,3:4,4:3' && rows.every(row => row.recent), '記下照片張數與當下的時間')

  r.section('兩個帳號分開計')
  await pg.as(B)
  r.check(await read() === true, 'A 到上限時，B 照常可以')
  r.check(await countOf(B) === 1 && await countOf(A) === 15, 'B 的那一次記在 B 身上')

  r.section('台灣時間 0 點換日')
  await seed(A, 15, `${DAY_START} - interval '1 microsecond'`)
  await pg.as(A)
  r.check(await read() === true, '15 次都在昨天（0 點之前一瞬間）：今天從 0 開始')
  await seed(A, 15, DAY_START)
  await pg.as(A)
  r.check(await read() === false, '15 次都在今天 0 點整：算今天，擋下')
  await seed(A, 14, DAY_START)
  await pg.asSuperuser()
  await pg.exec(`insert into bean_photo_reads (user_id, photo_count, created_at) values ('${A}', 1, ${DAY_START} - interval '1 second')`)
  await pg.as(A)
  r.check(await read() === true && await read() === false, '今天 14 次、昨天 1 次：還能再一次，之後擋下')
  await pg.exec(`set timezone to 'America/New_York'`)
  await seed(A, 15, DAY_START)
  await pg.as(A)
  r.check(await read() === false, '連線的時區不影響換日')
  await pg.exec(`set timezone to 'UTC'`)

  r.section('同時送出')
  await seed(A, 0, 'now()')
  await pg.as(A)
  const burst = await Promise.all(Array.from({ length: 20 }, () => read()))
  r.check(burst.filter(Boolean).length === 15 && await countOf(A) === 15, '一次送出 20 個：剛好 15 個可以（這裡的連線會排隊執行）')

  const locks = async () => (await pg.rows(`select classid::text || ':' || objid::text as key from pg_locks
    where locktype = 'advisory' and granted and mode = 'ExclusiveLock'`)).map(row => row.key)
  /** 在交易裡呼叫一次，回傳呼叫之後（交易還沒結束）握著的鎖 */
  const heldAfterCall = async (userId) => {
    await pg.as(userId)
    await pg.exec('begin')
    await read()
    const held = await locks()
    await pg.exec('commit')
    return held
  }
  const heldA = await heldAfterCall(A)
  const heldB = await heldAfterCall(B)
  r.check(heldA.length === 1, '呼叫之後握著一把鎖，直到交易結束')
  r.check((await locks()).length === 0, '交易結束就放開')
  r.check(heldB.length === 1 && heldB[0] !== heldA[0], '不同的人是不同的鎖，不會互相等')
  const body = MIGRATION.replace(/--.*$/gm, '')
  const order = ['pg_advisory_xact_lock', 'clock_timestamp()', 'select count(*)', 'insert into'].map(text => body.indexOf(text))
  r.check(order.every((at, i) => at > (order[i - 1] ?? 0)), '順序：先拿鎖，再取時間、數次數、記一筆')
  await pg.asSuperuser()
  r.check((await pg.rows(`select provolatile from pg_proc where proname = 'record_bean_photo_read'`))[0].provolatile === 'v',
    '函式是 volatile：拿到鎖之後數得到別的請求剛記的列')

  r.section('使用者改不了紀錄，只能讀自己的')
  await seed(A, 15, 'clock_timestamp()')
  await pg.as(A)
  r.check((await pg.rows(`select user_id from bean_photo_reads`)).length === 15, 'A 讀得到自己的 15 筆')
  r.check(denied(await attempt(`insert into bean_photo_reads (user_id, photo_count) values ('${A}', 1)`)), '不能自己新增')
  r.check(denied(await attempt(`update bean_photo_reads set created_at = now() - interval '2 days'`)), '不能修改（例如改成前天）')
  r.check(denied(await attempt(`delete from bean_photo_reads`)), '不能刪除')
  r.check(denied(await attempt(`truncate bean_photo_reads`)), '不能清空')
  r.check(await read() === false && await countOf(A) === 15, '試過之後還是 15 筆，照樣擋下')
  await pg.as(B)
  r.check((await pg.rows(`select user_id from bean_photo_reads`)).every(row => row.user_id === B), 'B 讀不到 A 的')

  r.section('沒有登入')
  await pg.exec('reset role')
  await pg.exec(`select set_config('test.uid', '', false)`)
  await pg.exec('set role anon')
  r.check(denied(await attempt(`select public.record_bean_photo_read(1)`)), 'anon 不能呼叫函式')
  r.check(denied(await attempt(`select * from bean_photo_reads`)), 'anon 不能讀表')
  await pg.exec('reset role')
  await pg.exec('set role authenticated')
  r.check(/沒有登入/.test(await attempt(`select public.record_bean_photo_read(1)`) ?? ''), '認不出是誰：丟錯，不放行')

  r.section('兩邊的數字一致')
  await seed(A, 0, 'now()')
  await pg.as(A)
  let allowed = 0
  while (allowed < 100 && await read()) allowed++
  r.check(allowed === BEAN_PHOTO_DAILY_LIMIT, `資料庫實際放行 ${allowed} 次，訊息用的 BEAN_PHOTO_DAILY_LIMIT 是 ${BEAN_PHOTO_DAILY_LIMIT}`)
  r.check(BEAN_PHOTO_ERRORS.daily_limit.message.includes(`${allowed} 次`), '訊息寫的次數就是實際放行的次數')
  await seed(A, 0, 'now()')
  await pg.as(A)
  r.check(await attempt(`select public.record_bean_photo_read(${MAX_PHOTOS})`) === null, `一次最多 ${MAX_PHOTOS} 張照片（MAX_PHOTOS）：可以`)
  r.check(/check/i.test(await attempt(`select public.record_bean_photo_read(${MAX_PHOTOS + 1})`) ?? ''), `${MAX_PHOTOS + 1} 張：擋下`)
  r.check(/check/i.test(await attempt(`select public.record_bean_photo_read(0)`) ?? ''), '0 張：擋下')

  r.section('伺服器：照片、金鑰、讀選項都通過之後才記一次，記完才呼叫模型')
  const api = readFileSync(new URL('../../server/api/bean-photo/read.post.ts', import.meta.url), 'utf8')
  const steps = ['const checked = checkPhotos(', 'readApiKey()', 'if (queryError)', "client.rpc('record_bean_photo_read'", 'if (blocked) return fail(blocked)', 'await readBeanPhotos(']
  const at = steps.map(text => api.indexOf(text))
  r.check(at.every((index, i) => index > (at[i - 1] ?? 0)), '順序：照片 → 金鑰 → 選項 → 記一次 → 模型')

  r.section('帳號刪除時一併刪除')
  await pg.asSuperuser()
  await pg.exec(`delete from auth.users where id = '${A}'`)
  r.check(await countOf(A) === 0 && await countOf(B) > 0, 'A 的紀錄跟著刪除，B 的還在')

  r.section('反例：把鎖拿掉、把上限改掉，檢查真的會失敗')
  const fn = MIGRATION.slice(MIGRATION.indexOf('create function public.'), MIGRATION.indexOf('revoke all on function')).replace('create function', 'create or replace function')
  await pg.exec(fn.replace(/perform pg_advisory_xact_lock.*$/m, ''))
  r.check((await heldAfterCall(B)).length === 0, '沒有鎖的版本：呼叫之後沒有握著鎖')
  await pg.asSuperuser()
  await pg.exec(fn.replace(':= 15', ':= 16'))
  await seed(B, 0, 'now()')
  await pg.as(B)
  allowed = 0
  while (allowed < 100 && await read()) allowed++
  r.check(allowed !== BEAN_PHOTO_DAILY_LIMIT, `資料庫改成 16、訊息沒改：對不上（${allowed} 與 ${BEAN_PHOTO_DAILY_LIMIT}）`)

  await pg.close()
  return r.finish()
}
