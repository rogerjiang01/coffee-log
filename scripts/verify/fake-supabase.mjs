// 驗證工具共用的假 Supabase（radius-audit、hero-contrast、shots；2026-12-02 由兩份合成一份）。
// 只在本機回固定的假資料，**請求不會到正式庫**。寫入一律回空的成功（stateful 除外）。
//
// 只做頁面畫得出來需要的那幾件事：Auth 的 user、各資料表的 GET（eq／is／in 與 limit；其他條件與排序不做）、
// Storage 的簽名網址與圖片、分享的兩支 RPC、登入失敗與註冊後等收信、
// 忘記密碼（寄送、驗證、更新密碼：驗證碼 WRONG_CODE 是錯的，密碼 SAME_PASSWORD 和原本的相同，其他都成功）。
// 關聯（beans ( … )、grinder:grinder_id ( … )）不會自己 join：要畫出來的就直接寫在那一列裡。
//
// **四組資料，用登入的使用者切換**（access token 的 sub）：
//   main    一般的使用者：radius-audit 原本的資料，再加上比較列很多的兩筆、各種烘焙度沒照片的豆子、
//           可捲距離很短的豆子詳情（12-01 捲動錯誤那支）
//   hero    主圖的對比量測：六支豆子各一筆、都在今天（hero-contrast 原本的資料，一字不改）
//   sample  新使用者：只有註冊時自動建立的範例資料
//   empty   完全沒有資料（只設了每週目標，才進得了總覽）
//   long    豆名與咖啡店名很長（2026-12-11，《03》§4.5.3 的三種寫法）：很長的全英文豆名＋很長的店名、沒有店名、豆名普通＋店名很長
//   longlast 同一批豆子，只有上週有評分：總覽的「上週最高分」（一行的寫法 C）
// 分開而不是混成一份：結算頁的「第 N 筆」「本週 N／M 杯」、總覽的卡片都跟著總數變，
// 混在一起的話，替某一支工具加一筆資料，另一支工具量到的畫面就跟著變。
//
// 控制：GET /__mode?share=fail 讓 create_brew_share 回 500（「分享建立失敗」的提示）。

import http from 'node:http'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const PHOTO = fs.readFileSync(fileURLToPath(new URL('../../public/splash/v1/cover-1.webp', import.meta.url)))
/** 接近全黑的豆袋照片：程式產生，不放圖進 repo */
const BLACK = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><rect width="1600" height="1600" fill="#060606"/></svg>'
const DAY = 86_400_000

export const USERS = {
  main: '00000000-0000-4000-8000-000000000001',
  hero: '00000000-0000-4000-8000-000000000002',
  sample: '00000000-0000-4000-8000-000000000003',
  empty: '00000000-0000-4000-8000-000000000004',
  long: '00000000-0000-4000-8000-000000000005',
  longlast: '00000000-0000-4000-8000-000000000006',
}
const userOf = id => ({ id, aud: 'authenticated', role: 'authenticated', email: 'fake@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' })

/** 忘記密碼：填這組驗證碼回「錯誤或已失效」、填這個新密碼回「和原密碼相同」 */
export const WRONG_CODE = '000000'
export const SAME_PASSWORD = 'samepass1'

/** 咖啡店名：hero 的每一支豆子都一樣，量測時用它認出「咖啡店名」那一行 */
export const ROASTER = '山鳥咖啡'
export const HERO_CASES = {
  photo: '有照片', 'none-medium-dark': '沒照片（中深焙）', 'none-dark': '沒照片（深焙）', long: '豆名很長', black: '接近全黑的照片', 'black-long': '接近全黑＋豆名很長',
}

