// 拍豆袋自動填欄位（V2）：照片 → 豆子表單的欄位（server/utils/beanPhotoRead.ts）。
//
//   POST /api/bean-photo/read
//   請求：multipart/form-data，照片放在 photos 欄位，1 到 4 張（同一包豆子的不同面），加起來不超過 4 MB
//   成功 200：{ fields: { name, roaster, roast_date, roast_date_options, roast_level, country_id, region,
//                        processing_method, variety, official_notes }, warning }
//   warning：照片含手寫文字時是 BEAN_PHOTO_HANDWRITING_NOTICE（utils/beanPhotoMessages.ts），否則 null
//   失敗：{ error: { reason, message, action } }。message 直接顯示；action 是要配的按鈕：retry「重試」、retake「重新拍攝」
//
// **只有登入的人能呼叫**：每呼叫一次都要付模型的錢。
// **每人每天最多 15 次**（2026-12-24，《01》§16）：前面的檢查都通過、呼叫模型之前記一次；
// 有呼叫模型就算一次，不管有沒有讀出結果。達到上限回 429 daily_limit。
// 除了這個次數，這支 API 不寫資料庫：照片的上傳與儲存、新增自訂的處理法與品種，都由前端在使用者按儲存時做。
// 讀選項（產國、處理法、品種、風味標籤）用使用者自己的身分，RLS 只給系統內建＋他自己建的。
// 產區與咖啡店名先比對這位使用者填過的（2026-12-11 Roger）：伺服器讀他最近 HISTORY_LIMIT 支豆子
// （範例資料不算），去掉重複後放進指示，前端不用另外傳。用了幾筆寫在記錄裡（只記數量，不記內容）。

import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import {
  buildHistory, checkPhotos, quotaReason, readBeanPhotos, readError, HISTORY_LIMIT, MAX_TOTAL_BYTES, type Country, type ReadOptions,
} from '../../utils/beanPhotoRead'
import { claudeModelCall, KEY_ENV, readApiKey } from '../../utils/beanPhotoReadClaude'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const fail = (reason: Parameters<typeof readError>[0]) => {
    const { status, body } = readError(reason)
    setResponseStatus(event, status)
    return body
  }

  // 1. 登入
  const claims = await serverSupabaseUser(event).catch(() => null)
  if (!claims?.sub) return fail('not_signed_in')

  // 2. 照片。先看宣告的長度，太大的不讀進記憶體（多留一點給 multipart 的分隔與標頭）
  const declared = Number(getRequestHeader(event, 'content-length') ?? 0)
  if (declared > MAX_TOTAL_BYTES + 64_000) return fail('photo_too_large')
  const form = await readMultipartFormData(event).catch(() => undefined)
  const checked = checkPhotos((form ?? []).filter(part => part.name === 'photos').map(part => ({ bytes: new Uint8Array(part.data) })))
  if ('reason' in checked) return fail(checked.reason)

  // 3. 金鑰沒設定：對使用者來說和服務連不上一樣（等設定好就能用），記錄裡寫清楚
  const apiKey = readApiKey()
  if (!apiKey) {
    console.error(`[bean-photo-read] 沒有設定 ${KEY_ENV}`)
    return fail('service_unavailable')
  }

  // 4. 選項與這位使用者填過的產區、店名
  const client = await serverSupabaseClient(event)
  const [countries, processing, varieties, flavorTags, beans] = await Promise.all([
    client.from('countries').select('id, name_zh, name_en').order('sort_order').order('name_zh'),
    client.from('processing_methods').select('id, name, aliases, user_id').order('sort_order'),
    client.from('varieties').select('id, name, aliases, user_id').order('sort_order'),
    client.from('flavor_tags').select('name, category, user_id').order('sort_order'),
    client.from('beans').select('region, roaster, country_id')
      .eq('is_sample', false).order('created_at', { ascending: false }).limit(HISTORY_LIMIT),
  ])
  const queryError = countries.error ?? processing.error ?? varieties.error ?? flavorTags.error ?? beans.error
  if (queryError) {
    console.error(`[bean-photo-read] 讀選項失敗：${queryError.code ?? ''}`)
    return fail('service_unavailable')
  }
  const countryList = (countries.data ?? []) as unknown as Country[]
  const history = buildHistory((beans.data ?? []) as never, countryList)
  const options = {
    countries: countryList,
    processing: processing.data ?? [],
    varieties: varieties.data ?? [],
    flavorTags: flavorTags.data ?? [],
    history,
  } as unknown as ReadOptions
  console.info(`[bean-photo-read] 豆子 ${beans.data?.length ?? 0} 支 → 產區 ${history.regions.length}、店名 ${history.roasters.length}；風味標籤 ${options.flavorTags.length}`)

  // 5. 每日上限：數今天幾次、沒到就記一筆，由資料庫的函式一次做完。用使用者自己的身分呼叫
  const quota = await client.rpc('record_bean_photo_read' as never, { p_photo_count: checked.photos.length } as never)
  if (quota.error) console.error(`[bean-photo-read] 記錄辨識次數失敗：${quota.error.code ?? ''}`)
  const blocked = quotaReason(quota)
  if (blocked) return fail(blocked)

  // 6. 讀
  const result = await readBeanPhotos(checked.photos, options, claudeModelCall(apiKey))
  setResponseStatus(event, result.status)
  return result.body
})
