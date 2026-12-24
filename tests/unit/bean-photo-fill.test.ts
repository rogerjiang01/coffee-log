// 拍豆袋辨識：結果怎麼填進豆子表單（utils/beanPhotoFill.ts，2026-12-10）。
//
// 守住 Roger 定的三條：結果只填空白的欄位（辨識中自己打的不覆蓋）、對不上的處理法與品種只先顯示名稱（儲存時才建立）、
// 兩個日期先填第一個。另外是錯誤怎麼對應到畫面上的訊息與按鈕。

import { createReport } from '../helpers/report.mjs'
import {
  BEAN_READ_FIELDS, MAX_READ_PHOTOS, READ_SLOW_MS, REVEAL_MS, REVEAL_STAGGER_MS, GLOW_FADE_MS,
  applyReadFields, applyReadOrigins, beanBlankFields, beanReadFailure, beanReadFailureFromResponse, parseReadSuccess, roastDateChoices,
  type BeanReadFields, type PendingLookups,
} from '../../utils/beanPhotoFill.ts'
import type { BeanFormValues } from '../../utils/bean.ts'

const empty = (): BeanFormValues => ({
  bean_type: 'single_origin', components: [{ country_id: null, note: '' }],
  name: '', roaster: '', roast_date: '', roast_level: null, country_id: null, region: '',
  processing_method_id: null, variety_id: null, official_notes: '',
})
const noPending = (): PendingLookups => ({ processing: null, variety: null })

const RESULT: BeanReadFields = {
  name: 'Hermides',
  roaster: '山鳥咖啡',
  roast_date: '2026-11-01',
  roast_date_options: ['2026-11-01', '2026-11-08'],
  roast_level: 'light',
  bean_type: 'single_origin',
  origins: [{
    country_id: 'c-gt', region: '薇薇特南果', processing_method: { id: 'p-washed', name: '水洗' }, variety: { id: null, name: '帕卡馬拉' }, estate: null,
  }],
  official_notes: '黑糖、柑橘、可可',
}

/** SPECIAL BLEND：衣索比亞（日曬）＋巴西（Fazenda Um Mundo Novo） */
const BLEND: BeanReadFields = {
  ...RESULT,
  name: 'SPECIAL BLEND',
  bean_type: 'blend',
  origins: [
    { country_id: 'c-et', region: null, processing_method: { id: 'p-natural', name: '日曬' }, variety: null, estate: null },
    { country_id: 'c-br', region: null, processing_method: null, variety: null, estate: 'Fazenda Um Mundo Novo' },
  ],
}

/** 單品的欄位（配方的話不算） */
const SINGLE_FIELDS = BEAN_READ_FIELDS.filter(f => f !== 'components')

