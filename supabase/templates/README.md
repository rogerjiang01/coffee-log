# 信件樣板

這裡的 HTML 是 Supabase 後台信件樣板的**副本**，給版本控制與用詞檢查（`tests/unit/glossary.test.mjs`）用，**不會自動生效**：
改了之後要由 Roger 手動貼到後台（Authentication → Emails），正式的信才會變。直接在後台改的話，也要改回這裡。

| 檔案 | 後台的樣板 | 用在 |
|---|---|---|
| `recovery.html` | Reset Password | 忘記密碼（《02》§3） |

- 信裡的 logo 是 `public/brand/v1/laeta-logo-email.png`（信件不能用 SVG），由 `scripts/email-logo.mjs` 產生，從正式站 `https://laeta.tw` 讀——**要上線之後信裡才看得到**
- 信件不能用 CSS 變數，色碼直接寫在這裡；`assets/css/tokens.css` 的顏色改了要一起改