// ── 系統表：每個使用者看到的都一樣 ─────────────────────────────
const CATALOG = [
  { id: 'k1', type: 'grinder', brand: 'Comandante', model: 'C40', variant: null, grind_scale_min: 0, grind_scale_max: 40, grind_scale_increment: 1, grind_scale_suggested_min: 18, grind_scale_suggested_max: 30, grind_scale_note: null },
  { id: 'k2', type: 'dripper', brand: 'Hario', model: 'V60', variant: '02', grind_scale_min: null, grind_scale_max: null, grind_scale_increment: null, grind_scale_suggested_min: null, grind_scale_suggested_max: null, grind_scale_note: null },
  { id: 'k3', type: 'dripper', brand: 'Kalita', model: 'Wave', variant: '155', grind_scale_min: null, grind_scale_max: null, grind_scale_increment: null, grind_scale_suggested_min: null, grind_scale_suggested_max: null, grind_scale_note: null },
  { id: 'k4', type: 'kettle', brand: 'Fellow', model: 'Stagg EKG', variant: null, grind_scale_min: null, grind_scale_max: null, grind_scale_increment: null, grind_scale_suggested_min: null, grind_scale_suggested_max: null, grind_scale_note: null },
]
const SYSTEM = {
  equipment_catalog: CATALOG,
  brew_methods: [
    // 4:6 法有分段模板：新增紀錄「選了手法 粉重空白」要看得到等粉重的說明（2026-12-12）
    { id: 'm1', name: '4:6 法', user_id: null, default_ratio: 15, step_template: { steps: [0.2, 0.2, 0.2, 0.2, 0.2].map((factor, i) => ({ type: 'pour', basis: 'total', factor, duration: i < 4 ? 30 : null })) } },
    // 三段式：碼錶四段填入之後換手法，段數不同（2026-12-26）。數值和 seed 一樣
    { id: 'm3', name: '三段式', user_id: null, default_ratio: 15, step_template: { steps: [{ type: 'bloom', basis: 'dose', factor: 2, duration: 30 }, { type: 'pour', basis: 'remaining', factor: 0.6, duration: 35 }, { type: 'pour', basis: 'remaining', factor: 0.4, duration: null }] } },
    // 名稱很長的手法：分段卡片的標題換行、入口留在右邊（2026-12-28）
    { id: 'm4', name: '淺焙專用三段式 慢速細水柱由內往外繞圈 第二版', user_id: null, default_ratio: 15, step_template: { steps: [{ type: 'bloom', basis: 'dose', factor: 2, duration: 30 }, { type: 'pour', basis: 'remaining', factor: 0.6, duration: 35 }, { type: 'pour', basis: 'remaining', factor: 0.4, duration: null }] } },
    { id: 'm2', name: '五段式 Rao Spin', user_id: null, default_ratio: 16, step_template: [] },
  ],
  flavor_tags: [{ id: 'f1', name: '柑橘', aliases: [], user_id: null, category: 'fruity' }, { id: 'f2', name: '莓果', aliases: [], user_id: null, category: 'fruity' }],
  countries: [{ id: 'c1', name_zh: '衣索比亞', name_en: 'Ethiopia', iso_code: 'ET', continent: 'africa' }, { id: 'c2', name_zh: '肯亞', name_en: 'Kenya', iso_code: 'KE', continent: 'africa' }, { id: 'c3', name_zh: '巴西', name_en: 'Brazil', iso_code: 'BR', continent: 'south_america' }],
  processing_methods: [{ id: 'p1', name: '水洗', user_id: null }, { id: 'p2', name: '日曬', user_id: null }],
  varieties: [{ id: 'v1', name: '藝伎', user_id: null }],
}
const catalogName = id => CATALOG.find(c => c.id === id)

// ── main：radius-audit 原本的資料，再加上新的情況 ───────────────────

