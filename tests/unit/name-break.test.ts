// 使用者自己取的名稱（沖煮手法、器材）的斷行（2026-12-10，《03》§4.7「名稱的斷行」）。
//
// 鎖住兩件事：nameSegments 怎麼切（哪些空格可斷、段裡哪些空格換成不斷行的空格），
// 以及會換行的名稱都經過 NameText（比較區、紀錄詳情與分享頁的器材與手法、分段的標題）。
// 實際排出來的樣子（320 寬 Rao Spin、Fellow · Stagg EKG、長英文名稱）在 pnpm shots 與 2026-12-10 的回報裡量過，這裡不開瀏覽器。

import { createReport } from '../helpers/report.mjs'
import { read } from '../helpers/ui-source.mjs'

const { nameSegments, NBSP } = await import('../../utils/nameBreak.ts')

const N = NBSP
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export default function run() {
  const r = createReport('名稱的斷行')

  r.section('哪些空格可斷（段與段之間）')
  const cases: [string, string[], string][] = [
    ['五段式 Rao Spin', ['五段式', `Rao${N}Spin`], '中文和英文之間可斷；Rao Spin 不拆開'],
    ['Fellow · Stagg EKG', [`Fellow${N}·`, `Stagg${N}EKG`], '「·」後面可斷、前面不斷；Stagg EKG 不拆開'],
    ['Hario · V60 02', [`Hario${N}·`, `V60${N}02`], '英文和數字之間不斷（V60 02）'],
    ['月兔印 細口壺', ['月兔印', '細口壺'], '兩個中文詞之間可斷'],
    ['4:6 法', ['4:6', '法'], '數字和中文之間可斷'],
    ['Comandante C40 MK4 Nitro Blade', [`Comandante C40 MK4 Nitro${N}Blade`], '一整串英文是一段；段裡只有最後一對不拆開，其他空格在一段比整行還寬時才斷'],
    ['我的 Rao Spin 改良版', ['我的', `Rao${N}Spin`, '改良版'], '中英混合'],
    ['肥尾法', ['肥尾法'], '沒有空格是一段'],
    ['  Kalita   Wave 155 ', [`Kalita Wave${N}155`], '多餘的空白不算'],
  ]
  for (const [name, expected, label] of cases) {
    const got = nameSegments(name)
    r.check(same(got, expected), `${label}：${JSON.stringify(got)}`)
  }

  r.section('不會有一行以「·」開頭')
  for (const name of ['Fellow · Stagg EKG', 'Hario · V60 02', 'A · B · C', '月兔印 · 細口壺']) {
    const segments = nameSegments(name)
    r.check(segments.every(s => !s.startsWith('·') && !/ ·/.test(s)), `${name}：段不以「·」開頭，段裡「·」前面是不斷行的空格（${JSON.stringify(segments)}）`)
  }

  r.section('反例：規則寫錯時要抓得到')
  // 把每個空格都當成可斷（原本的行為）：Rao Spin、Stagg EKG 會被拆開、「·」會跑到行首
  const naive = (name: string) => name.split(' ')
  r.check(!same(naive('五段式 Rao Spin'), nameSegments('五段式 Rao Spin')), '每個空格都可斷時，Rao Spin 會被拆開（和規則不同）')
  r.check(naive('Fellow · Stagg EKG').some(s => s.startsWith('·')), '每個空格都可斷時，會有一段以「·」開頭')
  r.check(nameSegments('Rao Spin').length === 1 && nameSegments('Rao Spin')[0] !== 'Rao Spin', '只有英文的兩個詞：同一段，而且中間是不斷行的空格（不是一般空格）')

  r.section('會換行的名稱都經過 NameText')
  const compare = read('components/BrewCompareSection.vue')
  // 使用水（2026-12-21）是使用者自己寫的名稱，也照名稱的斷行規則
  r.check(/const NAME_FIELDS = new Set\(\['grinder_id', 'dripper_id', 'kettle_id', 'brew_method_id', 'water_type'\]\)/.test(compare)
    && /v-if="NAME_FIELDS\.has\(diff\.field\)"/.test(compare)
    && /<NameText :name="diff\.before" \/>/.test(compare) && /<NameText [^>]*:name="diff\.after"/.test(compare),
    '比較區：器材、手法與使用水的改之前、改之後都用 NameText')
  r.check(/\{ label: '使用水', value: [^}]*name: true \}/.test(read('components/BrewReadonlySections.vue')),
    '紀錄詳情：使用水那一列用 NameText（name: true）')
  r.check(/<dd v-if="item\.wide"[^>]*><NameText :name="item\.value" \/><\/dd>/.test(read('pages/brews/[id]/summary.vue')),
    '結算頁：佔滿兩欄的使用水用 NameText')
  r.check(/<template #lead><span class="mx-2[^"]*"[^>]*>→<\/span><\/template>/.test(compare), '比較區：「→」放進新值的第一段（不會自己一行）')
  const sections = read('components/BrewReadonlySections.vue')
  for (const label of ['磨豆機', '濾杯', '手沖壺', '濾紙', '分享壺', '沖煮手法']) {
    r.check(new RegExp(`\\{ label: '${label}', value: [^}]*, name: true \\}`).test(sections), `紀錄詳情與分享頁：${label}標成名稱`)
  }
  r.check((sections.match(/<NameText v-if="row\.name" :name="row\.value" \/>/g) ?? []).length === 2, '紀錄詳情與分享頁：器材、沖煮兩張卡片都經過 NameText')
  const summary = read('components/PourStepsSummary.vue')
  r.check(/<NameText v-if="methodName" :name="methodName" \/>/.test(summary) && /\.summary-method \{[^}]*white-space: normal;/.test(summary),
    '分段的標題：手法名稱用 NameText，而且可以換行（.sheet-label 預設不換行）')
  const nameText = read('components/NameText.vue')
  r.check(/\.name-segment \{[^}]*display: inline-block;[^}]*max-width: 100%;/.test(nameText)
    && /\.name-text \{[^}]*word-break: keep-all;[^}]*overflow-wrap: anywhere;/.test(nameText),
    'NameText：每一段是 inline-block、最寬到整行；字中間只在沒有空格可斷時才斷')

  return r.finish()
}
