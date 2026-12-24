// 拍豆袋自動填欄位：伺服器端的判讀流程（server/utils/beanPhotoRead.ts）。
//
// 模型的呼叫換成假的（照劇本回答），驗：照片的檢查、只呼叫 Haiku 一次、手寫的提示、每個錯誤配的按鈕、
// 選項的對應（含「要新增的自訂選項」）、兩個日期、讀不出來時留空，以及寫給使用者看的錯誤訊息。
// 真的模型跑出來的結果用 scripts/bean-photo-read/try.mjs 看（要金鑰、會花錢，不在 pnpm test 裡）。

import { createReport } from '../helpers/report.mjs'
import {
  HISTORY_LIMIT, MAX_PHOTOS, MAX_TOTAL_BYTES, READ_ERRORS, buildHistory, buildPrompt, buildSchema, checkPhotos, fallbackName, isEmpty, parseModelOutput, pickLookup, quotaReason, readError,
  beanTypeOf, readBeanPhotos, sniffPhotoType, toFields, toRoastDate, validDate,
  type ModelCall, type ModelOrigin, type ModelOutput, type Photo, type ReadOptions, type ReadOrigin,
} from '../../server/utils/beanPhotoRead.ts'
import { BEAN_PHOTO_ACTION_LABELS, BEAN_PHOTO_ERRORS, BEAN_PHOTO_HANDWRITING_NOTICE } from '../../utils/beanPhotoMessages.ts'

const JPEG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10])
const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0])
const WEBP = new Uint8Array([...'RIFF'].map(c => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map(c => c.charCodeAt(0))))
const GIF = new Uint8Array([...'GIF89a'].map(c => c.charCodeAt(0)))
// iPhone 的 HEIC：…ftypheic
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...[...'ftypheic'].map(c => c.charCodeAt(0))])

const OPTIONS: ReadOptions = {
  countries: [
    { id: 'c-co', name_zh: '哥倫比亞', name_en: 'Colombia' },
    { id: 'c-et', name_zh: '衣索比亞', name_en: 'Ethiopia' },
  ],
  processing: [
    { id: 'p-washed', name: '水洗', aliases: ['Washed'], user_id: null },
    { id: 'p-natural', name: '日曬', aliases: ['Natural'], user_id: null },
    { id: 'p-mine', name: '全水洗', aliases: [], user_id: 'u1' },
    // 使用者自己也建了一個「日曬」：同名時要對應到系統的那一筆
    { id: 'p-mine-natural', name: '日曬', aliases: [], user_id: 'u1' },
  ],
  varieties: [
    { id: 'v-gesha', name: '藝伎', aliases: ['Gesha', 'Geisha'], user_id: null },
  ],
  flavorTags: [
    { name: '柑橘', category: '酸質', user_id: null },
    { name: '花香', category: '風味', user_id: null },
    { name: '烏龍茶', category: '風味', user_id: 'u1' },
    { name: '柑橘', category: '酸質', user_id: 'u1' },
  ],
  history: {
    regions: [{ region: '薇拉', country: '哥倫比亞' }, { region: 'Guji', country: null }],
    roasters: ['山鳥咖啡'],
  },
}

const EMPTY: ModelOutput = {
  is_coffee_package: true, handwritten: false,
  name: null, roaster: null, roast_dates: [], roast_level: null, blend_word: null, origins: [], official_notes: null,
}

const out = (fields: Partial<ModelOutput>): ModelOutput => ({ ...EMPTY, ...fields })

const NO_ORIGIN: ModelOrigin = {
  country: null, region: null, processing_method: null, processing_unlisted: null, variety: null, variety_unlisted: null, estate: null,
}
const origin = (fields: Partial<ModelOrigin>): ModelOrigin => ({ ...NO_ORIGIN, ...fields })
const NO_READ_ORIGIN: ReadOrigin = { country_id: null, region: null, processing_method: null, variety: null, estate: null }

/** 照劇本回答的假模型，記下被呼叫的次數 */
function script(answer: Awaited<ReturnType<ModelCall>>) {
  const calls: { photos: number, prompt: string }[] = []
  const call: ModelCall = async (request) => {
    calls.push({ photos: request.photos.length, prompt: request.prompt })
    return answer
  }
  return { call, calls }
}