/** 很長的使用水（2026-12-21）：shots 的紀錄詳情、結算頁、新增紀錄都用它。40 字以內（WATER_TYPE_MAX_LENGTH） */
export const LONG_WATER_TYPE = 'Kirkland Signature 好市多純水＋第三波咖啡水 1:1'
function mainData() {
  const uid = USERS.main
  const bean = (id, name, roast_level, photo_path = null, more = {}) => ({ id, user_id: uid, name, roast_level, photo_path, roast_date: '2026-11-01', is_finished: false, is_sample: false, ...more })
  const B1 = bean('b1', '瓜地馬拉 微微特南果', 'medium', 'u/b1.webp')
  const B2 = bean('b2', '範例-衣索比亞 耶加雪菲', 'medium_light')
  const B3 = bean('b3', '哥倫比亞 慧蘭 粉紅波旁 厭氧日曬 阿瓜斯莊園限量批次', 'light')
  const B4 = bean('b4', '肯亞 涅里 AA', null)
  // 2026-12-02 加的情況
  // 可捲距離很短（12-01 捲動錯誤那支）：豆名很長、沒有豆子資訊、沒有紀錄
  const B5 = { id: 'b5', user_id: uid, name: '衣索比亞 古吉 罕貝拉 布庫阿巴耶 九十號 厭氧日曬 限量微批次 第三批', roast_level: null, photo_path: null, roast_date: null, roaster: null, region: null, official_notes: null, is_finished: false, is_sample: false, countries: null, processing_methods: null, varieties: null }
  // 沒有照片的豆子，五種烘焙度都有（淺焙 b3、中淺焙 b2、沒填 b4 已經有了）
  const B6 = bean('b6', '盧安達 尼亞魯古魯', 'medium')
  const B7 = bean('b7', '印尼 曼特寧 林東', 'medium_dark')
  const B8 = bean('b8', '巴西 喜拉朵 黃波旁', 'dark')
  // 比較列很多的兩筆：同一支豆子、都是 5 段、能比的欄位都不同
  const B9 = bean('b9', '巴拿馬 翡翠莊園 藝伎', 'light', 'u/b9.webp', {
    roaster: '山鳥咖啡', region: '博克特', official_notes: '茉莉花、佛手柑、蜂蜜', countries: { name_zh: '衣索比亞' }, processing_methods: { name: '水洗' }, varieties: { name: '藝伎' },
    // 編輯頁讀的是 id（切換類型前後的截圖用這一支：四欄都有填）
    bean_type: 'single_origin', country_id: 'c1', processing_method_id: 'p1', variety_id: 'v1', bean_components: [],
  })
  // 2026-12-11 配方豆：有組成（SPECIAL BLEND，和 Figma 3740:2337 同一組內容）、沒有組成
  const B10 = bean('b10', 'SPECIAL BLEND', 'medium', 'u/b10.webp', {
    roaster: '山鳥咖啡', region: null, official_notes: null, countries: null, processing_methods: null, varieties: null, bean_type: 'blend',
    bean_components: [
      { component_index: 1, country_id: 'c1', note: '日曬', countries: { name_zh: '衣索比亞' } },
      { component_index: 2, country_id: 'c3', note: 'Fazenda Um Mundo Novo', countries: { name_zh: '巴西' } },
    ],
  })
  const B11 = bean('b11', '老虎配方', 'medium', null, {
    roaster: '山鳥咖啡', region: null, official_notes: null, countries: null, processing_methods: null, varieties: null, bean_type: 'blend', bean_components: [],
  })
  const EQUIP = [
    { id: 'e1', user_id: uid, catalog_id: 'k1', type: 'grinder', custom_name: null, is_default: true, is_sample: false, note: null, equipment_catalog: CATALOG[0] },
    { id: 'e2', user_id: uid, catalog_id: 'k2', type: 'dripper', custom_name: null, is_default: true, is_sample: true, note: null, equipment_catalog: CATALOG[1] },
    { id: 'e3', user_id: uid, catalog_id: null, type: 'kettle', custom_name: '月兔印 細口壺', is_default: false, is_sample: false, note: '0.7L', equipment_catalog: null },
    { id: 'e4', user_id: uid, catalog_id: null, type: 'grinder', custom_name: '小飛馬 600N', is_default: false, is_sample: false, note: null, equipment_catalog: null },
    { id: 'e5', user_id: uid, catalog_id: 'k3', type: 'dripper', custom_name: null, is_default: false, is_sample: false, note: null, equipment_catalog: CATALOG[2] },
    { id: 'e6', user_id: uid, catalog_id: 'k4', type: 'kettle', custom_name: null, is_default: true, is_sample: false, note: null, equipment_catalog: CATALOG[3] },
  ]
  const ref = (id) => {
    const e = EQUIP.find(x => x.id === id)
    return e ? { custom_name: e.custom_name, equipment_catalog: e.catalog_id ? (({ brand, model, variant }) => ({ brand, model, variant }))(catalogName(e.catalog_id)) : null } : null
  }
  let n = 0
  const brew = (brewed_at, beanRow, o) => ({ id: `r${++n}`, user_id: uid, bean_id: beanRow?.id ?? null, beans: beanRow, brewed_at, dose: 18, water_temp: 92, grind_setting: 28, total_time: 132, rating: 4, is_favorite: false, is_sample: false, ...o })
  const BREWS = [
    brew('2025-12-28T00:30:00Z', B1, { is_favorite: true }), // 不是今年＋收藏
    // r2：水溫有小數、有使用水（2026-12-21）。比較對象 r1 是 92 °C、沒填使用水：差異只列水溫
    brew('2026-11-23T00:30:00Z', B1, { is_favorite: true, water_temp: 92.5, water_type: 'Volvic 富維克' }),
    brew('2026-11-22T13:05:00Z', B2, { dose: 15, grind_setting: 20, total_time: 150, is_sample: true }),
    brew('2026-11-20T23:59:00Z', B3, { rating: null, dose: 20.5, grind_setting: 8.5, is_favorite: true }),
    brew('2026-11-18T02:00:00Z', B4, { rating: 2, water_temp: null, grind_setting: null, total_time: null }),
    brew('2026-11-15T04:00:00Z', null, { rating: 5 }),
    // 配方豆的第一杯（結算頁的「這支豆子」）：去年的紀錄，不影響本週、本月與上一杯
    brew('2025-06-01T01:00:00Z', B10, { id: 'r9', rating: 4, copied_from_brew_id: null }),
  ]
  const water = { r1: 288, r2: 288, r3: 225, r4: 320, r6: 300 }
  const STEPS = Object.entries(water).flatMap(([id, w]) => [[1, 40], [2, Math.round(w * 0.6)], [3, w]].map(([i, c]) => ({ brew_id: id, step_index: i, cumulative_water: c, hold_seconds: null, step_type: i === 1 ? 'bloom' : 'pour', note: null })))
  // 比較列很多：r8 是複製 r7 來的，比較對象就是 r7
  const pair = [
    // 使用水（2026-12-21）：r8 是很長的名稱（40 字以內），320 寬時看換行
    ['r7', '2026-12-01T00:00:00Z', { water_type: 'Volvic 富維克', dose: 15, water_temp: 92, grind_setting: 22, total_time: 150, rating: 3, method: 'm1', grinder: 'e1', dripper: 'e2', kettle: 'e3', water: [45, 105, 165, 205, 240], hold: [35, 20, 20, 15] }],
    ['r8', '2026-12-02T00:30:00Z', { water_type: LONG_WATER_TYPE, dose: 16, water_temp: 90.5, grind_setting: 24, total_time: 172, rating: 4, method: 'm2', grinder: 'e4', dripper: 'e5', kettle: 'e6', water: [48, 112, 176, 220, 256], hold: [40, 25, 20, 18], copied: 'r7' }],
  ]
  for (const [id, brewed_at, p] of pair) {
    BREWS.push({
      id, user_id: uid, bean_id: 'b9', beans: B9, brewed_at, copied_from_brew_id: p.copied ?? null, brew_method_id: p.method, grinder_id: p.grinder, dripper_id: p.dripper, kettle_id: p.kettle, filter_id: null, server_id: null,
      dose: p.dose, water_temp: p.water_temp, water_type: p.water_type ?? null, grind_setting: p.grind_setting, total_time: p.total_time, rating: p.rating, is_favorite: id === 'r8', is_sample: false, tasting_notes: null, intensity: { acidity: 4, sweetness: 3, body: 2, bitterness: 1 },
      brew_methods: { name: SYSTEM.brew_methods.find(m => m.id === p.method).name }, grinder: ref(p.grinder), dripper: ref(p.dripper), kettle: ref(p.kettle), filter: null, server: null,
    })
    p.water.forEach((w, i) => STEPS.push({ brew_id: id, step_index: i + 1, cumulative_water: w, hold_seconds: p.hold[i] ?? null, step_type: i === 0 ? 'bloom' : 'pour', note: null }))
  }
  // 只有時間沒有水量（2026-12-26）：碼錶四段填入、沒選手法也沒填水量。去年的紀錄，不影響本週、本月與上一杯
  BREWS.push(brew('2025-05-01T01:00:00Z', B6, { id: 'r10', water_temp: null, grind_setting: null, total_time: 168, rating: null, stopwatch_used: true, copied_from_brew_id: null }))
  for (const [i, [hold, pour]] of [[40, null], [18, 10], [22, 12], [null, 9]].entries()) {
    STEPS.push({ brew_id: 'r10', step_index: i + 1, cumulative_water: null, hold_seconds: hold, pour_seconds: pour, step_type: i === 0 ? 'bloom' : 'pour', note: null })
  }
  return {
    beans: [B1, B2, B3, B4, B5, B6, B7, B8, B9, B10, B11], brews: BREWS, brew_steps: STEPS, user_equipment: EQUIP,
    weekly_goals: [{ id: 'g1', user_id: uid, cups: 5, created_at: '2026-11-01T00:00:00Z' }], profiles: [{ id: uid }],
  }
}

