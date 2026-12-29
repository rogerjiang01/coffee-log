// 驗證工具共用的狀態清單（radius-audit 與 shots；2026-12-02 從 radius-audit 的 STATES 搬來，再加上新的資料情況）。
//
// **加一筆就多一組截圖、多一組量測。** 每一筆：
//   page    頁面名稱（shots 的 index.html 依它分組、檔名的第一段）
//   state   狀態名稱（檔名的第二段）。page＋state 不能重複
//   url     先打開的網址
//   user    用哪一組假資料登入（fake-supabase.mjs 的 USERS），預設 main；false 是沒有登入
//   act     打開之後要做的事（點按鈕、開對話框）
//   hang    資料表的請求永遠不回：載入中的骨架
//   share   'fail' 讓建立分享失敗
//   hero    有主圖的頁面（結算頁、豆子詳情）：shots 另外截第一屏
//   screen  另外截一張「畫面」：停在 act 做完的捲動位置、視窗大小（全螢幕浮層、捲到一半時固定在畫面上的東西）
// --only 比對的是「page state」。

import { APP, ROOT, openSummary } from './env.mjs'
import { HERO_CASES, LONG_WATER_TYPE, SAME_PASSWORD, WRONG_CODE } from './fake-supabase.mjs'

const click = (p, sel) => p.locator(sel).first().click()
const openShare = async (p) => { await click(p, 'button[aria-label="分享"]'); await p.waitForTimeout(400) }
const summary = id => p => openSummary(p, id, null).then(() => p.waitForTimeout(1500))

/** 忘記密碼：寄出驗證碼、進步驟二；給了 token 就填驗證碼與新密碼並送出 */
const RESET_CODE = 'input[autocomplete=one-time-code]'
const resetPassword = async (p, token, password) => {
  await p.locator('#email').fill('fake@example.test')
  await click(p, 'button[type=submit]')
  await p.locator(RESET_CODE).waitFor()
  // 填滿 6 位自動驗證
  await p.locator(RESET_CODE).fill(token)
  if (token.length < 6) return
  if (token === WRONG_CODE) return p.getByText('驗證碼錯誤或已失效').waitFor()
  await p.locator('#new-password').waitFor()
  if (!password) return
  await p.locator('#new-password').fill(password)
  await click(p, 'button[type=submit]')
  await p.waitForTimeout(800)
}

const PAGE_OF = {
  '/': '總覽', '/brews': '紀錄列表', '/beans': '豆子列表', '/equipment': '器材列表', '/settings': '設定', '/brews/r2': '紀錄詳情', '/beans/b1': '豆子詳情',
  '/brews/r2/summary': '結算頁', '/s/abc123': '分享頁', '/goal': '目標設定', '/beans/new': '新增豆子', '/beans/b1/edit': '編輯豆子', '/brews/new': '新增紀錄',
  '/brews/r2/edit': '編輯紀錄', '/equipment/new': '新增器材', '/equipment/e1/edit': '編輯器材',
  '/beans/b10': '豆子詳情', '/beans/b11': '豆子詳情', '/beans/b9/edit': '編輯豆子', '/beans/b10/edit': '編輯豆子', '/beans/b11/edit': '編輯豆子',
}

// ── 拍豆袋辨識（2026-12-10，《03》§4.26）：/api/bean-photo/read 換成假的回應，不呼叫真的模型 ──
// 2026-12-11 起回傳類型與產地清單（指示 v5）
const READ_RESULT = {
  name: null, roaster: '山鳥咖啡', roast_date: '2026-11-01', roast_date_options: ['2026-11-01', '2026-11-08'], roast_level: 'light',
  bean_type: 'single_origin',
  origins: [{ country_id: 'c1', region: '耶加雪菲 孔加', processing_method: { id: 'p1', name: '水洗' }, variety: { id: null, name: '74158' }, estate: null }],
  official_notes: '茉莉花、檸檬、紅茶',
}
/** SPECIAL BLEND：衣索比亞（日曬）＋巴西（Fazenda Um Mundo Novo） */
const READ_BLEND = {
  name: 'SPECIAL BLEND', bean_type: 'blend',
  origins: [
    { country_id: 'c1', region: null, processing_method: { id: 'p2', name: '日曬' }, variety: null, estate: null },
    { country_id: 'c3', region: null, processing_method: null, variety: null, estate: 'Fazenda Um Mundo Novo' },
  ],
}
const pickType = (p, label) => p.locator(`[role="radiogroup"][aria-label="豆子類型"] [role="radio"]:has-text("${label}")`).click()
const HANDWRITING = '照片含手寫文字，辨識結果可能有誤，請檢查各欄位。'
const readError = (reason, status, message, action) => ({ status, json: { error: { reason, message, action } } })
/** 假的辨識：'hang' 永遠不回；其他是 { status, json } */
const mockRead = (p, reply) => p.route('**/api/bean-photo/read', route => (reply === 'hang' ? undefined : route.fulfill(reply)))
const ok = (fields = {}, warning = null) => ({ status: 200, json: { fields: { ...READ_RESULT, ...fields }, warning } })
/** 按辨識按鈕、在系統的選擇照片裡選一張（和使用者一樣的路徑：按鈕決定這張要不要同時當封面） */
async function pickReadPhoto(p, file = `${ROOT}public/splash/v1/cover-1.webp`) {
  const chooser = p.waitForEvent('filechooser')
  await p.locator('button:has-text("拍攝照片")').first().click()
  await (await chooser).setFiles(file)
}
async function readFlow(p, reply, { crop, wait = 800, file } = {}) {
  await mockRead(p, reply)
  await pickReadPhoto(p, file)
  if (crop === 'confirm' || crop === 'cancel') {
    const button = p.locator(`dialog[open] button:has-text("${crop === 'confirm' ? '確認裁切' : '取消'}")`)
    await button.waitFor()
    await p.waitForTimeout(600)
    await button.click()
  }
  await p.waitForTimeout(wait)
}

/** 點「濾紙與分享壺」的標題列（2026-12-21）。at：把這一次的過渡停在這個比例（0.5 是一半），不給就等過渡跑完。
 *  沒有過渡可停（例如過渡沒有加上）就丟錯，截圖不會假裝停在一半 */
