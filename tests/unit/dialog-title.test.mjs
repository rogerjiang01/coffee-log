// 置中對話框的標題（《03》§4.8、§2.4）。
//
// 置中對話框的標題是 20px Medium（Heading L ＋ font-medium，2026-12-15 照 Figma 確認對話框 A 3816:3166；
// 原本是 --text-xl 24px、字重 400），內文 16px（Heading S）。四個置中對話框（ConfirmDialog、GoalDialog、DraftOverlay、
// 分享對話框）一起：哪一個沒跟上、或被改回 24px／400，這裡都會失敗。頁面的 h1 照舊是內容層的 500。
//
// **全螢幕浮層（<dialog class="sheet">）不適用**：器材選擇器鋪滿整個畫面，
// 它的標題列扮演的是頁面標題的角色，照頁面標題的寫法。

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const stripComments = text => text.replace(/<!--[\s\S]*?-->/g, '')

function vueFiles(dir) {
  const out = []
  for (const name of readdirSync(new URL(dir, root))) {
    const path = `${dir}/${name}`
    if (statSync(new URL(path, root)).isDirectory()) out.push(...vueFiles(path))
    else if (name.endsWith('.vue')) out.push(path)
  }
  return out
}

/** 置中對話框（不是 class="sheet" 的 <dialog>）的內容 */
function centeredDialogs(text) {
  // 只看 template：script 的註解裡也會寫到「<dialog>」
  const template = text.slice(Math.max(0, text.indexOf('<template>')))
  return [...stripComments(template).matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/g)]
    .filter(m => !/class="[^"]*\bsheet\b/.test(m[1]))
    .map(m => m[2])
}

/** 置中對話框裡所有標題元素的開頭標籤 */
function dialogHeadings(text) {
  return centeredDialogs(text).flatMap(body => [...body.matchAll(/<h[1-6]\b[^>]*>/g)].map(h => h[0]))
}

const classOf = tag => tag.match(/\sclass="([^"]*)"/)?.[1] ?? ''

