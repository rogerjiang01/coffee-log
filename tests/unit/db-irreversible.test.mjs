// db:check 找不可逆操作的規則（scripts/db/irreversible.mjs）。
// 漏抓的代價是資料救不回來，所以每一種都有「要抓到」與「不能誤報」兩邊。

import fs from 'node:fs'
import { createReport } from '../helpers/report.mjs'
import { findIrreversible } from '../../scripts/db/irreversible.mjs'

const scan = (sql, earlier = '') => findIrreversible([{ name: '1_old.sql', sql: earlier }, { name: '2_new.sql', sql }], ['2_new.sql'])
const show = items => items.map(({ line, kind }) => `${line}:${kind}`).join()

export default function run() {
  const r = createReport('找 migration 裡不可逆的操作')

  r.section('要抓到')
  for (const [sql, expected] of [
    ['drop table beans;', '1:drop'],
    ['alter table beans\n  add column a int,\n  drop column b;', '3:drop'],
    ['DROP FUNCTION IF EXISTS public.f(uuid);', '1:drop'],
    ['truncate brews;', '1:truncate'],
    ['update beans set name = \'x\';', '1:update'],
    ['update only public.beans as b\n  set name = \'x\';', '1:update'],
    ['UPDATE brew_steps s\nSET hold_seconds = 1;', '1:update'],
    ['update "Beans" set a = 1;', '1:update'],
    ['delete from brews where id = 1;', '1:delete'],
    ['with gone as (delete from brews returning *) select 1;', '1:delete'],
    ['insert into a values (1) on conflict (id) do update set b = 1;', '1:update'],
    ['merge into a using b on a.id = b.id when matched then delete;', '1:delete'],
    ['alter table brews alter column water_temp type numeric(4,1);', '1:改欄位型別'],
    ['alter table brews alter water_temp set data type int;', '1:改欄位型別'],
    ['do $$\nbegin\n  update beans set a = 1;\nend $$;', '3:update'],
    ['do $x$ begin execute \'drop table beans\'; end $x$;', '1:drop'],
    ['do $a$ begin execute $b$truncate brews$b$; end $a$;', '1:truncate'],
    ['select \'it\'\'s\'; delete from brews;', '1:delete'],
    ['select e\'\\\'\'; delete from brews;', '1:delete'],
    ['/* 外 /* 內 */ */ delete from brews;', '1:delete'],
    // drop not null 只放行那一個 drop（2026-12-26）：同一句的其他 drop、其他寫法照樣擋
    ['alter table brew_steps\n  alter column cumulative_water drop not null,\n  drop column note;', '3:drop'],
    ['alter table brew_steps drop column note, alter column cumulative_water drop not null;', '1:drop'],
    ['alter table brews\n  alter column dose drop not null,\n  alter column dose drop default;', '3:drop'],
    ['alter table brews drop constraint brews_dose_not_null;', '1:drop'],
    ['alter domain grams drop not null;', '1:drop'],
    ['alter table brews alter column dose drop not null;\ndrop table beans;', '2:drop'],
  ]) r.check(show(scan(sql).hits) === expected, `${sql.replace(/\n/g, ' ')} → ${expected}`)

  r.section('不能誤報')
  for (const sql of [
    '-- drop table beans;\nselect 1;',
    '/* delete from brews; */ select 1;',
    'comment on table beans is \'update beans set a = 1; drop\';',
    'create table a (id uuid references b on delete cascade, c uuid references d on update set null);',
    'create policy p on beans for update using (true) with check (true);',
    'create policy p on beans for delete using (true);',
    'grant select, update, delete, truncate on table beans to authenticated;',
    'revoke truncate on table beans from anon;',
    'create trigger t before update on beans for each row execute function set_updated_at();',
    'create trigger t after insert or update of a on beans for each row execute function f();',
    'create table a (updated_at timestamptz, type text); alter table a add column type2 text;',
    'alter type step_type add value \'x\';',
    'alter table public.brew_steps alter column cumulative_water drop not null;',
    'alter table brew_steps alter cumulative_water drop not null;',
    'ALTER TABLE ONLY brew_steps\n  ALTER COLUMN "cumulative_water"\n  DROP NOT NULL;',
  ]) r.check(scan(sql).hits.length === 0, sql.replace(/\n/g, ' '))

  r.section('函式的內容：套用時不會執行，只提醒；這次有呼叫就算')
  const fn = 'create or replace function public.clean() returns void language plpgsql as $$\nbegin\n  delete from brews;\nend $$;\n'
  const defined = scan(fn)
  r.check(defined.hits.length === 0 && show(defined.notes) === '3:delete', '只建立函式：列成提醒，寫得出是第幾行')
  r.check(show(scan(`${fn}select public.clean();`).hits) === '5:呼叫 clean()，裡面會改資料', '建立之後呼叫')
  r.check(scan('do $$ begin perform clean(); end $$;', fn).hits.length === 1, '呼叫以前的 migration 建的函式')
  r.check(scan(`${fn}grant execute on function public.clean() to authenticated;`).hits.length === 0, '反例：只給執行權不算呼叫')
  r.check(scan('select clean();', `${fn}create or replace function clean() returns void language sql as $$ select 1 $$;`).hits.length === 0, '以最後一次的定義為準')

  r.section('專案裡實際的 migration')
  const dir = new URL('../../supabase/migrations/', import.meta.url)
  const files = fs.readdirSync(dir).filter(name => name.endsWith('.sql')).sort().map(name => ({ name, sql: fs.readFileSync(new URL(name, dir), 'utf8') }))
  const past = name => findIrreversible(files, [files.find(file => file.name.includes(name)).name])
  r.check(past('brew_steps_hold_seconds').hits.some(hit => hit.kind === 'drop' && /drop column time_offset/.test(hit.text)), 'brew_steps_hold_seconds：抓到 drop column time_offset')
  r.check(show(past('water_temp_decimal').hits) === '34:改欄位型別,35:改欄位型別', 'water_temp_decimal：抓到兩個改型別')
  r.check(past('sample_bean_name').hits.length === 1 && past('sample_bean_name').notes.length === 1, 'sample_bean_name：改名的 update 算，函式裡的只提醒')
  r.check(['weekly_goals', 'bean_blend', 'bean_photo_reads', 'brew_form_events'].every(name => past(name).hits.length === 0), '只新增資料表的幾支：沒有')
  r.check(past('brew_steps_water_nullable').hits.length === 0, 'brew_steps_water_nullable：只拿掉 NOT NULL，可以用 db:push 套用')

  return r.finish()
}