export default function run() {
  const r = createReport('拍豆袋辨識：填進表單')

  r.section('數值（Roger 2026-12-10 給的預設值）')
  r.check(MAX_READ_PHOTOS === 4, '累計 4 張之後不再顯示辨識按鈕')
  r.check(READ_SLOW_MS === 10_000, '超過 10 秒出現浮動列')
  r.check(REVEAL_MS === 400 && REVEAL_STAGGER_MS === 120 && GLOW_FADE_MS === 800, '每欄 400ms、錯開 120ms、柔光 800ms 淡出')
  r.check(BEAN_READ_FIELDS.length === 10 && BEAN_READ_FIELDS[0] === 'name' && BEAN_READ_FIELDS[9] === 'official_notes', '十個欄位（含配方的組成），照表單由上而下')

  r.section('全部空白：全部填，照表單的順序')
  {
    const values = empty()
    const pending = noPending()
    const filled = applyReadFields(values, pending, RESULT)
    r.check(filled.join() === SINGLE_FIELDS.join(), `單品的九欄都填（${filled.join('、')}）`)
    r.check(values.components.length === 1 && values.components[0]!.note === '', '單品：組成不動')
    r.check(values.roast_date === '2026-11-01', '兩個日期先填第一個')
    r.check(values.processing_method_id === 'p-washed', '對得上的處理法填 id')
    r.check(values.variety_id === null && pending.variety === '帕卡馬拉', '對不上的品種：不填 id，只記名稱（儲存時才建立）')
    r.check(beanBlankFields(values, pending).length === 0, '填完之後沒有空白欄位（還沒建立的品種也算有值）')
  }

  r.section('已經有值的欄位不動')
  {
    const values = { ...empty(), name: '我自己取的名字', roast_level: 'dark' as const, region: '  ' }
    const pending = noPending()
    const filled = applyReadFields(values, pending, RESULT)
    r.check(values.name === '我自己取的名字', '豆名不覆蓋')
    r.check(values.roast_level === 'dark', '烘焙度不覆蓋')
    r.check(values.region === '薇薇特南果', '只有空白字元算空白')
    r.check(!filled.includes('name') && !filled.includes('roast_level'), '沒填的欄位不浮現')
  }

  r.section('辨識進行中使用者自己填了：結果回來的那一刻再判斷')
  {
    const values = empty()
    const pending = noPending()
    const blankAtStart = beanBlankFields(values, pending)
    // 辨識中：使用者打了店名、選了品種
    values.roaster = '家裡烘的'
    values.variety_id = 'v-geisha'
    const filled = applyReadFields(values, pending, RESULT)
    r.check(blankAtStart.includes('roaster') && values.roaster === '家裡烘的', '開始時是空白、辨識中自己打了：不覆蓋')
    r.check(values.variety_id === 'v-geisha' && pending.variety === null, '辨識中自己選了品種：不覆蓋，也不記要新增的名稱')
    r.check(!filled.includes('roaster') && !filled.includes('variety'), '兩欄都不浮現')
  }

  r.section('還沒建立的處理法也算有值')
  {
    const values = empty()
    const pending: PendingLookups = { processing: '厭氧日曬', variety: null }
    r.check(!beanBlankFields(values, pending).includes('processing'), '有待建立的名稱：不是空白')
    applyReadFields(values, pending, RESULT)
    r.check(pending.processing === '厭氧日曬' && values.processing_method_id === null, '第二張照片的結果不覆蓋它')
  }

  r.section('讀不到的欄位留空')
  {
    const values = empty()
    const pending = noPending()
    const filled = applyReadFields(values, pending, {
      ...RESULT, roaster: null, roast_date: null, roast_date_options: [], origins: [{ ...RESULT.origins[0]!, country_id: null }], official_notes: '   ',
    })
    r.check(values.roaster === '' && values.roast_date === '' && values.country_id === null && values.official_notes === '', '讀不到的不填')
    r.check(filled.length === 5, `只浮現讀到的五欄（${filled.join('、')}）`)
  }

  r.section('單品的產區：產區＋莊園')
  {
    const values = empty()
    applyReadFields(values, noPending(), { ...RESULT, origins: [{ ...RESULT.origins[0]!, region: '薇拉', estate: 'El Diviso' }] })
    r.check(values.region === '薇拉 El Diviso', '和以前產區欄位放莊園一樣')
  }

  r.section('配方（2026-12-11）')
  {
    const values = { ...empty(), bean_type: 'blend' as const }
    const pending = noPending()
    r.check(beanBlankFields(values, pending).join() === 'name,roaster,roast_date,roast_level,components,official_notes',
      '配方的空白欄位：沒有單品的四欄，多了組成')
    const filled = applyReadFields(values, pending, BLEND)
    r.check(filled.includes('components') && !filled.includes('country_id'), '填組成，不填單品的四欄')
    r.check(JSON.stringify(values.components) === '[{"country_id":"c-et","note":"日曬"},{"country_id":"c-br","note":"Fazenda Um Mundo Novo"}]',
      '每個產地一組：產國＋補充（處理法、莊園寫進補充）')
    r.check(values.country_id === null && values.processing_method_id === null && pending.processing === null, '單品的欄位不動')
    r.check(values.name === 'SPECIAL BLEND', '豆名照填')
  }
  {
    const values = { ...empty(), bean_type: 'blend' as const, components: [{ country_id: null, note: '我寫的' }] }
    const filled = applyReadFields(values, noPending(), BLEND)
    r.check(values.components.length === 1 && values.components[0]!.note === '我寫的' && !filled.includes('components'), '組成已經有內容：不動')
  }
  {
    // 表單是單品（例如使用者手動切回單品），結果是配方：照表單的類型，從第一個產地填
    const values = empty()
    applyReadFields(values, noPending(), BLEND)
    r.check(values.country_id === 'c-et' && values.processing_method_id === 'p-natural' && values.components[0]!.note === '', '表單是單品：從第一個產地填單品的欄位')
  }
  {
    // 只有名字的配方豆：沒有產地
    const values = { ...empty(), bean_type: 'blend' as const }
    const filled = applyReadFields(values, noPending(), { ...BLEND, name: '老虎配方', origins: [] })
    r.check(!filled.includes('components') && values.components[0]!.country_id === null, '沒有產地：組成留空（產國不猜）')
  }

  r.section('切換類型時沿用最近一次辨識的產地（Roger 2026-12-11 審 PR #4）')
  {
    // AI 判成配方 → 切回單品 → 單品欄位有值（表單上的做法：先改類型，再用記著的產地填）
    const values: BeanFormValues = { ...empty(), bean_type: 'blend' }
    const pending = noPending()
    applyReadFields(values, pending, BLEND)
    values.bean_type = 'single_origin'
    const filled = applyReadOrigins(values, pending, BLEND.origins)
    r.check(values.country_id === 'c-et' && values.processing_method_id === 'p-natural', '配方切回單品：用第一筆填產國、處理法')
    r.check(filled.join() === 'country_id,processing', '只填了有讀到的欄位（第一筆沒有產區、品種）')
    r.check(values.components.length === 2, '組成保留（切回配方時還在）')
  }
  {
    // 第一筆的產區＋莊園、品種（自訂）也帶得過去
    const values: BeanFormValues = { ...empty(), bean_type: 'blend' }
    values.bean_type = 'single_origin'
    const pending = noPending()
    applyReadOrigins(values, pending, [{ country_id: 'c-co', region: '薇拉', processing_method: null, variety: { id: null, name: 'Pink Bourbon' }, estate: 'El Diviso' }])
    r.check(values.region === '薇拉 El Diviso' && pending.variety === 'Pink Bourbon', '產區加莊園、清單外的品種先顯示名稱')
  }
  {
    // 反方向：AI 判成單品 → 切到配方 → 每一筆一組組成
    const values = empty()
    const pending = noPending()
    applyReadFields(values, pending, { ...BLEND, bean_type: 'single_origin' })
    values.bean_type = 'blend'
    const filled = applyReadOrigins(values, pending, BLEND.origins)
    r.check(filled.join() === 'components' && JSON.stringify(values.components) === '[{"country_id":"c-et","note":"日曬"},{"country_id":"c-br","note":"Fazenda Um Mundo Novo"}]',
      '單品切到配方：每一筆一組組成')
  }
  {
    // 已經有內容的欄位一律不覆蓋
    const values = { ...empty(), bean_type: 'single_origin' as const, country_id: 'c-gt', region: '我寫的' }
    const filled = applyReadOrigins(values, noPending(), BLEND.origins)
    r.check(values.country_id === 'c-gt' && values.region === '我寫的' && values.processing_method_id === 'p-natural' && filled.join() === 'processing',
      '單品欄位已經有值的不動，空的才填')
    const blend = { ...empty(), bean_type: 'blend' as const, components: [{ country_id: null, note: '我寫的' }] }
    r.check(applyReadOrigins(blend, noPending(), BLEND.origins).length === 0 && blend.components[0]!.note === '我寫的', '組成已經有內容：不動')
  }
  {
    const values = empty()
    r.check(applyReadOrigins(values, noPending(), []).length === 0 && values.country_id === null, '沒有辨識過（清單是空的）：什麼都不填')
    applyReadOrigins(values, noPending(), BLEND.origins)
    r.check(values.name === '' && values.roaster === '' && values.official_notes === '', '只填產地相關的欄位，豆名、店名、風味不碰')
  }

  r.section('烘焙日期的選單')
  r.check(roastDateChoices(['2026-11-01'], '2026-11-01').length === 0, '只有一個日期：沒有選單')
  r.check(roastDateChoices(['2026-11-01', '2026-11-08'], '2026-11-01').join() === '2026-11-01,2026-11-08', '兩個日期：兩個都列')
  r.check(roastDateChoices(['2026-11-01', '2026-11-08'], '2026-10-20').join() === '2026-11-01,2026-11-08,2026-10-20', '選了其他日期：也列出來，選單才顯示得出目前的值')
  r.check(roastDateChoices(['2026-11-01', '2026-11-08'], '').length === 2, '清空了：不多一項空白')

  r.section('錯誤 → 訊息與按鈕')
  {
    const offline = beanReadFailure('offline')
    r.check(offline.message === '無法連線，請確認網路後重試。' && offline.actionLabel === '重試', '離線：重試')
    const notBag = beanReadFailureFromResponse(422, { error: { reason: 'not_bean_bag', message: 'x', action: 'retake' } })
    r.check(notBag.message === '照片中未偵測到咖啡豆包裝，請拍攝豆袋上印有資訊的一面。' && notBag.actionLabel === '重新拍攝',
      '照片類：用前後端共用的訊息，配「重新拍攝」')
    r.check(beanReadFailureFromResponse(415, { error: { reason: 'unsupported_photo' } }).message === '不支援此照片格式，請上傳 JPEG 或 PNG 檔案。', '格式')
    const signedOut = beanReadFailureFromResponse(401, { error: { reason: 'not_signed_in' } })
    r.check(signedOut.actionLabel === null, '登入逾時：不配按鈕')
    const limit = beanReadFailureFromResponse(429, { error: { reason: 'daily_limit' } })
    r.check(limit.message === '今日的影像辨識次數已達 15 次上限，請手動填寫欄位，或於明日再試。' && limit.actionLabel === null, '達到每日上限：不配按鈕')
    r.check(beanReadFailureFromResponse(413, '<html>').reason === 'photo_too_large', 'Vercel 自己回的 413（不是這支 API 的 JSON）：照片過大')
    r.check(beanReadFailureFromResponse(500, null).reason === 'service_unavailable', '認不得的錯誤：服務暫時無法使用')
    r.check(beanReadFailureFromResponse(500, { error: { reason: 'offline' } }).reason === 'service_unavailable', '伺服器不會回 offline：當成服務的問題')
  }

  r.section('成功的回應')
  {
    const ok = parseReadSuccess({ fields: { ...RESULT, roast_level: 'very_light' }, warning: '照片含手寫文字' })
    r.check(ok !== null && ok.fields.roast_level === null, '不認得的烘焙度不填')
    r.check(ok?.warning === '照片含手寫文字', '帶回手寫提示')
    r.check(parseReadSuccess({ fields: null }) === null && parseReadSuccess('x') === null, '形狀不對：不拿去填表單')
    const blankPick = parseReadSuccess({ fields: { origins: [{ variety: { id: null, name: '  ' } }] }, warning: null })
    r.check(blankPick?.fields.origins[0]?.variety === null, '名稱空白的選項不算')
    r.check(parseReadSuccess({ fields: { bean_type: 'blend' }, warning: null })?.fields.bean_type === 'blend'
      && parseReadSuccess({ fields: { bean_type: '?' }, warning: null })?.fields.bean_type === 'single_origin', '類型：認不得的當成單品')
  }

  r.section('反例：檢查本身會失敗')
  {
    const values = { ...empty(), name: 'x' }
    applyReadFields(values, noPending(), RESULT)
    r.check(values.name !== RESULT.name, '有值的欄位如果被覆蓋，上面那條會抓到')
    r.check(beanBlankFields(empty(), noPending()).length === 9, '全部空白時單品的九欄都是空白')
  }

  return r.finish()
}
