// 拍豆袋自動填欄位（V2）：伺服器端的判讀邏輯。
//
//   POST /api/bean-photo/read（server/api/bean-photo/read.post.ts）
//   照片（1 到 MAX_PHOTOS 張，同一包豆子的不同面）→ 豆子表單的欄位
//
// 流程：
//   1. 所有照片放進同一次呼叫，只用 Haiku（2026-12-10 Roger：不用 Sonnet，手寫的也由 Haiku 盡量讀）。
//      同一次回答裡順便判斷「主要資訊是不是手寫的」與「手寫字有沒有讀不通的地方」
//   2. 手寫而且讀不通時，欄位照常回傳，另外附一句提示（HANDWRITING_WARNING），讓使用者自己修
//   3. 對應到表單的選項：產國、烘焙度、處理法、品種。處理法與品種對不上現有選項時回傳成
//      「要新增的自訂選項」（id 是 null），**這裡不寫進資料庫**，由前端在儲存時新增
//   4. 讀不出來的欄位一律 null，不猜
//
// 驗證過程與準確率：scripts/bean-photo-eval/（PR #1）、project 檔案 bean-photo-eval/報告-第二版指示.md。
//
// 這個檔案不碰 h3、Supabase 與 Anthropic SDK：呼叫模型的那一段由呼叫端注入
// （server/utils/beanPhotoReadClaude.ts），才能在 Node 裡測（tests/unit/bean-photo-read.test.ts）。

import { normalize as normalizeLookup } from '../../utils/lookup.ts'

// ── 照片 ───────────────────────────────────────────────

/** 一次最多幾張（正面、背面標籤、側面…）。Roger：至少要能兩張 */
export const MAX_PHOTOS = 4

/**
 * 全部照片加起來的上限。Vercel 的 function 請求本體最多 4.5 MB，超過的話請求根本到不了這裡
 * （Vercel 直接回 413，不是這支 API 的 JSON）。所以前端要先把照片縮小再送：
 * 長邊 1568px 以內就夠（模型會把更大的圖縮到這個尺寸再看），JPEG／WebP 每張約 200–400 KB
 */
export const MAX_TOTAL_BYTES = 4_000_000

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
export type PhotoType = typeof PHOTO_TYPES[number]

export interface Photo {
  bytes: Uint8Array
  type: PhotoType
}

/**
 * 看檔案開頭的位元組決定格式，不信瀏覽器給的 Content-Type。
 * 模型只收這四種；iPhone 的 HEIC 不在裡面（前端轉成 JPEG／WebP 再送）
 */
export function sniffPhotoType(bytes: Uint8Array): PhotoType | null {
  const b = bytes
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47
    && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A) return 'image/png'
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp'
  if (b.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...b.slice(0, 6)))) return 'image/gif'
  return null
}

// ── 錯誤：寫給使用者看的白話 ─────────────────────────────────

/**
 * reason 給前端分流用（不顯示），message 直接顯示給使用者。
 * 寫法是系統陳述的口吻，不用口語、不擬人；不能有錯誤代碼（Roger 2026-12-10）。
 * 例：「不支援此照片格式，請上傳 .jpg、.png 檔案類型」。副檔名照 PHOTO_TYPES 實際收的寫
 */
export const READ_ERRORS = {
  /** 沒登入或登入過期。這支 API 會花錢，匿名的人不能呼叫 */
  not_signed_in: { status: 401, message: '登入已逾時，請重新登入。' },
  no_photo: { status: 400, message: '未收到照片，請重新選擇照片。' },
  too_many_photos: { status: 400, message: `照片數量超過上限，一次最多 ${MAX_PHOTOS} 張。` },
  photo_too_large: { status: 413, message: '照片檔案過大，總大小上限為 4 MB。' },
  unsupported_photo: { status: 415, message: '不支援此照片格式，請上傳 .jpg、.png、.webp、.gif 檔案類型。' },
  /** 模型判斷照片上不是咖啡豆的包裝 */
  not_bean_bag: { status: 422, message: '照片中未偵測到咖啡豆包裝，請拍攝豆袋上印有資訊的一面。' },
  /** 是豆袋，但一個欄位都讀不出來（太糊、太暗、太遠） */
  nothing_read: { status: 422, message: '無法辨識照片中的文字，請在光線充足處靠近重新拍攝。' },
  /** 模型服務連不上、超時、過載，或金鑰沒設定。使用者能做的只有等一下再試 */
  service_unavailable: { status: 503, message: '辨識服務暫時無法使用，請稍後再試。' },
} as const

