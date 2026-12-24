-- 招募指標盤點：這一批註冊的人有沒有開始用、第四週還在不在、打開新增紀錄後有沒有存，以及遇到的錯誤。
--
-- 在 Supabase SQL Editor 整支執行。只讀，不動任何資料。跨使用者彙總，從前端跑會被 RLS 擋下。
-- 執行按鈕旁的列數限制要選「No limit」：預設只顯示 100 列，人多的時候後面的段落會不見。
--
-- ── 怎麼看結果 ──────────────────────────────────────────
--
-- SQL Editor 一次只顯示一個結果，所以三段接成同一張表：「段」是第幾段，每一段的第一列是欄位名稱。
--   1    每人一列
--   1b   被排除的帳號數與原因
--   2    三個指標
--   3    錯誤，依代碼分組
--
-- ── 執行前要改的 ────────────────────────────────────────
--
-- 1. reg_from、reg_to：這一批的註冊起始日與結束日（台灣時間，頭尾兩天都算）
-- 2. my_email：我的帳號。加號別名（my+任何字@…）一起算，不分大小寫
-- 3. excluded_emails：另外要排除的帳號。**只在 SQL Editor 裡填，repo 裡保持空的**，不要 commit 別人的電子郵件
--
-- ── 誰算在裡面 ──────────────────────────────────────────
--
-- 第 1、2 段排除：我的帳號與別名、排除名單、註冊日期不在範圍內的。符合好幾個原因的帳號只算第一個
--（順序就是 1b 列出來的順序），所以各列加起來等於全部帳號。
-- 第 3 段不排除任何人，另有一欄標出是不是我的帳號。記錄時不分帳號，只在這裡排除。
-- 範例紀錄（is_sample）一律不算。刪掉的紀錄查不到，也不算。
--
-- ── 第幾天 ──────────────────────────────────────────────
--
-- 用 created_at（存進來的時間）換算成台灣的日期，不用 brewed_at：那是使用者填的，可以補記。
-- **註冊當天是第 1 天**，所以第 1 週是第 1–7 天、第 4 週是第 22–28 天，「註冊後 7 天內」是第 1–7 天。
-- 還沒走到的那幾週顯示「—」，不是 0。
--
-- ── 「一次」怎麼算：接續暫存的算同一次 ─────────────────────
--
-- 打開後離開、之後接續暫存再存，**整串算一次，而且算有存**。兩個理由：
--   1. 問的是「想記的這一杯最後有沒有記下來」。沖之前先填一半、沖完回來存，是正常的用法，不是放棄
--   2. iPhone 會自己回收背景的分頁，回來時頁面重新打開。每打開一次算一次的話，
--      同一杯會多出好幾次「沒有存」，比例會偏低，而且越認真用的人越低
-- 做法：接續暫存的那一次（resumed 是 true），併進同一個人、同一種入口、最近一次「有開始填但沒存」的那一次。
-- 還沒回答要不要接著填就離開的（null）也併進去：暫存還在，事情沒有變。
-- 選了「重新開始」或「全部清除」的（false）是新的一次，前面那一次算沒存。
-- 限制：事件裡沒有存是哪一支豆子、複製哪一筆，同一種入口同時有兩份暫存時可能併錯。
--
-- 「沒存」包含正在填的、之後可能還會回來接著填的（暫存留 7 天），所以最近幾天的數字會再變。
-- 事件送不出去時不會重試（例如剛好斷線），所以次數可能比實際少一點。

with recursive params as (
  select
    date '2026-12-24'        as reg_from,   -- 這一批的註冊起始日
    date '2027-12-31'        as reg_to,     -- 這一批的註冊結束日
    'rogerjiang01@gmail.com' as my_email    -- 我的帳號
),

-- 排除名單：在 SQL Editor 裡填，例如 'a@example.com', 'b@example.com'。repo 裡保持空的
excluded_emails as (
  select distinct lower(trim(email)) as email
  from unnest(array[

  ]::text[]) as t(email)
),

clock as (
  select (now() at time zone 'Asia/Taipei')::date as today
),

