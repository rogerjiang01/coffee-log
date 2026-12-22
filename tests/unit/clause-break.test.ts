// 對話框內文的斷行（2026-12-15，《03》§4.8「內文的換行」）：只在標點（，。、；：？！）後面換行。
// 這裡鎖 clauseSegments 怎麼切；實際排出來的樣子（390、320 寬的刪除紀錄、重新計時）在 pnpm shots 與 2026-12-15 的回報裡量過。
// 每一段是 ClauseText 的一個 inline-block，元件有沒有用在內文由 dialog-title.test.mjs 檢查。

import { createReport } from '../helpers/report.mjs'

const { clauseSegments } = await import('../../utils/clauseBreak.ts')

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export default function run() {
  const r = createReport('對話框內文的斷行')

  r.section('段到標點為止，標點留在段尾')
  const cases: [string, string[], string][] = [
    ['刪除後無法復原。分段會一併刪除，豆子會保留。', ['刪除後無法復原。', '分段會一併刪除，', '豆子會保留。'], '刪除紀錄：「一併」不拆開'],
    ['重新計時後無法復原，本次的計時紀錄不會保留。', ['重新計時後無法復原，', '本次的計時紀錄不會保留。'], '重新計時：「本次的計時紀錄」不拆開'],
    ['刪除後無法復原。這支豆子的 3 筆沖煮紀錄會一併刪除。', ['刪除後無法復原。', '這支豆子的 3 筆沖煮紀錄會一併刪除。'], '中間的空格不算斷點'],
    ['刪除後無法復原。', ['刪除後無法復原。'], '一句是一段'],
    ['沒有標點', ['沒有標點'], '沒有標點是一段'],
    ['甲、乙；丙：丁？戊！', ['甲、', '乙；', '丙：', '丁？', '戊！'], '六種標點都可斷'],
    ['他說「好。」然後走了', ['他說「好。」', '然後走了'], '標點後面的右引號跟著前一段'],
    ['', [], '空字串沒有段'],
  ]
  for (const [text, expected, label] of cases) {
    const got = clauseSegments(text)
    r.check(same(got, expected), `${label}：${JSON.stringify(got)}`)
  }

  r.section('反例：不在標點的地方切')
  r.check(clauseSegments('分段會一併刪除').length === 1, '詞中間不切')
  r.check(clauseSegments('A.B,C').length === 1, '半形的句點、逗號不切（內文是中文標點）')
  r.check(clauseSegments('甲，乙').join('') === '甲，乙', '切完接回來和原文一樣')

  return r.finish()
}