export type ReadErrorReason = keyof typeof READ_ERRORS

/** 手寫而且讀不通時，和欄位一起回傳的提示（Roger 2026-12-10 的原句，句尾加句號和其他訊息一致） */
export const HANDWRITING_WARNING = '手寫文字辨識效果不彰，建議手動進行修正。'

export interface ReadError {
  error: { reason: ReadErrorReason, message: string }
}

export function readError(reason: ReadErrorReason): { status: number, body: ReadError } {
  const { status, message } = READ_ERRORS[reason]
  return { status, body: { error: { reason, message } } }
}

/** 檢查上傳的照片。沒問題回 null */
export function checkPhotos(parts: { bytes: Uint8Array }[]): { photos: Photo[] } | { reason: ReadErrorReason } {
  if (!parts.length) return { reason: 'no_photo' }
  if (parts.length > MAX_PHOTOS) return { reason: 'too_many_photos' }
  if (parts.reduce((sum, p) => sum + p.bytes.length, 0) > MAX_TOTAL_BYTES) return { reason: 'photo_too_large' }
  const photos: Photo[] = []
  for (const part of parts) {
    if (!part.bytes.length) return { reason: 'no_photo' }
    const type = sniffPhotoType(part.bytes)
    if (!type) return { reason: 'unsupported_photo' }
    photos.push({ bytes: part.bytes, type })
  }
  return { photos }
}

// ── 選項 ───────────────────────────────────────────────

/** 《04》烘焙度 → beans.roast_level（《01》§3.4） */
export const ROAST_LEVELS = {
  淺焙: 'light',
  中淺焙: 'medium_light',
  中焙: 'medium',
  中深焙: 'medium_dark',
  深焙: 'dark',
} as const

export type RoastLevel = typeof ROAST_LEVELS[keyof typeof ROAST_LEVELS]

export interface Country { id: string, name_zh: string, name_en: string }
/** 處理法、品種：系統內建（user_id 是 null）＋使用者自己建的，RLS 只讀得到這兩種 */
export interface LookupOption { id: string, name: string, aliases: string[] | null, user_id: string | null }

export interface ReadOptions {
  countries: Country[]
  processing: LookupOption[]
  varieties: LookupOption[]
}

/** 系統內建的排前面：同名時對應到系統的那一筆 */
const systemFirst = (items: LookupOption[]) =>
  [...items].sort((a, b) => Number(a.user_id !== null) - Number(b.user_id !== null))

const uniqueNames = (items: LookupOption[]) => [...new Set(systemFirst(items).map(i => i.name))]

// ── 給模型的指示與輸出格式 ─────────────────────────────────

/**
 * 改了指示就加一。v1、v2 是驗證腳本用的（scripts/bean-photo-eval/prompt.mjs），
 * v3 是第一版 API：豆名只寫識別詞、多張照片、兩個日期都回傳、判斷手寫與是不是豆袋
 */
export const PROMPT_VERSION = 3

const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] })

export function buildSchema(options: ReadOptions) {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'is_coffee_package', 'handwritten', 'handwriting_unclear',
      'name', 'roaster', 'roast_dates', 'roast_level', 'country', 'region',
      'processing_method', 'processing_unlisted', 'variety', 'variety_unlisted', 'official_notes',
    ],
    properties: {
      is_coffee_package: { type: 'boolean' },
      handwritten: { type: 'boolean' },
      handwriting_unclear: { type: 'boolean' },
      name: nullable({ type: 'string' }),
      roaster: nullable({ type: 'string' }),
      // 年月日照照片上寫的數字分開抄，換算（民國年 → 西元年）在程式裡做：toRoastDate
      roast_dates: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['year', 'month', 'day'],
          properties: { year: { type: 'integer' }, month: { type: 'integer' }, day: { type: 'integer' } },
        },
      },
      roast_level: nullable({ type: 'string', enum: Object.keys(ROAST_LEVELS) }),
      country: nullable({ type: 'string', enum: options.countries.map(c => c.name_zh) }),
      region: nullable({ type: 'string' }),
      processing_method: nullable({ type: 'string', enum: uniqueNames(options.processing) }),
      processing_unlisted: nullable({ type: 'string' }),
      variety: nullable({ type: 'string', enum: uniqueNames(options.varieties) }),
      variety_unlisted: nullable({ type: 'string' }),
      official_notes: nullable({ type: 'string' }),
    },
  }
}