accounts as (
  select u.id, left(u.id::text, 8) as short_id, lower(u.email) as email,
         (u.created_at at time zone 'Asia/Taipei')::date as reg_on,
         coalesce(split_part(lower(u.email), '@', 2) = split_part(lower(p.my_email), '@', 2)
           and split_part(split_part(lower(u.email), '@', 1), '+', 1) = split_part(lower(p.my_email), '@', 1), false) as mine
  from auth.users u cross join params p
),

judged as (
  select a.*,
         case when a.mine then 1
              when a.email in (select email from excluded_emails) then 2
              when a.reg_on < p.reg_from then 3
              when a.reg_on > p.reg_to then 4
         end as reason
  from accounts a cross join params p
),

-- 這一批的人。day_no：今天是第幾天
cohort as (
  select j.id, j.short_id, j.reg_on, c.today - j.reg_on + 1 as day_no
  from judged j cross join clock c
  where j.reason is null
),

own_brews as (
  select c.id as user_id, (b.created_at at time zone 'Asia/Taipei')::date - c.reg_on + 1 as day_no
  from brews b join cohort c on c.id = b.user_id
  where b.is_sample = false
),

brew_counts as (
  select c.id as user_id,
         min(b.day_no) as first_day,
         count(b.day_no) as total,
         count(*) filter (where b.day_no between 1 and 7) as w1,
         count(*) filter (where b.day_no between 8 and 14) as w2,
         count(*) filter (where b.day_no between 15 and 21) as w3,
         count(*) filter (where b.day_no between 22 and 28) as w4
  from cohort c left join own_brews b on b.user_id = c.id
  group by c.id
),

-- 每次打開頁面一列。resumed 取最後知道的那個值：打開時還不知道，選了之後才知道
forms as (
  select e.user_id, e.form_id, e.entry,
         min(e.occurred_at) as opened_at,
         (array_agg(e.resumed order by array_position(array['save', 'input', 'open'], e.event))
           filter (where e.resumed is not null))[1] as resumed,
         bool_or(e.event = 'input') as started,
         bool_or(e.event = 'save') as saved
  from brew_form_events e join cohort c on c.id = e.user_id
  group by e.user_id, e.form_id, e.entry
),

linked as (
  select f.*, prev.form_id as parent
  from forms f
  left join lateral (
    select p.form_id from forms p
    where f.resumed is distinct from false
      and p.user_id = f.user_id and p.entry = f.entry
      and p.opened_at < f.opened_at and p.started and not p.saved
    order by p.opened_at desc
    limit 1
  ) prev on true
),

chain as (
  select user_id, form_id, form_id as root, started, saved from linked where parent is null
  union all
  select l.user_id, l.form_id, c.root, l.started, l.saved
  from linked l join chain c on c.user_id = l.user_id and c.form_id = l.parent
),

-- 併好之後的「一次」
attempts as (
  select user_id, root, bool_or(started) as started, bool_or(saved) as saved
  from chain group by user_id, root
),

attempt_counts as (
  select c.id as user_id,
         count(a.root) as opened,
         count(*) filter (where a.started) as started,
         count(*) filter (where a.saved) as saved
  from cohort c left join attempts a on a.user_id = c.id
  group by c.id
),

people as (
  select c.*, b.first_day, b.total, b.w1, b.w2, b.w3, b.w4, a.opened, a.started, a.saved
  from cohort c
  join brew_counts b on b.user_id = c.id
  join attempt_counts a on a.user_id = c.id
),

retention as (
  select count(*) as n,
         count(*) filter (where first_day <= 7) as first_ok,
         count(*) filter (where day_no > 7 and coalesce(first_day > 7, true)) as first_no,
         count(*) filter (where day_no <= 7 and first_day is null) as first_wait,
         count(*) filter (where w4 > 0) as w4_ok,
         count(*) filter (where day_no > 28 and w4 = 0) as w4_no,
         count(*) filter (where day_no <= 28) as w4_wait,
         count(*) filter (where day_no <= 28 and w4 > 0) as w4_wait_ok
  from people
),

tries as (
  select count(*) as opened,
         count(*) filter (where started) as started,
         count(*) filter (where saved) as saved,
         count(*) filter (where started and not saved) as dropped
  from attempts
),

