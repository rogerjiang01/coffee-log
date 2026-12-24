// 拍豆袋自動填欄位（V2）：伺服器端的判讀邏輯。
//
//   POST /api/bean-photo/read（server/api/bean-photo/read.post.ts）
//   照片（1 到 MAX_PHOTOS 張，同一包豆子的不同面）→ 豆子表單的欄位
//
// 流程：
//   1. 所有照片放進同一次呼叫，只用 Haiku（2026-12-10 Roger：不用 Sonnet，手寫的也由 Haiku 盡量讀）。
//      同一次回答裡順便判斷「主要資訊是不是手寫的」
//   2. 手寫的一律在欄位之外附一句提示（BEAN_PHOTO_HANDWRITING_NOTICE），讓使用者檢查各欄位
//   3. 對應到表單的選項：產國、烘焙度、處理法、品種。處理法與品種對不上現有選項時回傳成
//      「要新增的自訂選項」（id 是 null），**這裡不寫進資料庫**，由前端在儲存時新增
//   4. 讀不出來的欄位一律 null，不猜
//
// 驗證過程與準確率：scripts/bean-photo-eval/（PR #1）、project 檔案 bean-photo-eval/報告-第二版指示.md。
//
// 這個檔案不碰 h3、Supabase 與 Anthropic SDK：呼叫模型的那一段由呼叫端注入
// （server/utils/beanPhotoReadClaude.ts），才能在 Node 裡測（tests/unit/bean-photo-read.test.ts）。

import { normalize as normalizeLookup } from '../../utils/lookup.ts'
import {
  BEAN_PHOTO_ERRORS, BEAN_PHOTO_HANDWRITING_NOTICE, type BeanPhotoAction, type BeanPhotoErrorReason,
} from '../../utils/beanPhotoMessages.ts'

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

// ── 錯誤 ───────────────────────────────────────────────

/**
 * 訊息與按鈕定義在 utils/beanPhotoMessages.ts（前端共用）。
 * reason 給前端分流用（不顯示），message 直接顯示，action 是要配的按鈕
 */
export type ReadErrorReason = Exclude<BeanPhotoErrorReason, 'offline'>

export const READ_ERRORS: Record<ReadErrorReason, { status: number, message: string, action: BeanPhotoAction | null }> = (() => {
  const { offline: _offline, ...server } = BEAN_PHOTO_ERRORS
  return server
})()

export interface ReadError {
  error: { reason: ReadErrorReason, message: string, action: BeanPhotoAction | null }
}