const list = (items: LookupOption[]) => {
  const seen = new Set<string>()
  return systemFirst(items)
    .filter(i => !seen.has(i.name) && seen.add(i.name))
    .map(i => (i.aliases?.length ? `${i.name}（也寫作：${i.aliases.join('、')}）` : i.name))
    .join('\n')
}

export function buildPrompt(options: ReadOptions, photoCount: number) {
  const photos = photoCount > 1
    ? `這 ${photoCount} 張照片是同一包咖啡豆的不同面（例如正面和背面的標籤）。把所有照片上的資訊合起來`
    : '這是一張咖啡豆包裝的照片。讀出包裝上的資訊'
  return `${photos}，填進一張豆子表單，以 JSON 回答。

最重要的規則：只填照片上看得到的東西。讀不出來、看不清楚、包裝上沒寫的欄位一律填 null（roast_dates 填空陣列），不要猜、不要用常識補（例如不要因為是衣索比亞就填水洗）。

先判斷兩件事：
- is_coffee_package：照片上是不是咖啡豆的包裝（豆袋、罐子、盒子，或貼在上面的標籤）。不是的話填 false，其他欄位都填 null。
- handwritten：豆名、日期、產區這些主要資訊是不是手寫的（例如手寫的標籤、貼紙上的手寫字）。印刷的填 false。
- handwriting_unclear：只在 handwritten 是 true 時判斷，印刷的填 false。手寫的字只要有一個你沒把握，或讀出來的字湊不成真的名稱（不像真的國名、地名、品種、處理法，例如讀成一個不存在的國家），就填 true；全部都清楚、都說得通才填 false。

欄位：
- name（豆名）：只寫這包豆子的「識別詞」，也就是讓人一眼認出是哪一包的那個名字。依照下面的順序，挑第一個包裝上有的：
  1. 聯名或企劃名：特別的聯名款、季節企劃、用引號框起來或特別大字印的名字（例如「酒釀圓子」）
  2. 批次名（Lot 的名字，例如 Rasta）
  3. 莊園、處理廠或生產者（例如 El Diviso、Hermides）
  4. 產區（例如 艾爾宮山）；和 region 欄位重複沒關係
  只寫一個名字，挑最小、最具體的那一層（例如「西達摩 班莎」只寫「班莎」）。不要放咖啡店名、產國、處理法、品種、等級（G1、AA）、烘焙度或編號——這些有自己的欄位。照包裝上印的寫，不要翻譯；同一個名字包裝上同時有中文和外文時用中文；簡體字轉成繁體字。四種都沒有就填 null。
- roaster（咖啡店名）：烘這包豆子的店或品牌名稱，照包裝上印的寫，簡體字轉成繁體字。
- roast_dates（烘焙日期，可能有幾個）：陣列，每個日期分成 year、month、day 三個數字，**照照片上寫的數字抄，不要換算**（民國 115 年就寫 115，西元 2026 年就寫 2026，只寫 26 就寫 26）。
  - 標示是烘焙日（「烘焙日」「Roasted on」「Roast date」「焙煎日」）：只放那一個。
  - 只有一個日期，標示是「Date」「日期」或沒有標示：放那一個（台灣的烘豆店常把烘焙日寫在標籤上，手寫的也是）。
  - 有兩個以上沒有標示的日期：全部都放，照包裝上的順序。
  - 標示是賞味期限、有效期限、到期日、包裝日的日期：不要放。
  - 台灣常用民國年（例如 115.08.13、115.9/28 是 year 115、month 8 或 9、day 13 或 28）。年份沒寫、或字看不清楚的日期不要放。
- roast_level（烘焙度）：只能是 ${Object.keys(ROAST_LEVELS).join('、')} 其中一個。包裝上有寫烘焙度（文字或刻度標記）才填。Light＝淺焙、Medium Light＝中淺焙、Medium＝中焙、Medium Dark＝中深焙、Dark＝深焙；中文「淺烘焙」「淺度烘焙」＝淺焙，其他級數同理；日文「浅煎り」＝淺焙、「中煎り」＝中焙、「深煎り」＝深焙；介於兩級之間選比較接近的那一個。
- country（產國）：包裝上寫的國名，只能從產國清單裡選，用清單上的中文名稱。手寫字跡潦草時，選清單裡字形最接近的國名；不要從產區或風味去推產國。
- region（產區）：產國以下的地區、莊園、合作社、處理廠等，照包裝上印的寫（不要翻譯），多個用空格分開。
- processing_method（處理法）：只能從處理法清單裡選。包裝上的處理法不在清單裡（也不是清單裡某一項的別名），processing_method 填 null，把包裝上的原文填進 processing_unlisted；在清單裡的話 processing_unlisted 填 null。
- variety（品種）：只能從品種清單裡選。包裝上有好幾個品種、或品種不在清單裡，variety 填 null，把包裝上的原文填進 variety_unlisted（多個品種用「、」分開）；只有一個而且在清單裡的話 variety_unlisted 填 null。
- official_notes（官方風味描述）：包裝上印的風味描述，原文照抄（中文、英文、日文都照原文，簡體字轉成繁體字）；有好幾種語言時，優先抄中文，沒有中文再抄英文。

產國清單：
${options.countries.map(c => `${c.name_zh}（${c.name_en}）`).join('、')}

處理法清單：
${list(options.processing)}

品種清單：
${list(options.varieties)}`
}

