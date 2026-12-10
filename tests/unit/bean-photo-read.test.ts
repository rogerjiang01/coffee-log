// 拍豆袋自動填欄位：伺服器端的判讀流程（server/utils/beanPhotoRead.ts）。
//
// 模型的呼叫換成假的（照劇本回答），驗：照片的檢查、Haiku → Sonnet 的切換、
// 選項的對應（含「要新增的自訂選項」）、兩個日期、讀不出來時留空，以及寫給使用者看的錯誤訊息。
// 真的模型跑出來的結果用 scripts/bean-photo-read/try.mjs 看（要金鑰、會花錢，不在 pnpm test 裡）。

import { createReport } from '../helpers/report.mjs'
import {
  MAX_PHOTOS, MAX_TOTAL_BYTES, READ_ERRORS, buildPrompt, buildSchema, checkPhotos, isEmpty, pickLookup,
  readBeanPhotos, sniffPhotoType, toFields, toRoastDate, validDate,
  type ModelCall, type ModelKey, type ModelOutput, type Photo, type ReadOptions,
} from '../../server/utils/beanPhotoRead.ts'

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
}

const EMPTY: ModelOutput = {
  is_coffee_package: true, handwritten: false,
  name: null, roaster: null, roast_dates: [], roast_level: null, country: null, region: null,
  processing_method: null, processing_unlisted: null, variety: null, variety_unlisted: null, official_notes: null,
}

const out = (fields: Partial<ModelOutput>): ModelOutput => ({ ...EMPTY, ...fields })

