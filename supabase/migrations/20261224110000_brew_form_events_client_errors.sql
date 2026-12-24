-- 新增紀錄的過程與使用者遇到的錯誤（《01》§9.3、§17）。
--
-- brew_form_events：brew_save_events 只有「存成功」的那一刻，看不到打開了新增紀錄、但沒有存的人。
-- 這張表記打開（open）、第一次改動欄位（input）、存成功（save）三件事，用 form_id 串成同一次。
-- **只記原始事件**，怎麼算「放棄」留到查詢時（supabase/queries/招募指標盤點.sql），理由同《01》§9.2。
-- 不存任何填寫的內容。
--
-- client_errors：使用者不會回報的錯誤。只記已登入的人；訊息在寫入之前已經拿掉網址的查詢字串、uuid 與電子郵件
--（utils/clientError.ts），不存 stack trace，也不存 Supabase 的 details 與 hint。
--
-- 兩張表的權限相同：只能新增自己的列，讀不到、改不了、刪不掉。看資料在 SQL Editor 做。
--
-- 可逆性：整支只有 create table / create index / comment / create policy / revoke / grant，
-- 沒有 drop、沒有 update、沒有 delete，不動任何既有的表與資料。

-- ── 新增紀錄的過程 ─────────────────────────────────────────────

create table public.brew_form_events (
  id uuid primary key default gen_random_uuid(),
  -- 帳號刪除時一併刪除
  user_id uuid not null references auth.users on delete cascade,
  -- 每次打開頁面產生一個，三種事件共用。不是外鍵：沒有對應的表
  form_id uuid not null,
  -- 沿用 utils/draft.ts 的 brewSaveEntry。編輯頁不記，所以沒有 edit
  entry text not null check (entry in ('blank', 'bean', 'copy')),
  -- 這次是不是接續上次的暫存。null ＝ 還不知道（正在問要不要接著填）
  resumed boolean,
  event text not null check (event in ('open', 'input', 'save')),
  occurred_at timestamptz not null default now(),
  -- 同一次的同一種事件只有一筆。這個索引以 user_id 開頭，依使用者查詢與刪除帳號也用它
  unique (user_id, form_id, event)
);

comment on table public.brew_form_events is
  '產品指標（《01》§9.3）：新增紀錄的打開、第一次改動、存成功。使用者不可見，介面不讀取，不存填寫的內容';
comment on column public.brew_form_events.form_id is '每次打開 /brews/new 產生一個，三種事件共用';
comment on column public.brew_form_events.resumed is '這次是不是接續上次的暫存；null ＝ 不知道';

-- ── 錯誤 ────────────────────────────────────────────────────

create table public.client_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  -- 畫面上「錯誤代碼」的那一組（utils/errorMessage.ts 的 errorReportCode）
  code text not null check (char_length(code) <= 40),
  -- 長度上限和 utils/clientError.ts 的 ERROR_LIMITS 一致，tests/db/usage-events.test.mjs 會比對
  message text check (char_length(message) <= 300),
  -- 路由的樣式，例如 /brews/[id]，不是實際的網址
  route text check (char_length(route) <= 200),
  user_agent text check (char_length(user_agent) <= 500),
  -- commit 短碼。本機建置沒有，是 null
  app_version text check (char_length(app_version) <= 40),
  occurred_at timestamptz not null default now()
);

create index client_errors_user_occurred_idx on public.client_errors (user_id, occurred_at);

comment on table public.client_errors is
  '使用者遇到的錯誤（《01》§17）。只記已登入的人，介面不讀取。不存 stack trace 與 Supabase 的 details、hint';

-- ── RLS 與 table privilege：只能新增自己的列 ──────────────────────
--
-- 沒有 select / update / delete policy，也沒有這些權限。用戶端 insert 之後不得接 .select()。
-- occurred_at = now()：時間由資料庫決定，用戶端不能指定（和 weekly_goals 同一種寫法）。

alter table public.brew_form_events enable row level security;
alter table public.client_errors enable row level security;

create policy "只能新增自己的表單事件"
  on public.brew_form_events for insert
  to authenticated
  with check (auth.uid() = user_id and occurred_at = now());

create policy "只能新增自己遇到的錯誤"
  on public.client_errors for insert
  to authenticated
  with check (auth.uid() = user_id and occurred_at = now());

revoke all on table public.brew_form_events from anon, authenticated, service_role;
revoke all on table public.client_errors from anon, authenticated, service_role;
grant insert on table public.brew_form_events to authenticated;
grant insert on table public.client_errors to authenticated;
