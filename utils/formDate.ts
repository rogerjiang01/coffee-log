// 畫面上的日期與時刻：**組出畫面上日期字串的函式都放在這個檔案**（2026-12-01）。
// 其他檔案不自己用 getMonth、getDate、toLocale* 組字串，tests/unit/date-format.test.mjs 會擋。
// 日期計算（一週的起點、當天零時、datetime-local 的值）不在此限。
// 每一種格式都維持搬進來之前的樣子，還沒有統一。
//
// ── 表單膠囊上的日期與時刻（SelectField 的 text，2026-11-17）─────────────────
//
// 原生的日期與時刻輸入攤成透明蓋在膠囊上，看得到的是這裡寫的字：
// 原生的寫法隨瀏覽器變（Chromium「11/03/2026」、WebKit「2026/11/03」、iOS「2026年11月3日」），
// 寬度也不貼合文字。格式沿用紀錄詳情頁的沖煮日期（YYYY/MM/DD、24 小時制 HH:mm，補零）。
//
// 輸入是原生控制項的 value（YYYY-MM-DD、HH:mm 或 HH:mm:ss），只是換寫法——
// 不經過 Date，不會因為時區差一天。

import { weekdayIndex } from './weeklyGoal.ts'

/** YYYY-MM-DD → YYYY/MM/DD。空值或不是這個格式時回 null（膠囊改寫「選填」） */
export function pillDate(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  return match ? `${match[1]}/${match[2]}/${match[3]}` : null
}

/** HH:mm 或 HH:mm:ss → HH:mm。空值或不是這個格式時回 null */
export function pillTime(value: string | null | undefined): string | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value ?? '')
  return match ? `${match[1]}:${match[2]}` : null
}

// ── 沖煮日期的顯示（紀錄詳情、分享頁、結算頁的標題下方；2026-11-26 抽出來）──────────
// 日期與時刻分開給：畫面上各自包一層 white-space: nowrap、中間一個空格。
// 窄螢幕（320px）放不下時在兩者之間換行，不會在數字中間斷開（「2026/1」「1/21」）。
// 格式和表單的膠囊一致：YYYY/MM/DD、24 小時制 HH:mm，補零；照瀏覽器的本地時間。

const pad2 = (n: number) => String(n).padStart(2, '0')

/** ISO 時間 → YYYY/MM/DD（本地時間） */
export function brewedDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}

/** ISO 時間 → HH:mm（本地時間、24 小時制） */
export function brewedTime(iso: string): string {
  const d = new Date(iso)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

// ── 紀錄卡片（紀錄分頁，《03》§4.21；2026-12-01 從 brewCard.ts 搬來）────────────

/** 週一開始，和 weekdayIndex 同一個順序 */
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const

/**
 * 沖煮日期，只到日（2026-11-24 縮短；完整的日期時間在紀錄詳情頁）：
 *   今年       `M/D 週X`（11/21 週六），月日不補零
 *   不是今年   `YYYY/M/D`（2025/11/21），不加星期
 * 「今年」與時區都照瀏覽器的本地時間（《01》§0 第 7 條：存 UTC，轉換在前端）。
 */
export function cardBrewDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const day = `${d.getMonth() + 1}/${d.getDate()}`
  return d.getFullYear() === now.getFullYear()
    ? `${day} 週${WEEKDAYS[weekdayIndex(d)]}`
    : `${d.getFullYear()}/${day}`
}

// ── 只有月日（2026-12-01 從 beanCompare.ts、compareTarget.ts 搬來）──────────────

/** MM/DD（03/12），補零：豆子詳情的比較表、「照上次再沖一次」的說明、分享對話框。本地時間 */
export function compareDate(iso: string) {
  const date = new Date(iso)
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`
}

/** 「和 M/D 那一杯相比」的 M/D：本地時間，不補零 */
export function monthDay(iso: string): string {
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

// ── 星期（總覽的最高分卡片；2026-12-01 從 pages/index.vue 搬來）─────────────────

/** 「六」：前面的「上週」由呼叫端接 */
export function weekdayShort(iso: string) {
  return WEEKDAYS[weekdayIndex(new Date(iso))]
}

/** 「星期六」 */
export function weekdayOf(iso: string): string {
  return `星期${weekdayShort(iso)}`
}

// ── 上次使用時間（器材列表、器材選擇器；2026-12-01 從 equipment.ts 搬來）──────────

const SMALL_NUMBERS = ['', '一', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一']

/** 二、三這種小數字用國字讀起來自然；超過十就用阿拉伯數字 */
function count(n: number) {
  return SMALL_NUMBERS[n] ?? String(n)
}

/**
 * 上次使用時間，相對表示。
 *
 * **刻意不顯示絕對日期。** 使用者要的是「這台最近有在用嗎」，
 * 「2026/07/14」得先在腦中減一次才回答得了這個問題。
 *
 * 從沒用過回 null，呼叫端留空即可——不要顯示「從未使用」，
 * 那是解釋現況（《03》§5.6）。
 *
 * 尺度刻意粗：兩年前與兩年又三個月前的差別，對「要不要用這台」沒有影響。
 */
export function relativeUsed(iso: string | null | undefined, now: Date = new Date()): string | null {
  if (!iso) return null
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return null

  // 以「日」為單位比較，不是以 24 小時為單位：
  // 昨天 23:00 到今天 01:00 只差兩小時，但使用者說的是「昨天」。
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.floor((startOfDay(now) - startOfDay(then)) / 86_400_000)

  if (days < 0) return null // 未來的時間，資料有問題，不猜
  if (days === 0) return '今天用過'
  if (days === 1) return '昨天用過'
  if (days < 7) return `${count(days)}天前用過`
  if (days < 14) return '上週用過'
  if (days < 30) return `${count(Math.floor(days / 7))}週前用過`
  if (days < 60) return '上個月用過'

  // 月份上限是十一：滿十二個月就該說「一年前」，
  // 不是「12 個月前」——後者要讀的人自己換算一次。
  const months = Math.floor(days / 30)
  if (months < 12) return `${count(months)}個月前用過`

  const years = Math.floor(days / 365)
  return years <= 1 ? '一年前用過' : `${count(years)}年前用過`
}
