// 客戶端快取的 key 規則與失效對應。
//
// **這組測試的價值全在失效那一半。** 漏掉一條的症狀是：存完東西回上一頁，
// 畫面少一筆或多一筆，重新整理又正常了——沒有錯誤訊息、沒有 console，
// 而且因為要「先看過 A 頁再存 B 再回 A」才會發生，回報者通常重現不出來。
//
// 所以下面每一條都對照《快取失效對應關係》逐項驗，而不是驗「有清東西」。

import {
  cacheKeys, invalidationsFor, matchesPattern,
  checkCacheShape, describeShape, __resetCacheShapes,
} from '../../utils/cacheKeys.ts'
import { createReport, equal } from '../helpers/report.mjs'

/** 某個 key 會不會被這次寫入清掉 */
function cleared(key: string, mutation: Parameters<typeof invalidationsFor>[0]) {
  return invalidationsFor(mutation).some(pattern => matchesPattern(key, pattern))
}

export default function run() {
  const r = createReport('客戶端快取')

  const BEAN = 'bean-1'
  const OTHER_BEAN = 'bean-2'
  const BREW = 'brew-1'
  const SOURCE = 'brew-0'

  r.section('key 的形狀')
  r.check(cacheKeys.bean(BEAN) === 'beans:item:bean-1', '個別豆子')
  r.check(cacheKeys.beanList() === 'beans:list', '豆子列表')
  r.check(cacheKeys.beanActive() === 'beans:active', '總覽的沖煮中豆子')
  r.check(cacheKeys.brewPage(20) === 'brews:page:20', '時間軸分頁帶 range 起點')
  r.check(cacheKeys.brewsByBean(BEAN) === 'brews:bean:bean-1', '某支豆子的全部紀錄')
  r.check(cacheKeys.lookup('varieties') === 'lookup:varieties', '查表')
  r.check(cacheKeys.beanList() !== cacheKeys.beanActive(),
    '列表與總覽的沖煮中豆子是兩個 key——查詢條件不同（後者只取未喝完）')

  r.section('前綴比對')
  r.check(matchesPattern('brews:item:x', 'brews:*'), '星號結尾是前綴')
  r.check(!matchesPattern('beans:item:x', 'brews:*'), '前綴不同就不中')
  r.check(matchesPattern('beans:list', 'beans:list'), '沒有星號要完全相同')
  r.check(!matchesPattern('beans:list:x', 'beans:list'), '沒有星號時不做前綴比對')

  // ── 沖煮紀錄 ────────────────────────────────────────────
  r.section('新增／編輯／刪除沖煮紀錄')
  const brew = { kind: 'brew' } as const
  r.check(cleared(cacheKeys.brewPage(0), brew), '紀錄分頁時間軸第一頁')
  r.check(cleared(cacheKeys.brewPage(20), brew), '時間軸的其他頁也要清，不然接下來會接到舊資料')
  r.check(cleared(cacheKeys.brewsByBean(BEAN), brew), '該豆子的紀錄列表')
  r.check(cleared(cacheKeys.brewsByBean(OTHER_BEAN), brew),
    '別支豆子的也清——編輯時可能把紀錄改掛到另一支豆子上')
  r.check(cleared(cacheKeys.brewStats(), brew), '總覽與結算頁的統計')
  r.check(!cleared(cacheKeys.goals(), brew), '不動每週目標')
  r.check(cleared(cacheKeys.equipmentLastUsed(), brew),
    '器材的上次使用時間——它從 brews 反查，所以掛在 brews: 底下')
  r.check(cleared(cacheKeys.brew(BREW), brew), '該筆紀錄本身')
  r.check(cleared(cacheKeys.brewSteps(BREW), brew), '該筆紀錄的分段')
  r.check(cleared(cacheKeys.brewTags(BREW), brew), '該筆紀錄的風味標籤')
  r.check(cleared(cacheKeys.brew(SOURCE), brew),
    '來源紀錄也清——差異是拿本筆與來源比出來的，來源被編輯過就會算錯')
  r.check(cleared(cacheKeys.brewSteps(SOURCE), brew), '來源的分段同理（差異含分段結構）')
  r.check(!cleared(cacheKeys.beanList(), brew), '不動豆子列表——紀錄不影響豆子本身的欄位')
  r.check(!cleared(cacheKeys.equipment('grinder'), brew), '不動器材')

  // ── 豆子 ────────────────────────────────────────────────
  r.section('新增／編輯豆子')
  const bean = { kind: 'bean' } as const
  r.check(cleared(cacheKeys.beanList(), bean), '豆子列表')
  r.check(cleared(cacheKeys.beanActive(), bean), '總覽的沖煮中豆子區')
  r.check(cleared(cacheKeys.bean(BEAN), bean), '該豆子詳情')
  r.check(cleared(cacheKeys.beanOptions(), bean), '沖煮表單的豆子選單')
  // 豆子的欄位被內嵌在沖煮查詢裡：時間軸帶 beans(name)，
  // 紀錄詳情帶 beans(id, name, roast_date)，養豆天數是拿 roast_date 算的。
  r.check(cleared(cacheKeys.brewPage(0), bean),
    '時間軸也要清——它顯示的豆名是內嵌查來的，改豆名不清會留著舊名字')
  r.check(cleared(cacheKeys.brew(BREW), bean),
    '紀錄詳情也要清——養豆天數是拿豆子的 roast_date 算的')

  r.section('刪除豆子會連帶刪掉它的紀錄')
  // 外鍵是 cascade，確認對話框上就寫著「這支豆子的 N 筆沖煮紀錄會一併刪除」。
  r.check(cleared(cacheKeys.brewPage(0), bean), '時間軸不能留著已經不存在的紀錄')
  r.check(cleared(cacheKeys.brewStats(), bean), '總覽的統計（豆名、照片、烘焙度都在「上一杯」上）')
  r.check(cleared(cacheKeys.brewsByBean(BEAN), bean), '該豆子的紀錄列表')

  r.section('標記已喝完')
  const finished = { kind: 'bean-finished' } as const
  r.check(cleared(cacheKeys.beanList(), finished), '豆子列表的分組（未喝完在前）')
  r.check(cleared(cacheKeys.beanActive(), finished), '總覽的沖煮中豆子區要把它移掉')
  r.check(cleared(cacheKeys.bean(BEAN), finished), '詳情頁自己的開關狀態')
  r.check(cleared(cacheKeys.beanOptions(), finished), '豆子選單的分組（已喝完排後面）')
  r.check(!cleared(cacheKeys.brewPage(0), finished),
    '不動時間軸——is_finished 沒有被內嵌到時間軸的查詢裡')
  r.check(!cleared(cacheKeys.brewStats(), finished), '不動總覽的統計——「最近沖煮」不管豆子喝完沒有（2026-12-28）')

  r.section('修改每週目標')
  const goal = { kind: 'goal' } as const
  r.check(cleared(cacheKeys.goals(), goal), '目標的修改歷程')
  r.check(!cleared(cacheKeys.brewStats(), goal) && !cleared(cacheKeys.brewPage(0), goal), '紀錄的統計不動')

  r.section('新增／刪除器材')
  const equip = { kind: 'equipment' } as const
  r.check(cleared(cacheKeys.equipmentAll(), equip), '器材列表')
  r.check(cleared(cacheKeys.equipment('grinder'), equip), '表單的磨豆機選單')
  r.check(cleared(cacheKeys.equipment('dripper'), equip), '濾杯選單也清——預設器材可能改到別的類型')
  r.check(!cleared(cacheKeys.brewPage(0), equip), '不動時間軸')
  r.check(!cleared(cacheKeys.equipmentLastUsed(), equip),
    '不動上次使用時間——新增器材不會改變既有紀錄用過什麼')

  r.section('自建查表項目')
  const variety = { kind: 'lookup', table: 'varieties' } as const
  r.check(cleared(cacheKeys.lookup('varieties'), variety), '對應的查表選單')
  r.check(!cleared(cacheKeys.lookup('processing_methods'), variety),
    '只清那一張表——新增品種不影響處理法的選單')
  r.check(!cleared(cacheKeys.beanList(), variety), '不動豆子列表')

  r.section('照片的簽名網址：快取，但不跟著豆子的寫入失效')
  // 規則改過：原本是「一律不快取」，理由是網址有時效、過期後圖會裂。
  // 那個顧慮是對的，但每次換新網址會讓瀏覽器的 HTTP 快取完全失效——
  // 同一張圖 ?token=abc 與 ?token=xyz 被當成兩個資源，每次跳頁都重新下載。
  // 現在連同過期時間一起存，快過期才換，跨啟動也留著（localStorage，見 utils/photoUrlCache.ts）。
  const photoKey = cacheKeys.photoUrl('u1/bean-1.webp')
  r.check(photoKey === 'photo-url:u1/bean-1.webp', '掛在 photo_path 上')

  // 改豆名不該讓照片網址重新產生——那會讓整個列表的圖又全部重新下載。
  // 真正讓網址失效的只有換照片與刪照片，由 useBeanPhotos 明確清掉。
  r.check(!cleared(photoKey, { kind: 'bean' }), '豆子的寫入不清照片網址')
  r.check(!cleared(photoKey, { kind: 'bean-finished' }), '標記已喝完不清')
  r.check(!cleared(photoKey, { kind: 'brew' }), '紀錄的寫入不清')
  r.check(!photoKey.startsWith('beans:') && !photoKey.startsWith('brews:'),
    '不在 beans: 或 brews: 底下——否則會被那兩個前綴的失效一起帶走')

  r.section('同一個 key 的欄位集合必須一致')
  // 這件事實際發生過：BeanForm 用 'countries' 只查 id 與 name_zh，
  // CountrySelect 需要 continent。誰先跑誰決定，後到的拿到缺欄位的資料，
  // 洲別分組全部落空而畫面只顯示「找不到相符的」——沒有例外、沒有 console。
  __resetCacheShapes()
  const narrow = [{ id: '1', name_zh: '衣索比亞' }]
  const wide = [{ id: '1', name_zh: '衣索比亞', continent: 'africa', name_en: 'Ethiopia' }]

  r.check(checkCacheShape('countries', narrow) === null, '第一次只記錄，不警告')
  const warning = checkCacheShape('countries', wide)
  r.check(warning !== null, '第二次換了欄位就警告')
  r.check(!!warning && warning.includes('countries'), '警告帶出是哪一個 key')
  r.check(!!warning && warning.includes('continent'), '警告帶出這次的欄位，看得出差在哪')
  r.check(!!warning && warning.includes('不會有錯誤'),
    '警告說明為什麼要在意——它的症狀本來就不像錯誤')

  // 基準是第一次記下的那份，不會被後來的覆蓋——所以出錯的那個呼叫端
  // 每次都會警告，而不是只在第一次出現、之後就靜了
  r.check(checkCacheShape('countries', wide) !== null, '不相符的查詢每次都警告，不是只警告一次')
  r.check(checkCacheShape('countries', narrow) === null, '與基準相符的那一邊不警告')
  r.check(checkCacheShape('beans:list', wide) === null, '不同 key 各自獨立')

  r.section('欄位順序不影響判斷')
  __resetCacheShapes()
  checkCacheShape('k', [{ a: 1, b: 2 }])
  r.check(checkCacheShape('k', [{ b: 2, a: 1 }]) === null,
    'select 的欄位順序不同不算變更——會壞掉的是缺欄位，不是順序')

  r.section('無從判斷時不亂警告')
  __resetCacheShapes()
  r.check(describeShape([]) === null, '空陣列取不到代表列')
  r.check(describeShape(null) === null, 'null')
  r.check(describeShape('字串') === null, '非物件')
  r.check(checkCacheShape('k', []) === null, '空結果不記錄也不警告')
  r.check(checkCacheShape('k', wide) === null, '空結果之後的第一筆才開始記錄')

  r.section('單一物件也適用')
  __resetCacheShapes()
  checkCacheShape('beans:item:x', { id: '1', name: 'a', region: 'b' })
  r.check(checkCacheShape('beans:item:x', { id: '1', name: 'a' }) !== null,
    'maybeSingle 回傳的單一物件同樣比對得到')

  r.section('內嵌關聯的欄位也要比')
  // 第二次發生的就是這種：器材管理頁與沖煮表單都查 equipment_catalog，
  // 最外層七個欄位一模一樣，差別全在內嵌那一層的 grind_scale_*。
  // 只比最外層的話這個檢查會說沒事，而畫面上印著「刻度 undefined–undefined」。
  __resetCacheShapes()
  const catalogNarrow = [{
    id: 'e1', type: 'grinder', custom_name: null, is_default: true, catalog_id: 'c1', note: null,
    equipment_catalog: { brand: 'Comandante', model: 'C40', variant: null },
  }]
  const catalogWide = [{
    id: 'e1', type: 'grinder', custom_name: null, is_default: true, catalog_id: 'c1', note: null,
    equipment_catalog: {
      brand: 'Comandante', model: 'C40', variant: null,
      grind_scale_min: 0, grind_scale_max: 40, grind_scale_increment: 1,
      grind_scale_suggested_min: 18, grind_scale_suggested_max: 30, grind_scale_note: null,
    },
  }]
  r.check(equal(
    describeShape(catalogNarrow),
    'catalog_id,custom_name,equipment_catalog(brand,model,variant),id,is_default,note,type',
  ), '內嵌關聯展開成 欄位(子欄位)')
  r.check(checkCacheShape('equipment:all', catalogNarrow) === null, '第一次只記錄')
  const nested = checkCacheShape('equipment:all', catalogWide)
  r.check(nested !== null, '最外層相同、內嵌欄位不同，一樣要抓出來')
  r.check(!!nested && nested.includes('equipment_catalog.grind_scale_max'),
    '警告指到內嵌的那個欄位路徑，不用自己比對兩串欄位')

  r.section('內嵌關聯整批是 null 時不誤報')
  // 器材全是自建的時候，equipment_catalog 每一列都是 null，看不出子欄位。
  // 那是資料的樣子，不是查詢換了欄位——之後新增第一台型錄器材不該跳警告。
  __resetCacheShapes()
  const noCatalog = [{
    id: 'e2', type: 'grinder', custom_name: '阿嬤那台', is_default: false, catalog_id: null, note: null,
    equipment_catalog: null,
  }]
  r.check(checkCacheShape('equipment:all', noCatalog) === null, '第一次只記錄')
  r.check(checkCacheShape('equipment:all', catalogWide) === null,
    '後來出現有型錄的器材，不算欄位集合變了')
  // 基準要跟著變細，否則這之後再也抓不到真正缺欄位的查詢
  r.check(checkCacheShape('equipment:all', catalogNarrow) !== null,
    '知道內嵌長怎樣之後，缺欄位的查詢照樣抓得到')

  r.section('一對多的內嵌取得到子欄位')
  __resetCacheShapes()
  r.check(equal(
    describeShape([{ id: 'b1', brew_flavor_tags: [{ flavor_tags: { name: '柑橘' } }] }]),
    'brew_flavor_tags(flavor_tags(name)),id',
  ), '陣列型的內嵌關聯一樣展開')

  return r.finish()
}