// ── hero：hero-contrast 原本的資料。日期從 now 起算：紀錄在本週，結算頁才有「本週 N／G 杯」；烘焙日在過去，才有養豆天數
function heroData(now) {
  const uid = USERS.hero
  const ymd = t => new Date(t).toISOString().slice(0, 10)
  const SHORT = '衣索比亞 耶加雪菲 科契爾'
  const LONG = '哥倫比亞 慧蘭 粉紅波旁 厭氧日曬 阿瓜斯莊園限量批次 第二批'
  const beans = [
    ['photo', SHORT, 'u/photo.webp', 'light'],
    ['none-medium-dark', SHORT, null, 'medium_dark'],
    ['none-dark', SHORT, null, 'dark'],
    ['long', LONG, 'u/photo.webp', 'light'],
    ['black', SHORT, 'u/black.svg', 'light'],
    ['black-long', LONG, 'u/black.svg', 'light'],
  ].map(([id, name, photo_path, roast_level]) => ({
    id, user_id: uid, name, photo_path, roast_level, roaster: ROASTER, roast_date: ymd(now - 12 * DAY), region: '產區', official_notes: null,
    is_finished: false, is_sample: false, countries: { name_zh: '衣索比亞' }, processing_methods: { name: '水洗' }, varieties: null,
  }))
  // 每支豆子一筆紀錄（這支豆子的第一杯：小數據列的四項都有），收藏、有評分
  const brews = beans.map(bean => ({
    id: `r-${bean.id}`, user_id: uid, bean_id: bean.id, beans: bean, brewed_at: new Date(now).toISOString(), dose: 15, water_temp: 92, grind_setting: 21,
    total_time: 165, rating: 4, is_favorite: true, is_sample: false, tasting_notes: null, copied_from_brew_id: null, method_id: null, intensity: null,
  }))
  const steps = brews.flatMap(brew => [[1, 45, 30, 'bloom'], [2, 240, null, 'pour']]
    .map(([step_index, cumulative_water, hold_seconds, step_type]) => ({ brew_id: brew.id, step_index, cumulative_water, hold_seconds, step_type, note: null })))
  return {
    beans, brews, brew_steps: steps, profiles: [{ id: uid }],
    weekly_goals: [{ id: 'g1', user_id: uid, cups: 5, created_at: new Date(now - 60 * DAY).toISOString() }],
  }
}