export function readError(reason: ReadErrorReason): { status: number, body: ReadError } {
  const { status, message, action } = READ_ERRORS[reason]
  return { status, body: { error: { reason, message, action } } }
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

// ── 每日上限（《01》§16） ─────────────────────────────

/**
 * record_bean_photo_read() 的結果 → 能不能呼叫模型。null 是可以。
 * **函式出錯時不放行**：放行的話，資料庫一出問題就等於沒有上限。只有明確的 true 才放行
 */
export function quotaReason(result: { data: unknown, error: unknown }): ReadErrorReason | null {
  if (result.error) return 'service_unavailable'
  if (result.data === true) return null
  return result.data === false ? 'daily_limit' : 'service_unavailable'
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

/** 風味標籤：系統內建＋使用者自己建的（flavor_tags），翻譯官方風味描述時用這些詞 */
export interface FlavorTag { name: string, category: string | null, user_id: string | null }

/** 這位使用者填過的產區與咖啡店名（已去掉重複，新的在前）。比對到同一個地點、同一家店時用他的寫法 */
export interface ReadHistory {
  regions: { region: string, country: string | null }[]
  roasters: string[]
}

export interface ReadOptions {
  countries: Country[]
  processing: LookupOption[]
  varieties: LookupOption[]
  flavorTags: FlavorTag[]
  history: ReadHistory
}

/**
 * 最多看這位使用者最近幾支豆子（範例資料不算）。2026-12-11 Roger：只取不重複的值、設上限。
 * 200 支豆子的產區與店名去重之後大約幾十個詞，加在指示裡是幾百個 token（Haiku 每張多約 NT$0.001）
 */
export const HISTORY_LIMIT = 200

/** 豆子（最近的在前）→ 不重複的產區與店名。比對不分大小寫、前後空白 */
export function buildHistory(
  beans: { region: string | null, roaster: string | null, country_id: string | null }[],
  countries: Country[],
): ReadHistory {
  const key = (s: string) => s.normalize('NFKC').trim().toLowerCase()
  const regions: ReadHistory['regions'] = []
  const roasters: string[] = []
  const seenRegion = new Set<string>()
  const seenRoaster = new Set<string>()
  for (const bean of beans.slice(0, HISTORY_LIMIT)) {
    const region = bean.region?.trim()
    if (region && !seenRegion.has(key(region))) {
      seenRegion.add(key(region))
      regions.push({ region, country: countries.find(c => c.id === bean.country_id)?.name_zh ?? null })
    }
    const roaster = bean.roaster?.trim()
    if (roaster && !seenRoaster.has(key(roaster))) {
      seenRoaster.add(key(roaster))
      roasters.push(roaster)
    }
  }
  return { regions, roasters }
}

/** 系統內建的排前面：同名時對應到系統的那一筆 */
const systemFirst = (items: LookupOption[]) =>
  [...items].sort((a, b) => Number(a.user_id !== null) - Number(b.user_id !== null))

const uniqueNames = (items: LookupOption[]) => [...new Set(systemFirst(items).map(i => i.name))]

// ── 給模型的指示與輸出格式 ─────────────────────────────────

/**
 * 改了指示就加一。v1、v2 是驗證腳本用的（scripts/bean-photo-eval/prompt.mjs），
 * v3 是第一版 API：豆名只寫識別詞、多張照片、兩個日期都回傳、判斷手寫與是不是豆袋。
 * v4（2026-12-11）：外文豆袋的語言處理（Roger 12-10 的 7 條與 12-11 的補充）——
 * 選項對應到中文、產區與店名先比對使用者填過的、官方風味描述翻成正體中文並用風味標籤的詞、
 * 片假名拼的外國名稱還原成拉丁字母、簡體轉正體與台灣用語、不確定的保留原文
 */
export const PROMPT_VERSION = 6
// v5（2026-12-11）：配方豆——回答類型（single／blend）與一份產地清單（每一筆：產國、產區、處理法、品種、莊園）；
// 配方的豆名保留 Blend／配方這類字，沒有配方名時由程式用產國組成
// v6（2026-12-11，Roger 審 PR #4）：類型改由程式判斷（beanTypeOf）。模型只抄包裝上的配方字樣（blend_word），
// 拿掉「同一個產國的兩個以上的產區」：單品的產區常寫兩層（西達摩 班莎、Guji Gelena），會被誤判成配方

/** beans.bean_type。由程式判斷（beanTypeOf），模型不回答類型 */
export type BeanType = 'single_origin' | 'blend'

const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] })

export function buildSchema(options: ReadOptions) {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'is_coffee_package', 'handwritten', 'blend_word',
      'name', 'roaster', 'roast_dates', 'roast_level', 'origins', 'official_notes',
    ],
    properties: {
      is_coffee_package: { type: 'boolean' },
      handwritten: { type: 'boolean' },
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
      blend_word: nullable({ type: 'string' }),
      // 包裝上的每一個產地一筆，照包裝上的順序（單品通常一筆，配方好幾筆，包裝上沒寫就是空陣列）
      origins: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['country', 'region', 'processing_method', 'processing_unlisted', 'variety', 'variety_unlisted', 'estate'],
          properties: {
            country: nullable({ type: 'string', enum: options.countries.map(c => c.name_zh) }),
            region: nullable({ type: 'string' }),
            processing_method: nullable({ type: 'string', enum: uniqueNames(options.processing) }),
            processing_unlisted: nullable({ type: 'string' }),
            variety: nullable({ type: 'string', enum: uniqueNames(options.varieties) }),
            variety_unlisted: nullable({ type: 'string' }),
            estate: nullable({ type: 'string' }),
          },
        },
      },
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

const flavorList = (tags: FlavorTag[]) => {
  const seen = new Set<string>()
  const groups = new Map<string, string[]>()
  for (const tag of [...tags].sort((a, b) => Number(a.user_id !== null) - Number(b.user_id !== null))) {
    if (seen.has(tag.name)) continue
    seen.add(tag.name)
    const group = tag.category ?? '其他'
    groups.set(group, [...(groups.get(group) ?? []), tag.name])
  }
  return [...groups].map(([group, names]) => `${group}：${names.join('、')}`).join('\n')
}

const historyRegions = (history: ReadHistory) => history.regions.length
  ? history.regions.map(r => (r.country ? `${r.region}（${r.country}）` : r.region)).join('\n')
  : '（沒有）'

