// 介面用詞守在《04-詞彙表》上（結構檢查）。
//
// 詞彙表第三欄列的是「刻意不用的同義詞」。那些詞每一個都「也通」，
// 所以最容易被人順手改回去——改回去之後，同一個概念在畫面上又有兩種叫法，
// 使用者會以為那是兩件事。這裡只掃介面文案，註解不算。

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'
import { VALUE, parseUi, show, textUnits, ui, uiFiles } from '../helpers/ui-source.mjs'
import { checkExceptionGuard, checkRule, mustCatch, mustPass } from '../helpers/rule.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

function sourceFiles(dir) {
  const out = []
  for (const name of readdirSync(new URL(dir, root))) {
    const path = `${dir}/${name}`
    if (statSync(new URL(path, root)).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(vue|ts)$/.test(name)) out.push(path)
  }
  return out
}

/** 拿掉註解與樣式，只留下可能出現在畫面上的東西 */
function stripComments(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
}

// 詞 → 該用什麼（與《04-詞彙表》第三欄一致）
const banned = {
  停水時間: '停水時長',
  停水秒數: '停水時長',
  純停水: '停水時長',
  // 悶蒸的時間（2026-12-25，《04》一）
  悶蒸時長: '悶蒸時間',
  悶蒸秒數: '悶蒸時間',
  記錄停水時長: '記錄悶蒸與停水',
  斷水: '停水',
  // 分段子頁的開關與回饋（2026-11-17）：欄位叫「停水時長」，不叫「時間欄位」
  時間欄位: '停水時長',
  給水: '注水',
  // 「總沖煮時間」「總時間」只在碼錶裡用（2026-12-14，《04》一）：檢查在下面「碼錶的兩個總時間」
  萃取時間: '沖煮時間',
  各段水量: '各段累積水量',
  累計水量: '累積水量',
  研磨度: '研磨刻度',
  水粉比: '粉水比',
  // 記錄表單水溫下面那一列（2026-12-21，《04》二）
  水質: '使用水',
  水種: '使用水',
  粉量: '粉重',
  豆量: '粉重',
  養豆期: '養豆天數',
  烘焙程度: '烘焙度',
  處理方式: '處理法',
  沖煮法: '沖煮手法',
  沖法: '沖煮手法（手法名稱不帶「沖法」）',
  晃動: '搖晃',
  代入: '帶入',
  細口壺: '手沖壺',
  下壺: '分享壺',
  重新載入: '重試',
  重試這一頁: '重試',
  回豆子列表: '‹（返回，圖示）',
  // 分頁改名之後，同一個地方不能有兩個名字（《04》九）
  回首頁: '回總覽',
  // 豆袋照片框的文字按鈕（2026-11-24，《04》六）：框上方的標籤拿掉之後，「選一張」沒說選的是什麼
  拍照或選一張: '拍照或上傳照片',
  // 記錄表單的區塊標題（2026-11-17，《04》八）：「紀錄」是名詞、「記錄」是動作
  喝起來: '品飲',
  // 上週最高分的那一行（2026-11-23，《04》十一）
  本週還沒有評分: '上週六，本週未評分',
  這杯記錄: '這杯紀錄',
  // 比較對象不一定是上一次了（《02》§7）
  相對上一次: '和 M/D 那一杯相比',
  // 結算頁的本週目標卡片已經有標題「本週目標」（《04》十一）
  本週目標達成: '已達成',
  // 分段卡片等粉重的說明（2026-12-12，《04》五）：不是錯誤，不用「請」
  請先填寫粉重: '填入粉重後帶入分段',
  // 分段子頁手法卡片下方原本的兩行常駐說明，已停用（2026-12-14，《04》五、《03》§4.4）
  選擇沖煮手法會依粉重帶入分段: '（已停用；粉重還沒填時才寫「填入粉重後帶入分段」）',
  參考框架: '（已停用：不在介面上註明內建手法只是參考，《03》§4.4）',
  // 器材選擇器的確認按鈕（2026-11-23，《04》九）
  選好了: '確定',
  首頁: '總覽',
  示範資料: '範例',
  假資料: '範例',
  // 十、分享：守住「分享不是公開」（《04》十）
  公開: '分享（這個功能沒有「大家看得到的地方」）',
  發布: '分享',
  上架: '分享',
  分享出去: '分享',
  取消分享: '停止分享（第一版不做）',
  關閉分享: '停止分享（第一版不做）',
  收回: '停止分享（第一版不做）',
  解除分享: '停止分享（第一版不做）',
  刪除連結: '停止分享（第一版不做）',
  // 碼錶倒數中的大按鈕（2026-12-15，《04》十二）：倒數中止沒有丟掉任何東西，不叫「取消」
  取消倒數: '停止倒數',
  公開頁: '（分享頁只在規格裡用）',
  預覽頁: '（分享頁只在規格裡用）',
  顯示心得筆記: '分享心得筆記',
  包含心得筆記: '分享心得筆記',
  已複製到剪貼簿: '已複製連結',
  複製成功: '已複製連結',
  連結已失效: '這筆分享已經無法查看',
  無權查看: '這筆分享已經無法查看',
  預覽模式: '你分享的紀錄',
  你正在預覽: '你分享的紀錄',
  只有你看得到這一列: '你分享的紀錄',
  分享失敗: '分享沒有建立成功，剛才那個連結還不能用',
  唯讀: '只能看、不能改',
  任何人都能看: '（分享對話框不放說明句）',
  朋友不用登入: '（分享對話框不放說明句）',
  分享這筆紀錄: '分享紀錄',
  複製失敗: '無法複製，請長按連結手動複製',
  知道了: '關閉',
  // 刪除確認：陳述句（《03》§5.5）
  沒辦法復原: '無法復原',
  刪掉之後: '刪除後',
  一起刪掉: '一併刪除',
  刪掉: '刪除',
  格式不對: '格式錯誤',
  只是: '（口語連接詞，改成陳述句，《03》§5.5）',
  就好: '（口語，改成陳述句，《03》§5.5）',
  查看照片: '放大豆袋照片',
  檢視照片: '放大豆袋照片',
  豆子照片: '豆袋照片',
  // 十三、帳號（2026-12-22）
  認證碼: '驗證碼',
  確認碼: '驗證碼',
  安全碼: '驗證碼',
  重置密碼: '重設密碼',
  找回密碼: '忘記密碼（登入頁的入口）／重設密碼（頁面與信件的標題）',
  忘了密碼: '忘記密碼',
  舊密碼: '原密碼',
  修改電子郵件: '（忘記密碼頁的 ‹ 回步驟一重填，不另外給按鈕）',
  更換電子郵件: '（忘記密碼頁的 ‹ 回步驟一重填，不另外給按鈕）',
  查看密碼: '顯示密碼',
  // 九、前往紀錄
  查看紀錄: '前往紀錄',
  我的紀錄: '前往紀錄',
}