// ── sample：新使用者，只有註冊時建立的範例資料（照 create_sample_data：一支豆子、一台磨豆機、一筆三段的紀錄）
function sampleData(now) {
  const uid = USERS.sample
  const bean = {
    id: 's-b1', user_id: uid, name: '範例-衣索比亞 耶加雪菲', roaster: '範例烘豆店', roast_level: 'medium_light', photo_path: null,
    roast_date: new Date(now - 10 * DAY).toISOString().slice(0, 10), region: '耶加雪菲', official_notes: '柑橘、花香', is_finished: false, is_sample: true,
    countries: { name_zh: '衣索比亞' }, processing_methods: { name: '水洗' }, varieties: null,
  }
  const grinder = { id: 's-e1', user_id: uid, catalog_id: 'k1', type: 'grinder', custom_name: null, is_default: false, is_sample: true, note: null, equipment_catalog: CATALOG[0] }
  const brew = {
    id: 's-r1', user_id: uid, bean_id: bean.id, beans: bean, brewed_at: new Date(now - 2 * DAY).toISOString(), copied_from_brew_id: null, brew_method_id: null,
    grinder_id: grinder.id, dripper_id: null, kettle_id: null, filter_id: null, server_id: null, dose: 15, water_temp: 92, grind_setting: 24, total_time: 150,
    rating: 4, is_favorite: false, is_sample: true, tasting_notes: '範例紀錄', intensity: null, brew_methods: null,
    grinder: { custom_name: null, equipment_catalog: { brand: 'Comandante', model: 'C40', variant: null } }, dripper: null, kettle: null, filter: null, server: null,
  }
  const steps = [[30, 30, 'bloom', '讓粉床完全濕透'], [147, 35, 'pour', '主萃取，帶出風味前調'], [225, null, 'pour', '補足後段醇厚度']]
    .map(([cumulative_water, hold_seconds, step_type, note], i) => ({ brew_id: brew.id, step_index: i + 1, cumulative_water, hold_seconds, step_type, note }))
  return {
    beans: [bean], brews: [brew], brew_steps: steps, user_equipment: [grinder], profiles: [{ id: uid }],
    weekly_goals: [{ id: 's-g1', user_id: uid, cups: 3, created_at: new Date(now - DAY).toISOString() }],
  }
}