async function toggleExtra(p, at) {
  const button = p.locator('button[aria-expanded]:has-text("濾紙與分享壺")')
  await button.evaluate(node => node.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(300)
  const count = await button.evaluate(async (node, at) => {
    node.click()
    if (at === undefined) return -1
    // Vue 在下一個 microtask 才改 class，過渡那時才開始
    await new Promise(resolve => setTimeout(resolve, 0))
    const card = node.closest('.form-card')
    const animations = card.getAnimations({ subtree: true })
    for (const a of animations) {
      a.pause()
      a.currentTime = a.effect.getComputedTiming().duration * at
    }
    return animations.length
  }, at)
  if (count === 0) throw new Error('濾紙與分享壺：點了標題列之後沒有過渡可以停')
  await p.waitForTimeout(400)
}

/** 按下效果（2026-12-16）：把元素捲到畫面中間；held 時在它上面送一個手指的 pointerdown、按住不放，等過了延遲。
 *  沒有變深（data-pressed 不在那一列、卡片或膠囊上）就丟錯，截圖不會假裝成功 */
async function pressHold(p, selector, held) {
  const el = p.locator(selector).first()
  await el.evaluate(node => node.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(400)
  if (!held) return
  await el.evaluate((node) => {
    const box = node.getBoundingClientRect()
    node.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0,
      clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
    }))
  })
  await p.waitForTimeout(400)
  const pressed = await p.evaluate(() => document.querySelectorAll('[data-pressed]').length)
  if (pressed !== 1) throw new Error(`按住 ${selector}：data-pressed 有 ${pressed} 個（應該是 1 個）`)
}
/** 頁面、網址、名稱、要按的元素、按之前要做的事 */
const PRESS_CASES = [
  ['紀錄列表', '/brews', '紀錄卡片', '.brew-card'],
  ['總覽', '/', '卡片', 'a.app-card'],
  ['豆子列表', '/beans', '列', '.two-line-row a'],
  ['編輯紀錄', '/brews/r2/edit', '豆子的列', '#brew-bean'],
  ['編輯紀錄', '/brews/r2/edit', '日期的列', '#brew-at'],
  ['編輯紀錄', '/brews/r2/edit', '器材的列', '.sheet-trigger:not(#brew-bean)'],
  ['編輯紀錄', '/brews/r2/edit', '分段摘要', 'button[aria-label="編輯分段"]'],
  ['編輯紀錄', '/brews/r2/edit', '風味標籤 未選', '.choice-chip[aria-pressed="false"]'],
  // r2 沒有選風味：先選第一個
  ['編輯紀錄', '/brews/r2/edit', '風味標籤 已選', '.choice-chip[aria-pressed="true"]', async (p) => { await click(p, '.choice-chip[aria-pressed="false"]'); await p.waitForTimeout(400) }],
]

/** 頁面捲到中段（可捲距離的一半），等上緣漸層淡入（2026-12-16） */
async function scrollMid(p) {
  await p.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) / 2))
  await p.waitForTimeout(500)
}

// 新增紀錄：打開分段子頁、選 4:6 法、按「完成」回到表單，捲到分段卡片
async function pickMethod(p, method = 'm1') {
  await click(p, 'button[aria-label="新增分段"]')
  await p.locator('dialog[open] #brew-method').waitFor()
  await p.waitForTimeout(400)
  await p.locator('dialog[open] #brew-method').selectOption(method)
  await click(p, 'dialog[open] button[aria-label="完成"]')
  await p.waitForTimeout(600)
  await p.locator('text=填入粉重後帶入分段').or(p.locator('button[aria-label="編輯分段"]')).first().scrollIntoViewIfNeeded()
}

// 新增紀錄：打開分段子頁、選 4:6 法，停在子頁（2026-12-14）
async function pickMethodInSheet(p) {
  await click(p, 'button[aria-label="新增分段"]')
  await p.locator('dialog[open] #brew-method').waitFor()
  await p.waitForTimeout(400)
  await p.locator('dialog[open] #brew-method').selectOption('m1')
  await p.waitForTimeout(600)
}

// ── 碼錶（2026-12-14，《02》§5「碼錶」）：瀏覽器的時鐘固定（shots 的 setFixedTime），切換時把時鐘撥到指定的秒數 ──
/** 按「開始沖煮」打開碼錶（準備狀態，2026-12-15） */
async function openStopwatch(p) {
  await click(p, 'button:has-text("開始沖煮")')
  await p.locator('dialog[open] .stopwatch__toggle').waitFor()
  await p.waitForTimeout(400)
}
/** 準備狀態按大按鈕：倒數 3（2026-12-15）。按之前把時鐘固定在現在（radius-audit 沒有固定時鐘：不固定的話按下的時間比這裡記的晚），停在 3。回傳按下的時間 */
async function beginCountdown(p) {
  await openStopwatch(p)
  const pressed = await p.evaluate(() => Date.now())
  await p.clock.setFixedTime(pressed)
  await click(p, 'dialog[open] .stopwatch__toggle')
  await p.waitForTimeout(400)
  return pressed
}
/** 按「開始沖煮」、按大按鈕、時鐘撥過倒數的 3 秒開始計時（0 秒），依序在 switches 的秒數按大按鈕，最後把時鐘撥到 now 秒。回傳開始的時間 */
async function runStopwatch(p, switches, now) {
  const base = (await beginCountdown(p)) + 3000
  await p.clock.setFixedTime(base)
  await p.locator('dialog[open] .stopwatch__status').waitFor()
  for (const s of switches) {
    await p.clock.setFixedTime(base + s * 1000)
    await p.waitForTimeout(300)
    await click(p, 'dialog[open] .stopwatch__toggle')
  }
  await p.clock.setFixedTime(base + now * 1000)
  await p.waitForTimeout(600)
  return base
}
/** 停水中、完成兩段：悶蒸（注水 8 停水 32）、第 1 段（注水 10 停水 18）、第 2 段注水 12，停水中 */
const TWO_LAPS = [8, 40, 50, 68, 80]
async function endStopwatch(p) {
  await runStopwatch(p, TWO_LAPS, 168)
  await click(p, 'dialog[open] button:has-text("結束沖煮")')
  await p.waitForTimeout(500)
}