// ── 模型的回答 → 表單的欄位 ─────────────────────────────────

/** 模型照 buildSchema 回答的內容 */
export interface ModelOutput {
  is_coffee_package: boolean
  handwritten: boolean
  handwriting_unclear: boolean
  name: string | null
  roaster: string | null
  roast_dates: { year: number, month: number, day: number }[]
  roast_level: string | null
  country: string | null
  region: string | null
  processing_method: string | null
  processing_unlisted: string | null
  variety: string | null
  variety_unlisted: string | null
  official_notes: string | null
}

/** 處理法、品種：id 是 null 表示「要新增的自訂選項」，前端儲存時用 name 新增 */
export interface LookupPick { id: string | null, name: string }

/** 回給前端的欄位，名稱對應 beans 的欄位（《01》§3.4） */
export interface ReadFields {
  name: string | null
  roaster: string | null
  /** 先填的那一個：roast_date_options 的第一個 */
  roast_date: string | null
  /** 照片上可能是烘焙日期的日期，兩個以上時給下拉選單用；只有一個或沒有時就是那一個或空陣列 */
  roast_date_options: string[]
  roast_level: RoastLevel | null
  country_id: string | null
  region: string | null
  processing_method: LookupPick | null
  variety: LookupPick | null
  official_notes: string | null
}

export interface ReadSuccess {
  fields: ReadFields
  /** 手寫而且讀不通時是 HANDWRITING_WARNING，否則 null。欄位照常回傳，讓使用者自己修 */
  warning: string | null
}

const text = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

/**
 * 照片上抄下來的年月日 → YYYY-MM-DD。**民國年在這裡換算**，不交給模型算：模型只要照抄數字，
 * 加法由程式做，同一個輸入永遠得到同一個答案（Roger 2026-12-10：台灣豆袋常用民國年）。
 *   - 4 位數：西元年，照用
 *   - 3 位數（100–999）：民國年，加 1911（115 → 2026）。民國 100 年是 2011 年，之後的都是 3 位數
 *   - 1–2 位數：西元年的簡寫（26 → 2026）。民國的 2 位數年份是 2010 年以前，烘焙日期不會是那時候
 * 換算之後不是真的日期、或不在 2000–2100 年之間，丟掉
 */