// ── long、longlast：豆名與咖啡店名很長（2026-12-11，《03》§4.5.3）。日期是固定的，配合 shots 的時鐘（2026-12-02，週三）
const LONG_NAME = 'ETHIOPIA YIRGACHEFFE KOCHERE WASHED HEIRLOOM SPECIAL RESERVE MICROLOT NO. 7'
const LONG_ROASTER = 'SIMPLE KAFFA COFFEE ROASTERY TAIPEI XINYI FLAGSHIP'
function longBeans(uid) {
  const bean = (id, name, roaster, roast_level, photo_path = null) => ({
    id, user_id: uid, name, roaster, roast_level, photo_path, roast_date: '2026-11-20', region: null, official_notes: null,
    is_finished: false, is_sample: false, countries: null, processing_methods: null, varieties: null, bean_type: 'single_origin', bean_components: [],
  })
  return [
    bean('l1', LONG_NAME, LONG_ROASTER, 'light', 'u/l1.webp'),
    bean('l2', 'SPECIAL BLEND', null, 'medium'),
    bean('l3', '肯亞 涅里 AA', LONG_ROASTER, 'medium_light'),
    bean('l4', 'SUPERLONGSINGLEWORDBEANNAMEWITHOUTANYSPACESATALL', '山鳥咖啡', 'dark'),
  ]
}
function longData(uid, dates) {
  const beans = longBeans(uid)
  const brews = beans.map((bean, i) => ({
    id: `l-r${i + 1}`, user_id: uid, bean_id: bean.id, beans: bean, brewed_at: dates[i], copied_from_brew_id: null, brew_method_id: null,
    grinder_id: null, dripper_id: null, kettle_id: null, filter_id: null, server_id: null, dose: 15, water_temp: 92, grind_setting: 24, total_time: 150,
    rating: i === 0 ? 5 : 3, is_favorite: i === 0, is_sample: false, tasting_notes: null, intensity: null, brew_methods: null,
    grinder: null, dripper: null, kettle: null, filter: null, server: null,
  }))
  return {
    beans, brews, brew_steps: [], user_equipment: [], profiles: [{ id: uid }],
    weekly_goals: [{ id: `${uid}-g1`, user_id: uid, cups: 5, created_at: '2026-11-01T00:00:00Z' }],
  }
}

function emptyData(now) {
  const uid = USERS.empty
  return { profiles: [{ id: uid }], weekly_goals: [{ id: 'z-g1', user_id: uid, cups: 3, created_at: new Date(now - DAY).toISOString() }] }
}

// 分享碼 long1：豆名與咖啡店名很長（分享頁的大標題，2026-12-11）
const SHARED_LONG_BEAN = { name: 'ETHIOPIA YIRGACHEFFE KOCHERE WASHED HEIRLOOM SPECIAL RESERVE MICROLOT NO. 7', roaster: 'SIMPLE KAFFA COFFEE ROASTERY TAIPEI XINYI FLAGSHIP', roast_level: 'light', roast_date: '2026-11-20', has_photo: true }
const SHARED = { is_owner: false, bean: { name: '瓜地馬拉 微微特南果', roaster: '某某烘豆', roast_level: 'medium', roast_date: '2026-11-01', has_photo: true }, brewed_at: '2026-11-23T00:30:00Z', dose: 18, water_temp: 92, grind_setting: 28, total_time: 132, method: '4:6 法', grinder: 'Comandante C40', dripper: 'Hario V60 02', kettle: null,
  steps: [{ step_index: 1, step_type: 'bloom', cumulative_water: 40, hold_seconds: 30, note: null }, { step_index: 2, step_type: 'pour', cumulative_water: 170, hold_seconds: 20, note: null }, { step_index: 3, step_type: 'pour', cumulative_water: 288, hold_seconds: null, note: null }],
  rating: 4, is_favorite: true, intensity: { acidity: 3, sweetness: 4 }, flavor_tags: ['柑橘', '莓果'], notes: '很乾淨' }

function filter(rows, params) {
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'or', 'columns'].includes(key)) continue
    const [op, ...rest] = raw.split('.')
    const val = rest.join('.')
    rows = rows.filter((row) => {
      if (!(key in row)) return true
      const cell = row[key] === null ? 'null' : String(row[key])
      if (op === 'eq' || op === 'is') return cell === val
      if (op === 'in') return val.slice(1, -1).split(',').map(s => s.replace(/"/g, '')).includes(cell)
      return true
    })
  }
  const limit = params.get('limit')
  return limit ? rows.slice(0, Number(limit)) : rows
}