// ── 禁用的寫法（2026-12-01）─────────────────────────────────────
// 上面比對的是固定的詞；這裡比對的是「中間夾著數字」的寫法，所以看語法樹抽出來的文字：
// {{ }} 與 ${ } 都換成同一個代號，數字寫死、插值、用 + 接起來都認得出來。
// class、路徑、grid-area、aspect-ratio 與程式裡的除法不是介面文字，不會進來（tests/helpers/ui-source.mjs）。

/** 一個值：數字、插值，或規格裡的 N、M */
const V = `(?:\\d+|${VALUE}|(?<![A-Za-z])[NM](?![A-Za-z]))`

// 畫面上兩個值之間的斜線（2026-12-09，《04》「N / M 杯」）：半形斜線，前後各一個 U+2009，也就是 utils/valueSlash.ts 的 VALUE_SLASH。
//   全形「／」一律算錯（2026-12-02 到 12-09 的寫法）；半形斜線兩邊不是剛好各一個 U+2009（一般空格、不斷行空格、只有一邊）也算錯。
//   沒有空格的 N/M 在程式的字串裡可能是路徑（`${a}/${b}`）或日期（`${m}/${d}`），後面接量詞、或前面是「本週」才算；
//   template 的文字裡沒有路徑，一律算——日期寫在 template 裡的話要列例外（寫日期與章節）
const THIN = '\u2009'
const FULL_SLASH = new RegExp(`${V}\\s*／\\s*${V}`)
const ANY_HALF_SLASH = new RegExp(`${V}(\\s*)/(\\s*)(?=${V})`, 'g')
const HALF_SLASH_UNIT = new RegExp(`本週\\s*${V}/${V}|${V}/${V}\\s*(?:杯|筆|支|次|天|克|顆)`)