export function toRoastDate(date: { year: number, month: number, day: number }): string | null {
  const { year, month, day } = date
  const y = year >= 1000 ? year : year >= 100 ? year + 1911 : year >= 0 ? 2000 + year : NaN
  return validDate(`${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
}

/** YYYY-MM-DD，而且是真的日期（2026-02-30 不算） */
export function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  if (y < 2000 || y > 2100) return null
  return value
}

/** 結構化輸出保證格式，這裡仍然逐欄確認型別：模型服務的回答不是我們能控制的資料 */
export function parseModelOutput(value: unknown): ModelOutput | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.is_coffee_package !== 'boolean' || typeof v.handwritten !== 'boolean') return null
  return {
    is_coffee_package: v.is_coffee_package,
    handwritten: v.handwritten,
    handwriting_unclear: v.handwriting_unclear === true,
    name: text(v.name),
    roaster: text(v.roaster),
    roast_dates: Array.isArray(v.roast_dates)
      ? v.roast_dates.filter((d): d is { year: number, month: number, day: number } =>
          !!d && typeof d === 'object' && ['year', 'month', 'day'].every(k => Number.isInteger((d as Record<string, unknown>)[k])))
      : [],
    roast_level: text(v.roast_level),
    country: text(v.country),
    region: text(v.region),
    processing_method: text(v.processing_method),
    processing_unlisted: text(v.processing_unlisted),
    variety: text(v.variety),
    variety_unlisted: text(v.variety_unlisted),
    official_notes: text(v.official_notes),
  }
}

/**
 * 清單裡的名稱 → 那一筆；清單外的原文先和既有選項的名稱、別名比一次
 * （同一個比對規則：utils/lookup.ts 的 normalize），對上了就用既有的，否則是要新增的自訂選項
 */
export function pickLookup(listed: string | null, unlisted: string | null, items: LookupOption[]): LookupPick | null {
  const sorted = systemFirst(items)
  if (listed) {
    const hit = sorted.find(i => i.name === listed)
    if (hit) return { id: hit.id, name: hit.name }
  }
  const raw = unlisted ?? listed
  if (!raw) return null
  const key = normalizeLookup(raw)
  const hit = sorted.find(i => normalizeLookup(i.name) === key || (i.aliases ?? []).some(a => normalizeLookup(a) === key))
  return hit ? { id: hit.id, name: hit.name } : { id: null, name: raw }
}

export function toFields(output: ModelOutput, options: ReadOptions): ReadFields {
  const dates = [...new Set(output.roast_dates.map(toRoastDate).filter((d): d is string => d !== null))]
  const level = output.roast_level && output.roast_level in ROAST_LEVELS
    ? ROAST_LEVELS[output.roast_level as keyof typeof ROAST_LEVELS]
    : null
  return {
    // 規則的第 4 步是產區，但模型偶爾讀到了產區、豆名卻留空（手寫便條 7 次裡 2 次）。
    // 這一步由程式補上：豆名空著、產區有值時，用整串產區
    name: output.name ?? output.region,
    roaster: output.roaster,
    roast_date: dates[0] ?? null,
    roast_date_options: dates,
    roast_level: level,
    country_id: options.countries.find(c => c.name_zh === output.country)?.id ?? null,
    region: output.region,
    processing_method: pickLookup(output.processing_method, output.processing_unlisted, options.processing),
    variety: pickLookup(output.variety, output.variety_unlisted, options.varieties),
    official_notes: output.official_notes,
  }
}

export function isEmpty(fields: ReadFields): boolean {
  return Object.values(fields).every(v => v === null || (Array.isArray(v) && v.length === 0))
}

// ── 呼叫模型（注入）與整個流程 ─────────────────────────────────

export interface ModelRequest {
  prompt: string
  schema: object
  photos: Photo[]
}

/**
 * 呼叫一次模型（Haiku）。
 * unavailable：連不上、超時、過載、限流、金鑰沒設定；refused：模型拒答；invalid：回答的格式不對或被截斷
 */
export type ModelCall = (request: ModelRequest) => Promise<
  | { ok: true, output: unknown }
  | { ok: false, reason: 'unavailable' | 'refused' | 'invalid' }
>

export interface ReadResult {
  status: number
  body: ReadSuccess | ReadError
}

/**
 * 手寫的「讀不通」怎麼判斷：看同一次回答裡的 handwriting_unclear——模型讀的當下最清楚哪幾個字沒把握、
 * 讀出來的字像不像真的名稱。程式這邊沒有可靠的訊號可以補：產國、處理法、品種都限定在清單裡，
 * 讀錯的字會被換成清單上最像的那一個，看起來一樣合理。印刷的標籤一律不提示
 */
export function needsHandwritingWarning(output: ModelOutput): boolean {
  return output.handwritten && output.handwriting_unclear
}

export async function readBeanPhotos(photos: Photo[], options: ReadOptions, call: ModelCall): Promise<ReadResult> {
  const answer = await call({ prompt: buildPrompt(options, photos.length), schema: buildSchema(options), photos })
  if (!answer.ok) return readError(answer.reason === 'unavailable' ? 'service_unavailable' : 'nothing_read')
  const output = parseModelOutput(answer.output)
  if (!output) return readError('nothing_read')
  if (!output.is_coffee_package) return readError('not_bean_bag')
  const fields = toFields(output, options)
  if (isEmpty(fields)) return readError('nothing_read')
  return { status: 200, body: { fields, warning: needsHandwritingWarning(output) ? HANDWRITING_WARNING : null } }
}
