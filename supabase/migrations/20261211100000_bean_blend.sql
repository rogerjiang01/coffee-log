-- 配方豆（2026-12-11，《01》§3.4.1、《02》§9.2）。
--
-- 配方豆是好幾個產地混在一起的豆子。原本一支豆子只能存一個產國、產區、處理法、品種，記不下來。
--
--   1. beans.bean_type：單品（single_origin）或配方（blend），預設單品。
--      既有的豆子全部是單品：加欄位時由預設值補上，**不搬資料、不改任何既有的列**
--   2. bean_components：配方的組成。每一組是「產國（查 countries）＋補充（自由文字）」，0 到多組，**不記比例**
--
-- 存成配方時，單品的四欄（產國、產區、處理法、品種）一律是空值（下面的 check 擋住）；
-- 存成單品時，前端刪掉這支豆子的組成。
--
-- bean_type 是 not null：只有兩種，沒有「還沒決定」的第三態，和 is_finished 一樣由預設值決定。
-- 使用者不必填它（表單預設是單品），不違反「必填只有三個」。
--
-- 為什麼組成是另一張表、不是 beans 上的 jsonb：
--   - 產國要能查 countries（外鍵）：jsonb 裡的 id 沒有外鍵，產國表改了就對不上
--   - 之後依產國篩選或統計（這一輪不做）是一般的 join，不必拆 jsonb
--   - 和 brew_steps 同一種做法（《01》§0 第 5 條）
--
-- 可逆性：整支只有 create type / alter table add column / add constraint / create table / create policy /
-- revoke / grant。沒有 drop、沒有 update、沒有 delete，不動任何既有資料。
-- 新的 check 對既有的列一定成立（既有的列都是單品）。

create type bean_type as enum ('single_origin', 'blend');

alter table beans add column bean_type bean_type not null default 'single_origin';

comment on column beans.bean_type is '單品（single_origin）或配方（blend）。配方的產地在 bean_components';

-- 配方沒有產國、產區、處理法、品種這四欄（改成組成）
alter table beans add constraint beans_blend_has_no_single_origin check (
  bean_type = 'single_origin'
  or (country_id is null and region is null and processing_method_id is null and variety_id is null)
);

create table bean_components (
  id uuid primary key default gen_random_uuid(),
  bean_id uuid not null references beans on delete cascade,
  -- 帳號刪除時一併刪除（豆子刪除時也會跟著刪）
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  -- 第幾組，從 1 開始。畫面上的「組成 1」「組成 2」
  component_index int not null check (component_index >= 1),
  country_id uuid references countries on delete restrict,
  -- 補充：產區、處理法、品種、莊園……自由文字
  note text,
  unique (bean_id, component_index),
  -- 產國和補充只要有一個有填，那一組就存；兩個都空就不存
  check (country_id is not null or nullif(btrim(note), '') is not null)
);

comment on table bean_components is '配方豆的組成：每一組是產國＋補充，不記比例。單品沒有組成';
comment on column bean_components.note is '補充：產區、處理法、品種、莊園等，自由文字';

-- ── RLS：純使用者資料表（《01》§6.1）──────────────────────────
--
-- 新增與修改還要求那支豆子是自己的：只看 user_id 的話，A 可以把自己的組成掛到 B 的豆子上
-- （B 讀不到，但 B 的豆子底下多了一列 A 的資料）。

alter table bean_components enable row level security;

create policy "使用者讀取自己的組成"
  on bean_components for select
  to authenticated
  using (auth.uid() = user_id);

create policy "使用者新增自己豆子的組成"
  on bean_components for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (select 1 from beans where beans.id = bean_id and beans.user_id = auth.uid())
  );

create policy "使用者刪除自己的組成"
  on bean_components for delete
  to authenticated
  using (auth.uid() = user_id);

-- ── table privilege（CLAUDE.md 的建表規則）────────────────────────
--
-- 先 revoke all，再只給介面用到的：讀、新增、刪除（編輯是整份刪掉再新增，和分段一樣，不用 update）。
-- anon 沒有任何權限；service_role 沒有伺服器端程式要用，也不給。

revoke all on table bean_components from anon, authenticated, service_role;
grant select, insert, delete on table bean_components to authenticated;