/** access token 的 sub → 哪一組資料。沒有登入（登入頁、分享頁）是 main */
function userIdOf(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '')
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub ?? USERS.main }
  catch { return USERS.main }
}

/** 登入流程的驗證用（stateful）：這個密碼登得進 main，其他密碼照樣是「帳號或密碼不正確」 */
export const FLOW_PASSWORD = 'laeta-flow'

/** 新增（POST）：stateful 時真的存起來，之後的 GET 讀得到。關聯不會自己 join，紀錄要用的豆子直接寫進那一列 */
function insertRows(tables, table, body) {
  const rows = [body].flat().map(row => ({ id: randomUUID(), created_at: new Date().toISOString(), ...row }))
  tables[table] ??= []
  for (const row of rows) {
    if (table === 'brews') row.beans = tables.beans?.find(bean => bean.id === row.bean_id) ?? null
    if (table === 'brews') row.is_sample = false
  }
  // 查詢的排序（order）這裡不做：新的紀錄放最前面，和「沖煮日期新的在前」一致
  if (table === 'brews') tables[table].unshift(...rows)
  else tables[table].push(...rows)
  return rows
}

function handler(data, stateful) {
  const mode = { share: 'ok' }
  return (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*')
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD')
    res.setHeader('Access-Control-Expose-Headers', 'content-range')
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
    const url = new URL(req.url, 'http://x')
    if (url.pathname.startsWith('/storage/v1/object/sign/') && req.method === 'GET') {
      const black = /\/black\.(svg|thumb)$/.test(url.pathname)
      res.setHeader('content-type', black ? 'image/svg+xml' : 'image/webp')
      return res.end(black ? BLACK : PHOTO)
    }
    res.setHeader('content-type', 'application/json')
    const uid = userIdOf(req)
    if (url.pathname === '/auth/v1/user' && req.method === 'PUT') {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        if (JSON.parse(body || '{}').password === SAME_PASSWORD) {
          res.writeHead(422)
          return res.end(JSON.stringify({ code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' }))
        }
        res.end(JSON.stringify(userOf(uid)))
      })
      return
    }
    if (url.pathname === '/auth/v1/user') return res.end(JSON.stringify(userOf(uid)))
    if (url.pathname === '/auth/v1/recover') return res.end('{}')
    if (url.pathname === '/auth/v1/verify') {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        if (JSON.parse(body || '{}').token === WRONG_CODE) {
          res.writeHead(403)
          return res.end(JSON.stringify({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }))
        }
        res.end(JSON.stringify(sessionOf(USERS.main)))
      })
      return
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/') && req.method === 'POST') {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        const { paths } = JSON.parse(body || '{}')
        // 一次要很多張（createSignedUrls，body 有 paths）回陣列；只要一張（createSignedUrl，路徑在網址上）回物件
        res.end(JSON.stringify(paths
          ? paths.map(path => ({ path, signedURL: `/object/sign/bean-photos/${path}?token=x`, error: null }))
          : { signedURL: `${url.pathname.slice('/storage/v1'.length)}?token=x` }))
      })
      return
    }
    if (url.pathname === '/__mode') { mode.share = url.searchParams.get('share'); return res.end('{}') }
    if (stateful && url.pathname === '/auth/v1/token') {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        const input = JSON.parse(body || '{}')
        const ok = url.searchParams.get('grant_type') === 'refresh_token' || input.password === FLOW_PASSWORD
        if (!ok) res.writeHead(400)
        res.end(JSON.stringify(ok ? sessionOf(USERS.main) : { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }))
      })
      return
    }
    if (stateful && url.pathname.startsWith('/rest/v1/') && req.method === 'POST' && !url.pathname.startsWith('/rest/v1/rpc/')) {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        const rows = insertRows(data[uid], url.pathname.slice('/rest/v1/'.length), JSON.parse(body || '[]'))
        const one = (req.headers.accept || '').includes('vnd.pgrst.object')
        res.writeHead(201)
        res.end(JSON.stringify(one ? rows[0] : rows))
      })
      return
    }
    if (url.pathname === '/auth/v1/token') { res.writeHead(400); return res.end(JSON.stringify({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })) }
    if (url.pathname === '/auth/v1/signup') return res.end(JSON.stringify({ ...userOf('00000000-0000-4000-8000-000000000009'), identities: [{ id: 'x' }], confirmation_sent_at: '2026-11-24T00:00:00Z' }))
    if (url.pathname === '/rest/v1/rpc/get_shared_brew') {
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        const code = (() => { try { return JSON.parse(body || '{}').share_code } catch { return null } })()
        res.end(JSON.stringify(code === 'long1' ? { ...SHARED, bean: SHARED_LONG_BEAN } : SHARED))
      })
      return
    }
    if (url.pathname === '/rest/v1/rpc/create_brew_share') {
      if (mode.share === 'fail') { res.writeHead(500); return res.end(JSON.stringify({ code: 'XX000', message: 'fake failure' })) }
      // 成功時回傳建立的代碼（BrewShare 比對它判斷成功）
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => res.end(JSON.stringify(JSON.parse(body || '{}').p_code ?? null)))
      return
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return res.end('null')
    const one = (req.headers.accept || '').includes('vnd.pgrst.object')
    if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') {
      const table = url.pathname.slice('/rest/v1/'.length)
      const rows = filter(SYSTEM[table] ?? data[uid]?.[table] ?? [], url.searchParams)
      if (one) return rows.length ? res.end(JSON.stringify(rows[0])) : (res.writeHead(406), res.end(JSON.stringify({ code: 'PGRST116', message: 'no rows' })))
      res.setHeader('content-range', `0-${rows.length - 1}/${rows.length}`)
      return res.end(JSON.stringify(rows))
    }
    // 修改（PATCH）：回傳套用修改之後的列（符合條件的）。
    // 碼錶「填入紀錄」會把記錄停水時長打開（profiles.record_step_times），沒有這段的話 update 回空陣列、開關退回並報錯（2026-12-14）
    if (url.pathname.startsWith('/rest/v1/') && req.method === 'PATCH') {
      const table = url.pathname.slice('/rest/v1/'.length)
      let body = ''
      req.on('data', c => body += c)
      req.on('end', () => {
        const patch = (() => { try { return JSON.parse(body || '{}') } catch { return {} } })()
        // 不寫回資料：同一輪 shots 共用一份資料，寫回去的話後面的狀態會跟著變（截圖的結果就看跑的順序）
        const rows = filter(data[uid]?.[table] ?? [], url.searchParams).map(row => ({ ...row, ...patch }))
        res.end(JSON.stringify(one ? (rows[0] ?? {}) : rows))
      })
      return
    }
    res.end(one ? '{}' : '[]')
  }
}

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
/** 偽造的 session（簽章是假的，只有這裡會收到它，不驗） */
function sessionOf(uid) {
  const iat = Math.floor(Date.now() / 1000), exp = iat + 3600 * 24 * 365
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, aud: 'authenticated', role: 'authenticated', exp, iat, email: 'fake@example.test' })}.sig`
  return { access_token: token, token_type: 'bearer', expires_in: 3600 * 24 * 365, expires_at: exp, refresh_token: 'fake', user: userOf(uid) }
}

/**
 * 啟動假 Supabase。now：hero、sample、empty 的資料從這個時間起算（shots 傳固定的時間，畫面每天都一樣）。
 * stateful：能用 FLOW_PASSWORD 登入，新增的資料真的存起來（pnpm flow、模擬器用）；其他工具不開，寫入照樣回空的成功。
 * 回傳 server（用完 close）、data（四組資料）、cookieFor(使用者)：偽造的登入 cookie
 */
export async function startFakeSupabase(port, { now = Date.now(), stateful = false } = {}) {
  const data = {
    [USERS.main]: mainData(), [USERS.hero]: heroData(now), [USERS.sample]: sampleData(now), [USERS.empty]: emptyData(now),
    // long：本週（12/1、11/30）；longlast：只有上週（11/25–11/23），本週沒有評分
    [USERS.long]: longData(USERS.long, ['2026-12-01T01:00:00Z', '2026-11-30T23:00:00Z', '2026-11-30T03:00:00Z', '2026-11-29T03:00:00Z']),
    [USERS.longlast]: longData(USERS.longlast, ['2026-11-25T01:00:00Z', '2026-11-24T03:00:00Z', '2026-11-23T03:00:00Z', '2026-11-22T03:00:00Z']),
  }
  const server = http.createServer(handler(data, stateful))
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  const cookieFor = (name = 'main') => `base64-${b64(sessionOf(USERS[name]))}`
  return { server, data: { main: data[USERS.main], hero: data[USERS.hero], sample: data[USERS.sample], empty: data[USERS.empty], long: data[USERS.long], longlast: data[USERS.longlast] }, cookieFor }
}