errors as (
  select e.code,
         count(*) as times,
         count(distinct e.user_id) as persons,
         count(*) filter (where a.mine) as mine_times,
         max(e.occurred_at) as last_at,
         string_agg(distinct coalesce(e.route, '不知道'), '、') as routes,
         string_agg(distinct coalesce(e.app_version, '不知道'), '、') as versions,
         (array_agg(e.message order by e.occurred_at desc))[1] as message
  from client_errors e join accounts a on a.id = e.user_id
  group by e.code
),

report(seg, ord, c1, c2, c3, c4, c5, c6, c7, c8, c9, c10, c11) as (
  select '1', 0::bigint, '使用者', '註冊日期', '第一杯在第幾天', '紀錄總數', '第 1 週', '第 2 週', '第 3 週', '第 4 週',
         '打開次數', '有開始填的次數', '有存的次數'
  union all
  select '1', row_number() over (order by reg_on, id), short_id, reg_on::text, coalesce(first_day::text, '還沒有'), total::text,
         w1::text,
         case when day_no >= 8 then w2::text else '—' end,
         case when day_no >= 15 then w3::text else '—' end,
         case when day_no >= 22 then w4::text else '—' end,
         opened::text, started::text, saved::text
  from people

  union all
  select '1b', 0, '帳號', '數量', null, null, null, null, null, null, null, null, null
  union all
  select '1b', r.ord, r.label, (select count(*) from judged j where j.reason = r.ord)::text,
         null, null, null, null, null, null, null, null, null
  from (values
    (1, '排除：我的帳號與別名'),
    (2, '排除：在排除名單裡'),
    (3, '排除：註冊起始日之前'),
    (4, '排除：註冊結束日之後')
  ) as r(ord, label)
  union all
  select '1b', 5, '這一批（沒有被排除）', (select count(*) from cohort)::text, null, null, null, null, null, null, null, null, null
  union all
  select '1b', 6, '全部帳號', (select count(*) from judged)::text, null, null, null, null, null, null, null, null, null
  union all
  select '1b', 7, '排除名單裡找不到的電子郵件',
         (select count(*) from excluded_emails x where not exists (select 1 from judged j where j.email = x.email))::text,
         '不是 0 的話，檢查有沒有打錯字', null, null, null, null, null, null, null, null

  union all
  select '2', 0, '指標', '數值', '說明', null, null, null, null, null, null, null, null
  union all
  select '2', v.ord, v.label, v.value, v.note, null, null, null, null, null, null, null, null
  from retention r cross join tries t cross join lateral (values
    (1, '這一批的人數', r.n::text, null),
    (2, '註冊後 7 天內存下第一杯的人數', r.first_ok::text, null),
    (3, '　滿 7 天、7 天內沒有存的人數', r.first_no::text, null),
    (4, '　還沒滿 7 天、還沒有存的人數', r.first_wait::text, '還不能算沒做到'),
    (5, '第 22–28 天還有新增紀錄的人數', r.w4_ok::text, null),
    (6, '　滿 28 天、第 22–28 天沒有新增的人數', r.w4_no::text, null),
    (7, '　還沒滿 28 天的人數', r.w4_wait::text, '還不能算沒留下。其中 ' || r.w4_wait_ok || ' 人已經有新增，也算在第 22–28 天那一列'),
    (8, '打開後有存的比例', coalesce(round(100.0 * t.saved / nullif(t.opened, 0), 1) || '%', '—'), t.saved || ' ÷ ' || t.opened || ' 次。接續暫存的算同一次'),
    (9, '有開始填但沒存的次數', t.dropped::text, '有開始填的共 ' || t.started || ' 次。包含之後可能還會接著填的')
  ) as v(ord, label, value, note)

  union all
  select '3', 0, '代碼', '次數', '人數', '是我的帳號嗎', '最近一次', '頁面', '版本', '訊息', null, null, null
  union all
  select '3', row_number() over (order by last_at desc, code), code, times::text, persons::text,
         case when mine_times = times then '是' when mine_times = 0 then '不是' else mine_times || ' 次是' end,
         to_char(last_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'), routes, versions, message, null, null, null
  from errors
)

select seg as 段, c1 as 欄1, c2 as 欄2, c3 as 欄3, c4 as 欄4, c5 as 欄5, c6 as 欄6,
       c7 as 欄7, c8 as 欄8, c9 as 欄9, c10 as 欄10, c11 as 欄11
from report
order by seg, ord;
