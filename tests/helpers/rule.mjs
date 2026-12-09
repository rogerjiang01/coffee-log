// 結構檢查共用的「違規清單減掉例外清單」（2026-12-01）。
//
// 例外要寫齊：file、match（比對違規內容）、count（這一條放行幾處）、reason、date、spec（對應的《03》或《04》章節）。
// 還沒有規範依據、等使用者決定的加 pending: true。
//   - 數量對不上就失敗：多一處同樣的寫法不會被舊的例外順便放行
//   - 違規已經修掉、例外還留著也失敗：清單不會長出沒有人記得的條目

const DATE = /^20\d\d-\d\d-\d\d$/

/** 沒有被例外放行的違規，以及有問題的例外 */
export function applyExceptions(hits, exceptions) {
  const used = exceptions.map(() => 0)
  const violations = hits.filter((hit) => {
    const index = exceptions.findIndex(ex => ex.file === hit.file && ex.match.test(hit.text))
    if (index >= 0) used[index]++
    return index < 0
  })
  const badExceptions = exceptions.flatMap((ex, i) => {
    const problems = []
    if (!ex.file || !ex.reason || !DATE.test(ex.date ?? '') || !/《0[34]》/.test(ex.spec ?? '')) problems.push('file、reason、date、spec（《03》或《04》的章節）沒有寫齊')
    if (used[i] !== ex.count) problems.push(used[i] === 0 ? '已經沒有這個寫法，請刪掉這一條' : `放行 ${ex.count} 處，找到 ${used[i]} 處：多出來的要先對照 ${ex.spec}`)
    return problems.map(problem => `${ex.file}：${problem}`)
  })
  return { violations, badExceptions }
}

export const where = hit => `${hit.file}:${hit.line}「${hit.show ?? hit.text}」`

/** rule：一句話的規則；spec：哪一條；fix：怎麼改 */
export function checkRule(r, { rule, spec, fix, hits, exceptions }) {
  const { violations, badExceptions } = applyExceptions(hits, exceptions)
  r.check(violations.length === 0, violations.length
    ? `違反${spec}：${rule}。改法：${fix}。出現在 ${violations.map(where).join('、')}`
    : `${rule}（${spec}）`)
  r.check(badExceptions.length === 0, badExceptions.length ? `例外清單有問題：${badExceptions.join('；')}` : `例外清單 ${exceptions.length} 條，都寫齊而且都還用得到`)
  for (const ex of exceptions) {
    if (ex.pending) console.log(`    ⚠ 待決定（${ex.date}）：${ex.file}，${ex.reason}（${ex.spec}）`)
  }
}

/** 反例：這段內容一定要被抓到 */
export const mustCatch = (r, hits, label) => r.check(hits.length > 0, `反例會被擋下：${label}`)
/** 正例：這段內容不能被誤判 */
export const mustPass = (r, hits, label) => r.check(hits.length === 0, `不誤判：${label}${hits.length ? `（誤判成 ${hits.map(where).join('、')}）` : ''}`)

/** 例外清單本身的反例：多一處、過期、沒寫齊都要被抓到 */
export function checkExceptionGuard(r, exception) {
  const hit = { file: exception.file, line: 1, text: exception.sample }
  const { sample, ...ex } = exception
  const one = { ...ex, count: 1 }
  r.check(applyExceptions([hit], [one]).badExceptions.length === 0, '例外剛好用到：通過')
  r.check(applyExceptions([hit, hit], [one]).badExceptions.length === 1, '反例會被擋下：同一個檔案多一處同樣的寫法')
  r.check(applyExceptions([], [one]).badExceptions.length === 1, '反例會被擋下：違規已經不在、例外還留著')
  r.check(applyExceptions([hit], [{ ...one, spec: undefined }]).badExceptions.length === 1, '反例會被擋下：例外沒寫章節')
  r.check(applyExceptions([{ ...hit, file: '別的檔案.vue' }], [one]).violations.length === 1, '反例會被擋下：同樣的寫法出現在別的檔案')
}
