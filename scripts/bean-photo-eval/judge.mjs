// 單一欄位的判定：對、錯、漏、多填、都空。score.mjs 用。
export const FIELDS = ['name', 'roaster', 'roast_date', 'roast_level', 'country', 'region', 'processing', 'variety', 'official_notes']

// 忽略大小寫、全半形、空白與標點
export const normalize = s => (s ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')

const bigrams = s => new Set([...s].slice(0, -1).map((c, i) => c + s[i + 1]))
function dice(a, b) {
  const A = bigrams(a), B = bigrams(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const x of A) if (B.has(x)) hit++
  return (2 * hit) / (A.size + B.size)
}

// 文字欄位：一樣、或一邊包含另一邊（「艾爾宮山」對「艾爾宮山 Hills Maoono」）算對。
// 風味描述另外接受字元相似度 ≥ 0.7（同一段文字，標點或斷行不同）。
export function sameText(truth, got, { fuzzy = false } = {}) {
  const t = normalize(truth), g = normalize(got)
  if (!t || !g) return false
  if (t === g) return true
  if (Math.min(t.length, g.length) >= 2 && (t.includes(g) || g.includes(t))) return true
  return fuzzy && dice(t, g) >= 0.7
}

function pick(field, truth, fields) {
  switch (field) {
    case 'processing': return [truth.processing_method, fields.processing_method ?? fields.processing_unlisted]
    case 'variety': return [truth.variety, fields.variety ?? fields.variety_unlisted]
    default: return [truth[field], fields[field]]
  }
}

// 處理法也要完全一致：「水洗」包含在「全水洗」裡，但兩者是不同的處理法
const EXACT = new Set(['roast_date', 'roast_level', 'country', 'processing'])

export function judge(field, truth, fields) {
  const [t, g] = pick(field, truth, fields)
  const has = v => v !== null && v !== undefined && String(v).trim() !== ''
  let verdict
  if (!has(t) && !has(g)) verdict = '都空'
  else if (!has(t)) verdict = '多填'
  else if (!has(g)) verdict = '漏'
  else if (EXACT.has(field)) verdict = normalize(t) === normalize(g) ? '對' : '錯'
  else verdict = sameText(t, g, { fuzzy: field === 'official_notes' }) ? '對' : '錯'
  return { verdict, truth: t, got: has(g) ? g : null }
}
