// 介面文字不用中間點串接資訊（《03》§1，2026-12-01）。
//
// 掃 template 的文字、會顯示的屬性、程式裡的字串、CSS 的 content，以及 migration 裡的 SQL 字串
// （分享頁的器材名稱是資料庫的 get_shared_brew 組的，seed 的文字也會顯示）。註解與正規式字面值不算。

import { createReport } from '../helpers/report.mjs'
import { listFiles, parseUi, read, show, stripCssComments, textUnits, ui, uiFiles } from '../helpers/ui-source.mjs'
import { checkExceptionGuard, checkRule, mustCatch, mustPass } from '../helpers/rule.mjs'

// · U+00B7、・ U+30FB、‧ U+2027、• U+2022、∙ U+2219、⋅ U+22C5、･ U+FF65、· U+0387、⸱ U+2E31
const DOT = /[·・‧•∙⋅･·⸱]/

const CATALOG = '器材型錄的顯示名稱「品牌 · 型號 版本」'
const EXCEPTIONS = [
  { file: 'utils/equipment.ts', match: /^ · $/, count: 1, date: '2026-12-01', spec: '《03》§4.8 刪除確認的表格', reason: CATALOG },
  // get_shared_brew 的磨豆機、濾杯、手沖壺各一處，組法與 catalogDisplayName 相同（《01》§14.2，db 測試比對兩邊）
  { file: 'supabase/migrations/20260923110000_brew_shares.sql', match: /^ · $/, count: 3, date: '2026-12-01', spec: '《03》§4.8 刪除確認的表格', reason: `${CATALOG}（分享頁）` },
  // 給模型的指示，不顯示在介面上。「・」是日文片假名名字原文的一部分（エル・ディビソ），不是用來串接資訊；
  // 例子要照豆袋上的原樣寫，模型才認得出要還原的是哪一種寫法（2026-12-11 Roger 的語言處理規則第 4 條）
  { file: 'server/utils/beanPhotoRead.ts', match: /エル・ディビソ → El Diviso/, count: 1, date: '2026-12-11', spec: '《03》§1', reason: '拍豆袋辨識給模型的指示：片假名名字原文裡的「・」' },
  { file: 'supabase/migrations/20260930100000_shared_brew_has_photo.sql', match: /^ · $/, count: 3, date: '2026-12-01', spec: '《03》§4.8 刪除確認的表格', reason: `${CATALOG}（分享頁，之後的版本）` },
]

export function dotsInUi(parsed) {
  const hits = textUnits(parsed).filter(unit => DOT.test(unit.text)).map(unit => ({ file: parsed.path, line: unit.line, text: unit.text, show: show(unit.text) }))
  for (const unit of parsed.units.filter(u => u.kind === 'style')) {
    for (const m of stripCssComments(unit.text).matchAll(/content\s*:\s*([^;}]*)/g)) {
      if (DOT.test(m[1]) || /\\0*(b7|30fb|2027|2022|2219|22c5|ff65)\b/i.test(m[1])) hits.push({ file: parsed.path, line: unit.line, text: m[1] })
    }
  }
  return hits
}

// SQL 的 '…' 字串。註解（-- 與 /* */）拿掉；$$ 包的函式本體照樣看，裡面的字串也會顯示
export function dotsInSql(file, sql) {
  const hits = []
  for (const m of sql.matchAll(/--[^\n]*|\/\*[\s\S]*?\*\/|'((?:[^']|'')*)'/g)) {
    if (m[1] !== undefined && DOT.test(m[1])) hits.push({ file, line: sql.slice(0, m.index).split('\n').length, text: m[1] })
  }
  return hits
}

export default function run() {
  const r = createReport('中間點串接')

  r.section('現在的程式')
  const files = [...uiFiles(), 'nuxt.config.ts', 'assets/css/main.css']
  const migrations = listFiles('supabase/migrations', /\.sql$/)
  r.check(files.length > 100 && migrations.length > 10, `掃了 ${files.length} 個程式檔、${migrations.length} 支 migration`)
  checkRule(r, {
    rule: '介面文字不用中間點串接資訊',
    spec: '《03》§1',
    fix: '改成分行、分欄，或用逗號寫成一句；真的要放行，先改規範再加例外',
    hits: [...files.flatMap(path => dotsInUi(ui(path))), ...migrations.flatMap(path => dotsInSql(path, read(path)))],
    exceptions: EXCEPTIONS,
  })

  r.section('反例與正例')
  const vue = body => dotsInUi(parseUi('components/X.vue', body))
  const code = body => dotsInUi(parseUi('utils/x.ts', body))
  mustCatch(r, vue('<template><p>{{ date }} · {{ dose }}g</p></template>'), 'template 的文字')
  mustCatch(r, vue('<template><p>{{ date }}<span>・</span>{{ dose }}</p></template>'), '點自己包一個元素')
  mustCatch(r, vue('<template><p>{{ date }} &middot; {{ dose }}</p></template>'), 'HTML 實體 &middot;')
  mustCatch(r, vue('<template><p :aria-label="`${a}‧${b}`" /></template>'), '屬性裡的樣板字串')
  mustCatch(r, code('export const meta = (a: string, b: string) => [a, b].join(" · ")'), 'join 的分隔字元')
  mustCatch(r, code('export const meta = (a: string, b: string) => a + "\\u00b7" + b'), '用 + 串接、\\u 跳脫')
  mustCatch(r, vue('<template><p /></template><style>.a::after { content: "\\00b7" }</style>'), 'CSS 的 content')
  mustCatch(r, dotsInSql('supabase/migrations/x.sql', "select a || ' · ' || b"), 'SQL 的字串')
  mustPass(r, code('// 日期 · 粉重\n/* a・b */ export const n = (s: string) => s.replace(/[·・]/g, "")'), '註解，以及比對用的正規式（utils/lookup.ts）')
  mustPass(r, vue('<template><!-- a · b --><p>粉重</p></template>'), 'template 的註解')
  mustPass(r, dotsInSql('x.sql', "-- a · b\nselect 'a'"), 'SQL 的註解')
  checkExceptionGuard(r, { ...EXCEPTIONS[1], sample: ' · ' })

  return r.finish()
}