function wrongSlash(unit) {
  if (FULL_SLASH.test(unit.text)) return true
  return [...unit.text.matchAll(ANY_HALF_SLASH)].some(([, before, after]) => {
    if (before === THIN && after === THIN) return false
    if (before === '' && after === '') return unit.kind === 'text' || HALF_SLASH_UNIT.test(unit.text)
    return true
  })
}

const PATTERNS = [
  {
    name: '「超過 N 杯」',
    spec: '《04》「達成目標」',
    fix: '寫「達成目標」',
    find: unit => new RegExp(`超過\\s*${V}\\s*杯`).test(unit.text),
    exceptions: [],
  },
  {
    name: '兩個值之間不是「半形斜線，前後各一個窄空格」的斜線（全形「／」、沒有空格的「N/M」、一般空格的「N / M」）',
    spec: '《04》「N / M 杯」',
    fix: '用 utils/valueSlash.ts 的 VALUE_SLASH（半形斜線，前後各一個 U+2009），例如 `${n}${VALUE_SLASH}${m}`、.join(VALUE_SLASH)；日期不受這條限制',
    find: wrongSlash,
    exceptions: [
      {
        file: 'components/IntensityDisplay.vue', match: new RegExp(`^${VALUE} ${VALUE} / 5$`), count: 1, date: '2026-12-09', spec: '《03》§4.22、《04》「N / M 杯」',
        reason: 'aria-label「酸質 3 / 5」只給螢幕閱讀器唸、畫面上看不到；《04》的窄空格是給眼睛看的（讓斜線有呼吸的空間），螢幕閱讀器唸起來沒有差別（2026-12-02 列為例外，12-09 改成窄空格時理由跟著更新）',
      },
    ],
  },
]

function patternHits(rule, parsed) {
  const seen = new Set()
  return textUnits(parsed).filter(rule.find).map(unit => ({ file: parsed.path, line: unit.line, text: unit.text.replace(/\s+/g, ' ').trim(), show: show(unit.text) }))
    // 外層元素的文字包含內層的，同一處只算一次
    .filter(hit => !seen.has(`${hit.line} ${hit.text}`) && seen.add(`${hit.line} ${hit.text}`))
}