// ── 選擇頁（2026-12-20）：用手指點開（pointerType touch，和 iPhone 一樣不給搜尋框焦點），等進場動畫跑完
async function sheetOpened(p) {
  await p.locator('dialog[open] .select-sheet').waitFor()
  await p.waitForTimeout(500)
}
async function tapOpen(p, selector, nth = 0) {
  const el = p.locator(selector).nth(nth)
  await el.scrollIntoViewIfNeeded()
  await el.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, clientX: box.left + 4, clientY: box.top + 4 }
    node.dispatchEvent(new PointerEvent('pointerdown', init))
    node.dispatchEvent(new PointerEvent('pointerup', init))
    node.click()
  })
  await sheetOpened(p)
}
async function search(p, text) {
  await p.locator('dialog[open] .select-sheet__search').fill(text)
  await p.waitForTimeout(400)
}

export const STATES = [
  // ── 頁面：四個分頁第一層、設定、紀錄詳情、豆子詳情、結算頁、分享頁、目標設定
  ...['/', '/brews', '/beans', '/equipment', '/settings', '/brews/r2', '/beans/b1', '/s/abc123', '/goal'].map(url => ({ page: PAGE_OF[url], state: '一般', url })),
  // 結算頁直接開網址：沒有 ticket，導回紀錄詳情（radius-audit 原本就有這一筆）
  { page: '結算頁', state: '直接開網址', url: '/brews/r2/summary' },
  // 結算頁（2026-11-26 改版）：r2 有照片、有比較對象；r5 沒有照片、沒填烘焙度、這支豆子的第一杯
  { page: '結算頁', state: '有照片', url: '/', act: summary('r2'), hero: true },
  { page: '結算頁', state: '沒有照片 第一杯', url: '/', act: summary('r5'), hero: true },
  { page: '結算頁', state: '分享對話框', url: '/', act: async (p) => { await summary('r2')(p); await openShare(p) } },
  // ── 2026-12-02 的資料情況
  // 比較列很多：兩筆都 5 段、能比的欄位都不同（悶蒸時間自己一列，各段累積水量、各段停水時長是一串值）
  { page: '紀錄詳情', state: '比較列很多', url: '/brews/r8' },
  { page: '結算頁', state: '比較列很多', url: '/', act: summary('r8'), hero: true },
  // 可捲距離很短（12-01 的捲動錯誤）：豆名很長、沒有豆子資訊、沒有紀錄
  { page: '豆子詳情', state: '可捲距離很短', url: '/beans/b5', hero: true },
  // 沒有照片：五種烘焙度與沒填
  ...[['b3', '淺焙'], ['b2', '中淺焙'], ['b6', '中焙'], ['b7', '中深焙'], ['b8', '深焙'], ['b4', '烘焙度沒填']]
    .map(([id, roast]) => ({ page: '豆子詳情', state: `沒有照片 ${roast}`, url: `/beans/${id}`, hero: true })),
  // 主圖的對比量測用的六種豆子（hero 那一組資料，hero-contrast 量的就是這些）
  ...Object.entries(HERO_CASES).flatMap(([id, label]) => [
    { page: '豆子詳情', state: `主圖 ${label}`, url: `/beans/${id}`, user: 'hero', hero: true },
    { page: '結算頁', state: `主圖 ${label}`, url: `/brews/r-${id}`, user: 'hero', act: summary(`r-${id}`), hero: true },
  ]),
  // 新使用者：只有範例資料
  ...['/', '/brews', '/beans', '/equipment'].map(url => ({ page: PAGE_OF[url], state: '新使用者（只有範例）', url, user: 'sample' })),
  { page: '紀錄詳情', state: '範例紀錄', url: '/brews/s-r1', user: 'sample' },
  { page: '豆子詳情', state: '範例豆子', url: '/beans/s-b1', user: 'sample', hero: true },
  // 完全沒有資料（空狀態）
  ...['/', '/brews', '/beans', '/equipment'].map(url => ({ page: PAGE_OF[url], state: '空狀態', url, user: 'empty' })),

  // ── 六張表單與錯誤狀態
  ...['/beans/new', '/beans/b1/edit', '/brews/new', '/brews/r2/edit', '/equipment/new', '/equipment/e1/edit'].map(url => ({ page: PAGE_OF[url], state: '一般', url })),
  // 第一次新增紀錄（2026-12-24）：只有範例紀錄的人，標題下方多一句說明
  { page: '新增紀錄', state: '第一次', url: '/brews/new', user: 'sample' },
  // 器材的新增、編輯：儲存是頁首右上的 ✓（2026-12-21），型號沒選時停用，按不出「欄位錯誤」——「新增器材 一般」就是停用的樣子
  ...['/beans/new', '/brews/new'].map(url => ({ page: PAGE_OF[url], state: '欄位錯誤', url, act: p => click(p, 'button[type=submit]') })),
  // 2026-12-15：必填提示一填好就消失（按鈕旁的總提示照舊）。紀錄：填了粉重；豆子：填了豆名；器材：選了型號
  // 水溫一位小數與使用水（2026-12-21）：一個字一個字打「92.55」（第二位小數打不進去，框裡是 92.5）、使用水填很長的名稱再離開（最多兩行）
  { page: '新增紀錄', state: '水溫 92.5 使用水很長', url: '/brews/new', act: async (p) => {
    await p.locator('#brew-temp').pressSequentially('92.55')
    await p.locator('#brew-water-type').fill(LONG_WATER_TYPE)
    await p.locator('#brew-water-type').blur()
    await p.locator('#brew-temp').scrollIntoViewIfNeeded()
    await p.waitForTimeout(300)
  } },
  // 照這次再沖一次（2026-12-21）：r8 的水溫 90.5、很長的使用水都帶進來
  { page: '新增紀錄', state: '照這次再沖一次 使用水很長', url: '/brews/new?copy=r8', act: async (p) => {
    await p.locator('#brew-water-type').scrollIntoViewIfNeeded()
    await p.waitForTimeout(300)
  } },
  { page: '新增紀錄', state: '欄位錯誤 填了粉重', url: '/brews/new', act: async (p) => { await click(p, 'button[type=submit]'); await p.locator('#brew-dose').fill('18'); await p.waitForTimeout(300) } },
  { page: '新增豆子', state: '欄位錯誤 填了豆名', url: '/beans/new', act: async (p) => { await click(p, 'button[type=submit]'); await p.locator('#bean-name').fill('衣索比亞 古吉'); await p.waitForTimeout(300) } },
  // 器材（2026-12-21）：在型號的選擇頁選一台、按 ✓，頁首右上的 ✓（儲存）變成可以按
  { page: '新增器材', state: '選了型號', url: '/equipment/new', screen: true, act: async (p) => {
    await tapOpen(p, 'button:has-text("選擇型號")')
    await click(p, 'dialog[open] button:has-text("Comandante")')
    await click(p, 'dialog[open] button[aria-label="完成"]')
    await p.waitForTimeout(600)
  } },
  // 編輯器材捲到底：暫存狀態與刪除（2026-12-21，儲存移到右上之後最下面只剩這兩樣）
  { page: '編輯器材', state: '捲到底', url: '/equipment/e1/edit', screen: true, act: async (p) => {
    await p.locator('#equipment-note').fill('換了刀盤')
    await p.waitForTimeout(1200)
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await p.waitForTimeout(400)
  } },
  // 儲存失敗：錯誤訊息在表單最上面，捲到底再按 ✓ 也會捲回來（2026-12-21）。假 Supabase 的寫入一律成功，這裡把修改擋成 500
  { page: '編輯器材', state: '儲存失敗', url: '/equipment/e1/edit', screen: true, act: async (p) => {
    await p.route('**/rest/v1/user_equipment**', route => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'fake failure' }) })
      : route.fallback())
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await p.waitForTimeout(300)
    await click(p, 'button[aria-label="儲存"]')
    await p.waitForTimeout(1200)
  } },
  // 子頁
  { page: '編輯紀錄', state: '分段子頁', url: '/brews/r2/edit', act: p => click(p, 'button[aria-label="編輯分段"]') },
  // 選了沖煮手法、粉重還沒填：分段卡片說明「填入粉重後帶入分段」；填了粉重就帶入、說明消失（2026-12-12）
  { page: '新增紀錄', state: '選了手法 粉重空白', url: '/brews/new', act: pickMethod },
  { page: '新增紀錄', state: '選了手法 填了粉重', url: '/brews/new', act: async (p) => { await pickMethod(p); await p.locator('#brew-dose').fill('15'); await p.locator('#brew-dose').blur(); await p.waitForTimeout(400) } },
  // 手法名稱很長：換行的是名稱，右邊的入口不縮、不換行（2026-12-28）
  { page: '新增紀錄', state: '選了手法 名稱很長', url: '/brews/new', act: async (p) => { await p.locator('#brew-dose').fill('15'); await p.locator('#brew-dose').blur(); await pickMethod(p, 'm4') } },
  // 分段子頁的手法卡片下方：粉重空著時說明「填入粉重後帶入分段」，填了粉重就沒有說明（2026-12-14）
  { page: '新增紀錄', state: '分段子頁 選了手法 粉重空白', url: '/brews/new', act: pickMethodInSheet },
  { page: '新增紀錄', state: '分段子頁 選了手法 填了粉重', url: '/brews/new', act: async (p) => { await p.locator('#brew-dose').fill('15'); await p.locator('#brew-dose').blur(); await p.waitForTimeout(300); await pickMethodInSheet(p) } },
  // 濾紙與分享壺的收合區（2026-12-21，《03》§4.2）：展開、展開再收合；過渡停在一半（高度、⌄、卡片的圓角同一組，看圓角和裁切）
  { page: '新增紀錄', state: '濾紙與分享壺 展開', url: '/brews/new', act: p => toggleExtra(p) },
  { page: '新增紀錄', state: '濾紙與分享壺 展開再收合', url: '/brews/new', act: async (p) => { await toggleExtra(p); await toggleExtra(p) } },
  { page: '新增紀錄', state: '濾紙與分享壺 展開到一半', url: '/brews/new', screen: true, act: p => toggleExtra(p, 0.5) },
  { page: '新增紀錄', state: '濾紙與分享壺 收合到一半', url: '/brews/new', screen: true, act: async (p) => { await toggleExtra(p); await toggleExtra(p, 0.5) } },
  // ── 選擇頁（2026-12-20，《03》§4.30；Figma 編輯區 A–F）：畫面一律另截一張（screen），全螢幕的 dialog 不會跟著頁面變長
  // A：豆子，手指打開（沒有鍵盤、搜尋框沒有焦點）
  { page: '編輯紀錄', state: '選擇頁 豆子', url: '/brews/r2/edit', screen: true, act: p => tapOpen(p, '#brew-bean') },
  // B：鍵盤或滑鼠打開，搜尋框有焦點（桌面瀏覽器看不到軟體鍵盤，只看得到游標與焦點）
  { page: '編輯紀錄', state: '選擇頁 豆子 搜尋框有焦點', url: '/brews/r2/edit', screen: true, act: async (p) => { await p.locator('#brew-bean').focus(); await p.keyboard.press('Enter'); await sheetOpened(p) } },
  // C：搜尋「耶加」：不分組；再搜尋一個沒有的豆名，出現「新增『…』」
  { page: '編輯紀錄', state: '選擇頁 豆子 搜尋 耶加', url: '/brews/r2/edit', screen: true, act: p => tapOpen(p, '#brew-bean').then(() => search(p, '耶加')) },
  { page: '編輯紀錄', state: '選擇頁 豆子 搜尋 沒有的豆名', url: '/brews/r2/edit', screen: true, act: p => tapOpen(p, '#brew-bean').then(() => search(p, '肯亞 AA')) },
  { page: '編輯紀錄', state: '選擇頁 豆子 新增 帶入豆名', url: '/brews/r2/edit', screen: true, act: async (p) => { await tapOpen(p, '#brew-bean'); await search(p, '肯亞 AA'); await click(p, 'dialog[open] button:has-text("新增「肯亞 AA」")'); await p.waitForTimeout(600) } },
  // D：選擇磨豆機（r8 選的是小飛馬，沒選的那台是常用）；點另一台（還沒確定）
  { page: '編輯紀錄', state: '選擇頁 磨豆機', url: '/brews/r8/edit', screen: true, act: p => tapOpen(p, '.sheet-trigger:not(#brew-bean)') },
  { page: '編輯紀錄', state: '選擇頁 磨豆機 點了另一台', url: '/brews/r8/edit', screen: true, act: async (p) => { await tapOpen(p, '.sheet-trigger:not(#brew-bean)'); await click(p, 'dialog[open] button[aria-pressed="false"]'); await p.waitForTimeout(400) } },
  // E：新增磨豆機（第二層），型號還沒選、✓ 是灰的
  { page: '編輯紀錄', state: '選擇頁 新增磨豆機', url: '/brews/r2/edit', screen: true, act: async (p) => { await tapOpen(p, '.sheet-trigger:not(#brew-bean)'); await click(p, 'dialog[open] button:has-text("新增磨豆機")'); await p.waitForTimeout(600) } },
  // F：型號，搜尋型錄裡沒有的型號
  { page: '新增器材', state: '選擇頁 型號 搜尋型錄裡沒有的', url: '/equipment/new', screen: true, act: async (p) => { await tapOpen(p, 'button:has-text("選擇型號")'); await search(p, 'Kinu M47') } },
  { page: '編輯器材', state: '選擇頁 型號', url: '/equipment/e1/edit', screen: true, act: p => tapOpen(p, 'button:has-text("Comandante")') },
  // ── 選擇欄位沒選值時的 ›（2026-12-20，《03》§4.1）：有選、沒選混在一起；選了再取消回到「選填 ›」
  // 器材區：濾杯（常用、已帶入）點已選的那一台取消、按 ✓，展開濾紙與分享壺，捲到器材區
  { page: '新增紀錄', state: '器材區 清掉濾杯', url: '/brews/new', screen: true, act: async (p) => {
    await tapOpen(p, '.sheet-trigger:not(#brew-bean)', 1)
    await click(p, 'dialog[open] button[aria-pressed="true"]')
    await click(p, 'dialog[open] .select-sheet button:has(svg path[d="M20 6 9 17l-5-5"])')
    await p.waitForTimeout(700)
    await click(p, 'button:has-text("濾紙與分享壺")')
    await p.waitForTimeout(400)
    await p.locator('h2:text-is("器材")').first().evaluate(node => node.scrollIntoView({ block: 'start' }))
    await p.evaluate(() => scrollBy(0, -80))
    await p.waitForTimeout(300)
  } },
  // 產地區：產國選了衣索比亞，處理法、品種沒選
  { page: '新增豆子', state: '產地 選了產國', url: '/beans/new', screen: true, act: async (p) => {
    await tapOpen(p, 'button:has-text("選填")', 0)
    await click(p, 'dialog[open] button[aria-pressed="false"]:has-text("衣索比亞")')
    await click(p, 'dialog[open] .select-sheet button:has(svg path[d="M20 6 9 17l-5-5"])')
    await p.waitForTimeout(700)
    await p.locator('#bean-country').evaluate(node => node.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(300)
  } },
  // 鍵盤聚焦沒選值的原生選擇欄位（烘焙度）：焦點框把 › 一起框進去
  { page: '新增豆子', state: '烘焙度 鍵盤焦點', url: '/beans/new', screen: true, act: async (p) => {
    await p.keyboard.press('Shift')
    await p.locator('#bean-roast-level').focus()
    await p.locator('#bean-roast-level').evaluate(node => node.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(300)
  } },
  // 產國（依洲分組）、處理法（內建、我建立的）、品種
  { page: '新增豆子', state: '選擇頁 產國', url: '/beans/new', screen: true, act: p => tapOpen(p, 'button:has-text("選填")', 0) },
  { page: '新增豆子', state: '選擇頁 處理法', url: '/beans/new', screen: true, act: p => tapOpen(p, 'button:has-text("選填")', 1) },
  { page: '新增豆子', state: '選擇頁 處理法 搜尋 沒有的', url: '/beans/new', screen: true, act: p => tapOpen(p, 'button:has-text("選填")', 1).then(() => search(p, '蜜處理')) },
  { page: '新增豆子', state: '選擇頁 品種', url: '/beans/new', screen: true, act: p => tapOpen(p, 'button:has-text("選填")', 2) },
  // 對話框與全螢幕浮層
  { page: '紀錄詳情', state: '對話框 刪除紀錄', url: '/brews/r2', act: p => click(p, 'button:has-text("刪除")') },
  { page: '豆子詳情', state: '對話框 刪除豆子', url: '/beans/b1', act: p => click(p, 'button:has-text("刪除")') },
  { page: '編輯器材', state: '對話框 刪除器材', url: '/equipment/e1/edit', act: p => click(p, 'button:has-text("刪除")') },
  { page: '紀錄詳情', state: '對話框 分享', url: '/brews/r2', act: openShare },
  { page: '總覽', state: '對話框 目標', url: '/', act: p => click(p, 'button:has-text("本週目標")') },
  { page: '設定', state: '對話框 登出', url: '/settings', act: p => click(p, 'button:has-text("登出")') },
  // 暫存詢問（DraftOverlay，2026-12-15 加）：填了豆名、等暫存寫進去，時鐘撥過 30 分鐘（DRAFT_AUTO_RESTORE_MS）再重新整理
  { page: '新增豆子', state: '對話框 暫存詢問', url: '/beans/new', act: async (p) => {
    await p.locator('#bean-name').fill('衣索比亞 古吉')
    await p.waitForTimeout(1200)
    const now = await p.evaluate(() => Date.now())
    await p.clock.setFixedTime(now + 31 * 60 * 1000)
    await p.reload()
    await p.locator('dialog[open] h2:has-text("上次的內容尚未儲存")').waitFor()
    await p.waitForTimeout(400)
  } },
  { page: '紀錄詳情', state: '浮層 照片放大', url: '/brews/r2', act: p => click(p, 'button[aria-label="放大豆袋照片"]') },
  { page: '新增豆子', state: '浮層 裁切', url: '/beans/new', act: p => p.locator('input[type=file]').first().setInputFiles(`${ROOT}public/splash/v1/cover-1.webp`) },
  // 拍豆袋辨識：A 入口是「編輯豆子 一般」、D 還沒有封面是「新增豆子 一般」
  { page: '編輯豆子', state: '辨識中 超過 10 秒', url: '/beans/b1/edit', act: p => readFlow(p, 'hang', { wait: 10_600 }) },
  { page: '編輯豆子', state: '辨識完成的瞬間', url: '/beans/b1/edit', act: p => readFlow(p, ok(), { wait: 0 }) },
  { page: '編輯豆子', state: '辨識完成 手寫提示', url: '/beans/b1/edit', act: p => readFlow(p, ok({}, HANDWRITING), { wait: 2500 }) },
  { page: '新增豆子', state: '辨識中 選好照片', url: '/beans/new', act: p => readFlow(p, 'hang', { crop: 'confirm' }) },
  { page: '新增豆子', state: '辨識完成 兩個日期', url: '/beans/new', act: p => readFlow(p, ok(), { crop: 'confirm', wait: 2500 }) },
  { page: '新增豆子', state: '辨識錯誤 未偵測到豆袋', url: '/beans/new', act: p => readFlow(p,
    readError('not_bean_bag', 422, '照片中未偵測到咖啡豆包裝，請拍攝豆袋上印有資訊的一面。', 'retake'), { crop: 'cancel' }) },
  { page: '新增豆子', state: '辨識錯誤 服務暫時無法使用', url: '/beans/new', act: p => readFlow(p,
    readError('service_unavailable', 503, '辨識服務暫時無法使用，請稍後再試。', 'retry'), { crop: 'confirm' }) },
  { page: '編輯豆子', state: '辨識錯誤 無法辨識文字', url: '/beans/b1/edit', act: p => readFlow(p,
    readError('nothing_read', 422, '無法辨識照片中的文字，請在光線充足處靠近重新拍攝。', 'retake')) },
  // 新增頁：封面照片與先填好的豆名都要留著（2026-12-24）
  { page: '新增豆子', state: '辨識錯誤 已達每日上限', url: '/beans/new', act: async (p) => {
    await p.locator('#bean-name').fill('先填好的豆名')
    await readFlow(p, readError('daily_limit', 429, '今日的影像辨識次數已達 15 次上限，請手動填寫欄位，或於明日再試。', null), { crop: 'confirm' })
  } },
  { page: '編輯豆子', state: '辨識錯誤 無法連線', url: '/beans/b1/edit', act: async (p) => {
    await p.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }))
    await readFlow(p, ok())
  } },
  { page: '編輯豆子', state: '辨識錯誤 照片格式', url: '/beans/b1/edit', act: p => readFlow(p, ok(), {
    file: { name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('not an image') },
  }) },
  // ── 配方豆（2026-12-11，《02》§9.2、《03》§4.27）
  { page: '豆子詳情', state: '配方 有組成', url: '/beans/b10', hero: true },
  { page: '豆子詳情', state: '配方 沒有組成', url: '/beans/b11', hero: true },
  { page: '結算頁', state: '配方 第一杯', url: '/', act: summary('r9'), hero: true },
  { page: '編輯豆子', state: '配方 有組成', url: '/beans/b10/edit' },
  { page: '編輯豆子', state: '配方 沒有組成', url: '/beans/b11/edit' },
  // 切換類型前後：b9 的四欄都有填（衣索比亞、博克特、水洗、藝伎）
  { page: '編輯豆子', state: '單品 切換前', url: '/beans/b9/edit' },
  { page: '編輯豆子', state: '切換成配方', url: '/beans/b9/edit', act: async (p) => { await pickType(p, '配方'); await p.waitForTimeout(600) } },
  { page: '編輯豆子', state: '切回單品', url: '/beans/b9/edit', act: async (p) => { await pickType(p, '配方'); await p.waitForTimeout(400); await pickType(p, '單品') } },
  { page: '新增豆子', state: '配方', url: '/beans/new', act: async (p) => { await pickType(p, '配方'); await click(p, 'button:has-text("新增產地")') } },
  { page: '新增豆子', state: '辨識完成 配方', url: '/beans/new', act: p => readFlow(p, ok(READ_BLEND), { crop: 'confirm', wait: 2500 }) },
  // 切換類型時沿用最近一次辨識的產地（Roger 2026-12-11 審 PR #4）：切過去那個類型的空白欄位用辨識的產地填
  { page: '新增豆子', state: '辨識完成 配方 切回單品', url: '/beans/new', act: async (p) => { await readFlow(p, ok(READ_BLEND), { crop: 'confirm', wait: 2500 }); await pickType(p, '單品'); await p.waitForTimeout(2000) } },
  { page: '新增豆子', state: '辨識完成 單品 切到配方', url: '/beans/new', act: async (p) => { await readFlow(p, ok(), { crop: 'confirm', wait: 2500 }); await pickType(p, '配方'); await p.waitForTimeout(2000) } },
  // ── 碼錶（2026-12-14）：開始沖煮在「新增紀錄 一般」
  // 2026-12-15：準備狀態（按「開始沖煮」只打開、不計時）；第一次注水時按「復原上一動作」回到準備
  { page: '新增紀錄', state: '碼錶 準備', url: '/brews/new', screen: true, act: openStopwatch },
  // 2026-12-15：倒數（停在 3，「結束沖煮」停用）；新增紀錄捲到中段時固定在畫面上的「開始沖煮」
  // 倒數的數字每秒在後段淡出（2026-12-15）：截圖要等版面穩定，那時 3 已經淡出了。停在這一秒的開頭（完全不透明）再截
  { page: '新增紀錄', state: '碼錶 倒數', url: '/brews/new', screen: true, act: async (p) => {
    await beginCountdown(p)
    await p.evaluate(() => document.querySelector('.stopwatch__countdown')?.getAnimations().forEach((a) => { a.pause(); a.currentTime = 0 }))
  } },
  { page: '新增紀錄', state: '開始沖煮 捲到中段', url: '/brews/new', screen: true, act: async (p) => {
    await p.locator('#brew-dose').evaluate(el => el.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(400)
  } },
  { page: '新增紀錄', state: '碼錶 第一次注水 復原回到準備', url: '/brews/new', screen: true, act: async (p) => {
    await runStopwatch(p, [], 6)
    await click(p, 'dialog[open] button:has-text("復原上一動作")')
    await p.waitForTimeout(400)
  } },
  { page: '新增紀錄', state: '碼錶 注水中', url: '/brews/new', screen: true, act: p => runStopwatch(p, [8, 40], 46) },
  // 2026-12-25：悶蒸按了「開始停水」之後接著數，不歸零（注水 8 秒，總共 20 秒）
  { page: '新增紀錄', state: '碼錶 悶蒸停水中', url: '/brews/new', screen: true, act: p => runStopwatch(p, [8], 20) },
  { page: '新增紀錄', state: '碼錶 停水中 完成兩段', url: '/brews/new', screen: true, act: p => runStopwatch(p, TWO_LAPS, 92) },
  { page: '新增紀錄', state: '碼錶 收起 捲到中段', url: '/brews/new', screen: true, act: async (p) => {
    await runStopwatch(p, TWO_LAPS, 92)
    await click(p, 'dialog[open] button[aria-label="收起"]')
    await p.waitForTimeout(400)
    await p.locator('#brew-dose').evaluate(el => el.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(400)
  } },
  { page: '新增紀錄', state: '碼錶 沖煮完成', url: '/brews/new', screen: true, act: endStopwatch },
  // 2026-12-15：沖煮完成的收起（頁首膠囊照結束狀態）、重新計時的確認、確認之後回到準備
  { page: '新增紀錄', state: '碼錶 沖煮完成 收起', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button[aria-label="收起"]')
    await p.waitForTimeout(400)
  } },
  { page: '新增紀錄', state: '碼錶 重新計時的確認', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button:has-text("重新計時")')
    await p.waitForTimeout(400)
  } },
  { page: '新增紀錄', state: '碼錶 重新計時之後', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button:has-text("重新計時")')
    await p.waitForTimeout(400)
    await p.locator('dialog[open] .app-button--danger').click()
    await p.waitForTimeout(400)
  } },
  // 2026-12-20：填入紀錄之後碼錶不清掉，頁首是結束狀態的計時膠囊；點膠囊打開沖煮完成（《02》§5「碼錶」9.）
  { page: '新增紀錄', state: '碼錶 填入之後', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button:has-text("填入紀錄")')
    await p.waitForTimeout(800)
  } },
  { page: '新增紀錄', state: '碼錶 填入之後 點膠囊', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button:has-text("填入紀錄")')
    await p.waitForTimeout(800)
    await click(p, 'button:has-text("滴漏")')
    await p.locator('dialog[open] button:has-text("填入紀錄")').waitFor()
    await p.waitForTimeout(600)
  } },
  { page: '新增紀錄', state: '碼錶 填入後的分段子頁', url: '/brews/new', screen: true, act: async (p) => {
    await endStopwatch(p)
    await click(p, 'dialog[open] button:has-text("填入紀錄")')
    await p.waitForTimeout(800)
    await p.locator('button[aria-label="新增分段"], button[aria-label="編輯分段"]').first().click()
    await p.locator('dialog[open] #brew-method').waitFor()
    await p.waitForTimeout(600)
  } },
  // 2026-12-26：碼錶四段（悶蒸 40、第 1 段停 18、第 2 段停 22）、三段式 18 g：水量 36／176／270／空，時間都在。看主表單的分段卡片
  { page: '新增紀錄', state: '碼錶 填入 段數和手法不同', url: '/brews/new', screen: true, act: async (p) => {
    await runStopwatch(p, [8, 40, 50, 68, 80, 102, 111], 168)
    await click(p, 'dialog[open] button:has-text("結束沖煮")')
    await p.waitForTimeout(500)
    await click(p, 'dialog[open] button:has-text("填入紀錄")')
    await p.waitForTimeout(800)
    await p.locator('#brew-dose').fill('18')
    await p.locator('#brew-dose').blur()
    await click(p, 'button[aria-label="編輯分段"]')
    await p.locator('dialog[open] #brew-method').selectOption('m3')
    await p.waitForTimeout(400)
    await click(p, 'dialog[open] button[aria-label="完成"]')
    await p.waitForTimeout(500)
    // 入口在標題列（2026-12-28），要看的是整張卡片的四段：把卡片的底對到畫面底
    await p.locator('.steps-summary').evaluate(el => el.scrollIntoView({ block: 'end' }))
    await p.evaluate(() => scrollBy(0, 120))
    await p.waitForTimeout(400)
  } },
  { page: '紀錄詳情', state: '只有時間沒有水量', url: '/brews/r10' },
  // ── 頁首的按鈕固定浮在上方、上緣漸層（2026-12-16，《03》§3「頁首」）：捲到中段時按鈕留在原位、內容經過按鈕底下時淡掉。
  // 捲到頂端是各頁的「一般」（版面和以前一樣、沒有漸層）
  { page: '紀錄詳情', state: '捲到中段', url: '/brews/r8', screen: true, act: p => scrollMid(p) },
  { page: '總覽', state: '捲到中段', url: '/', screen: true, act: p => scrollMid(p) },
  { page: '編輯豆子', state: '捲到中段', url: '/beans/b1/edit', screen: true, act: p => scrollMid(p) },
  { page: '新增紀錄', state: '分段子頁 捲到中段', url: '/brews/new', screen: true, act: async (p) => {
    await pickMethodInSheet(p)
    await p.locator('dialog[open] .overflow-y-auto').first().evaluate((el) => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2 })
    await p.waitForTimeout(500)
  } },
  // ── 卡片、可以點的列、選項膠囊的按下效果（2026-12-16，《03》§4.29）：同一個位置各截一張沒按與按住的畫面。
  // 按住是送真的 pointerdown（touch），等過了延遲（utils/pressState.ts 的 90ms）再截——走的是和手指一樣的路，不是直接加 data-pressed
  ...PRESS_CASES.flatMap(([page, url, name, selector, before]) => [false, true].map(held => ({
    page, state: `${held ? '按住' : '按下前'} ${name}`, url, screen: true, act: async (p) => { await before?.(p); await pressHold(p, selector, held) },
  }))),
  // ── 豆名加上咖啡店名（2026-12-11，《03》§4.5.3）：很長的全英文豆名＋很長的店名、沒有店名、豆名普通＋店名很長、沒有空格的長豆名
  { page: '總覽', state: '長名稱', url: '/', user: 'long' },
  { page: '總覽', state: '長名稱 上週最高分', url: '/', user: 'longlast' },
  { page: '紀錄列表', state: '長名稱', url: '/brews', user: 'long' },
  { page: '紀錄詳情', state: '長名稱', url: '/brews/l-r1', user: 'long' },
  { page: '紀錄詳情', state: '長名稱 沒有店名', url: '/brews/l-r2', user: 'long' },
  { page: '紀錄詳情', state: '長名稱 對話框 分享', url: '/brews/l-r1', user: 'long', act: openShare },
  { page: '編輯紀錄', state: '長名稱 選擇頁 豆子', url: '/brews/l-r1/edit', user: 'long', screen: true, act: p => tapOpen(p, '#brew-bean') },
  { page: '分享頁', state: '長名稱', url: '/s/long1' },
  // 頁面層級的提示（分享）
  { page: '紀錄詳情', state: '提示 已複製連結', url: '/brews/r2', act: async (p) => { await openShare(p); await click(p, 'dialog[open] button:has-text("複製連結")') } },
  { page: '紀錄詳情', state: '提示 無法複製', url: '/brews/r2', act: async (p) => {
    await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('x')) } }); document.execCommand = () => false })
    await openShare(p); await click(p, 'dialog[open] button:has-text("複製連結")')
  } },
  { page: '紀錄詳情', state: '提示 分享建立失敗', url: '/brews/r2', share: 'fail', act: async (p) => { await openShare(p); await click(p, 'dialog[open] button:has-text("複製連結")'); await p.waitForTimeout(1500) } },
  // 登入、註冊
  { page: '登入', state: '一般', url: '/login', user: false },
  { page: '登入', state: '欄位錯誤', url: '/login', user: false, act: p => click(p, 'button[type=submit]') },
  { page: '登入', state: '帳密錯誤', url: '/login', user: false, act: async (p) => { await p.locator('input[type=email]').fill('a@b.test'); await p.locator('input[type=password]').fill('wrongpass'); await click(p, 'button[type=submit]'); await p.waitForTimeout(800) } },
  { page: '註冊', state: '一般', url: '/signup', user: false },
  // 隱私說明（2026-12-24）：登入前後都看得到，差在分頁列
  { page: '隱私說明', state: '未登入', url: '/privacy', user: false },
  { page: '隱私說明', state: '已登入', url: '/privacy' },
  { page: '註冊', state: '欄位錯誤', url: '/signup', user: false, act: p => click(p, 'button[type=submit]') },
  { page: '註冊', state: '確認信寄出了', url: '/signup', user: false, act: async (p) => { await p.locator('input[type=email]').fill('a@b.test'); await p.locator('input[type=password]').fill('goodpass1'); await click(p, 'button[type=submit]'); await p.waitForTimeout(800) } },
  // 忘記密碼（2026-12-22）
  { page: '重設密碼', state: '一般', url: '/forgot-password', user: false },
  { page: '重設密碼', state: '輸入驗證碼', url: '/forgot-password', user: false, act: p => resetPassword(p, '482') },
  { page: '重設密碼', state: '驗證碼錯誤', url: '/forgot-password', user: false, act: p => resetPassword(p, WRONG_CODE) },
  { page: '重設密碼', state: '新密碼', url: '/forgot-password', user: false, act: p => resetPassword(p, '123456') },
  { page: '重設密碼', state: '新舊密碼相同', url: '/forgot-password', user: false, act: p => resetPassword(p, '123456', SAME_PASSWORD) },
  // 載入中的骨架：瀏覽器對資料表的請求永遠不回
  ...['/', '/brews', '/beans', '/equipment', '/brews/r2', '/beans/b1', '/brews/r2/summary', '/s/abc123', '/beans/b1/edit', '/brews/r2/edit', '/equipment/e1/edit', '/brews/new']
    .map(url => ({ page: PAGE_OF[url], state: '載入中', url, hang: true })),
]

export const labelOf = s => `${s.page} ${s.state}`

/** 打開一個狀態：瀏覽器 context 由呼叫端開好（登入、時區、擋往外的請求）。分享頁的縮圖網址要伺服器的 secret key 簽，這裡直接給一張 */
export async function openState(page, s, { img, sb, setShareMode }) {
  const ctx = page.context()
  await ctx.route('**/api/shared-photo/**', r => r.request().url().includes('/image')
    ? r.fulfill({ body: img, contentType: 'image/webp' })
    : r.fulfill({ json: { thumb: `${APP}/api/shared-photo/x/image?v=thumb`, full: null } }))
  if (s.hang) await ctx.route(`${sb}/rest/v1/**`, () => {})
  await setShareMode(s.share ?? 'ok')
  await page.goto(APP + s.url, { waitUntil: s.hang ? 'domcontentloaded' : 'networkidle', timeout: 60_000 })
  await page.waitForTimeout(s.hang ? 2500 : 1200)
  if (s.act) await s.act(page)
  await page.waitForTimeout(700)
}

const seen = new Set()
for (const s of STATES) {
  if (seen.has(labelOf(s))) throw new Error(`狀態重複：${labelOf(s)}`)
  seen.add(labelOf(s))
}
