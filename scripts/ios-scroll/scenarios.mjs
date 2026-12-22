// iOS 捲動測試的情境（2026-12-02）。資料是共用環境的假 Supabase（scripts/verify/fake-supabase.mjs，main 那一組）。
//
// 每一個情境：
//   id        輸出的檔名（<id>.csv、<id>.json）
//   label     報告裡的名稱；--only 比對 id 與 label
//   url       開哪一頁；nav 是開了之後在頁面裡跑的 JS（結算頁要先記下 ticket 再進去，和 env.mjs 的 openSummary 同一條路）
//   ready     等這個 selector 出現（另外會等字型、圖片載完，再等 wait 毫秒，預設 1500）
//   from      起點：{ selector }（元素的中心）或 { y }（視窗裡的 y）
//   distance  手指往上拖的距離（px，負的是往下）；duration 拖過去花的毫秒數；hold 放開前停住的毫秒數（0 ＝ 直接放開，帶慣性）
//   count     連續拖幾次（每次等停住再拖下一次）
//   height    視窗高（預設 844）。664 ≈ Safari 上下工具列都在時 iPhone 的可視高度
//   perturb   擾動：放開後 at 毫秒在頁面裡跑一段 JS（模擬可捲距離改變），之後等 wait 毫秒再看停住了沒有
//   expect    可以接受的判讀（verdict.mjs 的 kind）；不符的話報告標 ✗、結束碼 1
//   inner     浮層裡的捲動容器（2026-12-20）：拖之前、停住之後各記一次它的 scrollTop
//   expectInner  'moves'（浮層裡至少捲了 50px）或 'still'（不到 2px）

const summaryNav = id => `const nuxt = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt; nuxt.payload.state['$ssummary-ticket'] = '${id}'; await nuxt.$router.push('/brews/${id}/summary'); return 1`

// 標題區變高 45px、600ms 後還原：可捲距離先變長再變回來（豆名換行、字型換掉都會這樣）。12-01 修的就是這時捲動位置被推走
const GROW_TITLE = `const t = document.querySelector('.brew-hero__text'); t.style.paddingBottom = '45px'; setTimeout(() => { t.style.paddingBottom = '' }, 600); return 1`

const BEAN = { url: '/beans/b5', ready: 'main h1' }

// 浮層打開時底下的頁面不能捲（2026-12-15，main.css 的 html:has(dialog:modal)）。nav 等表單或按鈕出現再點開浮層
const waitFor = test => `for (let i = 0; i < 150 && !(${test}); i++) await new Promise(r => setTimeout(r, 100));`
// 頁首右側的碼錶膠囊（2026-12-16 起由 PageHeader 固定，.header-float__layer--end；原本是新增紀錄自己的 .stopwatch-pill--fixed）
const OPEN_STOPWATCH = `${waitFor("document.querySelector('.header-float__layer--end .header-pill')")} document.querySelector('.header-float__layer--end .header-pill').click(); return 1`
const deleteButton = "[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === '刪除')"
const OPEN_DELETE = `${waitFor(deleteButton)} ${deleteButton}.click(); return 1`
const STOPWATCH = { url: '/brews/new', nav: OPEN_STOPWATCH, ready: 'dialog[open] .stopwatch__toggle', startScroll: 300 }
// 反例：拿掉鎖定，底下的頁面要捲得動（證明「捲不動」是鎖定造成的，不是這個情境本來就捲不動）
const UNLOCK = 'html { overflow: visible !important; overscroll-behavior: auto !important } dialog:modal { overscroll-behavior: auto !important }'
// 選擇頁（2026-12-20，《03》§4.30）：手指點開（pointerType touch，和 iPhone 一樣不聚焦搜尋框），等清單的列出來
const tapOpen = sel => `${waitFor(`document.querySelector('${sel}')`)} { const n = document.querySelector('${sel}'); n.scrollIntoView({ block: 'center' }); const b = n.getBoundingClientRect(); const init = { bubbles: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: b.left + 4, clientY: b.top + 4 }; n.dispatchEvent(new PointerEvent('pointerdown', init)); n.dispatchEvent(new PointerEvent('pointerup', init)); n.click() } return 1`
const SHEET_SCROLLER = 'dialog[open] .select-sheet__scroll'
const BEAN_SHEET = { url: '/brews/r8/edit', nav: tapOpen('#brew-bean'), ready: 'dialog[open] .select-sheet__body .two-line-row', startScroll: 300, inner: SHEET_SCROLLER }
const GRINDER_SHEET = { url: '/brews/r8/edit', nav: tapOpen('.sheet-trigger:not(#brew-bean)'), ready: 'dialog[open] .select-sheet__body .two-line-row', startScroll: 300, inner: SHEET_SCROLLER }
const MOVES = ['正常停住', '彈回（拉過頭）', '彈回（沒有拉過頭）', '被推走']
const NORMAL = ['正常停住', '彈回（拉過頭）']