export default function run() {
  const r = createReport('介面用詞')

  r.section('詞彙表存在，而且寫進工作規則')
  r.check(existsSync(new URL('docs/04-詞彙表.md', root)), 'docs/04-詞彙表.md 存在')
  r.check(/04-詞彙表/.test(read('CLAUDE.md')), 'CLAUDE.md 要求新增文案前先查詞彙表')

  r.section('刻意不用的同義詞沒有出現在介面上')
  const sources = [...sourceFiles('components'), ...sourceFiles('pages'), ...sourceFiles('utils'), ...sourceFiles('composables'), 'app.vue', 'error.vue']
  const texts = sources.map(path => [path, stripComments(read(path))])
  // 信件樣板（2026-12-22）：使用者也看得到，用詞和介面同一套。下面其他檢查只看 texts（介面）
  const mails = readdirSync(new URL('supabase/templates', root)).filter(name => name.endsWith('.html')).map(name => `supabase/templates/${name}`)
  const scanned = [...texts, ...mails.map(path => [path, stripComments(read(path))])]
  const filesWith = (word, list) => list.filter(([, text]) => text.includes(word)).map(([path]) => path)
  r.check(mails.includes('supabase/templates/recovery.html'), `信件樣板也掃（${mails.length} 封）`)
  r.check(filesWith('重置密碼', [['supabase/templates/x.html', stripComments('<title>重置密碼</title>')]]).length === 1, '反例：信件寫「重置密碼」會被抓到')
  for (const [word, instead] of Object.entries(banned)) {
    const hits = filesWith(word, scanned)
    r.check(hits.length === 0, `不用「${word}」，用「${instead}」${hits.length ? `：${hits.join('、')}` : ''}`)
  }

  r.section('禁用的寫法（2026-12-01）')
  for (const rule of PATTERNS) {
    checkRule(r, {
      rule: `介面文字不寫${rule.name}`, spec: rule.spec, fix: rule.fix,
      hits: uiFiles().flatMap(path => patternHits(rule, ui(path))), exceptions: rule.exceptions,
    })
  }
  const [over, slash] = PATTERNS
  const vue = (rule, template, script = '') => patternHits(rule, parseUi('components/X.vue', `<script setup lang="ts">${script}</script><template><div>${template}</div></template>`))
  const code = (rule, body) => patternHits(rule, parseUi('utils/x.ts', body))
  mustCatch(r, vue(over, '<p>超過 {{ n }} 杯</p>'), 'template 的「超過 {{ n }} 杯」')
  mustCatch(r, vue(over, '<p>超過 <b>{{ n }}</b> 杯</p>'), '數字自己包一個元素')
  mustCatch(r, code(over, 'export const f = (n: number) => `超過${n}杯`'), '樣板字串、不加空格')
  mustCatch(r, code(over, 'export const f = (n: number) => "超過 " + n + " 杯"'), '用 + 接起來')
  mustPass(r, code(over, 'export const e = "這張照片壓縮後仍超過 2MB"\n// 超過 3 杯'), '超過 2MB、註解')
  // 錯的寫法：全形、沒有空格、一般空格、不斷行空格、只有一邊有窄空格
  mustCatch(r, vue(slash, '<p>{{ shown }}／{{ goal }} 杯</p>'), 'template 的全形「N／M 杯」（2026-12-09 以前的寫法）')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => `本週 ${n}／${m} 杯`'), '樣板字串的全形「本週 N／M 杯」')
  mustCatch(r, code(slash, "export const f = (a: number[]) => a.join('／')"), 'join 的全形分隔字元（比較區原本的寫法）')
  mustCatch(r, vue(slash, '<p>{{ shown }} / {{ goal }}</p>'), 'template 的「N / M」（一般空格）')
  mustCatch(r, vue(slash, '<p>{{ shown }}/{{ goal }}</p>'), 'template 的「N/M」（沒有空格）')
  mustCatch(r, vue(slash, '<p>{{ shown }}&nbsp;/&nbsp;{{ goal }}</p>'), 'template 的不斷行空格')
  mustCatch(r, vue(slash, '<p><b>{{ shown }}</b>/<span>{{ goal }}</span></p>'), '兩個數字各自包一個元素')
  mustCatch(r, vue(slash, '<p :aria-label="`${label} ${n} / 5`" />'), 'aria-label 的樣板字串（IntensityDisplay 的寫法）')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => `本週 ${n}/${m} 杯`'), '樣板字串的「本週 N/M 杯」')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => n + " / " + m'), '用 + 接起來')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => [n, m].join(" / ")'), 'join 的分隔字元（一般空格）')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => `${n}\\u2009/${m}`'), '只有斜線前面有窄空格')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => `${n}\\u2009/ ${m}`'), '斜線後面是一般空格')
  mustCatch(r, code(slash, 'export const f = (n: number, m: number) => `${n}\\u2009\\u2009/\\u2009${m}`'), '兩個窄空格')
  // 對的寫法與不是介面文字的斜線
  mustPass(r, code(slash, 'export const f = (n: number, m: number) => `本週 ${n}\\u2009/\\u2009${m} 杯`'), '半形斜線前後各一個窄空格')
  mustPass(r, code(slash, "export const f = (a: number[]) => a.join('\\u2009/\\u2009')"), 'join 的分隔字元是窄空格＋半形斜線')
  mustPass(r, code(slash, 'export const f = (n: number, m: number) => `${n}${VALUE_SLASH}${m} 杯`'), '用 VALUE_SLASH 接起來')
  mustPass(r, code(slash, 'export const f = (m: number, d: number, y: number) => [`${m}/${d}`, `${y}/${m}/${d} 10:00`, `${m}/${d} 週三`]'), '程式裡的日期（M/D、YYYY/MM/DD）')
  mustPass(r, vue(slash, '<p class="w-1/2" :style="{ gridArea: \'1 / 1\', aspectRatio: `${w} / ${h}` }" :to="`/beans/${id}/edit`">{{ count / 2 }}</p>', 'const half = count / goal // 3 / 5\nconst path = `${user}/${id}.webp`'),
    'class、grid-area、aspect-ratio、路由、除法、儲存路徑、註解')
  mustPass(r, patternHits(slash, parseUi('components/X.vue', '<template><p /></template><style>.a { grid-area: 1 / 1; aspect-ratio: 250 / 80.66 }</style>')), '<style> 的 grid-area 與 aspect-ratio')
  checkExceptionGuard(r, { ...slash.exceptions[0], sample: `${VALUE} ${VALUE} / 5` })

  r.section('兩種時間分開叫')
  const form = read('components/BrewForm.vue')
  r.check(/label="沖煮日期" for="brew-at"/.test(form), 'brewed_at 的標籤是「沖煮日期」')
  r.check(/label="沖煮時間" for="brew-total-time"/.test(form), 'total_time 的標籤是「沖煮時間」')
  r.check(/'total_time', '沖煮時間'/.test(read('utils/brewDiff.ts')), '差異區的 total_time 也叫「沖煮時間」')
  // 2026-11-25：紀錄詳情與分享頁的列在 BrewReadonlySections
  r.check(/label: '沖煮時間'/.test(read('components/BrewReadonlySections.vue')), '紀錄詳情頁的 total_time 也叫「沖煮時間」')

  r.section('碼錶的兩個總時間（2026-12-14，《04》一）')
  // 「總時間」（計時中，開始到現在）與「總沖煮時間」（沖煮完成的摘要）只在碼錶裡用；
  // 其他地方 total_time 照舊叫「沖煮時間」，這兩個詞在別處出現就失敗
  const TOTAL_WORDS = /總沖煮時間|總時間/
  const STOPWATCH_FILES = ['components/BrewStopwatch.vue', 'components/HeaderPill.vue']
  const totalOutside = texts => texts.filter(([path, text]) => TOTAL_WORDS.test(text) && !STOPWATCH_FILES.includes(path)).map(([path]) => path)
  const outside = totalOutside(texts)
  r.check(outside.length === 0, `「總時間」「總沖煮時間」只出現在碼錶（${STOPWATCH_FILES.join('、')}）${outside.length ? `；其他地方用「沖煮時間」：${outside.join('、')}` : ''}`)
  r.check(/總沖煮時間/.test(stripComments(read('components/BrewStopwatch.vue'))) && /總時間/.test(stripComments(read('components/HeaderPill.vue'))), '碼錶確實用了這兩個詞（檢查沒有落空）')
  r.check(totalOutside([['components/BrewReadonlySections.vue', "label: '總沖煮時間'"]]).length === 1, '反例：紀錄詳情寫「總沖煮時間」會被抓到')

  r.section('差異區的分段標籤')
  const diff = read('utils/brewDiff.ts')
  r.check(/'各段累積水量'/.test(diff), '「各段累積水量」')
  r.check(/'各段停水時長'/.test(diff), '「各段停水時長」')
  r.check(/'悶蒸時間'/.test(diff), '「悶蒸時間」自己一列（2026-12-25）')

  r.section('分段的欄位標籤照 Figma：累積水量、停水時長（2026-11-16）')
  const sheet = read('components/PourStepsSheet.vue')
  r.check(/label="累積水量"/.test(sheet) && /:label="stepTimeLabel\(/.test(sheet) && /'悶蒸時間' : '停水時長'/.test(read('utils/brewSteps.ts')), '子頁的欄位標籤：累積水量、停水時長（悶蒸是悶蒸時間）')
  const uiWithStay = texts.filter(([, text]) => />(停留|注到)<\/label>|label="(停留|注到)"/.test(text))
  r.check(uiWithStay.length === 0,
    `「停留」「注到」不再當欄位標籤${uiWithStay.length ? `：${uiWithStay.map(([p]) => p).join('、')}` : ''}`)

  return r.finish()
}