const historyRoasters = (history: ReadHistory) => history.roasters.length
  ? history.roasters.join('\n')
  : '（沒有）'

export function buildPrompt(options: ReadOptions, photoCount: number) {
  const photos = photoCount > 1
    ? `這 ${photoCount} 張照片是同一包咖啡豆的不同面（例如正面和背面的標籤）。把所有照片上的資訊合起來`
    : '這是一張咖啡豆包裝的照片。讀出包裝上的資訊'
  return `${photos}，填進一張豆子表單，以 JSON 回答。

最重要的規則：只填照片上看得到的東西。讀不出來、看不清楚、包裝上沒寫的欄位一律填 null（roast_dates 填空陣列），不要猜、不要用常識補（例如不要因為是衣索比亞就填水洗）。

先判斷兩件事：
- is_coffee_package：照片上是不是咖啡豆的包裝（豆袋、罐子、盒子，或貼在上面的標籤）。不是的話填 false，其他欄位都填 null。
- handwritten：豆名、日期、產區這些主要資訊是不是手寫的（例如手寫的標籤、貼紙上的手寫字）。印刷的填 false。
- blend_word（配方字樣）：包裝上出現「Blend」「配方」「ブレンド」「综合」「綜合」「拼配」其中一個（大小寫不拘）時，照包裝上的原文抄那個字；都沒有就填 null。不要因為產地很多、或產區寫了兩層就填。

語言（包裝可能是中文、英文、日文、簡體中文或其他語言；這個表單給台灣的使用者用）：
- 簡體字一律轉成正體字，用詞改成台灣用語（例如 日晒 → 日曬、埃塞俄比亚 → 衣索比亞、哥伦比亚 → 哥倫比亞、拼配 → 配方）。
- 用片假名等非拉丁字母拼寫的外國名稱（人名、莊園、處理廠、批次、聯名名、產區），還原成原本的拉丁字母寫法（例如 エル・ディビソ → El Diviso、ウイラ → Huila、ゲシャ・ビレッジ → Gesha Village）。日文漢字照原樣寫（例如 焙煎所 不改）。
- 不確定原本的拼法、不確定怎麼翻的，一律照包裝上印的保留原文，不要猜、不要自己創造譯名。

欄位：
- name（豆名）：只寫這包豆子的「識別詞」，也就是讓人一眼認出是哪一包的那個名字。依照下面的順序，挑第一個包裝上有的：
  1. 聯名或企劃名：特別的聯名款、季節企劃、用引號框起來或特別大字印的名字（例如「酒釀圓子」）；配方豆的配方名也算，**照包裝上印的寫，保留「Blend」「配方」「ブレンド」這類字**（例如 SPECIAL BLEND 就寫 SPECIAL BLEND、West Coast Blend 就寫 West Coast Blend）；簡體「拼配」照上面的語言規則改成「配方」（例如 西海岸拼配 → 西海岸配方）
  2. 批次名（Lot 的名字，例如 Rasta）
  3. 莊園、處理廠或生產者（例如 El Diviso、Hermides）
  4. 產區（例如 艾爾宮山）；和 region 欄位重複沒關係
  配方豆（有配方字樣，或列出兩個以上不同的產國）只看第 1 種：包裝上沒有配方名就填 null，不要用批次、莊園或產區當豆名（程式會用產國組成豆名）。
  只寫一個名字，挑最小、最具體的那一層（例如「西達摩 班莎」只寫「班莎」）。不要放咖啡店名、產國、處理法、品種、等級（G1、AA）、烘焙度或編號——這些有自己的欄位。照包裝上印的寫，不要翻譯；同一個名字包裝上同時有中文和外文時用中文；片假名拼的外國名稱照上面的規則還原成拉丁字母；簡體字轉成正體字。四種都沒有就填 null。
- roaster（咖啡店名）：烘這包豆子的店或品牌名稱，只寫店名本身，不加標語、副標或成立年份（例如 FLAVOR MUSEUM、自家焙煎、ESTD 2013）。先看下面「這位使用者填過的咖啡店名」：包裝上的店和清單裡的某一家**確定是同一家店**（例如清單寫中文店名、包裝印的是同一家店的英文或日文名稱），就一字不差照清單的寫法填。對不到、或不確定是不是同一家，照包裝上印的原文寫（不翻譯、片假名不還原；簡體字轉成正體字）。
- roast_dates（烘焙日期，可能有幾個）：陣列，每個日期分成 year、month、day 三個數字，**照照片上寫的數字抄，不要換算**（民國 115 年就寫 115，西元 2026 年就寫 2026，只寫 26 就寫 26）。
  - 標示是烘焙日（「烘焙日」「Roasted on」「Roast date」「焙煎日」「烘焙日期」）：只放那一個。
  - 只有一個日期，標示是「Date」「日期」或沒有標示：放那一個（台灣的烘豆店常把烘焙日寫在標籤上，手寫的也是）。
  - 有兩個以上沒有標示的日期：全部都放，照包裝上的順序。
  - 標示是賞味期限、有效期限、到期日、包裝日、生產日期、保質期的日期：不要放（日文「賞味期限」、簡體「保质期」也一樣）。
  - 台灣常用民國年（例如 115.08.13、115.9/28 是 year 115、month 8 或 9、day 13 或 28）。年份沒寫、或字看不清楚的日期不要放。
- roast_level（烘焙度）：只能是 ${Object.keys(ROAST_LEVELS).join('、')} 其中一個。包裝上有寫烘焙度（文字或刻度標記）才填。Light＝淺焙、Medium Light＝中淺焙、Medium＝中焙、Medium Dark＝中深焙、Dark＝深焙；中文「淺烘焙」「淺度烘焙」「浅烘」＝淺焙，其他級數同理；日文「浅煎り」「浅焙煎」＝淺焙、「中浅煎り」＝中淺焙、「中煎り」＝中焙、「中深煎り」＝中深焙、「深煎り」＝深焙；介於兩級之間選比較接近的那一個。
- origins（產地）：包裝上的每一個產地一筆，**照包裝上的順序**。單品通常只有一筆；配方豆每個產地一筆（例如「衣索比亞 日曬＋巴西 Fazenda Um Mundo Novo」是兩筆）。同一個產國寫了兩層產區（例如 Ethiopia Sidama Bensa、Guji Gelena）是**一筆**，兩層都放進 region。**只放包裝上有寫的產地**：包裝上一個產地都沒寫（例如只有配方名），填空陣列，不要從豆名、風味或常識推產地。每一筆的欄位：
  - country（產國）：包裝上寫的國名（任何語言，例如 エチオピア、Ethiopia、埃塞俄比亚 都是衣索比亞），只能從產國清單裡選，用清單上的中文名稱。包裝上沒寫這個產地的國名就填 null（不要從產區或風味去推）。手寫字跡潦草時，選清單裡字形最接近的國名。
  - region（產區）：產國以下的地區（例如 耶加雪菲、薇拉），多個用空格分開。不要放國名，也不要放莊園、處理廠、合作社、生產者（放 estate）。照這個順序決定寫法：
    1. 先看下面「這位使用者填過的產區」：包裝上的地點和清單裡的某一個**確定是同一個地點**（不同語言、不同拼法也算），就一字不差照清單的寫法填。
    2. 對不到的話，包裝印的是中文就照寫（簡體轉正體）；印的是外文，這個地名在台灣有通用的中文譯名（咖啡店和豆單上普遍使用的那一個，例如 Yirgacheffe → 耶加雪菲、Huila → 薇拉、Guji → 古吉）才翻成中文。好幾個地名時逐一判斷（例如 Guji Gelena → 古吉 Gelena）。
    3. 沒有通用中文譯名的，用該地原本的拉丁字母名稱（片假名照上面的規則還原，例如 ウイラ → Huila），不要自己創造中文譯名。
    4. 還原不出來、不確定的，照包裝上印的保留。
  - estate（莊園）：這個產地的莊園、處理廠、合作社或生產者（例如 Fazenda Um Mundo Novo、El Diviso），多個用空格分開。寫法同 region 的 3、4（拉丁字母原名，不自己翻譯）。沒有就填 null。
  - processing_method（處理法）：只能從處理法清單裡選（任何語言都對應到清單的中文名稱，例如 ウォッシュト、Washed、水洗 都是水洗；ナチュラル、Natural、日晒 都是日曬）。這個產地的處理法不在清單裡（也不是清單裡某一項的別名）、或有好幾種時，processing_method 填 null，把包裝上的寫法填進 processing_unlisted（多個用「、」分開；包裝上同時有中文和外文時用中文；簡體轉正體、片假名拼的外文還原成拉丁字母，不確定就照原文）；在清單裡的話 processing_unlisted 填 null。
  - variety（品種）：只能從品種清單裡選（任何語言都對應到清單的中文名稱，例如 ゲイシャ、Geisha、瑰夏 都是清單裡的 Gesha 藝伎）。這個產地有好幾個品種、或品種不在清單裡，variety 填 null，把包裝上的寫法填進 variety_unlisted（多個品種用「、」分開；包裝上同時有中文和外文時用中文；簡體轉正體、片假名拼的外文還原成拉丁字母，不確定就照原文）；只有一個而且在清單裡的話 variety_unlisted 填 null。
- official_notes（官方風味描述）：包裝上印的風味描述，翻成正體中文（台灣用語）。有好幾種語言時，以中文那一段為準。翻譯時盡量用下面「風味標籤的詞」（例如 citrus → 柑橘、berry → 莓果、floral → 花香、tea-like → 茶感）；清單裡沒有對應的詞，用一般的正體中文說法（例如 jasmine → 茉莉花、bergamot → 佛手柑）；不確定怎麼翻的詞保留原文。照包裝上的順序，用「、」分開；包裝上是一句話的就翻成一句話。

產國清單：
${options.countries.map(c => `${c.name_zh}（${c.name_en}）`).join('、')}

處理法清單：
${list(options.processing)}

品種清單：
${list(options.varieties)}

風味標籤的詞（依類別）：
${flavorList(options.flavorTags)}

這位使用者填過的產區（括號裡是他填的產國）：
${historyRegions(options.history)}

這位使用者填過的咖啡店名：
${historyRoasters(options.history)}`
}

