// 拍豆袋辨識：結果怎麼填進豆子表單（utils/beanPhotoFill.ts，2026-12-10）。
//
// 守住 Roger 定的三條：結果只填空白的欄位（辨識中自己打的不覆蓋）、對不上的處理法與品種只先顯示名稱（儲存時才建立）、
// 兩個日期先填第一個。另外是錯誤怎麼對應到畫面上的訊息與按鈕。

import { createReport } from '../helpers/report.mjs'
import {
  BEAN_READ_FIELDS, MAX_READ_PHOTOS, READ_SLOW_MS, REVEAL_MS, REVEAL_STAGGER_MS, GLOW_FADE_MS,
  applyReadFields, beanBlankFields, beanReadFailure, beanReadFailureFromResponse, parseReadSuccess, roastDateChoices,
  type BeanReadFields, type PendingLookups,
} from '../../utils/beanPhotoFill.ts'
import type { BeanFormValues } from '../../utils/bean.ts'

const empty = (): BeanFormValues => ({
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
  country_id: 'c-gt',
  region: '薇薇特南果',
  processing_method: { id: 'p-washed', name: '水洗' },
  variety: { id: null, name: '帕卡馬拉' },
  official_notes: '黑糖、柑橘、可可',
}

export default function run() {
  const r = createReport('拍豆袋辨識：填進表單')

  r.section('數值（Roger 2026-12-10 給的預設值）')
  r.check(MAX_READ_PHOTOS === 4, '累計 4 張之後不再顯示辨識按鈕')
  r.check(READ_SLOW_MS === 10_000, '超過 10 秒出現浮動列')
  r.check(REVEAL_MS === 400 && REVEAL_STAGGER_MS === 120 && GLOW_FADE_MS === 800, '每欄 400ms、錯開 120ms、柔光 800ms 淡出')
  r.check(BEAN_READ_FIELDS.length === 9 && BEAN_READ_FIELDS[0] === 'name' && BEAN_READ_FIELDS[8] === 'official_notes', '九個欄位，照表單由上而下')

  r.section('全部空白：全部填，照表單的順序')
  {
    const values = empty()
    const pending = noPending()
    const filled = applyReadFields(values, pending, RESULT)
    r.check(filled.join() === BEAN_READ_FIELDS.join(), `九欄都填（${filled.join('、')}）`)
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
      ...RESULT, roaster: null, roast_date: null, roast_date_options: [], country_id: null, official_notes: '   ',
    })
    r.check(values.roaster === '' && values.roast_date === '' && values.country_id === null && values.official_notes === '', '讀不到的不填')
    r.check(filled.length === 5, `只浮現讀到的五欄（${filled.join('、')}）`)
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
    const blankPick = parseReadSuccess({ fields: { variety: { id: null, name: '  ' } }, warning: null })
    r.check(blankPick?.fields.variety === null, '名稱空白的選項不算')
  }

  r.section('反例：檢查本身會失敗')
  {
    const values = { ...empty(), name: 'x' }
    applyReadFields(values, noPending(), RESULT)
    r.check(values.name !== RESULT.name, '有值的欄位如果被覆蓋，上面那條會抓到')
    r.check(beanBlankFields(empty(), noPending()).length === 9, '全部空白時九欄都是空白')
  }

  return r.finish()
}