const ok = (output: unknown) => ({ ok: true as const, output })
const photo: Photo = { bytes: JPEG, type: 'image/jpeg' }

export default async function run() {
  const r = createReport('拍豆袋自動填欄位（伺服器端）')

  r.section('照片：看檔案開頭判斷格式，不信瀏覽器給的類型')
  r.check(sniffPhotoType(JPEG) === 'image/jpeg', 'JPEG')
  r.check(sniffPhotoType(PNG) === 'image/png', 'PNG')
  r.check(sniffPhotoType(WEBP) === 'image/webp', 'WebP')
  r.check(sniffPhotoType(GIF) === 'image/gif', 'GIF')
  r.check(sniffPhotoType(HEIC) === null, 'HEIC：不收（模型讀不了，前端要先轉）')
  r.check(sniffPhotoType(new TextEncoder().encode('<svg onload=alert(1)>')) === null, '假裝成圖片的文字檔：不收')
  r.check(sniffPhotoType(new Uint8Array()) === null, '空檔案：不收')

  r.section('照片：張數與大小')
  r.check('photos' in checkPhotos([{ bytes: JPEG }, { bytes: PNG }]), '兩張（正面＋背面）：收')
  r.check(JSON.stringify(checkPhotos([])) === '{"reason":"no_photo"}', '沒有照片：no_photo')
  r.check(JSON.stringify(checkPhotos([{ bytes: new Uint8Array() }])) === '{"reason":"no_photo"}', '空的檔案：no_photo')
  r.check(JSON.stringify(checkPhotos(Array.from({ length: MAX_PHOTOS + 1 }, () => ({ bytes: JPEG })))) === '{"reason":"too_many_photos"}',
    `超過 ${MAX_PHOTOS} 張：too_many_photos`)
  r.check('photos' in checkPhotos(Array.from({ length: MAX_PHOTOS }, () => ({ bytes: JPEG }))), `剛好 ${MAX_PHOTOS} 張：收`)
  const big = new Uint8Array(MAX_TOTAL_BYTES + 1); big.set(JPEG)
  r.check(JSON.stringify(checkPhotos([{ bytes: big }])) === '{"reason":"photo_too_large"}', '加起來超過 4 MB：photo_too_large')
  r.check(JSON.stringify(checkPhotos([{ bytes: JPEG }, { bytes: HEIC }])) === '{"reason":"unsupported_photo"}', '其中一張是 HEIC：unsupported_photo')

  r.section('錯誤訊息：系統陳述的口吻，沒有錯誤代碼')
  // 只允許 JPEG、PNG、MB 這三個英文詞；口語、擬人的寫法（「了」「啦」「我們」「你」）不出現
  const systemTone = (m: string) => !/[A-Za-z]/.test(m.replace(/\b(JPEG|PNG|MB)\b/g, ''))
    && !/\d{3}|錯誤代碼|伺服器|API|模型|AI/.test(m) && !/了|啦|喔|吧|我們|你/.test(m) && m.endsWith('。')
  for (const [reason, { message }] of Object.entries(BEAN_PHOTO_ERRORS)) r.check(systemTone(message), `${reason}：「${message}」`)
  r.check(systemTone(BEAN_PHOTO_HANDWRITING_NOTICE), `手寫提示：「${BEAN_PHOTO_HANDWRITING_NOTICE}」`)
  r.check(!/gif|webp|heic/i.test(BEAN_PHOTO_ERRORS.unsupported_photo.message), '格式訊息只寫使用者認得的 JPEG、PNG（伺服器另外收的 WebP、GIF 不寫）')
  r.check(BEAN_PHOTO_ERRORS.too_many_photos.message.includes(`${MAX_PHOTOS} 張`), '張數訊息和實際上限一致')
  r.check(BEAN_PHOTO_ERRORS.photo_too_large.message.includes(`${MAX_TOTAL_BYTES / 1_000_000} MB`), '大小訊息和實際上限一致')
  r.check(!systemTone('照片太大了，請換一張再試一次。') && !systemTone('Error 503：請稍後再試。') && !systemTone('我們讀不了你的照片。'),
    '反例：口語、錯誤代碼、擬人的寫法會被抓到')

  r.section('每個錯誤配一個按鈕：連線類「重試」，照片類「重新拍攝」')
  const actionOf = (reason: keyof typeof BEAN_PHOTO_ERRORS) => BEAN_PHOTO_ERRORS[reason].action
  r.check(actionOf('offline') === 'retry' && actionOf('service_unavailable') === 'retry', '離線、辨識服務無法使用：重試')
  r.check(actionOf('not_bean_bag') === 'retake' && actionOf('nothing_read') === 'retake', '未偵測到豆袋、無法辨識文字：重新拍攝')
  r.check(['unsupported_photo', 'photo_too_large', 'too_many_photos', 'no_photo'].every(k => actionOf(k as never) === 'retake'),
    '照片的防護（格式、大小、張數、沒收到）：重新拍攝')
  r.check(actionOf('not_signed_in') === null, '登入逾時：不配按鈕（app 的登入檢查會帶到登入頁）')
  r.check(actionOf('daily_limit') === null, '達到每日上限：不配按鈕')
  r.check(BEAN_PHOTO_ACTION_LABELS.retry === '重試' && BEAN_PHOTO_ACTION_LABELS.retake === '重新拍攝', '按鈕文字')
  r.check(!('offline' in READ_ERRORS), '離線只有前端用，伺服器不回')
  r.check(BEAN_PHOTO_ERRORS.offline.message === '無法連線，請確認網路後重試。', '離線的訊息定義在共用的檔案裡')

  r.section('每日上限：只有資料庫明確說可以才放行')
  r.check(quotaReason({ data: true, error: null }) === null, 'true：放行')
  r.check(quotaReason({ data: false, error: null }) === 'daily_limit', 'false：daily_limit')
  r.check(quotaReason({ data: null, error: { code: 'PGRST202' } }) === 'service_unavailable', '函式出錯（例如 migration 還沒推）：service_unavailable')
  r.check(quotaReason({ data: true, error: { code: 'x' } }) === 'service_unavailable', '有錯誤就不放行，不管 data 是什麼')
  r.check(quotaReason({ data: null, error: null }) === 'service_unavailable', '沒有錯誤也沒有結果：不放行')
  {
    const { status, body } = readError('daily_limit')
    r.check(status === 429 && body.error.action === null, '狀態碼 429、沒有按鈕')
    r.check(body.error.message === '今日的影像辨識次數已達 15 次上限，請手動填寫欄位，或於明日再試。', '訊息')
  }

  r.section('給模型的指示')
  const prompt1 = buildPrompt(OPTIONS, 1)
  const prompt2 = buildPrompt(OPTIONS, 2)
  r.check(prompt2.includes('這 2 張照片是同一包咖啡豆的不同面') && !prompt1.includes('張照片是同一包'), '多張照片時說明是同一包的不同面')
  r.check(/不要放咖啡店名、產國/.test(prompt1), '豆名：不放店名與產國')
  r.check(/聯名或企劃名[\s\S]*批次名[\s\S]*莊園、處理廠或生產者[\s\S]*產區/.test(prompt1), '豆名：識別詞的優先順序 聯名 → 批次 → 莊園 → 產區')
  r.check(prompt1.includes('照照片上寫的數字抄，不要換算'), '日期：模型只抄數字，民國年由程式換算')
  r.check(prompt1.includes('有兩個以上沒有標示的日期：全部都放'), '兩個日期都回傳')
  {
    const processingSection = prompt1.slice(prompt1.indexOf('處理法清單：'), prompt1.indexOf('品種清單：'))
    r.check(processingSection.includes('全水洗') && processingSection.split('日曬').length === 2, '使用者自建的處理法也在清單裡，同名的只列一次')
  }
  const schema = buildSchema(OPTIONS) as { properties: Record<string, { anyOf?: { enum?: string[] }[] }>, required: string[] }
  {
    const originProps = (schema.properties.origins as unknown as { items: { properties: Record<string, { anyOf?: { enum?: string[] }[] }> } }).items.properties
    r.check(JSON.stringify(originProps.processing_method!.anyOf![0]!.enum) === '["水洗","日曬","全水洗"]', '處理法的選項不重複（結構化輸出的 enum 不能重複）')
  }
  r.check(schema.required.includes('blend_word') && schema.required.includes('origins') && !('bean_type' in schema.properties),
    '回答配方字樣與一份產地清單；類型由程式判斷，模型不回答（指示 v6）')
  r.check(schema.required.includes('handwritten') && schema.required.includes('is_coffee_package'), '同一次回答裡判斷手寫與是不是豆袋')

  r.section('語言處理與使用者填過的產區、店名（指示 v4）')
  r.check(/簡體字一律轉成正體字，用詞改成台灣用語/.test(prompt1) && prompt1.includes('埃塞俄比亚 → 衣索比亞'), '簡體轉正體與台灣用語')
  r.check(prompt1.includes('エル・ディビソ → El Diviso') && prompt1.includes('ウイラ → Huila'), '片假名拼的外國名稱還原成拉丁字母')
  r.check(/豆名[\s\S]*片假名拼的外國名稱照上面的規則還原成拉丁字母/.test(prompt1), '豆名的識別詞也套用片假名還原')
  r.check(prompt1.includes('不確定原本的拼法、不確定怎麼翻的，一律照包裝上印的保留原文'), '不確定的保留原文')
  r.check(prompt1.includes('SPECIAL BLEND 就寫 SPECIAL BLEND') && prompt1.includes('西海岸拼配 → 西海岸配方') && !prompt1.includes('去掉「配方」'),
    '配方豆的豆名保留 Blend／配方（2026-12-11 改：畫面上沒有配方標籤，名字裡的 Blend 是唯一的線索）；簡體「拼配」改成「配方」')
  r.check(/blend_word[\s\S]*Blend[\s\S]*配方[\s\S]*ブレンド[\s\S]*综合[\s\S]*綜合[\s\S]*拼配[\s\S]*產區寫了兩層就填/.test(prompt1) && !prompt1.includes('兩個以上的產區'),
    '模型只抄配方字樣；不再有「同一個產國的兩個以上的產區」（Roger 2026-12-11 審 PR #4）')
  r.check(prompt1.includes('同一個產國寫了兩層產區（例如 Ethiopia Sidama Bensa、Guji Gelena）是**一筆**'), '兩層產區是一個產地')
  r.check(/配方豆（有配方字樣，或列出兩個以上不同的產國）只看第 1 種：包裝上沒有配方名就填 null/.test(prompt1), '配方沒有配方名：豆名留給程式用產國組成')
  r.check(/只放包裝上有寫的產地[\s\S]*填空陣列，不要從豆名、風味或常識推產地/.test(prompt1), '產地只放包裝上有寫的（只有名字的配方豆，產國留空）')
  r.check(prompt1.includes('Guji Gelena → 古吉 Gelena') && prompt1.includes('不要放國名'), '產區：好幾個地名逐一判斷，不放國名')
  r.check(/有好幾種時，processing_method 填 null[\s\S]*同時有中文和外文時用中文/.test(prompt1), '一個產地有好幾種處理法：當成自訂選項，用中文那一段')
  r.check(prompt1.includes('ウォッシュト、Washed、水洗 都是水洗') && prompt1.includes('「浅煎り」「浅焙煎」＝淺焙'), '處理法與烘焙度：外文對應到中文選項')
  r.check(/region[\s\S]*先看下面「這位使用者填過的產區」[\s\S]*通用的中文譯名[\s\S]*不要自己創造中文譯名[\s\S]*照包裝上印的保留/.test(prompt1),
    '產區：使用者的寫法 → 台灣通用譯名 → 拉丁字母 → 原文')
  r.check(/roaster[\s\S]*確定是同一家店[\s\S]*照清單的寫法填[\s\S]*照包裝上印的原文寫/.test(prompt1), '店名：同一家店用使用者的寫法，對不到照包裝')
  r.check(/official_notes[\s\S]*翻成正體中文[\s\S]*風味標籤的詞/.test(prompt1), '官方風味描述翻成正體中文、用風味標籤的詞')
  {
    const flavorSection = prompt1.slice(prompt1.indexOf('風味標籤的詞（依類別）：'), prompt1.lastIndexOf('這位使用者填過的產區'))
    r.check(flavorSection.includes('酸質：柑橘\n') && flavorSection.includes('烏龍茶') && flavorSection.split('柑橘').length === 2,
      '風味標籤：系統＋使用者自建，同名只列一次')
  }
  r.check(prompt1.includes('薇拉（哥倫比亞）') && prompt1.includes('\nGuji\n') && prompt1.includes('這位使用者填過的咖啡店名：\n山鳥咖啡'),
    '使用者填過的產區（附產國）與店名放進指示')
  {
    const empty = buildPrompt({ ...OPTIONS, history: { regions: [], roasters: [] } }, 1)
    r.check(empty.includes('這位使用者填過的產區（括號裡是他填的產國）：\n（沒有）'), '沒填過時寫「沒有」')
  }
  {
    const countries = OPTIONS.countries
    const beans = [
      { region: ' Huila ', roaster: 'Simple Kaffa', country_id: 'c-co' },
      { region: 'huila', roaster: '山鳥咖啡', country_id: 'c-co' },
      { region: null, roaster: 'simple kaffa', country_id: null },
      { region: '耶加雪菲', roaster: '  ', country_id: 'c-et' },
      { region: '', roaster: null, country_id: null },
    ]
    const history = buildHistory(beans, countries)
    r.check(JSON.stringify(history.regions) === '[{"region":"Huila","country":"哥倫比亞"},{"region":"耶加雪菲","country":"衣索比亞"}]',
      '產區：去掉重複（不分大小寫、前後空白），新的在前，附產國')
    r.check(JSON.stringify(history.roasters) === '["Simple Kaffa","山鳥咖啡"]', '店名：去掉重複與空白')
    const many = Array.from({ length: HISTORY_LIMIT + 50 }, (_, i) => ({ region: `R${i}`, roaster: null, country_id: null }))
    r.check(buildHistory(many, countries).regions.length === HISTORY_LIMIT, `最多看最近 ${HISTORY_LIMIT} 支豆子`)
    r.check(buildHistory(many, countries).regions.length !== many.length, '反例：超過上限的豆子確實被切掉')
  }

  r.section('對應到表單的選項')
  const fields = toFields(out({
    name: '酒釀圓子', roaster: '辛鹿咖啡', roast_dates: [{ year: 115, month: 8, day: 13 }], roast_level: '中淺焙',
    origins: [origin({ country: '哥倫比亞', region: 'Huila', processing_method: '日曬', variety: null, variety_unlisted: 'Pink Bourbon、Caturra' })],
    official_notes: '葡萄、蜂蜜',
  }), OPTIONS)
  const first = fields.origins[0]!
  r.check(fields.roast_level === 'medium_light', '烘焙度：中淺焙 → medium_light')
  r.check(fields.bean_type === 'single_origin', '沒有配方字樣、一個產國：單品')
  r.check(first.country_id === 'c-co', '產國：中文名稱 → id')
  r.check(JSON.stringify(first.processing_method) === '{"id":"p-natural","name":"日曬"}', '處理法：同名時對應到系統內建的那一筆')
  r.check(JSON.stringify(first.variety) === '{"id":null,"name":"Pink Bourbon、Caturra"}', '品種不在選項裡：id 是 null（要新增的自訂選項），名稱照原文')
  r.check(fields.roast_date === '2026-08-13' && JSON.stringify(fields.roast_date_options) === '["2026-08-13"]', '一個日期（民國 115.08.13）：換算成 2026-08-13 直接填，選項只有它')
  r.check(JSON.stringify(pickLookup(null, 'washed', OPTIONS.processing)) === '{"id":"p-washed","name":"水洗"}',
    '清單外的原文其實是既有選項的別名（Washed）：用既有的，不新增')
  r.check(JSON.stringify(pickLookup(null, '全 水洗', OPTIONS.processing)) === '{"id":"p-mine","name":"全水洗"}',
    '清單外的原文和使用者自建的同名（空白不同）：用他自建的那一筆')
  r.check(JSON.stringify(pickLookup('不存在的', null, OPTIONS.processing)) === '{"id":null,"name":"不存在的"}',
    '模型回了清單外的名稱：當成要新增的')
  r.check(pickLookup(null, null, OPTIONS.processing) === null, '都沒有：null')
  r.check(toFields(out({ origins: [origin({ country: '火星', region: 'x' })] }), OPTIONS).origins[0]!.country_id === null, '產國對不上：null')
  r.check(toFields(out({ origins: [origin({}), origin({ country: '火星' })] }), OPTIONS).origins.length === 0, '一個欄位都沒有的產地不列')
  r.check(toFields(out({ roast_level: 'Light' }), OPTIONS).roast_level === null, '烘焙度不是五個之一：null')

  r.section('兩個日期')
  const two = toFields(out({ roast_dates: [{ year: 115, month: 6, day: 8 }, { year: 115, month: 8, day: 2 }] }), OPTIONS)
  r.check(two.roast_date === '2026-06-08' && JSON.stringify(two.roast_date_options) === '["2026-06-08","2026-08-02"]',
    '手寫便條上的 115.06.08 與 115.08.02：兩個都換算、都回傳，先填第一個')
  r.section('民國年在程式裡換算（模型只抄數字）')
  r.check(toRoastDate({ year: 115, month: 6, day: 8 }) === '2026-06-08', '民國 115.06.08 → 2026-06-08')
  r.check(toRoastDate({ year: 115, month: 9, day: 28 }) === '2026-09-28', '手寫的 115.9/28 → 2026-09-28')
  r.check(toRoastDate({ year: 100, month: 1, day: 1 }) === '2011-01-01', '民國 100 年（第一個 3 位數的年份）→ 2011')
  r.check(toRoastDate({ year: 2026, month: 8, day: 13 }) === '2026-08-13', '西元 4 位數：照用')
  r.check(toRoastDate({ year: 26, month: 8, day: 13 }) === '2026-08-13', '西元簡寫 26.08.13 → 2026-08-13')
  r.check(toRoastDate({ year: 115, month: 2, day: 30 }) === null, '民國 115 年 2 月 30 日：不存在，丟掉')
  r.check(toRoastDate({ year: 115, month: 13, day: 1 }) === null, '月份 13：丟掉')
  r.check(toRoastDate({ year: 1999, month: 1, day: 1 }) === null, '換算後是 1999 年：離譜，丟掉')
  r.check(validDate('0115-08-13') === null && toRoastDate({ year: 115, month: 8, day: 13 }) === '2026-08-13',
    '反例：沒換算的 0115-08-13 會被當成不合理的日期丟掉，換算之後才留下')
  const messy = toFields(out({ roast_dates: [{ year: 2026, month: 2, day: 30 }, { year: 115, month: 8, day: 2 }, { year: 2026, month: 8, day: 2 }, { year: -5, month: 1, day: 1 }] }), OPTIONS)
  r.check(JSON.stringify(messy.roast_date_options) === '["2026-08-02"]', '不存在的日期、重複的（民國與西元寫同一天）、負的年份：丟掉')
  r.check(toFields(out({ roast_dates: ['2026-08-02'] as never }), OPTIONS).roast_date === null, '格式不對（字串）：不採用')
  r.check(validDate('2028-02-29') === '2028-02-29' && validDate('2026-02-29') === null, '閏年')

  r.section('豆名空著時用產區（單品，規則的第 4 步，由程式補）')
  r.check(toFields(out({ origins: [origin({ region: '米拉蘇' })] }), OPTIONS).name === '米拉蘇', '豆名空著、產區有值：豆名用產區')
  r.check(toFields(out({ origins: [origin({ region: '薇拉', estate: 'El Diviso' })] }), OPTIONS).name === '薇拉 El Diviso', '產區＋莊園（和產區欄位同一串）')
  r.check(toFields(out({ name: 'Rasta', origins: [origin({ region: 'Guji' })] }), OPTIONS).name === 'Rasta', '豆名有值：不動')
  r.check(toFields(out({}), OPTIONS).name === null, '兩個都空：留空')

  r.section('配方（指示 v5，2026-12-11）')
  {
    // Roger 的測試照片 (1) SPECIAL BLEND：衣索比亞（日曬）＋巴西（Fazenda Um Mundo Novo）
    const blend = toFields(out({
      blend_word: 'BLEND', name: 'SPECIAL BLEND',
      origins: [origin({ country: '衣索比亞', processing_method: '日曬' }), origin({ country: '巴西', estate: 'Fazenda Um Mundo Novo' })],
    }), { ...OPTIONS, countries: [...OPTIONS.countries, { id: 'c-br', name_zh: '巴西', name_en: 'Brazil' }] })
    r.check(blend.bean_type === 'blend' && blend.name === 'SPECIAL BLEND', '類型 blend、豆名照包裝（保留 BLEND）')
    r.check(blend.origins.length === 2 && blend.origins[0]!.country_id === 'c-et' && blend.origins[1]!.estate === 'Fazenda Um Mundo Novo', '兩個產地照包裝上的順序')
    const noName = toFields(out({ origins: blend.origins.map(() => NO_ORIGIN).map((o, i) => ({ ...o, country: i ? '哥倫比亞' : '衣索比亞' })) }), OPTIONS)
    r.check(noName.bean_type === 'blend' && noName.name === '衣索比亞＋哥倫比亞', '沒有配方字樣、兩個不同的產國：配方；沒有配方名：用產國組成豆名')
    r.check(toFields(out({ blend_word: 'Blend', origins: [origin({ region: '某產區' })] }), OPTIONS).name === null,
      '配方沒有配方名、也沒有產國：豆名留空（不用產區，不猜）')
    r.check(fallbackName('blend', [], OPTIONS.countries) === null && fallbackName('single_origin', [], OPTIONS.countries) === null, '沒有產地：留空')
    // (2) 只有名字的配方豆：產國必須留空
    const onlyName = toFields(out({ blend_word: '配方', name: '老虎配方', origins: [] }), OPTIONS)
    r.check(onlyName.name === '老虎配方' && onlyName.origins.length === 0, '只有名字：沒有產地、產國留空')
    r.check(onlyName.bean_type === 'blend', '只有配方字樣、沒有產地：配方')
    r.check(parseModelOutput({ ...EMPTY, origins: '不是陣列' })!.origins.length === 0, '產地不是陣列：當成沒有')
  }

  r.section('判斷配方：只看配方字樣與不同產國的數量（Roger 2026-12-11 審 PR #4）')
  {
    // Ethiopia Sidama Bensa：模型寫成一筆
    const bensa = toFields(out({ name: 'Sidama Bensa', origins: [origin({ country: '衣索比亞', region: 'Sidama Bensa' })] }), OPTIONS)
    r.check(bensa.bean_type === 'single_origin', '「Ethiopia Sidama Bensa」：單品')
    // 同一個產國寫了兩個產區、沒有配方字樣：模型就算拆成兩筆，也是單品，兩個產區併進同一筆
    const split = toFields(out({
      origins: [origin({ country: '衣索比亞', region: 'Sidama', processing_method: '水洗' }), origin({ country: '衣索比亞', region: 'Bensa', estate: 'Daye Bensa' })],
    }), OPTIONS)
    r.check(split.bean_type === 'single_origin', '同一個產國兩個產區、沒有配方字樣：單品')
    r.check(split.origins.length === 1 && split.origins[0]!.region === 'Sidama Bensa' && split.origins[0]!.estate === 'Daye Bensa'
      && split.origins[0]!.country_id === 'c-et' && split.origins[0]!.processing_method?.name === '水洗',
      '單品拆成兩筆時併成一筆：產區、莊園接起來，產國、處理法用第一個有值的')
    r.check(toFields(out({ origins: [origin({ region: 'Guji' }), origin({ region: 'Gelena' })] }), OPTIONS).bean_type === 'single_origin',
      '兩個產區、沒有產國：單品')
    r.check(beanTypeOf('綜合', []) === 'blend' && beanTypeOf('ブレンド', []) === 'blend' && beanTypeOf('拼配', []) === 'blend' && beanTypeOf('WEST COAST BLEND', []) === 'blend',
      '配方字樣（大小寫不拘）：配方')
    r.check(beanTypeOf('Mix', []) === 'single_origin' && beanTypeOf(null, []) === 'single_origin', '清單外的字、沒有字樣：單品')
    const twoCountries = [{ ...NO_READ_ORIGIN, country_id: 'c-et' }, { ...NO_READ_ORIGIN, country_id: 'c-co' }]
    r.check(beanTypeOf(null, twoCountries) === 'blend', '兩個不同的產國：配方')
    r.check(beanTypeOf(null, [twoCountries[0]!, twoCountries[0]!]) === 'single_origin', '反例：同一個產國兩筆不算')
    r.check(toFields(out({ blend_word: 'Blend', origins: [origin({ country: '衣索比亞', region: 'Sidama' }), origin({ country: '衣索比亞', region: 'Guji' })] }), OPTIONS).origins.length === 2,
      '配方不併：同一個產國的兩筆照樣是兩組組成')
  }

  r.section('讀不出來的欄位留空')
  r.check(isEmpty(toFields(EMPTY, OPTIONS)), '全部是 null：算讀不出來')
  r.check(isEmpty(toFields(out({ blend_word: 'Blend' }), OPTIONS)), '只有配方字樣（類型一定有值）：算讀不出來')
  r.check(!isEmpty(toFields(out({ roaster: 'KURASU' }), OPTIONS)), '只讀到店名：不算讀不出來')

  r.section('流程：只用 Haiku，一次呼叫')
  {
    const s1 = script(ok(out({ name: 'Rasta', roaster: 'KURASU' })))
    const res = await readBeanPhotos([photo, photo], OPTIONS, s1.call)
    r.check(res.status === 200 && 'fields' in res.body && res.body.fields.name === 'Rasta', '200，回傳欄位')
    r.check(s1.calls.length === 1 && s1.calls[0]!.photos === 2, '兩張照片放在同一次呼叫裡，只呼叫一次')
    r.check('warning' in res.body && res.body.warning === null, '印刷的標籤：沒有提示')
  }

  r.section('流程：手寫的一律附提示，欄位照常回傳')
  {
    const res = await readBeanPhotos([photo], OPTIONS, script(ok(out({ handwritten: true, name: '米拉蘇' }))).call)
    r.check(res.status === 200 && 'fields' in res.body && res.body.fields.name === '米拉蘇', '欄位照常回傳')
    r.check('warning' in res.body && res.body.warning === BEAN_PHOTO_HANDWRITING_NOTICE, `附上「${BEAN_PHOTO_HANDWRITING_NOTICE}」`)
  }
  {
    const res = await readBeanPhotos([photo], OPTIONS, script(ok(out({ handwritten: false, name: 'Rasta' }))).call)
    r.check('warning' in res.body && res.body.warning === null, '印刷的：沒有提示')
  }

  r.section('流程：失敗的情況各自有原因與訊息')
  const reasonOf = (res: Awaited<ReturnType<typeof readBeanPhotos>>) => ('error' in res.body ? res.body.error.reason : 'ok')
  {
    const res = await readBeanPhotos([photo], OPTIONS, script(ok(out({ is_coffee_package: false }))).call)
    r.check(reasonOf(res) === 'not_bean_bag' && res.status === 422, '不是豆袋：not_bean_bag')
    r.check('error' in res.body && res.body.error.message === READ_ERRORS.not_bean_bag.message, '附上給使用者看的訊息')
    r.check('error' in res.body && res.body.error.action === 'retake', '附上要配的按鈕（重新拍攝）')
  }
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script(ok(EMPTY)).call)) === 'nothing_read',
    '是豆袋但一個欄位都讀不出來：nothing_read')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script(ok(out({ name: ' ', roast_dates: ['看不清楚'] as never }))).call)) === 'nothing_read',
    '只有空白與看不懂的日期：nothing_read')
  {
    const res = await readBeanPhotos([photo], OPTIONS, script({ ok: false, reason: 'unavailable' }).call)
    r.check(reasonOf(res) === 'service_unavailable' && res.status === 503, '連不上、超時、過載：service_unavailable')
    r.check('error' in res.body && res.body.error.action === 'retry', '附上要配的按鈕（重試）')
  }
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ ok: false, reason: 'refused' }).call)) === 'nothing_read',
    '模型拒答：nothing_read')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script(ok('不是物件')).call)) === 'nothing_read',
    '回答的格式不對：nothing_read')

  r.section('反例：檢查本身會失敗')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script(ok(out({ name: 'x' }))).call)) === 'ok',
    '有讀到東西時不會誤報 nothing_read')

  return r.finish()
}
