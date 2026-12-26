// 導覽架構的接線（結構檢查，《03》§3）。
//
// 三種畫面各有自己的導覽規則。這些規則原本散在各頁，也沒有寫進規格——
// 分頁列出現在哪裡只存在於元件註解，頂部角落放了四種性質不同的東西。
// 這裡守住：每一頁宣告自己是哪一種、分頁列只由 app.vue 決定、
// 頂部角落左側只放 ‹、右側最多一個主要動作（2026-12-16）、會丟東西的才叫「取消」、浮層佔 history。

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const templateOf = text => text.slice(text.indexOf('<template>'))
const stripComments = text => text.replace(/<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

function pageFiles(dir = 'pages') {
  const out = []
  for (const name of readdirSync(new URL(dir, root))) {
    const path = `${dir}/${name}`
    if (statSync(new URL(path, root)).isDirectory()) out.push(...pageFiles(path))
    else if (name.endsWith('.vue')) out.push(path)
  }
  return out
}

const screens = {
  'pages/index.vue': 'browse',
  'pages/brews/index.vue': 'browse',
  'pages/beans/index.vue': 'browse',
  'pages/equipment/index.vue': 'browse',
  'pages/beans/[id]/index.vue': 'view',
  'pages/brews/[id]/index.vue': 'view',
  'pages/settings.vue': 'view',
  'pages/brews/new.vue': 'flow',
  'pages/brews/[id]/summary.vue': 'flow',
  'pages/goal.vue': 'flow',
  'pages/brews/[id]/edit.vue': 'flow',
  'pages/beans/new.vue': 'flow',
  'pages/beans/[id]/edit.vue': 'flow',
  'pages/equipment/new.vue': 'flow',
  'pages/equipment/[id]/edit.vue': 'flow',
  'pages/s/[code].vue': 'share',
  'pages/privacy.vue': 'public',
}
// 還沒進到產品裡，不屬於三種畫面
const outside = ['pages/login.vue', 'pages/signup.vue', 'pages/forgot-password.vue']
// 全螢幕的流程型：沒有分頁列、沒有 ‹（目標設定頁、結算頁，《03》§3）
const fullscreen = ['pages/goal.vue', 'pages/brews/[id]/summary.vue']

export default function run() {
  const r = createReport('導覽架構的接線')

  r.section('每一頁都宣告自己是哪一種畫面')
  const pages = pageFiles()
  const unknown = pages.filter(path => !(path in screens) && !outside.includes(path))
  r.check(unknown.length === 0, `沒有漏掉的頁面${unknown.length ? `：${unknown.join('、')}` : ''}`)
  for (const [path, screen] of Object.entries(screens)) {
    r.check(existsSync(new URL(path, root)) && read(path).includes(`definePageMeta({ screen: '${screen}' })`)
      || read(path).includes(`definePageMeta({ screen: "${screen}" })`), `${path}：${screen}`)
  }
  for (const path of outside) r.check(!/definePageMeta\(\{ screen/.test(read(path)), `${path}：不屬於三種畫面，沒有分頁列`)

  r.section('分頁列只由 app.vue 決定')
  const app = read('app.vue')
  r.check(/<BottomNav \/>/.test(app) && /showsTabBar\(route\.meta\.screen, userId\.value !== null\)/.test(app), 'app.vue 依畫面類型（分享頁再看登入狀態）放分頁列')
  const pagesWithNav = pages.filter(path => /<BottomNav/.test(read(path)))
  r.check(pagesWithNav.length === 0, `頁面不自己放分頁列${pagesWithNav.length ? `：${pagesWithNav.join('、')}` : ''}`)

  r.section('瀏覽型：頂部只有標題，右下新增')
  const fabTargets = {
    'pages/index.vue': ':to="newBrewLink"',
    'pages/brews/index.vue': ':to="newBrewLink"',
    'pages/beans/index.vue': 'to="/beans/new"',
    'pages/equipment/index.vue': 'to="/equipment/new"',
  }
  for (const [path, target] of Object.entries(fabTargets)) {
    const template = stripComments(templateOf(read(path)))
    r.check(!/回總覽|回首頁/.test(template), `${path}：沒有「回總覽」（分頁列就是出口）`)
    r.check(/<PageHeader title="[^"]+"(\s*\/>|>)/.test(template) && !/<PageHeader[^>]*back/.test(template), `${path}：頂部只有標題，沒有 ‹`)
    r.check(template.includes(target) && /aria-label="新增/.test(template), `${path}：右下的新增按鈕導向新增頁`)
    r.check(!/to="#"/.test(template), `${path}：新增按鈕不是 href="#" 加頁內動作`)
  }
  const home = templateOf(read('pages/index.vue'))
  // 2026-11-27：齒輪換成人頭佔位（Figma 3320:2675），無障礙名稱「帳號與設定」
  r.check(/<template #end>[\s\S]*to="\/settings"[\s\S]*aria-label="帳號與設定"/.test(home) && !/r="3"/.test(home), '總覽右上角是人頭佔位，點了進設定（沒有齒輪了）')
  const homeFile = read('pages/index.vue')
  r.check(/class="account-avatar[^"]*rounded-full"/.test(home) && /<svg width="44" height="44" viewBox="0 0 24 24" aria-hidden="true">/.test(home)
    && /\.account-avatar \{[^}]*width: var\(--touch-min\);[^}]*height: var\(--touch-min\);[^}]*linear-gradient\(to bottom, var\(--avatar-placeholder-from\), var\(--avatar-placeholder-to\)\);[^}]*box-shadow: var\(--header-button-shadow\);[^}]*color: var\(--on-avatar-placeholder\);/.test(homeFile)
    && !/header-icon-button/.test(home),
    '人頭佔位：44px 的圓本身就是按鈕（不外包 --surface 的圓），漸層與白色人形用 token，陰影 --header-button-shadow（2026-11-28）')
  const tokensFile = read('assets/css/tokens.css')
  r.check(/--avatar-placeholder-from: var\(--stone-400\);/.test(tokensFile) && /--avatar-placeholder-to: var\(--stone-500\);/.test(tokensFile)
    && /--on-avatar-placeholder: var\(--white\);/.test(tokensFile) && !/--settings-icon/.test(tokensFile),
    '人頭佔位的顏色是既有的 stone-400、stone-500、white；--settings-icon 拿掉了')

  r.section('頁首的圖示按鈕一律圓形（2026-11-27）')
  const mainCss = read('assets/css/main.css')
  r.check(/\.header-icon-button \{[^}]*width: var\(--touch-min\);[^}]*height: var\(--touch-min\);[^}]*border-radius: 9999px;[^}]*background: var\(--surface\);[^}]*box-shadow: var\(--header-button-shadow\);/.test(mainCss)
    && !/\.header-icon-button \{[^}]*corner-shape/.test(mainCss),
    '.header-icon-button：44px 的正圓、--surface 底、--header-button-shadow，不套 corner-shape')
  r.check(/\.header-icon-button--on-media \{[^}]*color-mix\(in srgb, var\(--surface\) 78%, transparent\);[^}]*backdrop-filter: blur\(6px\);/.test(mainCss),
    '主圖上：--surface 的 78% 加 6px 背景模糊')
  const backTemplate = stripComments(templateOf(read('components/BackButton.vue')))
  r.check(/class="header-icon-button"/.test(backTemplate) && /:class="\{ 'header-icon-button--on-media': floating \}"/.test(backTemplate) && !/-ml-3/.test(backTemplate),
    'BackButton：所有頁面的 ‹ 都是圓，外緣對齊頁面內距（沒有負邊距）；浮在主圖上才加模糊')
  // 2026-12-20：器材選擇器換成選擇頁（SelectSheet）。標題列照 Figma 沒有下框線；左上是 ✕（第二層是 ‹），同一種圓
  {
    const t = stripComments(templateOf(read('components/SelectSheet.vue')))
    r.check((t.match(/<header class="page-header page-header--overlay flex items-center gap-3 px-5 py-2">/g) || []).length === 2
      && /<button type="button" class="header-icon-button" aria-label="關閉"/.test(t) && /<button type="button" class="header-icon-button" aria-label="回到清單"/.test(t),
      'components/SelectSheet.vue：✕ 與 ‹ 是同一個圓，標題列左右 20 的內距')
  }
  for (const path of ['components/PourStepsSheet.vue']) {
    const t = stripComments(templateOf(read(path)))
    r.check(/<header\s+class="page-header page-header--overlay flex items-center gap-3 border-b px-5 py-2"/.test(t)
      && /<button\s+type="button"\s+class="header-icon-button"\s+:?aria-label="[^"]*返回/.test(t),
      `${path}：‹ 是同一個圓，標題列左右 20 的內距`)
  }
  const shareTemplate = stripComments(templateOf(read('components/BrewShare.vue'))).split('<dialog')[0]
  r.check((shareTemplate.match(/<button/g) || []).length === 1 && /class="header-icon-button"/.test(shareTemplate)
    && /:class="\{ 'header-icon-button--on-media': floating \}"/.test(shareTemplate) && !/-mr-3|ml-auto/.test(shareTemplate),
    '分享：紀錄詳情與結算頁同一個圓，結算頁加模糊；外緣對齊頁面內距')
  r.check(/<header class="page-header flex items-center gap-3"/.test(read('components/PageHeader.vue')), 'PageHeader：‹ 和標題之間 12px')

  // 2026-12-16（《03》§3「頁首」）：‹ 與右側的動作固定浮在上方、標題跟著頁面捲；有浮動按鈕的頁面頂端有上緣漸層
  r.section('頁首的按鈕固定浮在上方，標題跟著捲（2026-12-16）')
  const pageHeader = stripComments(templateOf(read('components/PageHeader.vue')))
  r.check(/<HeaderFade v-if="back \|\| slots\.end" \/>/.test(pageHeader)
    && /<HeaderFloat v-if="back" side="start">\s*<BackButton/.test(pageHeader)
    && /<HeaderFloat v-if="slots\.end" side="end">\s*<slot name="end" \/>\s*<\/HeaderFloat>/.test(pageHeader)
    && /<h1 v-if="title"/.test(pageHeader) && !/<HeaderFloat[^>]*>\s*<h1/.test(pageHeader),
    'PageHeader：‹ 與右側包在 HeaderFloat 裡（固定），標題不在裡面（跟著捲）；有按鈕才放漸層')
  const floatSrc = read('components/HeaderFloat.vue')
  r.check(/class="header-float"/.test(floatSrc) && /class="header-float__layer"/.test(floatSrc)
    && /\.header-float \{\s*flex-shrink: 0;\s*width: var\(--touch-min\);\s*height: var\(--touch-min\);\s*\}\s*\.header-float--end \{\s*display: contents;\s*\}/.test(mainCss),
    'HeaderFloat：‹ 在排版裡留 44px 的空位（標題不往左跑），右側不留；按鈕畫在固定的層上')
  r.check(/\.header-float__layer \{[^}]*position: fixed;[^}]*z-index: 20;[^}]*top: calc\(env\(safe-area-inset-top\) \+ var\(--header-top\)\);/.test(mainCss)
    && /\.page-header \{\s*--header-top: 40px;\s*--header-left: var\(--fixed-left\);\s*--header-right: var\(--fixed-right\);/.test(mainCss)
    && /\.page-header--overlay \{\s*--header-top: 8px;/.test(mainCss),
    '固定的位置：一般頁面安全區 + 40px、左右對齊內容欄；全螢幕浮層安全區 + 8px')
  r.check(/\.header-fade \{[^}]*position: fixed;[^}]*z-index: 10;[^}]*height: calc\(env\(safe-area-inset-top\) \+ var\(--header-top\) \+ var\(--touch-min\) \+ 28px\);[^}]*background-image: linear-gradient\(to bottom, var\(--bg\) calc\(env\(safe-area-inset-top\) \+ var\(--header-top\) - 2px\), transparent\);[^}]*pointer-events: none;[^}]*opacity: 0;/.test(mainCss)
    && !/\.header-fade \{[^}]*background(-color)?: var/.test(mainCss),
    '上緣漸層：在內容之上、按鈕之下，不擋點擊；安全區 + 38px 實色、整層安全區 + 112px；只有背景圖、沒有底色（iOS 26 的狀態列取色）')
  r.check(/shown\.value = scrollTop\(\) > 0/.test(read('components/HeaderFade.vue')), '上緣漸層只在離開頂端之後出現（捲到頂端的版面不變）')
  // 位置假設頁首在 main 的最上面、main 是 pt-10／py-10（安全區 + 40px）：位置對不上的話按鈕會在捲到頂端時偏離原本的位置
  for (const path of pageFiles()) {
    const src = read(path)
    if (!/<PageHeader[^>]*(:?back=)/.test(src) && !/<PageHeader[\s\S]*?<template #end>/.test(src)) continue
    r.check(/<main class="mx-auto (px-5 pt-10|pt-10 pb-16|py-10)"/.test(src), `${path}：有浮動按鈕的頁首在 main 最上面，main 是 pt-10／py-10`)
  }
  // 頁面不自己寫 position: fixed 的頁首按鈕（原本新增紀錄有 .stopwatch-pill--fixed）
  for (const path of pageFiles()) {
    r.check(!/stopwatch-pill--fixed/.test(stripComments(read(path))), `${path}：頁首按鈕的固定由 PageHeader 決定，頁面不自己寫`)
  }
  {
    const t = stripComments(templateOf(read('components/SelectSheet.vue')))
    r.check((t.match(/<div[^>]*class="select-sheet__scroll"[^>]*>\s*<header/g) || []).length === 2
      && (t.match(/<HeaderFade \/>/g) || []).length === 2 && (t.match(/<HeaderFloat side="(start|end)">/g) || []).length === 4,
      'components/SelectSheet.vue：兩層的標題列都在捲動區裡（標題跟著捲），左右的按鈕固定浮著，離開頂端有漸層')
  }
  for (const path of ['components/PourStepsSheet.vue']) {
    const t = stripComments(templateOf(read(path)))
    r.check(/<div[^>]*class="min-h-0 flex-1 overflow-y-auto">\s*<header/.test(t) && /<HeaderFade \/>/.test(t)
      && (t.match(/<HeaderFloat side="(start|end)">/g) || []).length === 2,
      `${path}：標題列在捲動區裡（標題跟著捲），‹ 與右側固定浮著，離開頂端有漸層`)
  }
  // 紀錄詳情的分享在頁首右側（2026-12-16，《03》§4.13.1），不在豆名旁邊
  const detail = stripComments(templateOf(read('pages/brews/[id]/index.vue')))
  r.check(/<PageHeader :back="BREW_BACK_FALLBACK">\s*<template #end>\s*<BrewShare\s+v-if="brew"/.test(detail)
    && (detail.match(/<BrewShare/g) || []).length === 1 && !/detail-side-col|maxWidth: 'calc\(100% -/.test(detail),
    '紀錄詳情：分享在頁首右側、和 ‹ 同一排；豆名用整個寬度')
  // 2026-12-15：底色從 style 搬到 scoped 的 CSS（減少動態效果時按下的 --press-bg 要蓋得過 style）
  r.check(/boxShadow: floating \? 'var\(--header-button-shadow\)' : undefined/.test(read('components/DoneButton.vue')) && /background: var\(--accent\);/.test(read('components/DoneButton.vue')),
    '完成鈕不在這一套裡：維持 --accent 實心（浮動時陰影和分享一樣是 --header-button-shadow）')
  r.section('分頁列：四格，亮哪一格由 utils/navigation.ts 決定')
  const nav = read('components/BottomNav.vue')
  r.check(/v-for="item in TABS"/.test(nav) && /props\.preview \? previewTab\.value : tabSection\(route\.path\)/.test(nav), '四格與亮格都來自 utils/navigation.ts')
  const navRules = read('utils/navigation.ts')
  r.check(/\{ to: '\/', label: '總覽', icon: 'home' \},\s*\{ to: '\/brews', label: '紀錄', icon: 'brew' \},\s*\{ to: '\/beans', label: '豆子', icon: 'bean' \},\s*\{ to: '\/equipment', label: '器材', icon: 'equip' \},/.test(navRules),
    '依序：總覽（/）、紀錄（/brews）、豆子（/beans）、器材（/equipment），各自的 icon')
  r.check(/<TabIcon :name="item\.icon" \/>\s*<span class="text-body-s">\{\{ item\.label \}\}<\/span>/.test(nav), 'icon 在上、文字（Body S）在下（2026-11-25）')
  r.check(/:aria-current="current === item\.to \? 'page' : undefined"/.test(nav) && /<nav\b/.test(nav), 'nav 與 aria-current 維持')

  r.section('分頁列：浮動膠囊（2026-11-25，Figma 的 Tab Bar 草稿）')
  const navCss = nav.match(/<style scoped>([\s\S]*)<\/style>/)?.[1] ?? ''
  const rule = sel => navCss.match(new RegExp(`${sel.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''
  const bar = rule('.tab-bar')
  r.check(/left: var\(--fixed-left\);/.test(bar) && /right: var\(--fixed-right\);/.test(bar), '左右和內容欄對齊（--fixed-left／right，含橫向的安全區）')
  r.check(/bottom: var\(--tab-bar-bottom\);/.test(bar) && /height: var\(--tab-bar-h\);/.test(bar) && /padding: var\(--tab-bar-pad\);/.test(bar), '高 64、內距 4、下緣在安全區之上')
  r.check(/background: var\(--surface\);/.test(bar) && /box-shadow: inset 0 0 0 1px var\(--border\), var\(--shadow-light\);/.test(bar) && !/backdrop-filter/.test(navCss), '--surface 底、內側 1px --border、--shadow-light，沒有毛玻璃')
  const tokens = read('assets/css/tokens.css')
  r.check(tokens.includes('--tab-bar-h: 64px;') && tokens.includes('--tab-bar-pad: 4px;'), 'token：64 高、內距 4')
  r.check(tokens.includes('--tab-bar-bottom: max(12px, calc(env(safe-area-inset-bottom) - 14px));'), '下緣：iPhone 20（對齊 iOS 原生的浮動分頁列），沒有安全區與橫向 12')
  const indicator = rule('.tab-bar__indicator')
  r.check(/background: var\(--surface-muted\);/.test(indicator) && /width: calc\(\(100% - 2 \* var\(--tab-bar-pad\)\) \/ 4\);/.test(indicator), '選中的膠囊：--surface-muted、四分之一寬')
  r.check(/transition: transform var\(--motion-duration\) var\(--motion-ease\);/.test(indicator), '膠囊用 transform 滑動，時間與曲線是 motion token')
  r.check(/:style="\{ transform: `translateX\(\$\{index \* 100\}%\)` \}"/.test(nav), '位置只由 index 決定（伺服器算繪就寫進 HTML，重新整理不會從第一格滑過去）')
  r.check(/v-if="index >= 0"/.test(nav), '不亮任何一格（分享頁）時不畫膠囊')
  const item = rule('.tab-bar__item')
  r.check(/transition: color var\(--motion-duration\) var\(--motion-ease\);/.test(item) && /color: var\(--text-muted\);/.test(item) && /color: var\(--accent\);/.test(rule('.tab-bar__item--active')),
    '顏色同時淡入淡出：未選 --text-muted、選中 --accent')
  r.check(/font-weight: 400;/.test(item) && !/font-body-medium|fontWeight|font-medium/.test(nav), '選中與未選都是 400（照 Figma，字寬不跳）')
  r.check(/gap: 2px;/.test(item) && /flex: 1 1 0;/.test(item), '四格等寬，icon 與文字間距 2')
  r.check(!/prefers-reduced-motion/.test(navCss) && /transition-duration: 0\.01ms !important;/.test(read('assets/css/main.css')),
    '減少動態：靠全站的規則直接切換，分頁列沒有例外')
  r.check(/useInputModality\(\)/.test(nav) && /\.tab-bar__item:focus-visible \{\s*outline: none;\s*\}/.test(navCss)
    && /\.tab-bar\[data-keyboard-focus="true"\] \.tab-bar__item:focus \{\s*outline: 2px solid var\(--accent\);\s*outline-offset: -2px;/.test(navCss),
    '焦點框只在鍵盤操作時畫，畫在格子內側')

  r.section('底部留白只在 app.vue（2026-11-25）')
  r.check(/:style="\{ height: tabBarSpace \}"/.test(app) && /route\.meta\.screen === 'browse' \? 'var\(--fab-clearance\)' : 'var\(--tab-bar-clearance\)'/.test(app),
    'app.vue 的 spacer：瀏覽型讓出分頁列加浮動按鈕，其他讓出分頁列')
  r.check(tokens.includes('--tab-bar-clearance: calc(var(--tab-bar-top) + 24px);') && tokens.includes('--fab-clearance: calc(var(--fab-bottom) + 56px + 16px);'),
    '最後一張卡片離分頁列 24、離浮動按鈕 16')
  const tabbed = ['pages/index.vue', 'pages/brews/index.vue', 'pages/beans/index.vue', 'pages/equipment/index.vue', 'pages/brews/[id]/index.vue', 'pages/beans/[id]/index.vue', 'pages/settings.vue']
  for (const path of tabbed) {
    const main = read(path).match(/<main\b[^>]*>/)?.[0] ?? ''
    r.check(main && !/\b(pb|py)-\S+/.test(main), `${path}：main 不自己留底部空白`)
  }
  r.check(/<main v-else class="mx-auto px-5 pt-6" :class="\{ 'pb-16': userId === null \}"/.test(read('pages/s/[code].vue')), '分享頁：沒登入（沒有分頁列）時才自己留')
  r.check(/<main class="mx-auto px-5 pt-10" :class="\{ 'pb-12': userId === null \}"/.test(read('pages/privacy.vue')), '隱私說明：沒登入（沒有分頁列）時才自己留')
  const all = [...pages, 'app.vue', ...readdirSync(new URL('../../components', import.meta.url)).filter(n => n.endsWith('.vue')).map(n => `components/${n}`)]
  r.check(all.every(path => !/52px \+ env|calc\(52px/.test(read(path))), '沒有寫死的舊分頁列高度（52px）')

  r.section('浮動新增按鈕在分頁列上方（2026-11-25）')
  for (const path of ['pages/index.vue', 'pages/brews/index.vue', 'pages/beans/index.vue', 'pages/equipment/index.vue']) {
    const src = read(path)
    r.check(/class="fab-position press-grow flex size-14 items-center justify-center rounded-full"/.test(src) && !/bottom-20|right-5 bottom/.test(src), `${path}：位置用 .fab-position`)
    // 按下時放大（2026-12-16，《03》§4.29）：底色寫在 main.css 的 .fab-position，不寫 inline——inline 會蓋過減少動態效果時的變深
    r.check(/fab-position[^>]*:style="\{ color: 'var\(--on-accent\)', boxShadow: 'var\(--float-shadow\)' \}"/.test(src) && !/fab-position[^>]*background:/.test(src),
      `${path}：浮動新增按鈕的底色不寫在 inline style（main.css 的 .fab-position）`)
  }
  r.check(/\.fab-position \{\s*background: var\(--accent\);\s*--press-bg: var\(--accent-active\);\s*\}/.test(read('assets/css/main.css'))
    && /\.press-grow:active:not\(:disabled\) \{\s*transform: scale\(1\.06\);/.test(read('assets/css/main.css')),
    '浮動新增按鈕：--accent 底、按下放大 1.06 倍，減少動態效果時 --accent-active（《03》§4.29）')
  r.check(/\.fab-position \{\s*position: fixed;\s*z-index: 30;\s*right: var\(--fixed-right\);\s*bottom: var\(--fab-bottom\);/.test(read('assets/css/main.css')),
    '.fab-position：右緣對齊分頁列、下緣在分頁列之上')
  r.check(tokens.includes('--fab-bottom: calc(var(--tab-bar-top) + 12px);'), '按鈕離分頁列 12px')

  r.section('總覽：卡片')
  const homeScript = read('pages/index.vue')
  const homeTemplate = stripComments(home)
  r.check(/<PageHeader title="總覽">/.test(homeTemplate), '標題是「總覽」，右側是人頭佔位')
  r.check(!/沖煮中的豆子|HomeBeanCard/.test(homeTemplate), '「沖煮中的豆子」拿掉了，由「最近沖煮」取代')
  r.check(!/BrewTimelineItem|載入更多|brewPage/.test(homeScript), '時間軸不在這裡（紀錄分頁）')
  const cardOrder = ['v-if="week"', 'v-if="last"', 'v-if="top"', 'v-if="totals"', 'v-if="month"'].map(marker => homeTemplate.indexOf(marker))
  r.check(cardOrder.every((at, i) => at > 0 && (i === 0 || at > cardOrder[i - 1])), '由上到下：目標環、最近沖煮、本週最高分、累計、本月')
  const goalCard = stripComments(templateOf(read('components/GoalWeekCard.vue')))
  const beanCard = stripComments(templateOf(read('components/OverviewBeanCard.vue')))
  const appCard = stripComments(templateOf(read('components/AppCard.vue')))
  r.check(/class="mt-6 grid grid-cols-2 gap-3"/.test(homeTemplate) && /<GoalWeekCard\s+v-if="week"\s+class="col-span-2"/.test(homeTemplate),
    '目標環全寬，永遠在最上面（GoalWeekCard，結算頁共用）')
  r.check(/<span role="heading" aria-level="2" class="min-w-0 text-heading-s font-medium">\{\{ title \}\}<\/span>/.test(appCard),
    'AppCard：標題 16px（Heading S）、字重 500，是卡片的第一個元素')
  r.check(/<AppCard[\s\S]*?title="本週目標"/.test(goalCard) && /<AppCard\s+:as="NuxtLink" :to="to" :title="title" arrow/.test(beanCard)
    && /<OverviewBeanCard\s+v-if="last"\s+title="最近沖煮"/.test(homeTemplate)
    && /<OverviewBeanCard\s+v-if="top"\s+:title="top\.week === 'this' \? '本週最高分' : '上週最高分'"/.test(homeTemplate)
    && /<AppCard\s+v-if="totals"[\s\S]*?title="累計"\s+arrow/.test(homeTemplate) && /<AppCard v-if="month" title="本月"/.test(homeTemplate),
    '標題文字：本週目標、最近沖煮、本週最高分／上週最高分、累計、本月')
  r.check(/<GoalRing :count="ringCount" :from="ringFrom" :goal="goal" :size="100"/.test(goalCard) && />記錄<\/span>/.test(goalCard),
    '目標環卡片：左邊 100px 的環，中間是「記錄」與數字，右邊是長條圖（Figma）')
  r.check(/class="corner-bar relative w-full rounded-full" :style="\{ height: `\$\{BAR_HEIGHT\}px`, background: 'var\(--accent-wash\)' \}">\s*<span\s+v-if="cups"\s+class="corner-bar absolute inset-x-0 bottom-0 rounded-full"/.test(goalCard),
    '每一天都有全高的底軌（--accent-wash），杯數的長條疊在上面；0 杯的那一天只有底軌')
  const goalCardFile = read('components/GoalWeekCard.vue')
  r.check(!/over-?[tT]ext/.test(homeTemplate + goalCard) && !/props\.overText/.test(goalCardFile)
    && /if \(props\.count >= props\.goal\) return '達成目標'/.test(goalCardFile) && !/超過 \$\{/.test(goalCardFile)
    && /const ringCount = computed\(\(\) => Math\.min\(props\.count, props\.goal\)\)/.test(goalCardFile)
    && /<GoalRing :count="ringCount" :from="ringFrom"/.test(goalCard)
    && !/accent-active|laps\.second/.test(read('components/GoalRing.vue')),
    '達到或超過目標（N ≥ M）：環停在一圈，寫「達成目標」（2026-11-26，不再寫「超過 N 杯」），不畫第二圈')
  r.check(/const filled = ref\(ringFrom\.value === null \|\| ringFrom\.value === ringCount\.value\)/.test(goalCardFile),
    '結算頁上已經超過目標之後的紀錄：環沒有動畫，數字直接是存檔後的杯數')

  r.section('總覽：固定高度與空狀態（2026-11-16 定案）')
  r.check(/--overview-card-h: 169px/.test(read('assets/css/tokens.css')), '卡片高度是一個 token（Figma 的 169px）')
  r.check(/:style="\{ height: 'var\(--overview-card-h\)' \}"/.test(beanCard) && !/aspect-square': !wide|aspect-square'\s*:/.test(beanCard),
    '最近沖煮、最高分：固定高度，全寬時也一樣')
  r.check((homeTemplate.match(/:style="CARD_HEIGHT"/g) ?? []).length === 2 && /const CARD_HEIGHT = \{ height: 'var\(--overview-card-h\)' \}/.test(homeScript)
    && !/aspect-square/.test(homeTemplate), '累計、本月：同一個固定高度，不再是正方形')
  r.check(/const firstRowWide = computed\(\(\) => !!last\.value !== !!top\.value\)/.test(homeScript)
    && /const secondRowWide = computed\(\(\) => !!totals\.value !== !!month\.value\)/.test(homeScript)
    && (homeTemplate.match(/:class="\{ 'col-span-2': firstRowWide \}"/g) ?? []).length === 2 && /:class="\{ 'col-span-2': secondRowWide \}"/.test(homeTemplate),
    '同一排只剩一張：那一張全寬，不往前遞補')
  r.check(/<AppCard v-if="noRecords" radius="ml" class="col-span-2[^"]*">[\s\S]*?還沒有紀錄[\s\S]*?<AppButton :to="newBrewLink">新增紀錄<\/AppButton>/.test(homeTemplate),
    '完全沒有紀錄：一張全寬的說明卡片加「新增紀錄」')
  r.check(/:footer="top\.week === 'last' \? `上週\$\{weekdayShort\(top\.brew\.brewed_at\)\}，本週未評分` : weekdayOf\(top\.brew\.brewed_at\)"/.test(homeTemplate)
    && /:name-lines="top\.week === 'last' \? 1 : 2"/.test(homeTemplate),
    '上週最高分：最下面一行「上週六，本週未評分」，豆名一行（2026-11-23）')
  const overviewBeanCard = read('components/OverviewBeanCard.vue')
  r.check(!/\bnote\b/.test(overviewBeanCard.replace(/\/\/.*$/gm, '')) && (overviewBeanCard.match(/class="[^"]*\btruncate text-body-s tabular-nums text-muted"/g) || []).length === 2,
    '最下面一行不換行、放不下截斷；note 拿掉了')
  r.check(!/emptyVariant|variantB|OverviewHintCard/.test(homeScript) && !/dashboardRows/.test(read('utils/dashboard.ts')),
    '方案開關、沒選上的方案與沒有在用的 dashboardRows 都刪掉了')
  r.check(/\{\{ number \}\}<\/span>\s*<span[^>]*>杯<\/span>/.test(goalCard) && !/本週 \{\{/.test(goalCard + homeTemplate),
    '「N / M 杯」（斜線是 VALUE_SLASH，見 value-slash.test.ts），不和標題重複「本週」')
  const metrics = [...homeTemplate.matchAll(/<MetricValue :value="([\w.]+)" unit="(.)" \/>/g)].map(m => `${m[1]}${m[2]}`)
  r.check(metrics.join() === 'totals.records筆,totals.beans支,month.cups筆,month.dose克', '累計與本月：指標數字加單位')
  r.check(/@click="editing = true"/.test(homeTemplate) && /<GoalDialog/.test(homeTemplate), '點目標環卡片打開修改目標的對話框')
  r.check(/:to="`\/beans\/\$\{last\.beanId\}`"/.test(homeTemplate) && !/<button/.test(beanCard), '最近沖煮：點了進豆子詳情，卡片上不放按鈕')
  r.check(/:to="`\/brews\/\$\{top\.brew\.id\}`"/.test(homeTemplate), '最高分：點了進紀錄詳情')
  r.check(/v-if="totals"\s+:as="NuxtLink"\s+to="\/brews"/.test(homeTemplate), '累計：點了進紀錄分頁')
  r.check(/\.eq\('is_sample', false\)/.test(read('composables/useBrewStats.ts')), '統計的查詢排除範例紀錄')
  r.check(/newBrewEntry\(activeBeans\.value\)/.test(homeScript), '浮動新增按鈕：只有一支未喝完的豆子時帶入')
  r.check(!/#[0-9a-f]{3,6}\b/i.test(homeTemplate + read('components/GoalRing.vue') + read('components/GoalStepper.vue') + read('components/BeanThumb.vue')),
    '沒有寫死的色碼（品牌色會更換）')

  r.section('紀錄分頁：一筆一張紀錄卡片（2026-11-23）')
  const brews = read('pages/brews/index.vue')
  const brewsTemplate = stripComments(templateOf(brews))
  r.check(/<PageHeader title="紀錄" \/>/.test(brewsTemplate), '標題是「紀錄」')
  r.check(/const PAGE_SIZE = 20/.test(brews) && /\.range\(from, from \+ PAGE_SIZE - 1\)/.test(brews), '一次 20 筆')
  r.check(/\.order\('brewed_at', \{ ascending: false \}\)\s*\.order\('id', \{ ascending: false \}\)/.test(brews), '依沖煮日期新到舊')
  const brewsQuery = brews.slice(brews.indexOf('async function fetchBrewPage'), brews.indexOf('async function load()'))
  r.check(!/\.eq\(|\.ilike\(|\.filter\(|\.in\(/.test(brewsQuery) && !/type="search"|<select/.test(brewsTemplate), '沒有篩選、排序、搜尋')
  // 卡片只呈現「這一杯」，差異只在紀錄詳情與結算頁（《02》§4.2）
  r.check(!/compareTargetId|computeBrewDiff|diffs/.test(brews), '列表不算比較對象與差異')
  const enrich = brews.slice(brews.indexOf('async function enrichEntries'), brews.indexOf('const cache = useQueryCache()'))
  r.check((enrich.match(/supabase\.from\(/g) || []).length === 1 && /thumbnailUrls\(/.test(enrich) && !/for \([^)]*\)\s*\{[^}]*supabase/.test(enrich),
    '一頁只補一次分段（總水量）與一次縮圖網址，不是每一列各發一次')
  r.check(/<BrewCard\b[\s\S]*?:id="entry\.id"/.test(brewsTemplate) && !/BrewTimelineItem/.test(brews), '每一筆是一張紀錄卡片（BrewCard）')
  const card = read('components/BrewCard.vue')
  r.check(/<AppCard :as="NuxtLink" :to="`\/brews\/\$\{id\}`" radius="ml"/.test(card) && !/<button|<AppButton/.test(card),
    '整張卡片連到紀錄詳情，圓角 ml，卡片上沒有按鈕')
  r.check(/<ul v-else class="mt-6 space-y-3">/.test(brewsTemplate) && !/border-t/.test(brewsTemplate),
    '卡片間距和豆子列表一樣（space-y-3），每列上方沒有分隔線')
  r.check(/載入更多/.test(brewsTemplate) && /v-if="hasMore"/.test(brewsTemplate), '「載入更多」')
  r.check(/<p v-if="!timeline\.length"[^>]*>\s*記錄沖煮後，可以比較每次的調整。\s*<\/p>/.test(brewsTemplate), '空狀態保留那一行')
  r.check(/newBrewEntry\(activeBeans\.value\)/.test(brews), '浮動新增按鈕與總覽同一條規則')
  r.check(/cacheKeys\.beanActive\(\), fetchActiveBeans/.test(brews) && /cacheKeys\.beanActive\(\), fetchActiveBeans/.test(read('pages/index.vue')),
    '兩頁共用同一份未喝完豆子的查詢（同一個快取 key 只能有一種欄位）')
  const activeQueries = [...pages, 'components/BeanSelect.vue'].filter(path => /\.eq\('is_finished', false\)/.test(read(path)))
  r.check(activeQueries.length === 0 && /\.eq\('is_finished', false\)/.test(read('composables/useActiveBeans.ts')),
    `未喝完豆子的查詢只寫在 useActiveBeans${activeQueries.length ? `：${activeQueries.join('、')}` : ''}`)

  r.section('檢視型：左上 ‹，右側最多一個主要動作，編輯與刪除在內容區')
  for (const path of ['pages/beans/[id]/index.vue', 'pages/brews/[id]/index.vue', 'pages/settings.vue']) {
    const template = stripComments(templateOf(read(path)))
    // 豆子詳情（2026-11-27）：‹ 是浮在主圖上的圓鈕（BackButton 的 floating），右上角不放按鈕
    const back = /<PageHeader[^>]*back/.test(template) || /<BackButton floating /.test(template)
    // 2026-12-16：右側放這一頁的主要動作（《03》§3）——檢視型只有紀錄詳情的分享
    const end = template.match(/<template #end>([\s\S]*?)<\/template>/)?.[1]
    const endOk = path === 'pages/brews/[id]/index.vue' ? /^\s*<BrewShare\b[^>]*\/>\s*$/.test(end ?? '') : end === undefined
    r.check(back && endOk && !/<template #actions>/.test(template), `${path}：左上 ‹，右側${path === 'pages/brews/[id]/index.vue' ? '只有分享' : '空著'}`)
    r.check(!/回首頁|回豆子列表/.test(template), `${path}：找不到的狀態也只用 ‹，不另放文字連結`)
  }
  for (const path of ['pages/beans/[id]/index.vue', 'pages/brews/[id]/index.vue']) {
    const template = stripComments(templateOf(read(path)))
    const edit = template.search(/>\s*編輯\s*</)
    r.check(edit > template.indexOf('再沖一次') && edit < template.lastIndexOf('刪除'),
      `${path}：編輯在內容區，排在主要按鈕之後、刪除之前`)
  }
  const brewDetail = read('pages/brews/[id]/index.vue')
  const beanDetail = read('pages/beans/[id]/index.vue')
  r.check(/<PageHeader :back="BREW_BACK_FALLBACK">/.test(brewDetail), '紀錄詳情：沒有上一頁時回紀錄分頁')
  r.check(/<BackButton floating :to="BEAN_BACK_FALLBACK" label="返回" \/>/.test(beanDetail), '豆子詳情：沒有上一頁時回豆子列表')
  r.check(/\.bean-back \{[^}]*position: fixed;[^}]*top: calc\(env\(safe-area-inset-top\) \+ 40px\);[^}]*left: var\(--fixed-left\);/.test(beanDetail)
    && /'header-icon-button--on-media': floating/.test(read('components/BackButton.vue')),
    '豆子詳情的 ‹：固定在畫面頂端（距頂 40，和結算頁右上角的按鈕同高），外觀和結算頁的分享鈕相同')
  r.check(/<PageHeader title="設定" :back="SETTINGS_BACK_FALLBACK" \/>/.test(read('pages/settings.vue')), '設定：沒有上一頁時回總覽')
  r.check(/<PageHeader title="隱私說明" :back="privacyBackFallback\(userId !== null\)" \/>/.test(read('pages/privacy.vue')), '隱私說明：沒有上一頁時，已登入回設定、未登入回註冊頁')
  const backButton = read('components/BackButton.vue')
  r.check(/historyBack\(window\.history\.state\?\.back\) === 'back'\) void goBack\(\)\s*else void navigateTo\(props\.to\)/.test(backButton),
    '檢視型的 ‹ 一律是歷史式：有上一頁回上一頁，沒有才回父層')
  r.check(!/<NuxtLink/.test(backButton) && !/history\?: boolean/.test(backButton), '沒有階層式的一般連結了')

  r.section('紀錄詳情：豆名是通往豆子詳情的連結')
  const brewDetailTemplate = stripComments(templateOf(brewDetail))
  const title = brewDetailTemplate.match(/<h1 class="min-w-0 text-display-m font-medium" :class="roaster \? 'mt-1\.5' : 'mt-4'">([\s\S]*?)<\/h1>/)?.[1] ?? ''
  // 2026-12-16：分享移到頁首右側，店名與豆名用整個內容寬（原本 2026-11-29 起停在照片那一欄的左緣，右側 80 留給分享）
  r.check(!/detail-side-col/.test(brewDetailTemplate) && /<div class="mt-1 flex items-center gap-4">/.test(brewDetailTemplate) && /class="block size-16 shrink-0/.test(read('components/PhotoZoom.vue')),
    '店名與豆名用整個內容寬；日期與照片那一列照舊（照片 size-16 ＋ gap-4）')
  r.check(/<NuxtLink\s+v-if="brew\.beans"\s+:to="`\/beans\/\$\{brew\.beans\.id\}`"/.test(title), '標題列的豆名連到 /beans/[id]')
  r.check(/>\{\{ brew\.beans\.name \}\}<\/NuxtLink>/.test(title), '連結的文字就是豆名')
  r.check(/class="[^"]*\bunderline\b[^"]*"/.test(title) && /color: 'var\(--accent\)'/.test(title), '連結樣式：--accent、底線（《03》）')
  r.check(/<template v-else>沒有指定豆子<\/template>/.test(title), '沒有豆子時不是連結')
  r.check(/beans \( id, name, roaster, roast_date, photo_path \)/.test(brewDetail), '查詢帶回豆子的 id')

  r.section('紀錄的落點從 / 改成 /brews')
  r.check(/await exitTo\(BREW_BACK_FALLBACK\)/.test(brewDetail) && !/exitTo\('\/'\)/.test(brewDetail), '刪除紀錄之後回紀錄分頁')
  r.check(/await exitTo\(BEAN_BACK_FALLBACK\)/.test(beanDetail), '刪除豆子之後回豆子列表（不變）')
  const brewEdit = read('pages/brews/[id]/edit.vue')
  r.check(/:back="view === 'notFound' \? BREW_BACK_FALLBACK : `\/brews\/\$\{id\}`"/.test(brewEdit),
    '編輯紀錄找不到這筆紀錄時，‹ 去紀錄分頁')
  r.check(/:back-direct="view === 'notFound'"/.test(brewEdit) && /:back-direct="view === 'notFound'"/.test(read('pages/beans/[id]/edit.vue')),
    '找不到時不看上一頁（上一頁多半是那一筆的詳情）')
  r.check(/BREW_BACK_FALLBACK = '\/brews'/.test(navRules) && /BEAN_BACK_FALLBACK = '\/beans'/.test(navRules), '兩個退回目標定義在 utils/navigation.ts')

  r.section('全螢幕的流程型：沒有 ‹（目標設定頁、結算頁）')
  for (const path of fullscreen) {
    const template = stripComments(templateOf(read(path)))
    r.check(!/<PageHeader|<BackButton/.test(template) && !/略過/.test(template), `${path}：沒有 ‹、沒有「略過」`)
  }

  r.section('流程型：左上 ‹ 離開，沒有「取消」連結')
  for (const path of Object.keys(screens).filter(path => screens[path] === 'flow' && !fullscreen.includes(path))) {
    const template = stripComments(templateOf(read(path)))
    r.check(/<PageHeader[\s\S]*?back-label="離開"/.test(template), `${path}：‹ 叫「離開」`)
    r.check(!/>\s*取消\s*</.test(template), `${path}：沒有「取消」——這裡離開不丟東西，暫存留著`)
    r.check(!/aria-label="新增/.test(template), `${path}：沒有新增按鈕`)
  }

  r.section('結算頁：只在新增紀錄儲存成功後出現')
  const newPage = stripComments(read('pages/brews/new.vue'))
  r.check(/summaryTicket\.value = brewId\s*await navigateTo\(summaryPath\(brewId\), \{ replace: true \}\)/.test(newPage),
    '新增紀錄存好之後：記下 ticket，用取代的方式進結算頁（返回時不會回到表單）')
  r.check(!/exitTo\(`\/brews\/\$\{brewId\}`\)/.test(newPage) && (newPage.match(/navigateTo\(/g) || []).length === 1,
    '只有存好的那一條路會去結算頁（分段失敗後重按、補寫成功也走同一條）')
  r.check(/pendingBrewId\.value = null[\s\S]*summaryPath\(brewId\)/.test(newPage), '補寫成功也走到結算頁')
  r.check(/await exitTo\(`\/brews\/\$\{id\.value\}`\)/.test(read('pages/brews/[id]/edit.vue')) && !/summary/.test(read('pages/brews/[id]/edit.vue')),
    '編輯儲存後照舊回紀錄詳情')
  const summary = read('pages/brews/[id]/summary.vue')
  const summaryTemplate = stripComments(templateOf(summary))
  r.check(/const access = summaryAccess\(ticket\.value, id\)/.test(summary) && /await navigateTo\(`\/brews\/\$\{id\}`, \{ replace: true \}\)/.test(summary),
    '直接打開網址、重新整理、之後再進來：導向這筆紀錄的詳情')
  r.check(/ticket\.value = null/.test(summary), '進來時用掉 ticket：只出現這一次')
  r.check(/let leavingByPage = access === 'detail'/.test(summary), '導向詳情是頁面自己發的，不會被攔成去總覽')
  r.check(/onBeforeRouteLeave\(\(\) => \{\s*const result = summaryLeave\(leavingByPage\)/.test(summary), '返回鍵與返回手勢：效果和按勾勾一樣')
  r.check(/async function done\(\) \{\s*leavingByPage = true\s*await navigateTo\('\/', \{ replace: true \}\)/.test(summary), '勾勾：用取代的方式去總覽')
  r.check(/async function openDetail\(\) \{\s*leavingByPage = true\s*await navigateTo\(`\/brews\/\$\{id\}`, \{ replace: true \}\)/.test(summary),
    '沖煮參數卡片：用取代的方式進紀錄詳情，返回時不會回到結算頁')
  // 2026-11-17：按鈕抽成 DoneButton，分段子頁也用同一個
  const doneButton = read('components/DoneButton.vue')
  r.check(/<DoneButton[^>]*@click="done"/.test(summaryTemplate)
    && /label: '完成'/.test(doneButton) && /:aria-label="label"[\s\S]{0,600}<path d="M20 6 9 17l-5-5" \/>/.test(doneButton) && /rounded-full/.test(doneButton), '右上角是圓形按鈕，中間放勾勾（完成）')
  // 2026-11-26：結算頁改版（Figma 結算頁 v2）。主圖、小數據列、比較區、沖煮參數；第一杯是沖煮參數與這支豆子
  r.check(/<template #actions>\s*<BrewShare\s+floating[\s\S]*?\/>\s*<DoneButton floating @click="done" \/>\s*<\/template>/.test(summaryTemplate),
    '右上角：分享（和紀錄詳情同一個元件）在左、完成在右；DOM 順序就是鍵盤順序')
  const hero = read('components/BrewHero.vue')
  r.check(/<BrewHeroFallback v-else/.test(hero) && !/BeanArt|roast-art/.test(stripComments(templateOf(hero))),
    '主圖：沒有照片時交給 BrewHeroFallback，BrewHero 不碰那張圖的內容')
  r.check(/const \{ thumb: photoThumb, full: photo, load: loadPhoto \} = useHeroPhoto\(\)/.test(summary) && !/signedUrl|thumbnailUrl/.test(summary)
    && /:photo-url="photo"\s+:thumb-url="photoThumb"/.test(summaryTemplate),
    '主圖先鋪縮圖再換原圖，網址走 useHeroPhoto（和豆子詳情同一份，2026-12-01）')
  r.check(/--hero-h: min\(470px, 58svh\);/.test(hero) && /min-height: var\(--hero-h\);/.test(hero), '主圖高度：min(470px, 58svh)')
  r.check(/padding-top: max\(96px, calc\(var\(--hero-h\) \* 0\.55\)\);/.test(hero), '標題的頂端不高於主圖的 55%：豆名很長時主圖往下長')
  // 2026-11-26 第三版（iPhone 驗收）：主圖是固定的背景層，內容從上面滑過去；捲動時兩層（清楚＋預先模糊）只改透明度
  const heroTemplate = templateOf(hero)
  r.check(/<div class="brew-hero__bg" aria-hidden="true">\s*(?:<!--[\s\S]*?-->\s*)?<div class="brew-hero__layer brew-hero__layer--blurred"[\s\S]*?<div class="brew-hero__layer brew-hero__layer--clear"[^>]*>[\s\S]*?<div class="brew-hero__fade" \/>\s*<\/div>/.test(heroTemplate)
    && /\.brew-hero__bg \{[^}]*position: fixed;[^}]*z-index: 0;[^}]*height: calc\(max\(var\(--hero-h\), var\(--hero-solid\)\) \+ var\(--hero-fade-shift\)\);/.test(hero)
    && /\.brew-hero__title \{\s*position: relative;\s*z-index: 1;/.test(hero) && /class="relative z-1 pt-5"/.test(summaryTemplate),
    '主圖：背景層（模糊、清楚兩層與漸層）固定在畫面頂端、高度蓋到漸層的實底；標題區與結算頁下面的內容是上層（z-index 1），從背景上滑過去')
  r.check(/\.brew-hero__blur \{\s*filter: blur\(var\(--hero-blur-end\)\);/.test(hero) && /--hero-blur-end: 20px;/.test(hero) && /--hero-opacity-end: 0;/.test(hero)
    && !(hero.match(/@keyframes[^{]*\{(?:\s*[^{}]*\{[^}]*\})*\s*\}/g) ?? []).some(k => /filter/.test(k)) && !/setProperty\('filter'|style\.filter/.test(hero),
    '模糊是下層預先套好的靜態 filter；捲動時不改 filter。終點的模糊與透明度是變數（照片的終點透明度 0）')
  // 2026-11-27 第二版：透明度搬回合成器，用和背景平移相同的 0–10000px 捲動時間軸；動畫由程式依量到的終點建（offset ＝ 終點 ÷ 10000）
  const animated = [...hero.matchAll(/animation(?:-name)?: ([\w-]+)/g)].map(m => m[1])
  r.check(animated.length === 1 && animated[0] === 'brew-hero-follow' && ((hero.match(/<style scoped>[\s\S]*<\/style>/)?.[0] ?? '').match(/^@keyframes/gm) || []).length === 1
    && !/hold|HERO_FADE_STOPS|--hero-fade-end|min\(var/.test(stripComments(hero))
    && /\.brew-hero__layer--clear \{\s*opacity: var\(--hero-clear, 1\);/.test(hero) && /\.brew-hero__layer--blurred \{\s*opacity: var\(--hero-blurred, 1\);/.test(hero)
    && /const FADE_RATIO = 0\.6/.test(hero) && /fadeEnd = Math\.max\(1, Math\.min\(Number\.parseFloat\(style\.minHeight\) \* FADE_RATIO, maxScroll\)\)/.test(hero),
    '樣式裡唯一的捲動連動動畫是抵銷平移；兩層的透明度沒有寫死的 @keyframes，終點是 60% 與能捲到的最大距離取小')
  const heroFadeTs = read('utils/heroFade.ts')
  r.check(/if \(typeof ctor === 'function' && 'rangeStart' in Animation\.prototype\) return 'WAAPI'\s*if \(CSS\.supports\('animation-timeline', 'scroll\(\)'\)\) return 'CSS 動態 keyframes'\s*return 'JS'/.test(hero)
    && /rangeStart: '0px', rangeEnd: `\$\{HERO_TIMELINE_RANGE\}px`/.test(hero) && /setProperty\('animation-range', `0px \$\{HERO_TIMELINE_RANGE\}px`\)/.test(hero)
    && /setProperty\('animation-timeline', 'scroll\(root block\)'\)/.test(hero)
    && /export const HERO_TIMELINE_RANGE = 10000/.test(heroFadeTs) && /--hero-follow: 10000px;/.test(hero)
    && /const frames = heroKeyframes\(fadeEnd, opacityEnd\)/.test(hero),
    '透明度的三條路依序挑：WAAPI（ScrollTimeline）→ CSS 動態 keyframes → JS；範圍是寫死的 0px 到 10000px（和平移同一個長度），沒有 min() 或變數運算')
  r.check(/if \(path === 'JS'\) window\.addEventListener\('scroll', onScroll, \{ passive: true \}\)/.test(hero)
    && /if \(path === 'JS'\) apply\(\)\s*else build\(\)/.test(hero) && /if \(key === built\) return/.test(hero) && /teardown\(\)/.test(hero.match(/cleanup = \(\) => \{[\s\S]*?\n {2}\}/)?.[0] ?? ''),
    '合成器的兩條路捲動時不跑程式（只有 JS 路徑聽 scroll）；終點只在量的時候重算，值沒變不重建；卸載時拿掉動畫')
  r.check(!/if \(fallback\)/.test(hero) && /window\.addEventListener\('scroll', onScroll, \{ passive: true \}\)/.test(hero) && /observer\.observe\(document\.body\)/.test(hero)
    && /requestAnimationFrame\(apply\)/.test(hero) && /const t = Math\.min\(1, Math\.max\(0, window\.scrollY \/ fadeEnd\)\)/.test(hero) && /heroLayers\(t, opacityEnd\)/.test(hero)
    && !/getBoundingClientRect|offsetTop|offsetHeight|getComputedStyle/.test(hero.match(/function apply\(\) \{[\s\S]*?\n\}/)?.[0] ?? 'x'),
    'JS 路徑（不支援捲動時間軸時）：passive 的 scroll 事件＋requestAnimationFrame，進度限制在 0 到 1，用 heroLayers 寫入兩層的透明度，捲動時不讀版面；終點用 ResizeObserver 量')
  // 2026-11-26 第四版：iOS 26 的 Safari 拿貼頂的 fixed 元素的底色填狀態列。支援捲動連動動畫時不用 fixed，改成 absolute＋抵銷捲動的平移
  r.check(/@supports \(animation-timeline: scroll\(\)\) \{\s*\.brew-hero__bg \{[^}]*position: absolute;[^}]*animation: brew-hero-follow linear both;\s*animation-timeline: scroll\(root block\);\s*animation-range: 0 var\(--hero-follow\);/.test(hero)
    && /@keyframes brew-hero-follow \{\s*from \{ transform: translateY\(0\); \}\s*to \{ transform: translateY\(var\(--hero-follow\)\); \}/.test(hero)
    && /<main class="mx-auto overflow-clip pb-16"/.test(summaryTemplate),
    '背景層：支援捲動連動動畫時是 absolute＋一比一抵銷捲動的平移（不是 fixed，Safari 不會拿它的底色填狀態列）；main 是 overflow: clip，平移不撐大捲動範圍')
  // 2026-11-26 第五版：漸層只有一條，標題區背後跟著捲動的那層拿掉；位置照實際版面量（標題頂端、第一個段落的頂端）
  const fade = hero.match(/\.brew-hero__fade \{[\s\S]*?\n\}/)?.[0] ?? ''
  const alphas = [...fade.matchAll(/var\(--bg\) ([\d.]+)%, transparent\)/g)].map(m => Number(m[1]))
  r.check(/--g0: calc\(var\(--hero-title-top\) - var\(--hero-fade-len\) \+ var\(--hero-fade-shift\)\);\s*--g1: calc\(var\(--hero-title-top\) \+ var\(--hero-fade-shift\)\);\s*--g2: calc\(var\(--hero-solid\) \+ var\(--hero-fade-shift\)\);/.test(fade)
    && /--hero-fade-shift: 50px;/.test(hero) && /\.brew-hero__scrim \{[^}]*inset: 0 0 var\(--hero-fade-shift\);/.test(hero)
    && /var\(--bg\) var\(--g2\)\s*\);/.test(fade) && alphas.length === 8 && alphas[0] === 0 && alphas.every((a, i) => i === 0 || a > alphas[i - 1]) && alphas.at(-1) < 100
    && !/::before/.test(hero) && !/hero-title-fade/.test(hero) && !/animation/.test(fade),
    '主圖的漸層：一條、由上往下只會越來越不透明，到第一個段落的頂端之下 50px 剛好 100%；標題區背後沒有另一層；漸層不淡出')
  r.check(/el\.style\.setProperty\('--hero-title-top'/.test(hero) && /el\.style\.setProperty\('--hero-solid'/.test(hero)
    && /new ResizeObserver\(\(\) => measure\(\)\)/.test(hero) && /function measure\(\) \{\s*measureLayout\(\)/.test(hero)
    && /:solid-at="sections"/.test(summaryTemplate) && /<div ref="sections" class="mt-8 flex flex-col"/.test(summaryTemplate),
    '漸層的兩個位置在掛載與版面改變時量（ResizeObserver，兩條路都量）；實底的位置是結算頁的第一個段落')
  const tokensCss = read('assets/css/tokens.css')
  r.check(/--float-shadow: 0 0 \d+px rgb\([^)]*\);/.test(tokensCss) && /--header-button-shadow: 0 0 10px rgb\(0 0 0 \/ 0\.08\);/.test(tokensCss)
    && /\.header-icon-button \{[^}]*box-shadow: var\(--header-button-shadow\);/.test(read('assets/css/main.css')) && /class="header-icon-button"/.test(read('components/BrewShare.vue'))
    && /boxShadow: floating \? 'var\(--header-button-shadow\)' : undefined/.test(read('components/DoneButton.vue'))
    && (summaryTemplate.match(/<DoneButton floating @click="done" \/>/g) || []).length === 2,
    '右上兩顆的陰影：--header-button-shadow（0 0 10px、8% 黑，照 Figma；2026-11-28），分享與完成（含讀取中）同一個')
  r.check(/\.brew-hero__actions \{[^}]*position: fixed;[^}]*top: calc\(env\(safe-area-inset-top\) \+ 40px\);[^}]*right: var\(--fixed-right\);/.test(hero),
    '分享與完成固定在畫面頂端，右緣和分頁列同一條線')
  r.check(/padding-inline: calc\(var\(--form-gutter\) \+ var\(--card-pad\)\);/.test(hero) && /paddingLeft: 'var\(--card-pad\)'/.test(summary),
    '主圖的標題區與小數據列：和段落標題同一條線（頁面內距＋--card-pad，用 token 算）')
  // 2026-11-28：沒有照片時換成滿版的豆子圖樣（Figma 3677:1996），BeanArt 的 whole 拿掉
  const fallback = read('components/BrewHeroFallback.vue')
  r.check(/<div class="hero-fallback" :style="\{ background: fill\.background \}" aria-hidden="true">\s*<div class="hero-fallback__pattern" \/>/.test(fallback)
    && /background: var\(--roast-art\);/.test(fallback) && /mask-image: url\("\/illustrations\/bean-pattern\.svg"\);/.test(fallback)
    && /mask-size: 91px 160px;/.test(fallback) && /mask-repeat: repeat;/.test(fallback) && !/BeanArt/.test(stripComments(templateOf(fallback))),
    '沒有照片：烘焙度底色上鋪滿豆子圖樣（一格 91×160 的遮罩，顏色 --roast-art），豆子大小固定')
  r.check(/inset: calc\(var\(--pattern-bleed\) \* -1\);/.test(fallback) && /mask-position: var\(--pattern-bleed\) var\(--pattern-bleed\);/.test(fallback)
    && /--pattern-bleed: 40px;/.test(fallback),
    '圖樣往四邊多鋪 40px（模糊的邊緣落在圖層外），格子仍然對齊主圖左上角')
  const beanArt = read('components/BeanArt.vue')
  r.check(!/whole/.test(beanArt.replace(/\/\/.*$/gm, '')), 'BeanArt 的 whole 拿掉了（只有主圖用過）')
  const tile = read('public/illustrations/bean-pattern.svg')
  r.check(/width="91" height="160" viewBox="0 0 91 160"/.test(tile)
    && ['translate(15 39)', 'translate(118 119) scale(-1 1)', 'translate(27 119) scale(-1 1)', 'translate(118 -41) scale(-1 1)', 'translate(27 -41) scale(-1 1)'].every(t => tile.includes(`transform="${t}"`)),
    '圖樣：正放中心 (45, 69)、鏡像中心 (88, 149)，鏡像那顆跨邊的部分在左、上各補一份（重複時沒有接縫）')
  // XML 的註解裡不能有「--」：寫了整個檔案就不是合法的 SVG，遮罩載入失敗、豆子全部不見（2026-11-28 實際發生過）
  r.check((tile.match(/<!--([\s\S]*?)-->/g) || []).every(c => !c.slice(4, -3).includes('--')), '圖樣的 SVG 註解裡沒有「--」（否則不是合法的 XML，遮罩整個失效）')
  r.check(/<p v-if="roaster"[^>]*>\{\{ roaster \}\}<\/p>/.test(summaryTemplate) && /<h1 class="text-display-l font-medium break-words">\{\{ beanName \}\}<\/h1>/.test(summaryTemplate)
    && /\?\? '沒有指定豆子'/.test(summary), '標題區：咖啡店名（沒有就不顯示）、豆名（Display L，換行不截斷；沒有豆子寫「沒有指定豆子」）')
  r.check(/<p v-if="ring"[\s\S]*?<GoalRing[\s\S]*?:size="26"[\s\S]*?:celebrate="ring\.crossed"/.test(summaryTemplate)
    && /`本週 \$\{count\} 杯，達成目標`/.test(summary) && /`本週 \$\{count\} 杯`/.test(summary) && /\$\{VALUE_SLASH\}/.test(summary)
    && /summaryRing\(stats\.value, goals\.value, id, now\)/.test(summary),
    '本週目標：小環＋一行字，斜線是 VALUE_SLASH（和總覽一致，格式見 value-slash.test.ts）；達到或超過寫「達成目標」；這一筆不在本週時整行不出現')
  r.check(!/GoalWeekCard|BeanThumb/.test(summaryTemplate) && !/這一杯<\/h2>|筆紀錄/.test(summaryTemplate),
    '拿掉：本週目標卡片、縮圖加豆名的摘要列、「第 N 筆紀錄」、「這一杯」')
  r.check(/label: '評分'/.test(summary) && /restDayValue\(beanInfo\.value\?\.restDay\)/.test(summary)
    && /isFirstRecord\(stats\.value, id\) \? '第一筆' : `第 \$\{records\} 筆`/.test(summary)
    && /if \(firstCup\.value && ordinal > 0\) items\.push\(\{ label: '豆子', value: `第 \$\{ordinal\} 支` \}\)/.test(summary),
    '小數據列：評分、養豆（restDayValue）、紀錄（第一筆／第 N 筆）、豆子（只在第一杯）')
  r.check(/<BrewCompareSection v-if="comparison\?\.target" :comparison="comparison" summary :feedback="feedback" \/>/.test(summaryTemplate)
    && /<BrewCompareSection v-if="comparison" :comparison="comparison" \/>/.test(read('pages/brews/[id]/index.vue')),
    '比較區：詳情頁和結算頁共用 BrewCompareSection，差別只有 summary 這個 prop')
  const compareSection = read('components/BrewCompareSection.vue')
  r.check(/`參數和 \$\{date\.value\} 那一杯相同。`/.test(compareSection) && /rating && rating\.before !== rating\.after \? \[rating\] : \[\]/.test(compareSection)
    && /\(props\.summary \|\| rows\.value\.length > 0\)/.test(compareSection),
    '結算頁：參數相同時一句話，評分不同才接評分那一列；詳情頁沒有任何一列時整段不顯示')
  r.check(/<FormSection title="沖煮參數">[\s\S]*?<AppCard\s+as="a"[\s\S]*?@click\.prevent="openDetail"[\s\S]*?<\/AppCard>[\s\S]*?<FormNote>下一杯會和這一杯比較。<\/FormNote>/.test(summaryTemplate)
    && !/chevron|m9 18 6-6-6-6/.test(summaryTemplate), '沖煮參數：整張卡片可點、不加 ›；第一杯時卡片下方是「下一杯會和這一杯比較。」')
  r.check(/<FormSection v-if="firstCup && beanInfo\?\.rows\.length" title="這支豆子">/.test(summaryTemplate), '這支豆子：只在第一杯，有填才出現')
  r.check(/if \(compared\?\.target\) feedback\.value = feedbackLine\(compared\.diffs, compared\.target\.rating, row\.rating, true\)/.test(summary)
    && !/恭喜開箱新豆子/.test(summary), '回饋句：只有有比較對象時；第一杯不再有「恭喜開箱新豆子。」')
  const summaryText = summaryTemplate.replace(/<style[\s\S]*?<\/style>/g, '').replace(/\{\{[\s\S]*?\}\}/g, '').replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ').split(/\s+/).filter(Boolean)
  const summaryAllowed = new Set(['收藏', '前往紀錄：', '下一杯會和這一杯比較。'])
  const summaryExtra = summaryText.filter(word => !summaryAllowed.has(word))
  r.check(summaryExtra.length === 0, `結算頁沒有規定以外的文案${summaryExtra.length ? `：${summaryExtra.join('、')}` : ''}`)
  r.check(!/#[0-9a-f]{3,6}\b/i.test(summaryTemplate + stripComments(hero)) && !/from ['"](gsap|animejs|motion|framer|@vueuse\/motion)/.test(summary), '沒有寫死的色碼、沒有動畫函式庫')
  r.check(/prefers-reduced-motion/.test(read('components/GoalRing.vue')), '減少動態效果時不播動畫')

  r.section('目標設定頁')
  const goalPage = read('pages/goal.vue')
  const goalTemplate = stripComments(templateOf(goalPage))
  r.check(/<h1[^>]*>設定每週記錄目標<\/h1>/.test(goalTemplate) && /<GoalStepper v-model="cups" \/>/.test(goalTemplate), '標題與加減按鈕')
  r.check(/之後可以在總覽修改。/.test(goalTemplate) && />\s*開始\s*</.test(goalTemplate), '說明一行、按鈕「開始」')
  r.check(/const cups = ref\(GOAL_DEFAULT\)/.test(goalPage), '預設 3 杯')
  r.check(/await navigateTo\('\/', \{ replace: true \}\)/.test(goalPage), '開始之後用取代的方式去總覽，返回時不會再回到這一頁')
  const middleware = read('middleware/goal-setup.global.ts')
  r.check(/needsGoalSetup\(to\.path, userId !== null, false\)/.test(middleware) && /navigateTo\(GOAL_SETUP_PATH, \{ replace: true \}\)/.test(middleware),
    '已登入、沒有任何目標時，先到目標設定頁（全站的 middleware）')
  r.check(/if \(error\) return/.test(middleware), '查詢失敗不擋')
  r.check(!/import\.meta\.server\) return/.test(middleware) && /import\.meta\.client && nuxtApp\.isHydrating && nuxtApp\.payload\.serverRendered\) return/.test(middleware),
    '整頁載入由伺服器判斷（直接 302），瀏覽器不在 hydration 途中導向——那會讓 /goal 沿用前一頁 HTML 的屬性')
  const stepper = read('components/GoalStepper.vue')
  r.check(/:disabled="atMin"/.test(stepper) && /:disabled="atMax"/.test(stepper) && /<span>杯<\/span>/.test(stepper), '加減按鈕：到邊界時停用，數字旁是「杯」')
  const goalDialog = read('components/GoalDialog.vue')
  r.check(/>每週記錄目標</.test(goalDialog) && /useOverlayHistory\(/.test(goalDialog), '修改目標的對話框：標題「每週記錄目標」，返回鍵等同取消')
  r.check(/from\('weekly_goals'\)\s*\.insert\(/.test(goalDialog) && !/\.update\(|\.delete\(/.test(goalDialog) && /invalidateAfter\(\{ kind: 'goal' \}\)/.test(goalDialog),
    '儲存是新增一列（不改舊的），清掉目標的快取')

  r.section('頂部角落：左 ‹，右側最多一個主要動作（2026-12-16）')
  const header = read('components/PageHeader.vue')
  r.check(/<BackButton/.test(header) && /<slot name="end"/.test(header), 'PageHeader：左 ‹、右側只有一個 slot')
  const endSlots = pages.filter(path => /<template[^>]*#end>/.test(read(path)))
  // 2026-12-16：右側放這一頁的主要動作，一頁最多一個（《03》§3）：總覽的人頭、新增紀錄的碼錶膠囊、紀錄詳情的分享
  // 2026-12-21：器材的新增、編輯頁的 ✓（儲存）
  r.check(endSlots.join() === 'pages/brews/[id]/index.vue,pages/brews/new.vue,pages/equipment/[id]/edit.vue,pages/equipment/new.vue,pages/index.vue',
    `右側 slot 只有總覽、新增紀錄（碼錶）、紀錄詳情（分享）、器材的新增與編輯（✓ 儲存）在用${endSlots.length ? `：${endSlots.join('、')}` : ''}`)

  r.section('器材的新增、編輯頁：儲存是頁首右上的 ✓（2026-12-21）')
  for (const path of ['pages/equipment/new.vue', 'pages/equipment/[id]/edit.vue']) {
    const text = stripComments(read(path))
    const done = text.match(/<DoneButton[\s\S]*?\/>/)?.[0] ?? ''
    r.check(/<template[^>]*#end>\s*<DoneButton/.test(text), `${path}：✓ 在 PageHeader 的 end`)
    r.check(/\bfloating\b/.test(done), `${path}：✓ 有 floating 的陰影（和 ‹ 一致）`)
    r.check(/:label="saving \? '儲存中' : '儲存'"/.test(done), `${path}：無障礙名稱「儲存」，儲存中是「儲存中」（這兩頁的 ✓ 寫資料庫）`)
    r.check(/:busy="saving"/.test(done), `${path}：儲存中不能連按`)
    r.check(/:disabled="!form\?\.canSubmit"/.test(done), `${path}：型號還沒有時停用`)
    r.check(/@click="form\?\.submit\(\)"/.test(done), `${path}：按了走表單的 submit()（同一套檢查）`)
    r.check(/async function onSubmit\([^)]*\) \{\s*if \(saving\.value\) return/.test(text), `${path}：儲存中再送一次不做事`)
    r.check(!/submit-label|:busy="saving"\s*:error/.test(text), `${path}：表單不再收儲存按鈕的文字與 busy`)
  }
  r.check(/<template v-if="view === 'ready'" #end>/.test(read('pages/equipment/[id]/edit.vue')), '編輯頁：只有表單畫出來（ready）時才有 ✓')
  const equipmentForm = read('components/EquipmentForm.vue')
  const equipmentTemplate = stripComments(templateOf(equipmentForm))
  r.check(!/type="submit"/.test(equipmentTemplate) && !/<AppButton/.test(equipmentTemplate), '器材表單裡沒有儲存按鈕')
  r.check(/<form novalidate @submit\.prevent>/.test(equipmentTemplate), '表單的送出一律擋下、不做事：任何欄位按 Return 都不存檔')
  r.check(/defineExpose\(\{[^}]*\bsubmit\b[^}]*\bcanSubmit\b/.test(equipmentForm), '表單把 submit 與 canSubmit 交給頁面')
  r.check(/if \(!canSubmit\.value\) \{\s*summaryError\.value = '型號尚未選擇'/.test(equipmentForm), 'submit() 的檢查留著，和 ✓ 的停用用同一個條件')
  r.check(equipmentTemplate.search(/role="alert"/) < equipmentTemplate.search(/<DraftBanner/) && equipmentTemplate.search(/<DraftBanner/) < equipmentTemplate.search(/<FormCard/),
    '錯誤訊息在表單最上面（第一張卡片之前）')
  r.check(/scrollIntoView\(/.test(equipmentForm), '出錯時把錯誤訊息捲進畫面')
  const others = ['components/SelectSheet.vue', 'components/PourStepsSheet.vue', 'pages/brews/[id]/summary.vue']
  r.check(others.every(path => !/<DoneButton[^>]*:?label=/.test(read(path))), '其他用到 DoneButton 的地方不傳 label（維持「完成」）')
  const newEnd = read('pages/brews/new.vue').match(/<template #end>([\s\S]*?)<\/template>\s*<\/PageHeader>/)?.[1] ?? ''
  r.check(/<HeaderPill[^>]*icon="play"[^>]*>開始沖煮<\/HeaderPill>/.test(newEnd) && /variant="timer"/.test(newEnd) && !/<(BackButton|NuxtLink|a)\b/.test(newEnd),
    '新增紀錄的右側只有碼錶的膠囊（開始沖煮／計時），沒有導覽')
  r.check(!/<template #end>/.test(read('pages/brews/[id]/edit.vue')) && !/stopwatch(?!_used)/i.test(read('pages/brews/[id]/edit.vue')), '編輯頁沒有碼錶（只讀 stopwatch_used：用過碼錶的紀錄換手法、改粉重時時間要留著，2026-12-26）')

  r.section('浮層佔一筆 history，返回鍵關浮層')
  for (const path of [
    'components/ConfirmDialog.vue', 'components/PhotoCropper.client.vue', 'components/SelectSheet.vue',
  ]) {
    r.check(/useOverlayHistory\(/.test(read(path)), `${path}`)
  }
  // 2026-12-20：六種選擇都經過選擇頁（SelectSheet 佔 history）；第二層（新增畫面）自己再佔一筆，返回鍵一次只關最上面一層
  for (const path of ['components/BeanSelect.vue', 'components/CatalogSelect.vue', 'components/CountrySelect.vue', 'components/LookupSelect.vue', 'components/EquipmentSelect.vue'])
    r.check(/<SelectSheet\b/.test(read(path)), `${path}：用選擇頁`)
  r.check(/useOverlayHistory\(\(\) => props\.open, \(\) => emit\('close'\)\)/.test(read('components/SelectSheet.vue'))
    && /useOverlayHistory\(\(\) => props\.open && !!props\.creating, \(\) => emit\('back'\)\)/.test(read('components/SelectSheet.vue')),
    '選擇頁：第一層返回是關掉（close），第二層返回是回到清單（back）')
  r.check(!/useOverlayHistory\(/.test(read('components/DraftOverlay.vue')),
    '暫存詢問不佔 history：它一定要回答，返回鍵照原本離開這一頁')
  const plugin = read('plugins/overlay-history.client.ts')
  r.check(/router\.beforeEach/.test(plugin) && /to\.fullPath === from\.fullPath/.test(plugin),
    '導向別頁前先退掉浮層；同網址（返回鍵關浮層）不攔')
  r.check(/go\(-steps, false\)/.test(plugin), '自己退的時候不讓路由器跟著導覽')
  r.check(/flush: 'sync'/.test(read('composables/useOverlayHistory.ts')), '關掉浮層的後退在導覽開始前就發出')

  r.section('儲存與刪除後的跳轉不留下表單頁')
  for (const path of [
    'pages/brews/[id]/edit.vue', 'pages/brews/[id]/index.vue',
    'pages/beans/new.vue', 'pages/beans/[id]/edit.vue', 'pages/beans/[id]/index.vue',
    'pages/equipment/new.vue', 'pages/equipment/[id]/edit.vue',
  ]) {
    const text = stripComments(read(path))
    r.check(/await exitTo\(/.test(text) && !/navigateTo\(/.test(text), `${path}：用 exitTo，不用 push`)
  }
  const back = read('components/BackButton.vue')
  const flowExit = read('composables/useFlowExit.ts')
  r.check(/label === '離開'\) \{\s*void leaveTo\(props\.to, props\.direct\)/.test(back), '流程型的 ‹ 離開走 leaveTo')
  r.check(/leaveMethod\(previousPage\(\), fallback, direct\) === 'back'\) \{\s*await goBack\(\)\s*return\s*\}\s*await navigateTo\(fallback, \{ replace: true \}\)/.test(flowExit),
    'leaveTo：有上一頁就退回上一頁，沒有才取代成依網址決定的目的地')
  r.check(/exitMethod\(previousPage\(\), target\) === 'back'/.test(flowExit), '儲存與刪除仍走 exitTo（落點不變）')
  r.check(/window\.history\.state\?\.back/.test(flowExit), '「上一頁」是路由器記在 history.state.back 的站內上一頁')
  r.check(/const leaveTo = newBrewLeaveTarget\(entry\)/.test(read('pages/brews/new.vue'))
    && /<PageHeader :title="copiedFrom \? '再沖一次' : '新增紀錄'" :back="leaveTo" back-label="離開">/.test(read('pages/brews/new.vue')),
    '新增紀錄：沒有上一頁時的目的地照原有規則依網址決定')
  r.check(/beforeNavigate\(\)[\s\S]*?router\.back\(\)/.test(read('composables/useFlowExit.ts')),
    '回上一頁之前先等浮層退完（router.back 不經過導覽守衛）')

  r.section('選擇頁：沒有「取消」「確定」按鈕（2026-12-20）')
  const sheetTpl = stripComments(templateOf(read('components/SelectSheet.vue')))
  r.check(!/取消|確定|清除/.test(sheetTpl), '外框裡沒有「取消」「確定」「清除」：✕ 是捨棄、‹ 是回上一層、✓ 是確定')
  for (const path of ['components/BeanSelect.vue', 'components/CatalogSelect.vue', 'components/CountrySelect.vue', 'components/LookupSelect.vue', 'components/EquipmentSelect.vue'])
    r.check(!/>\s*(清除|清除選擇|確定|取消)\s*</.test(stripComments(templateOf(read(path)))), `${path}：沒有「清除」那一列、沒有「確定」「取消」按鈕`)

  r.section('器材是獨立路由')
  r.check(!existsSync(new URL('pages/equipment.vue', root)), '沒有 pages/equipment.vue（會變成子路由的外框）')
  r.check(existsSync(new URL('pages/equipment/new.vue', root)) && existsSync(new URL('pages/equipment/[id]/edit.vue', root)),
    '/equipment/new 與 /equipment/[id]/edit')
  r.check(/draft-key="draft:equipment:new"/.test(read('pages/equipment/new.vue'))
    && /:draft-key="`draft:equipment:\$\{id\}`"/.test(read('pages/equipment/[id]/edit.vue')), '器材表單有暫存')
  r.check(!/startEdit|startCreate|editing/.test(read('pages/equipment/index.vue')), '列表頁裡沒有頁內表單')

  return r.finish()
}
