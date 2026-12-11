// 豆子表單的選項（系統內建的部分），直接從 migration 建出來的本機資料庫讀，不連正式庫。
// 使用者自建的處理法、品種不在這裡：正確答案是自建的時候，比對改用模型抄下來的原文（見 score.mjs）。
import { createDatabase } from '../../tests/helpers/pg.mjs'

export const ROAST_LEVELS = ['淺焙', '中淺焙', '中焙', '中深焙', '深焙'] // 《04》烘焙度；對應 roast_level 的五個值

export async function loadOptions() {
  const { rows } = await createDatabase()
  const countries = await rows('select name_zh, name_en, iso_code from countries order by sort_order, name_zh')
  const processing = await rows('select name, aliases from processing_methods where user_id is null order by sort_order')
  const varieties = await rows('select name, aliases from varieties where user_id is null order by sort_order')
  return { countries, processing, varieties }
}
