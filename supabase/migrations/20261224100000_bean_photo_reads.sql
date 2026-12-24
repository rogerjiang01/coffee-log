-- 拍豆袋辨識：每人每天最多 15 次，每一次記一筆（《01》§16、《02》§9.1）。
--
-- 每辨識一次都要付模型的錢，在這之前沒有任何上限。這張表同時也是辨識的使用次數紀錄：
-- 只記誰、什麼時候、幾張照片。**不存照片內容，也不存辨識結果。**
--
-- 呼叫模型就算一次，不管有沒有讀出結果。伺服器（server/api/bean-photo/read.post.ts）在呼叫模型之前
-- 先呼叫 record_bean_photo_read()，拿到 true 才往下走。
--
-- **15 寫在這支函式裡**，另一處是訊息用的 BEAN_PHOTO_DAILY_LIMIT（utils/beanPhotoMessages.ts）。
-- 不做成函式的參數：登入的人可以直接呼叫這支函式，做成參數就等於上限由呼叫的人決定。
-- 兩邊不一致時 tests/db/bean-photo-reads.test.mjs 會失敗。
--
-- 可逆性：整支只有 create table / create index / create policy / create function / revoke / grant，
-- 沒有 drop、沒有 update、沒有 delete，不動任何既有資料。

create table public.bean_photo_reads (
  id uuid primary key default gen_random_uuid(),
  -- 帳號刪除時一併刪除
  user_id uuid not null references auth.users on delete cascade,
  -- 這一次送了幾張照片。上限和 server/utils/beanPhotoRead.ts 的 MAX_PHOTOS 一致
  photo_count smallint not null check (photo_count between 1 and 4),
  created_at timestamptz not null default now()
);

-- 「這個人今天幾次」是依使用者、依時間找
create index bean_photo_reads_user_created_idx on public.bean_photo_reads (user_id, created_at);

comment on table public.bean_photo_reads is
  '拍豆袋辨識的次數：每呼叫一次模型記一列，用來算每人每天的上限與看使用次數。不存照片與辨識結果';
comment on column public.bean_photo_reads.photo_count is '這一次送了幾張照片，1–4';

-- ── RLS 與 table privilege：只能讀自己的列 ────────────────────────
--
-- 沒有 insert / update / delete policy，也沒有這些權限：能改掉或刪掉紀錄的話，上限就不算數。
-- 寫入只走下面那支函式。

alter table public.bean_photo_reads enable row level security;

create policy "只能讀自己的辨識次數"
  on public.bean_photo_reads for select
  to authenticated
  using (auth.uid() = user_id);

revoke all on table public.bean_photo_reads from anon, authenticated, service_role;
grant select on table public.bean_photo_reads to authenticated;

-- ── 數今天幾次、沒到上限就記一筆 ─────────────────────────────────
--
-- 回傳 true：記好了，可以呼叫模型。回傳 false：今天已經 15 次，沒有記。
--
-- **同時送出也不能超過**：先拿這個使用者的鎖再數。沒有鎖的話，兩個請求會同時數到 14、同時記成第 15 筆。
-- 鎖以使用者分開（不同的人不會互相等），交易結束時自動放開。
-- 函式是 volatile（預設），每一句各自取得最新的資料，所以拿到鎖之後數得到前一個請求剛記的那一筆。
-- 同理，現在時間在拿到鎖之後才取：now() 是交易開始的時間，等鎖等過 0 點的話會算成前一天。
--
-- 一天以台灣時間的 0 點換日。這是《01》§0 第 7 條「時區轉換在前端」的例外：
-- 上限要在資料庫裡判斷，不能用瀏覽器給的時間。

create function public.record_bean_photo_read(p_photo_count integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  daily_limit constant integer := 15;
  uid uuid := auth.uid();
  read_at timestamptz;
  day_start timestamptz;
begin
  if uid is null then
    raise exception '沒有登入' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bean_photo_reads:' || uid::text, 0));

  read_at := clock_timestamp();
  day_start := date_trunc('day', read_at at time zone 'Asia/Taipei') at time zone 'Asia/Taipei';

  if (select count(*) from public.bean_photo_reads
      where user_id = uid and created_at >= day_start) >= daily_limit then
    return false;
  end if;

  insert into public.bean_photo_reads (user_id, photo_count, created_at)
  values (uid, p_photo_count, read_at);
  return true;
end
$$;

revoke all on function public.record_bean_photo_read(integer) from public, anon, authenticated;
grant execute on function public.record_bean_photo_read(integer) to authenticated;
