-- 水溫可以記到小數點後一位（2026-12-21，《01》§3.5、§3.6，《02》§5 區塊二）。
--
--   1. brews.water_temp：int → numeric(4,1)
--   2. brew_steps.temp_override：int → numeric(4,1)（第一版介面不露出，型別跟著主水溫走，之後露出時不必再改一次）
--
-- 只改型別，不動資料：既有的 92 變成 92.0（同一個數值）。numeric(4,1) 的範圍是 -999.9 到 999.9，
-- 整數部分超過三位的舊值放不進去——那樣的值 alter 會整支中止（numeric field overflow），一列都不會改到。
-- 下面先檢查、有的話用看得懂的訊息停下來。
--
-- 依賴這兩欄的東西（2026-12-21 逐支查過 migration）：
--   - view、觸發器、RLS policy、check：沒有任何一個提到這兩欄
--   - get_shared_brew（plpgsql，jsonb_build_object 回傳 water_temp）：numeric 進 jsonb 是數字（92.0、92.5），
--     JSON 讀回來是 92、92.5。plpgsql 的函式不記依賴，alter 不會被它擋下，函式本身不用改
--   - create_sample_data（plpgsql）：brew_temp int := 92 是**寫進** water_temp 的常數，int 指派給 numeric 是隱含轉換、不失真，不用改。
--     沒有任何函式用 int 宣告的變數**讀**這兩欄
--   - 權限：兩張表的 grant 是整張表的，改型別不影響；沒有新表、沒有新函式，兩支權限盤點的查詢不用改
--
-- 可逆性：沒有 drop、沒有 update、沒有 delete（CLAUDE.md 定義的不可逆操作都沒有）。
-- 要退回 int 時（例如退回舊版），有小數的值會被四捨五入到整數，那一步才會改到資料：
--   alter table brews alter column water_temp type int using round(water_temp)::int;
--   alter table brew_steps alter column temp_override type int using round(temp_override)::int;

do $$
begin
  if exists (select 1 from public.brews where abs(water_temp) >= 1000) then
    raise exception '有水溫的整數部分超過三位，放不進 numeric(4,1)：先查 select id, water_temp from brews where abs(water_temp) >= 1000';
  end if;
  if exists (select 1 from public.brew_steps where abs(temp_override) >= 1000) then
    raise exception '有分段水溫的整數部分超過三位，放不進 numeric(4,1)：先查 select id, temp_override from brew_steps where abs(temp_override) >= 1000';
  end if;
end;
$$;

alter table public.brews alter column water_temp type numeric(4,1);
alter table public.brew_steps alter column temp_override type numeric(4,1);

comment on column public.brews.water_temp is
  '主水溫 °C，最多一位小數（92、92.5）。介面上整數不補 .0';
comment on column public.brew_steps.temp_override is
  '這一段的水溫 °C，最多一位小數。V2 介面才露出；空值沿用 brews.water_temp';
