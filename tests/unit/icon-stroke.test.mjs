// 圖示的實際線寬（《03》§3）：兩級，以渲染後的粗細為準。
//
// 同一個 stroke-width 畫在不同格線、縮放到不同尺寸，實際粗細會差到兩倍——
// 盤點時量到 1.83、2、1.5、1.2、0.88 五種，後兩個是沒人決定過的異常值。
// 這裡逐一用「stroke-width × 顯示寬 ÷ viewBox 寬」驗算，而不是比對寫在檔案裡的數字。

import { readFileSync, readdirSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

/** 檔案裡所有含 marker 的 <svg>…</svg> */
function svgsWith(text, marker) {
  return [...text.matchAll(/<svg[\s\S]*?<\/svg>/g)].map(m => m[0]).filter(svg => svg.includes(marker))
}

function rendered(svg) {
  const width = Number(svg.match(/\swidth="([\d.]+)"/)[1])
  const viewBox = Number(svg.match(/viewBox="0 0 ([\d.]+)/)[1])
  const strokes = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map(m => Number(m[1]))
  return strokes.map(stroke => stroke * width / viewBox)
}

const HEART = 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676'
const STAR = 'M11.525 2.295a.53.53 0 0 1 .95 0'

const ICONS = [
  // 頂部導覽與主要動作：2px
  // 2026-11-27：‹ 加大（線條拉長），三處同一個圖示
  ['‹ 返回／離開', 'components/BackButton.vue', 'M15.5 4 7.5 12l8 8', 2, 1],
  ['選擇頁第二層的 ‹', 'components/SelectSheet.vue', 'M15.5 4 7.5 12l8 8', 2, 1],
  // 2026-12-20：選擇頁的關閉 ✕（Lucide x），大小與筆畫照 ‹
  ['選擇頁的 ✕', 'components/SelectSheet.vue', 'M18 6 6 18', 2, 1],
  ['分段子頁的 ‹', 'components/PourStepsSheet.vue', 'M15.5 4 7.5 12l8 8', 2, 1],
  ['忘記密碼步驟二的 ‹', 'pages/forgot-password.vue', 'M15.5 4 7.5 12l8 8', 2, 1],
  ['選擇頁動作卡片的 ＋（新增豆子、新增「…」，20px）', 'components/SelectSheetAction.vue', 'M5 12h14', 2, 1],
  ['浮動按鈕的 ＋（總覽）', 'pages/index.vue', 'M5 12h14', 2, 1],
  ['浮動按鈕的 ＋（紀錄）', 'pages/brews/index.vue', 'M5 12h14', 2, 1],
  ['浮動按鈕的 ＋（豆子）', 'pages/beans/index.vue', 'M5 12h14', 2, 1],
  ['浮動按鈕的 ＋（器材）', 'pages/equipment/index.vue', 'M5 12h14', 2, 1],
  ['分享', 'components/ShareIcon.vue', 'm16 6-4-4-4 4', 2, 1],
  // 2026-11-29：列表的列（TwoLineRow：器材、豆子列表）右側的 › 從 16 改成 20、實際 2px；卡片標題列的 › 維持 16、1.5px
  // 2026-12-20：抽成 ChevronRightIcon，選擇欄位沒選值時提示字右邊的 › 也是它（SheetPill）
  ['› 列表的列與選擇欄位沒選值時（ChevronRightIcon，20px）', 'components/ChevronRightIcon.vue', 'm9 18 6-6-6-6', 2, 1],
  // 數量加減與完成（2026-10-06 加進《03》§3 的圖示表）
  ['數量加減的 − 與 ＋', 'components/GoalStepper.vue', 'M5 12h14', 2, 2],
  // 2026-11-17：結算頁與分段子頁共用 DoneButton
  ['完成（結算頁與分段子頁的勾勾）', 'components/DoneButton.vue', 'M20 6 9 17l-5-5', 2, 1],
  // 2026-12-10：拍豆袋辨識按鈕的 sparkles-2（Tabler Icons，《03》§3「圖示的來源」）。24px、主要動作那一級
  ['拍豆袋辨識的 sparkles-2', 'components/SparklesIcon.vue', 'M14 6a9.3 9.3 0 0 0 1.516', 2, 1],
  // 2026-12-14：碼錶的「收起」（Lucide chevron-down，24px），頁首的圓鈕。2026-12-15 起計時中與沖煮完成各一顆（同一個位置）
  ['碼錶的收起 ⌄', 'components/BrewStopwatch.vue', 'm6 9 6 6 6-6', 2, 2],
  // 2026-12-21：收合區（濾紙與分享壺）的 ⌄ 從 16px、1.5px 改成 20px、2px：標題列是表單的一列，和選擇欄位的 › 同一級
  ['⌄ 收合區（20px）', 'components/CollapsibleSection.vue', 'm6 9 6 6 6-6', 2, 1],
  // 內容區的小圖示：1.5px
  // 2026-12-14：碼錶的「復原上一動作」（Lucide undo-2，20px，stroke-width 1.8）
  ['碼錶的復原（undo-2）', 'components/BrewStopwatch.vue', 'M9 14 4 9l5-5', 1.5, 1],
  // 2026-11-13：分段的移除從 × 改成垃圾桶（Lucide trash-2，《03》§3）
  ['分段的垃圾桶', 'components/PourStepsSheet.vue', 'M3 6h18', 1.5, 1],
  // 2026-11-13：下拉與器材欄位改成膠囊，沒有 ⌄ 與 › 了（照 Figma 的 Sheet Row）；收合區的 ⌄ 還在
  ['› 卡片標題列', 'components/AppCard.vue', 'm9 18 6-6-6-6', 1.5, 1],
  ['暫存中（Lucide refresh-cw）', 'components/DraftStatus.vue', 'M21 3v5h-5', 1.5, 1],
  ['已暫存（打勾）', 'components/DraftStatus.vue', 'M20 6 9 17l-5-5', 1.5, 1],
  // 收藏愛心：四個尺寸都要落在 1.5px。換成 Lucide 之前四處寫的都是 1.5，
  // 但顯示寬不同（16／18／24），實際線寬因此散成 1.0、1.125、1.5 三種。
  ['愛心（紀錄卡片）', 'components/BrewCard.vue', HEART, 1.5, 1],
  ['愛心（比較表）', 'components/BeanCompareTable.vue', HEART, 1.5, 1],
  ['愛心（紀錄詳情）', 'pages/brews/[id]/index.vue', HEART, 1.5, 1],
  // 星等：表單 24px、詳情頁 20px，兩處都要落在 1.5px。
  // 換成 Lucide 之前兩處都寫 1.5，詳情頁那個實際只有 1.25
  ['星等（表單）', 'components/StarRating.vue', STAR, 1.5, 1],
  // 分享頁與紀錄詳情頁同一組尺寸
  ['愛心（分享頁）', 'components/SharedBrewView.vue', HEART, 1.5, 1],
  ['勾選框的打勾（分享對話框）', 'components/BrewShare.vue', 'M20 6 9 17l-5-5', 1.5, 1],
]

export default function run() {
  const r = createReport('圖示的實際線寬')

  for (const [name, file, marker, expected, count] of ICONS) {
    const svgs = svgsWith(read(file), marker)
    r.check(svgs.length === count, `${name}：找到 ${count} 個`)
    for (const svg of svgs) {
      const widths = rendered(svg)
      r.check(widths.length > 0 && widths.every(w => Math.abs(w - expected) < 0.02),
        `${name}：實際線寬 ${expected}px（算出 ${widths.map(w => w.toFixed(2)).join('、')}）`)
      r.check(/stroke-linecap="round"/.test(svg), `${name}：圓頭線端`)
    }
  }

  r.section('顯示用的星等（StarDisplay）')
  const starDisplay = read('components/StarDisplay.vue')
  r.check(/\(1\.5 \* 24\) \/ props\.size/.test(starDisplay) && /:stroke-width="strokeWidth"/.test(starDisplay) && /stroke-linecap="round"/.test(starDisplay),
    '線寬依顯示尺寸換算，固定落在 1.5px')
  r.check(/'var\(--favorite\)' : 'var\(--control-inactive\)'/.test(starDisplay), '未選是實心的 --control-inactive（和表單一致）')
  r.check(/viewBox="0 0 24 24"/.test(starDisplay), 'Lucide 的 24 格線')
  for (const path of ['pages/brews/[id]/index.vue', 'components/SharedBrewView.vue', 'components/OverviewBeanCard.vue']) {
    r.check(/<StarDisplay /.test(read(path)), `${path}：顯示用的星等走 StarDisplay`)
    // 2026-11-23：20px、間距 4，三處一致。用的地方不傳 size、不加 gap
    const uses = read(path).match(/<StarDisplay\b[^>]*>/g) || []
    r.check(uses.length > 0 && uses.every(u => !/:size=|\bgap-/.test(u)), `${path}：用預設的 20px、間距 4（不傳 size、不加 gap）`)
  }
  r.check(/size: 20 \}/.test(starDisplay) && /<span class="flex gap-1" role="img"/.test(starDisplay), 'StarDisplay 的預設：20px、間距 4px（gap-1）')
  r.check(/\.overview-stars \{\s*column-gap: clamp\(2px, calc\(\(100% - 100px\) \/ 4\), 4px\);/.test(read('components/OverviewBeanCard.vue')),
    '總覽的卡片放不下時只縮間距，最小 2px（5 顆 20px 是 100px），星星維持 20px')

  r.section('尺寸')
  const size = svg => Number(svg.match(/\swidth="([\d.]+)"/)[1])
  r.check(['components/BackButton.vue', 'components/SelectSheet.vue', 'components/PourStepsSheet.vue', 'pages/forgot-password.vue'].every(f => svgsWith(read(f), 'M15.5 4 7.5 12l8 8').every(s => size(s) === 22)), '‹ 22×22（四處）')
  r.check(svgsWith(read('components/SelectSheet.vue'), 'M18 6 6 18').every(s => size(s) === 22), '✕ 22×22（和 ‹ 一樣）')
  r.check(svgsWith(read('components/CollapsibleSection.vue'), 'm6 9 6 6 6-6').every(s => size(s) === 20), '收合區的 ⌄ 20×20（和選擇欄位的 › 一樣）')
  r.check(['components/BackButton.vue', 'components/SelectSheet.vue', 'components/PourStepsSheet.vue'].every(f => !read(f).includes('m15 18-6-6 6-6')), '舊的 ‹（m15 18-6-6 6-6）全部換掉了')
  // 齒輪在 2026-11-27 換成人頭佔位（填色，不是線條；檢查在 navigation-wiring）
  r.check(!svgsWith(read('pages/index.vue'), 'r="3"').length, '總覽沒有齒輪了')
  r.check(svgsWith(read('components/DraftStatus.vue'), 'viewBox').every(s => size(s) === 16),
    '暫存狀態的圖示 16px（原本 14px，比旁邊文字的筆畫還細）')

  r.section('Lucide 圖示一律是 24 格線')
  // viewBox 與 stroke-width 要一起改。只改其中一個，線寬會默默差 1.5 倍而且畫面上看不出來
  const LUCIDE = [
    ['components/BackButton.vue', 'M15.5 4 7.5 12l8 8'],
    ['components/SelectSheet.vue', 'M15.5 4 7.5 12l8 8'],
    ['components/SelectSheet.vue', 'M18 6 6 18'],
    ['components/PourStepsSheet.vue', 'M15.5 4 7.5 12l8 8'],
    ['pages/forgot-password.vue', 'M15.5 4 7.5 12l8 8'],
    ['components/SelectSheetAction.vue', 'M5 12h14'],
    ['pages/index.vue', 'M5 12h14'],
    ['pages/brews/index.vue', 'M5 12h14'],
    ['pages/beans/index.vue', 'M5 12h14'],
    ['pages/equipment/index.vue', 'M5 12h14'],
    ['components/PourStepsSheet.vue', 'M3 6h18'],
    ['components/AppCard.vue', 'm9 18 6-6-6-6'],
    ['components/ChevronRightIcon.vue', 'm9 18 6-6-6-6'],
    ['components/ShareIcon.vue', 'm16 6-4-4-4 4'],
    ['components/BrewCard.vue', HEART],
    ['components/BeanCompareTable.vue', HEART],
    ['pages/brews/[id]/index.vue', HEART],
    ['components/StarRating.vue', STAR],
    ['components/DraftStatus.vue', 'M20 6 9 17l-5-5'],
    ['components/DraftStatus.vue', 'M21 3v5h-5'],
    ['components/BrewShare.vue', 'M20 6 9 17l-5-5'],
    ['components/SharedBrewView.vue', HEART],
    ['components/CollapsibleSection.vue', 'm6 9 6 6 6-6'],
    ['components/BrewStopwatch.vue', 'm6 9 6 6 6-6'],
    ['components/BrewStopwatch.vue', 'M9 14 4 9l5-5'],
    // 實心的 play、pause（填色加同色 2 的線條，和 PourStepList 的水滴同一種做法，不套線寬兩級）
    ['components/HeaderPill.vue', 'M5 5a2 2 0 0 1 3.008-1.728'],
    ['components/BrewStopwatch.vue', 'x="14" y="3" width="5" height="18"'],
  ]
  for (const [file, marker] of LUCIDE) {
    const svgs = svgsWith(read(file), marker)
    r.check(svgs.length > 0 && svgs.every(s => /viewBox="0 0 24 24"/.test(s)),
      `${file}：${marker.slice(0, 12)}… 的 viewBox 是 24`)
  }

  r.section('分頁列的四個圖示（TabIcon，2026-11-25，照 Figma）')
  // 有填色（home、brew）也有描邊（bean、equip）：兩種都用 currentColor，跟著那一格的文字顏色變
  const tab = read('components/TabIcon.vue')
  const tabSvg = svgsWith(tab, 'viewBox')
  r.check(tabSvg.length === 1, '一個 <svg>，四個圖示用 v-if 切換')
  const svg = tabSvg[0] ?? ''
  r.check(/viewBox="0 0 24 24"/.test(svg) && /\swidth="24"/.test(svg) && /\sheight="24"/.test(svg), '24×24、24 格線')
  r.check(rendered(svg).length === 2 && rendered(svg).every(w => Math.abs(w - 2) < 0.02), `描邊的實際線寬 2px（算出 ${rendered(svg).join('、')}）`)
  r.check(/aria-hidden="true"/.test(svg), '裝飾：名稱由旁邊的文字提供')
  const paints = [...svg.matchAll(/\s(fill|stroke)="([^"]+)"/g)].map(m => m[2])
  r.check(paints.every(p => p === 'currentColor' || p === 'none'), `顏色一律 currentColor，沒有寫死的色碼（${[...new Set(paints)].join('、')}）`)
  r.check((svg.match(/fill="currentColor"/g) || []).length === 3 && (svg.match(/stroke="currentColor"/g) || []).length === 2,
    '填色三處（home、brew、器材的濾杯）、描邊兩組（bean、器材）')
  r.check(/name === 'bean'"[\s\S]*?stroke-linecap="round" stroke-linejoin="round"/.test(svg), '豆子：圓頭（照 Figma）')
  r.check(/stroke-linecap="butt" stroke-linejoin="miter"/.test(svg), '器材：平頭直角（照 Figma；《03》§3 的例外，這一組不套圓頭規則）')
  r.check(/transform="translate\(4 4\)"/.test(svg), '豆子放回 Figma 在 24 格裡的位置')
  // 2026-11-29：器材換成 Figma 3578:1063 的新版，座標直接寫在 24 格線上（外框 x 6–24，照 Figma 不置中）
  r.check(/<g v-else>/.test(svg) && /<rect x="7" y="7" width="7" height="10" \/>/.test(svg) && /<rect x="7" y="17" width="7" height="4" \/>/.test(svg)
    && /d="M10\.5 6V4H15\.78005L18\.4201 8H21\.5"/.test(svg) && /d="M18 3H24L22\.5 6H19\.5L18 3Z"/.test(svg) && !/translate\(3 3\)/.test(svg),
    '器材：新版（機身右移、漏斗在最右），座標在 24 格線上、不平移')
  r.check(/'home' \| 'brew' \| 'bean' \| 'equip'/.test(tab), '四個名稱')

  r.section('未選取的輪廓用 --control-empty，不得退回 --border')
  // --border 是分隔線的顏色（stone-100，卡片上 1.16:1）。畫在「可以按」的東西上
  // 淡到看不見，使用者看不出那裡還有五個可點的目標。
  // --control-empty 本身是 stone-400（2.45:1），刻意低於 3:1——那是《03》§2.2
  // 寫明的取捨，這裡守的是「不要再往下退」，不是 3:1
  const empty = [
    ['components/BrewShare.vue', '勾選框（分享對話框）'],
  ]
  for (const [file, name] of empty) {
    const src = read(file)
    r.check(/:\s*'var\(--control-empty\)'/.test(src), `${name}：未選取用 --control-empty`)
    r.check(!/>=\s*level\s*\?[^\n]*'var\(--border\)'/.test(src) && !/is_favorite\s*\?[^\n]*'var\(--border\)'/.test(src),
      `${name}：沒有退回 --border`)
    r.check(/--control-empty/.test(src), `${name}：檔案裡確實引用了 --control-empty`)
  }
  // 表單裡的強度圓點、星等與開關照 Figma：未選是**實心**的 --control-inactive（2026-11-13 決定，《03》§2.2）。
  // 已選與未選的明度差夠大（圓點 3.88:1），而且數值由「從左數來深色幾個」表達，不只靠色相。
  // 這裡守兩件事：用的是 --control-inactive，以及沒有退回 --border（1.16:1，看不見）。
  const strip = src => src.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '')
  const dots = strip(read('components/IntensityPicker.vue'))
  r.check(/>= level \? 'var\(--accent\)' : 'var\(--control-inactive\)'/.test(dots) && !/--border\)'|--control-empty/.test(dots),
    '強度圓點：未選是實心的 --control-inactive')
  const stars = strip(read('components/StarRating.vue'))
  r.check((stars.match(/>= level \? 'var\(--favorite\)' : 'var\(--control-inactive\)'/g) || []).length === 2 && !/--control-empty|transparent/.test(stars),
    '星等（表單）：未選的填色與線條都是 --control-inactive（實心）')
  const toggle = strip(read('components/ToggleSwitch.vue'))
  r.check(/modelValue \? 'var\(--accent\)' : 'var\(--control-inactive\)'/.test(toggle) && /var\(--control-thumb\)/.test(toggle) && !/--control-empty/.test(toggle),
    '開關（ToggleSwitch）：關閉的軌道是 --control-inactive，圓鈕是 --control-thumb')
  r.check(/minHeight: 'var\(--touch-min\)'/.test(toggle) && /min-height: var\(--touch-min\)/.test(read('components/IntensityPicker.vue')) && /minHeight: 'var\(--touch-min\)'/.test(stars),
    '開關、圓點、星等的可點範圍都至少 44px')
  const tokenCss = read('assets/css/tokens.css')
  r.check(/--control-empty:\s*var\(--stone-400\);/.test(tokenCss),
    '--control-empty 是 stone-400（卡片上 2.45:1，刻意低於 3:1，《03》§2.2）')
  r.check(!/--control-empty:\s*var\(--(border|stone-50|stone-100|sand-100|sand-50)\)/.test(tokenCss), '--control-empty 沒有指回 --border 的色階')
  r.check(/^\| `--control-empty` \|[^\n]*`stone-400`[^\n]*刻意低於 3:1/m.test(read('docs/03-介面規範.md')),
    '《03》§2.2 寫明這是刻意的取捨，不會被當成缺陷改回去')

  r.section('圖示來源有記在 repo 裡')
  const notice = read('NOTICE.md')
  r.check(/Lucide/.test(notice) && /ISC License/.test(notice), 'NOTICE.md 記了 Lucide 與 ISC License')
  r.check(/Lucide/.test(read('docs/03-介面規範.md')), '《03》§3 註明圖示來源')
  r.check(/Material Symbols/.test(notice) && /Apache License/.test(notice) && /streamline-plump:coffee-bean/.test(notice) && /CC BY 4\.0/.test(notice) && !/待確認/.test(notice),
    'NOTICE.md 記了分頁列的圖示：Material Symbols（Apache 2.0）、Streamline Plump 的 coffee-bean（CC BY 4.0）')

  r.section('字級下限（《03》§2.4）')
  // 2026-11-11 起分兩種畫面：有輸入欄位的畫面維持 14px；沒有輸入欄位的瀏覽型與檢視型畫面，
  // 次要資訊可以到 12px。12px 只有 text-label-m 這一個名字——text-xs 仍然是 14px，
  // 既有的 text-xs 不會無聲縮小。
  const tokens = read('assets/css/tokens.css')
  r.check(/--text-xs:\s*var\(--text-sm\);/.test(tokens), '--text-xs 併入 --text-sm（不是 12px）')
  r.check(/--text-sm:\s*var\(--text-body-m\);/.test(tokens) && /--text-body-m:\s*0\.875rem;/.test(tokens),
    '--text-sm 指到 Body M，Body M 是 0.875rem（14px）')
  const sizes = [...tokens.matchAll(/--text-([a-z0-9-]+):\s*(\d*\.?\d+)rem;/g)].map(m => [m[1], Number(m[2])])
  r.check(sizes.length >= 12, `讀到 ${sizes.length} 個字級`)
  const small = sizes.filter(([, rem]) => rem < 0.875).map(([name]) => name).sort()
  r.check(small.join(',') === 'body-s,label-l,label-m', `小於 14px 的只有 body-s、label-l、label-m（實際：${small.join('、')}）`)
  r.check(sizes.every(([, rem]) => rem >= 0.75), '沒有任何字級小於 0.75rem（12px）')

  // 「有輸入欄位就維持 14px」的機械版：檔案裡有輸入欄位或浮層的，不得使用那三個小於 14px 的樣式。
  // 另外明列五個沒有原生輸入欄位、但規格指定維持 14px 的畫面。
  // 這是下限的防線，不是完整的判斷——共用元件被放進表單時，仍要靠人看。
  const SMALL = /\btext-(body-s|label-l|label-m)\b/
  const HAS_INPUT = /<(input|textarea|select|dialog)\b/
  const KEEP_14 = ['pages/brews/[id]/summary.vue', 'pages/goal.vue', 'pages/login.vue', 'pages/signup.vue', 'pages/forgot-password.vue']
  const vue = dir => readdirSync(new URL(`../../${dir}`, import.meta.url), { recursive: true })
    .filter(name => String(name).endsWith('.vue')).map(name => `${dir}/${name}`)
  const all = [...vue('components'), ...vue('pages'), 'app.vue', 'error.vue']
  r.check(all.length > 40, `掃了 ${all.length} 個 .vue`)
  const offenders = all.filter((path) => {
    const src = read(path).replace(/<!--[\s\S]*?-->/g, '')
    return SMALL.test(src) && (HAS_INPUT.test(src) || KEEP_14.includes(path))
  })
  r.check(offenders.length === 0, `有輸入欄位或浮層的檔案、結算頁、目標設定頁、登入、註冊、忘記密碼都沒有小於 14px 的樣式${offenders.length ? `（違反：${offenders.join('、')}）` : ''}`)
  for (const path of KEEP_14) r.check(all.includes(path), `${path} 存在（明列的畫面沒有被改名）`)
  // 碼錶畫面（全螢幕浮層）：2026-12-14 的例外「滴完再按結束沖煮」（13px）在 2026-12-15 整行拿掉，
  // 碼錶回到浮層的 14px，和其他檔案同一條（上面的 offenders）。CSS 變數寫法另外擋：上面只看 class
  const stopwatch = read('components/BrewStopwatch.vue')
  const smallVars = stopwatch.match(/var\(--text-(body-s|label-l|label-m)\)/g) ?? []
  r.check(smallVars.length === 0, `碼錶：沒有小於 14px 的字（找到 ${smallVars.length} 處）`)

  return r.finish()
}