/** 照劇本回答的假模型，記下被呼叫的順序 */
function script(answers: Partial<Record<ModelKey, Awaited<ReturnType<ModelCall>>>>) {
  const calls: { model: ModelKey, photos: number, prompt: string }[] = []
  const call: ModelCall = async (model, request) => {
    calls.push({ model, photos: request.photos.length, prompt: request.prompt })
    return answers[model] ?? { ok: false, reason: 'unavailable' }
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

  r.section('錯誤訊息是寫給使用者看的白話')
  for (const [reason, { message }] of Object.entries(READ_ERRORS)) {
    r.check(!/[A-Za-z]/.test(message.replace(/\d/g, '')), `${reason}：沒有英文（錯誤代碼、技術名詞）`)
    r.check(!/辨識|伺服器|AI|模型|API|錯誤代碼|網路連線/.test(message), `${reason}：沒有技術用詞`)
    r.check(message.endsWith('。'), `${reason}：完整的句子`)
  }

  r.section('給模型的指示')
  const prompt1 = buildPrompt(OPTIONS, 1)
  const prompt2 = buildPrompt(OPTIONS, 2)
  r.check(prompt2.includes('這 2 張照片是同一包咖啡豆的不同面') && !prompt1.includes('張照片是同一包'), '多張照片時說明是同一包的不同面')
  r.check(/不要放咖啡店名、產國/.test(prompt1), '豆名：不放店名與產國')
  r.check(/聯名或企劃名[\s\S]*批次名[\s\S]*莊園、處理廠或生產者[\s\S]*產區/.test(prompt1), '豆名：識別詞的優先順序 聯名 → 批次 → 莊園 → 產區')
  r.check(prompt1.includes('照照片上寫的數字抄，不要換算'), '日期：模型只抄數字，民國年由程式換算')
  r.check(prompt1.includes('有兩個以上沒有標示的日期：全部都放'), '兩個日期都回傳')
  r.check(prompt1.includes('全水洗') && prompt1.indexOf('日曬') === prompt1.lastIndexOf('日曬（'), '使用者自建的處理法也在清單裡，同名的只列一次')
  const schema = buildSchema(OPTIONS) as { properties: Record<string, { anyOf?: { enum?: string[] }[] }>, required: string[] }
  r.check(JSON.stringify(schema.properties.processing_method!.anyOf![0]!.enum) === '["水洗","日曬","全水洗"]', '處理法的選項不重複（結構化輸出的 enum 不能重複）')
  r.check(schema.required.includes('handwritten') && schema.required.includes('is_coffee_package'), '同一次回答裡判斷手寫與是不是豆袋')

  r.section('對應到表單的選項')
  const fields = toFields(out({
    name: '酒釀圓子', roaster: '辛鹿咖啡', roast_dates: [{ year: 115, month: 8, day: 13 }], roast_level: '中淺焙', country: '哥倫比亞',
    region: 'Huila', processing_method: '日曬', variety: null, variety_unlisted: 'Pink Bourbon、Caturra', official_notes: '葡萄、蜂蜜',
  }), OPTIONS)
  r.check(fields.roast_level === 'medium_light', '烘焙度：中淺焙 → medium_light')
  r.check(fields.country_id === 'c-co', '產國：中文名稱 → id')
  r.check(JSON.stringify(fields.processing_method) === '{"id":"p-natural","name":"日曬"}', '處理法：同名時對應到系統內建的那一筆')
  r.check(JSON.stringify(fields.variety) === '{"id":null,"name":"Pink Bourbon、Caturra"}', '品種不在選項裡：id 是 null（要新增的自訂選項），名稱照原文')
  r.check(fields.roast_date === '2026-08-13' && JSON.stringify(fields.roast_date_options) === '["2026-08-13"]', '一個日期（民國 115.08.13）：換算成 2026-08-13 直接填，選項只有它')
  r.check(JSON.stringify(pickLookup(null, 'washed', OPTIONS.processing)) === '{"id":"p-washed","name":"水洗"}',
    '清單外的原文其實是既有選項的別名（Washed）：用既有的，不新增')
  r.check(JSON.stringify(pickLookup(null, '全 水洗', OPTIONS.processing)) === '{"id":"p-mine","name":"全水洗"}',
    '清單外的原文和使用者自建的同名（空白不同）：用他自建的那一筆')
  r.check(JSON.stringify(pickLookup('不存在的', null, OPTIONS.processing)) === '{"id":null,"name":"不存在的"}',
    '模型回了清單外的名稱：當成要新增的')
  r.check(pickLookup(null, null, OPTIONS.processing) === null, '都沒有：null')
  r.check(toFields(out({ country: '火星' }), OPTIONS).country_id === null, '產國對不上：null')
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

  r.section('豆名空著時用產區（規則的第 4 步，由程式補）')
  r.check(toFields(out({ region: '米拉蘇' }), OPTIONS).name === '米拉蘇', '豆名空著、產區有值：豆名用產區')
  r.check(toFields(out({ name: 'Rasta', region: 'Guji' }), OPTIONS).name === 'Rasta', '豆名有值：不動')
  r.check(toFields(out({}), OPTIONS).name === null, '兩個都空：留空')

  r.section('讀不出來的欄位留空')
  r.check(isEmpty(toFields(EMPTY, OPTIONS)), '全部是 null：算讀不出來')
  r.check(!isEmpty(toFields(out({ roaster: 'KURASU' }), OPTIONS)), '只讀到店名：不算讀不出來')

  r.section('流程：印刷的標籤只用 Haiku')
  {
    const s = script({ haiku: ok(out({ name: 'Rasta', roaster: 'KURASU' })) })
    const res = await readBeanPhotos([photo, photo], OPTIONS, s.call)
    r.check(res.status === 200 && 'fields' in res.body && res.body.fields.name === 'Rasta', '200，回傳欄位')
    r.check(s.calls.map(c => c.model).join() === 'haiku', '只呼叫 Haiku 一次')
    r.check(s.calls[0]!.photos === 2, '兩張照片放在同一次呼叫裡')
    r.check(res.model === 'haiku', '結果來自 Haiku')
  }

  r.section('流程：手寫的標籤改用 Sonnet 重讀')
  {
    const s = script({
      haiku: ok(out({ handwritten: true, name: '米拉' })),
      sonnet: ok(out({ handwritten: true, name: '米拉蘇', roast_dates: [{ year: 115, month: 8, day: 2 }] })),
    })
    const res = await readBeanPhotos([photo], OPTIONS, s.call)
    r.check(s.calls.map(c => c.model).join() === 'haiku,sonnet', 'Haiku → Sonnet')
    r.check(s.calls[1]!.prompt === s.calls[0]!.prompt && s.calls[1]!.photos === 1, '給 Sonnet 的是同樣的指示與照片')
    r.check('fields' in res.body && res.body.fields.name === '米拉蘇' && res.model === 'sonnet', '用 Sonnet 的結果')
  }
  {
    const s = script({ haiku: ok(out({ handwritten: true, name: '米拉' })), sonnet: { ok: false, reason: 'unavailable' } })
    const res = await readBeanPhotos([photo], OPTIONS, s.call)
    r.check(res.status === 200 && 'fields' in res.body && res.body.fields.name === '米拉' && res.model === 'haiku',
      'Sonnet 失敗：沿用 Haiku 已經讀到的')
  }
  {
    const s = script({ haiku: ok(out({ handwritten: true, name: '米拉' })), sonnet: ok({ nonsense: true }) })
    const res = await readBeanPhotos([photo], OPTIONS, s.call)
    r.check('fields' in res.body && res.body.fields.name === '米拉', 'Sonnet 的回答格式不對：沿用 Haiku')
  }

  r.section('流程：失敗的情況各自有白話的原因')
  const reasonOf = (res: Awaited<ReturnType<typeof readBeanPhotos>>) => ('error' in res.body ? res.body.error.reason : 'ok')
  {
    const s = script({ haiku: ok(out({ is_coffee_package: false })) })
    const res = await readBeanPhotos([photo], OPTIONS, s.call)
    r.check(reasonOf(res) === 'not_bean_bag' && res.status === 422, '不是豆袋：not_bean_bag')
    r.check('error' in res.body && res.body.error.message === READ_ERRORS.not_bean_bag.message, '附上給使用者看的訊息')
    r.check(s.calls.length === 1, '不是豆袋就不再叫 Sonnet')
  }
  {
    const s = script({ haiku: ok(out({ is_coffee_package: false, handwritten: true })) })
    await readBeanPhotos([photo], OPTIONS, s.call)
    r.check(s.calls.length === 1, '不是豆袋（即使說是手寫）：不叫 Sonnet')
  }
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ haiku: ok(EMPTY) }).call)) === 'nothing_read',
    '是豆袋但一個欄位都讀不出來：nothing_read')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ haiku: ok(out({ name: ' ', roast_dates: ['看不清楚'] as never })) }).call)) === 'nothing_read',
    '只有空白與看不懂的日期：nothing_read')
  {
    const res = await readBeanPhotos([photo], OPTIONS, script({ haiku: { ok: false, reason: 'unavailable' } }).call)
    r.check(reasonOf(res) === 'service_unavailable' && res.status === 503, '連不上、超時、過載：service_unavailable')
  }
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ haiku: { ok: false, reason: 'refused' } }).call)) === 'nothing_read',
    '模型拒答：nothing_read')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ haiku: ok('不是物件') }).call)) === 'nothing_read',
    '回答的格式不對：nothing_read')

  r.section('反例：檢查本身會失敗')
  r.check(reasonOf(await readBeanPhotos([photo], OPTIONS, script({ haiku: ok(out({ name: 'x' })) }).call)) === 'ok',
    '有讀到東西時不會誤報 nothing_read')
  const plain = (m: string) => !/[A-Za-z]/.test(m.replace(/\d/g, '')) && !/辨識|伺服器|AI|模型|API|錯誤代碼|網路連線/.test(m)
  r.check(!plain('Error 503：請稍後再試。') && !plain('辨識失敗。') && plain(READ_ERRORS.nothing_read.message),
    '白話檢查抓得到英文代碼與技術用詞')

  return r.finish()
}
