-- 沒填水量的分段也能存（2026-12-26，《01》§3.6）。
--
-- 碼錶填入紀錄之後，每一段只有時間、還沒有累積水量。cumulative_water 是 NOT NULL，
-- 程式只好把沒填水量的段丟掉，碼錶量的時間跟著不見，畫面上也沒有提示。
-- 拿掉 NOT NULL：沒填就是 NULL，和 hold_seconds、pour_seconds 一樣。不用 0 代替，0 g 是填了 0。
--
-- 可逆性：只放寬一個欄位的限制，不改任何既有資料。沒有刪欄位、沒有改寫資料列。
-- 權限不用改：沒有新表、沒有新函式，兩支權限盤點的查詢不用改。
-- 分享頁讀的 get_shared_brew 逐欄回傳 cumulative_water，沒填時回傳 null，函式不用改。

alter table public.brew_steps alter column cumulative_water drop not null;

comment on column public.brew_steps.cumulative_water is
  '累積水量 g（磅秤上的數字）。沒填為 NULL，不用 0 代替';