// ── 模型的回答 → 表單的欄位 ─────────────────────────────────

/** 模型照 buildSchema 回答的內容 */
export interface ModelOutput {
  is_coffee_package: boolean
  handwritten: boolean
  name: string | null
  roaster: string | null
  roast_dates: { year: number, month: number, day: number }[]
  roast_level: string | null
  /** 包裝上的配方字樣（原文），沒有是 null。類型由程式判斷：beanTypeOf */
  blend_word: string | null
  origins: ModelOrigin[]
  official_notes: string | null
}

/** 模型回答的一個產地 */
export interface ModelOrigin {
  country: string | null
  region: string | null
  processing_method: string | null
  processing_unlisted: string | null
  variety: string | null
  variety_unlisted: string | null
  estate: string | null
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
  /** 單品或配方。單品的欄位從 origins 的第一筆填，配方的每一筆是一組組成（前端，utils/beanPhotoFill.ts） */
  bean_type: BeanType
  /** 包裝上的產地，照包裝上的順序。一個欄位都沒有的產地不列 */
  origins: ReadOrigin[]
  official_notes: string | null
}

export interface ReadOrigin {
  country_id: string | null
  region: string | null
  processing_method: LookupPick | null
  variety: LookupPick | null
  /** 莊園、處理廠、合作社、生產者 */
  estate: string | null
}

