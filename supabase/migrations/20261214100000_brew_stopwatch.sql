-- 碼錶第一階段「記錄」（2026-12-14，《01》§3.5、§3.6，《02》§5「碼錶」）。
--
-- 新增紀錄的碼錶按一下開始計時，用一顆大按鈕切換注水與停水；按「填入紀錄」把總時間與各段的注水、停水秒數填進表單。
-- 停水秒數照舊存進 hold_seconds（最後一段 NULL）；碼錶另外量得到的注水秒數存進新欄位。
--
--   1. brew_steps.pour_seconds：這一段的注水秒數（開始注水到注完）。可為 NULL：沒用碼錶就是 NULL。
--      《01》§3.6 原本就預告「之後若要記錄注水時長（例如用碼錶捕捉），加一個可空欄位即可」，照它做。
--      和 hold_seconds 是兩個欄位，原樣存、原樣讀，**不相加、不換算**（不要變回舊版 time_offset 的「段落總歷時」）
--   2. brews.stopwatch_used：這一杯的時間是不是用碼錶填入的。not null default false：
--      只有是與不是，沒有「還沒決定」的第三態；使用者不必填它，不違反「必填只有三個」（和 is_favorite、is_sample 一樣）
--
-- 舊資料不回填：既有的分段 pour_seconds 是 NULL，既有的紀錄 stopwatch_used 由預設值補成 false。
--
-- 可逆性：整支只有 alter table add column 與 comment。沒有 drop、沒有 update、沒有 delete，不動任何既有資料。
-- 權限不用改：兩張表既有的 grant 是整張表的（authenticated、service_role），新欄位跟著表走；
-- 分享頁讀的 get_shared_brew 是逐欄列出的，不會多回傳這兩欄（分享頁不顯示注水秒數）。
-- 沒有新表、沒有新函式，兩支權限盤點的查詢不用改。

alter table brew_steps add column pour_seconds int;

comment on column brew_steps.pour_seconds is
  '注水秒數：這一段開始注水到注完，碼錶量的。沒用碼錶為 NULL。和 hold_seconds（停水時長）分開存，不相加、不換算';

alter table brews add column stopwatch_used boolean not null default false;

comment on column brews.stopwatch_used is
  '這一杯的時間（沖煮時間、各段的注水與停水秒數）是不是用碼錶填入的。再沖一次不沿用，一律從 false 開始';