export const SCENARIOS = [
  // ── 12-01 捲動錯誤那支豆子：豆名很長、沒有豆子資訊與紀錄，可捲距離只比一屏多一點
  { id: 'bean-short-photo', label: '豆子詳情 可捲距離很短：從照片區往上拖', ...BEAN, from: { y: 160 }, distance: 300, duration: 250, hold: 150, expect: NORMAL },
  { id: 'bean-short-title', label: '豆子詳情 可捲距離很短：從標題文字往上拖', ...BEAN, from: { selector: 'main h1' }, distance: 300, duration: 250, hold: 150, expect: NORMAL },
  { id: 'bean-short-button', label: '豆子詳情 可捲距離很短：從按鈕往上拖', ...BEAN, from: { selector: 'main a.app-button' }, distance: 300, duration: 250, hold: 150, expect: NORMAL },
  { id: 'bean-short-fling', label: '豆子詳情 可捲距離很短：從標題文字快速滑（帶慣性）', ...BEAN, from: { selector: 'main h1' }, distance: 300, duration: 120, hold: 0, expect: NORMAL },
  // 停在中間、可捲距離改變：拿掉 overflow-anchor: none 時會被推走（反例），修正之後停在原地。
  // 844 高時這支只能捲 43px、停不到中間，所以用 664（Safari 工具列都在時；12-01 的量測也是這個量級）
  { id: 'bean-short-resize', label: '豆子詳情 可捲距離很短（664 高）：停在中間，標題區變高 45px 再還原', ...BEAN, height: 664, from: { y: 450 }, distance: 110, duration: 250, hold: 200, perturb: { at: 500, js: GROW_TITLE, wait: 1500 }, expect: ['正常停住'] },

  // ── 結算頁：主圖與捲動時的模糊淡出。從頂端連續滑三次到底
  { id: 'summary-to-bottom', label: '結算頁 有照片：從頂端連續快速滑到底', url: '/brews/r2', nav: summaryNav('r2'), ready: '.brew-hero__text', from: { y: 650 }, distance: 450, duration: 150, hold: 0, count: 3, settle: 600, expect: NORMAL },
  { id: 'summary-drag', label: '結算頁 有照片：從主圖往上拖住再放開', url: '/brews/r2', nav: summaryNav('r2'), ready: '.brew-hero__text', from: { y: 500 }, distance: 300, duration: 300, hold: 200, expect: NORMAL },

  // ── 浮層打開時，底下的頁面不能捲（2026-12-15）。頁面先捲到 300，再從浮層上拖
  { id: 'stopwatch-drag', label: '新增紀錄 碼錶開著：從總時間往上拖，底下的表單不動', ...STOPWATCH, from: { y: 300 }, distance: 300, duration: 250, hold: 150, expect: ['捲不動'] },
  { id: 'stopwatch-fling', label: '新增紀錄 碼錶開著：從大按鈕上方快速往下滑（帶慣性）', ...STOPWATCH, from: { y: 400 }, distance: -300, duration: 120, hold: 0, expect: ['捲不動'] },
  { id: 'stopwatch-unlocked', label: '反例 新增紀錄 碼錶開著、拿掉鎖定：底下的表單會捲', ...STOPWATCH, css: UNLOCK, from: { y: 300 }, distance: 300, duration: 250, hold: 150, expect: MOVES },
  { id: 'confirm-drag', label: '紀錄詳情 刪除的確認對話框開著：從卡片往上拖，底下的頁面不動', url: '/brews/r8', nav: OPEN_DELETE, ready: 'dialog[open] .dialog-card', startScroll: 300, from: { selector: 'dialog[open] .dialog-card p' }, distance: 300, duration: 250, hold: 150, expect: ['捲不動'] },

  // 選擇頁（2026-12-20）：頁面先捲到 300、打開選擇頁再拖。底下的表單不動；清單長的時候捲的是選擇頁裡面
  // r8 的豆子在清單最後：打開時捲到它（已經捲到底），所以往下拖
  { id: 'sheet-list-drag', label: '選擇頁 豆子開著：從清單往下拖，清單捲、底下的表單不動', ...BEAN_SHEET, from: { y: 300 }, distance: -300, duration: 250, hold: 150, expect: ['捲不動'], expectInner: 'moves' },
  { id: 'sheet-list-fling', label: '選擇頁 豆子開著：從清單快速往下滑（帶慣性），清單捲、底下的表單不動', ...BEAN_SHEET, from: { y: 300 }, distance: -300, duration: 120, hold: 0, expect: ['捲不動'], expectInner: 'moves' },
  { id: 'sheet-empty-drag', label: '選擇頁 磨豆機開著：從清單下面的空白往上拖，什麼都不動', ...GRINDER_SHEET, from: { y: 700 }, distance: 300, duration: 250, hold: 150, expect: ['捲不動'], expectInner: 'still' },
  { id: 'sheet-header-drag', label: '選擇頁 磨豆機開著：從標題往下拖，什麼都不動', ...GRINDER_SHEET, from: { selector: 'dialog[open] h2' }, distance: -300, duration: 250, hold: 150, expect: ['捲不動'], expectInner: 'still' },
  { id: 'sheet-unlocked', label: '反例 選擇頁 磨豆機開著、拿掉鎖定：從空白往上拖，底下的表單會捲', ...GRINDER_SHEET, css: UNLOCK, from: { y: 700 }, distance: 300, duration: 250, hold: 150, expect: MOVES },

  // ── 對照組：沒有主圖的一般長頁面
  { id: 'detail-long-drag', label: '紀錄詳情 比較列很多：從中間往上拖住再放開', url: '/brews/r8', ready: 'main h1', from: { y: 500 }, distance: 300, duration: 300, hold: 200, expect: NORMAL },
  { id: 'detail-long-fling', label: '紀錄詳情 比較列很多：從中間快速滑（帶慣性）', url: '/brews/r8', ready: 'main h1', from: { y: 600 }, distance: 400, duration: 120, hold: 0, expect: NORMAL },
]