export interface ReadSuccess {
  fields: ReadFields
  /** 照片含手寫文字時是 BEAN_PHOTO_HANDWRITING_NOTICE，否則 null。欄位照常回傳 */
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
    name: text(v.name),
    roaster: text(v.roaster),
    roast_dates: Array.isArray(v.roast_dates)
      ? v.roast_dates.filter((d): d is { year: number, month: number, day: number } =>
          !!d && typeof d === 'object' && ['year', 'month', 'day'].every(k => Number.isInteger((d as Record<string, unknown>)[k])))
      : [],
    roast_level: text(v.roast_level),
    blend_word: text(v.blend_word),
    origins: Array.isArray(v.origins)
      ? v.origins.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object').map(o => ({
          country: text(o.country),
          region: text(o.region),
          processing_method: text(o.processing_method),
          processing_unlisted: text(o.processing_unlisted),
          variety: text(o.variety),
          variety_unlisted: text(o.variety_unlisted),
          estate: text(o.estate),
        }))
      : [],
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
  const read = output.origins.map(o => ({
    country_id: options.countries.find(c => c.name_zh === o.country)?.id ?? null,
    region: o.region,
    processing_method: pickLookup(o.processing_method, o.processing_unlisted, options.processing),
    variety: pickLookup(o.variety, o.variety_unlisted, options.varieties),
    estate: o.estate,
  })).filter(o => o.country_id || o.region || o.processing_method || o.variety || o.estate)
  const beanType = beanTypeOf(output.blend_word, read)
  const origins = beanType === 'single_origin' ? mergeSingleOrigin(read) : read
  return {
    name: output.name ?? fallbackName(beanType, origins, options.countries),
    roaster: output.roaster,
    roast_date: dates[0] ?? null,
    roast_date_options: dates,
    roast_level: level,
    bean_type: beanType,
    origins,
    official_notes: output.official_notes,
  }
}