export default function run() {
  const r = createReport('浮層標題的字型')
  const files = [...vueFiles('components'), ...vueFiles('pages'), 'app.vue', 'error.vue']

  r.section('置中對話框的標題：20px Medium（text-heading-l font-medium）、text-wrap: balance；卡片是 .dialog-card')
  const withDialog = files.filter(path => /<dialog\b/.test(read(path)))
  r.check(withDialog.length >= 5, `有 ${withDialog.length} 個檔案用 <dialog>`)
  const expected = ['components/ConfirmDialog.vue', 'components/DraftOverlay.vue', 'components/BrewShare.vue', 'components/GoalDialog.vue']
  for (const path of expected) {
    r.check(dialogHeadings(read(path)).length > 0, `${path} 的標題在 <dialog> 裡`)
    r.check(centeredDialogs(read(path)).some(body => /^\s*<div class="dialog-card w-full">/.test(body)), `${path}：卡片是 .dialog-card（最寬 330、內距 24）`)
  }
  for (const path of withDialog) {
    for (const tag of dialogHeadings(read(path))) {
      const cls = classOf(tag)
      r.check(!/\bfont-serif\b/.test(cls), `${path}：不用舊的標題 class（font-serif）`)
      r.check(/\btext-heading-l\b/.test(cls) && !/\btext-(xl|lg|2xl|base|sm)\b/.test(cls), `${path}：20px（text-heading-l）`)
      r.check(/\bfont-medium\b/.test(cls) && !/\bfont-(bold|normal|semibold)\b/.test(cls), `${path}：字重 500（font-medium）`)
      r.check(/\btext-balance\b/.test(cls), `${path}：text-wrap: balance（行長平均）`)
      r.check(/\bbreak-keep\b/.test(cls) && /\bwrap-anywhere\b/.test(cls),
        `${path}：word-break: keep-all ＋ overflow-wrap: anywhere（只在空格與標點斷行，放不下才從中間斷）`)
      r.check(/\btabindex="-1"/.test(tag) && /\boutline-none\b/.test(cls), `${path}：標題 tabindex="-1"、不畫焦點框`)
    }
  }

  r.section('置中對話框開啟時，焦點放在標題（觸控開啟不出現焦點框、按 Enter 不會誤按）')
  for (const [path, ref] of [['components/ConfirmDialog.vue', 'heading'], ['components/DraftOverlay.vue', 'heading'], ['components/BrewShare.vue', 'title']]) {
    const src = read(path)
    r.check(new RegExp(`<h2 ref="${ref}"`).test(src) || new RegExp(`<h2[^>]*ref="${ref}"`).test(src), `${path}：標題有 ref`)
    r.check(new RegExp(`showModal\\(\\);?\\s*\\n[\\s\\S]{0,300}?${ref}\\.value\\?\\.focus\\(\\)`).test(src), `${path}：showModal() 之後聚焦標題`)
  }

  r.section('全螢幕浮層不適用：選擇頁的標題照頁面標題（字重 500、Heading M）')
  // 2026-12-20：器材選擇器換成選擇頁（SelectSheet，六種選擇共用）
  const picker = stripComments(read('components/SelectSheet.vue'))
  r.check(/<dialog[^>]*class="sheet/.test(picker), '選擇頁是全螢幕浮層（class="sheet"）')
  r.check((picker.match(/<h2 class="flex-1 truncate text-heading-m font-medium">/g) || []).length === 2, '兩層的標題都是字重 500（font-medium）、Heading M')
  r.check(dialogHeadings(read('components/SelectSheet.vue')).length === 0, '不被當成置中對話框檢查')

  // 2026-12-15：確認對話框與暫存詢問的內文改成只在標點後面換行（ClauseText，《03》§4.8「內文的換行」）。
  // text-pretty 會把換行點挪到詞中間，這兩個不再用；分享對話框的豆名是名稱，照舊 text-pretty
  r.section('置中對話框的內文：16px（text-heading-s）、只在標點後面換行（ClauseText）')
  const bodies = [
    ['components/ConfirmDialog.vue', /<p class="([^"]*)"><ClauseText :text="body" \/><\/p>/],
    ['components/DraftOverlay.vue', /<p v-if="note" class="([^"]*)"><ClauseText :text="note" \/><\/p>/],
  ]
  for (const [path, pattern] of bodies) {
    const cls = stripComments(read(path)).match(pattern)?.[1]
    r.check(cls !== undefined, `${path}：內文用 <ClauseText>（只在標點後面換行）`)
    r.check(/\btext-heading-s\b/.test(cls ?? '') && !/\btext-(sm|xs)\b/.test(cls ?? ''), `${path}：內文 16px（text-heading-s）`)
    r.check(!/\btext-pretty\b/.test(cls ?? ''), `${path}：內文不加 text-pretty（會把換行點挪到詞中間）`)
  }
  const shareName = stripComments(read('components/BrewShare.vue')).match(/<p class="([^"]*)">\{\{ beanName \}\}<\/p>/)?.[1] ?? ''
  r.check(/\btext-pretty\b/.test(shareName), 'components/BrewShare.vue：豆名 text-pretty')

  r.section('確認對話框的按鈕：取消是中性色的外框（tone="neutral"），確認是 --danger 實心')
  const confirm = stripComments(read('components/ConfirmDialog.vue'))
  r.check(/<AppButton variant="outline" tone="neutral"[\s\S]*?取消/.test(confirm), '取消：variant="outline" tone="neutral"')
  r.check(/<AppButton tone="danger"/.test(confirm), '確認：tone="danger"（filled）')
  // 只看 template：AppButton 自己的註解寫到 tone="neutral"
  const templateOf = text => stripComments(text.slice(Math.max(0, text.indexOf('<template>'))))
  const neutralUsers = files.filter(path => /tone="neutral"/.test(templateOf(read(path))))
  r.check(neutralUsers.length === 1 && neutralUsers[0] === 'components/ConfirmDialog.vue',
    `tone="neutral" 只用在 ConfirmDialog 的取消（現在：${neutralUsers.join('、') || '沒有'}）`)

  r.section('分享對話框的主體不比標題重（標題 500，豆名 400）')
  const share = stripComments(read('components/BrewShare.vue'))
  const beanLine = share.match(/<p class="([^"]*)">\{\{ beanName \}\}<\/p>/)?.[1]
  r.check(beanLine !== undefined && !/\bfont-(medium|semibold|bold)\b|\btext-(lg|xl)\b/.test(beanLine),
    '豆名 16px、字重 400（不是 font-medium）')

  // 2026-11-13：內容層（頁面標題、區塊標題）字重 500（《03》§4.8）。對話框標題原本是 400，2026-12-15 照 Figma 改成 500。
  // 500 一律寫 font-medium——它同時把字體換成 Noto Sans TC（台北黑體沒有 500）。
  r.section('頁面的 h1、h2 是內容層：字重 500（font-medium）')
  const pageHeadings = files
    .map(path => [path, stripComments(read(path)).replace(/<dialog[\s\S]*?<\/dialog>/g, '')])
    .flatMap(([path, text]) => [...text.matchAll(/<h1\b[^>]*>/g)].map(m => [path, m[0]]))
    // 登入與註冊照 Figma 沒有看得見的標題（畫面上是 logo），h1 只給螢幕閱讀器
    .filter(([, tag]) => !/class="sr-only"/.test(tag))
  r.check(pageHeadings.length >= 8, `頁面上有 ${pageHeadings.length} 個 h1`)
  for (const [path, tag] of pageHeadings) {
    r.check(/\bfont-medium\b/.test(classOf(tag)) && !/\bfont-(serif|bold|normal)\b/.test(classOf(tag)), `${path} 的 h1 字重 500`)
  }
  // 2026-11-25：紀錄詳情與分享頁的段落改用表單的 FormSection（Heading L 的 Medium）
  r.check(/<h2 v-if="title" class="card-pad-x text-heading-l font-medium">/.test(read('components/FormSection.vue'))
    && /<FormSection\b/.test(read('components/BrewReadonlySections.vue')),
    '紀錄詳情的區塊標題（h2，FormSection）字重 500')
  const everything = files.map(path => stripComments(read(path))).join('\n')
  r.check(!/\bfont-serif\b/.test(everything), 'font-serif 這個 class 已經沒有任何地方在用')

  return r.finish()
}