/** 配方字樣（大小寫不拘）。模型抄了清單外的字（例如 Mix）不算 */
export const BLEND_WORDS = ['blend', '配方', 'ブレンド', '综合', '綜合', '拼配'] as const

/**
 * 配方的依據只有兩個（Roger 2026-12-11 審 PR #4）：包裝上有配方字樣，或列出兩個以上不同的產國。
 * 同一個產國的好幾個產區不算：單品的產區常寫兩層（西達摩 班莎、Guji Gelena），會被誤判成配方
 */
export function beanTypeOf(blendWord: string | null, origins: ReadOrigin[]): BeanType {
  const word = blendWord?.toLowerCase() ?? ''
  if (BLEND_WORDS.some(w => word.includes(w))) return 'blend'
  const countries = new Set(origins.map(o => o.country_id).filter(Boolean))
  return countries.size >= 2 ? 'blend' : 'single_origin'
}

/**
 * 判成單品、模型卻把產地拆成好幾筆（例如 Sidama、Bensa 各一筆）時併成一筆，不然第二筆的產區會不見：
 * 產區、莊園照順序用空格接起來（重複的不寫兩次），產國、處理法、品種用第一個有值的
 */
export function mergeSingleOrigin(origins: ReadOrigin[]): ReadOrigin[] {
  if (origins.length <= 1) return origins
  const join = (values: (string | null)[]) => joinParts(...new Set(values.map(v => v?.trim()).filter(Boolean)))
  return [{
    country_id: origins.find(o => o.country_id)?.country_id ?? null,
    region: join(origins.map(o => o.region)),
    processing_method: origins.find(o => o.processing_method)?.processing_method ?? null,
    variety: origins.find(o => o.variety)?.variety ?? null,
    estate: join(origins.map(o => o.estate)),
  }]
}

/**
 * 豆名空著時由程式補：
 *   單品  規則的第 4 步是產區，但模型偶爾讀到了產區、豆名卻留空（手寫便條 7 次裡 2 次）。
 *         用第一個產地的產區加莊園（和填進產區欄位的是同一串）
 *   配方  包裝上沒有配方名時，用產國組成豆名（Roger 2026-12-11）：「衣索比亞＋巴西」。
 *         一個產國都沒有（例如只寫了配方名以外的東西）就留空，不猜
 */
export function fallbackName(beanType: BeanType, origins: ReadOrigin[], countries: Country[]): string | null {
  if (beanType === 'blend') {
    const names = [...new Set(origins.map(o => countries.find(c => c.id === o.country_id)?.name_zh).filter((n): n is string => !!n))]
    return names.length ? names.join('＋') : null
  }
  const first = origins[0]
  return first ? joinParts(first.region, first.estate) : null
}

/** 用空格把幾段接起來，空的跳過；全部都空是 null */
export function joinParts(...parts: (string | null | undefined)[]): string | null {
  const joined = parts.map(p => p?.trim() ?? '').filter(Boolean).join(' ')
  return joined || null
}

export function isEmpty(fields: ReadFields): boolean {
  // 類型一定有值，不算讀到東西
  const { bean_type: _type, ...rest } = fields
  return Object.values(rest).every(v => v === null || (Array.isArray(v) && v.length === 0))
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

export async function readBeanPhotos(photos: Photo[], options: ReadOptions, call: ModelCall): Promise<ReadResult> {
  const answer = await call({ prompt: buildPrompt(options, photos.length), schema: buildSchema(options), photos })
  if (!answer.ok) return readError(answer.reason === 'unavailable' ? 'service_unavailable' : 'nothing_read')
  const output = parseModelOutput(answer.output)
  if (!output) return readError('nothing_read')
  if (!output.is_coffee_package) return readError('not_bean_bag')
  const fields = toFields(output, options)
  if (isEmpty(fields)) return readError('nothing_read')
  return { status: 200, body: { fields, warning: output.handwritten ? BEAN_PHOTO_HANDWRITING_NOTICE : null } }
}
