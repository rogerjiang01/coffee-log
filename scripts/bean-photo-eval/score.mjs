// 拿 extract.mjs 的結果和正確答案（從 Supabase 匯出的 CSV）比對，寫出 report.md。
//
//   node scripts/bean-photo-eval/score.mjs --truth <csv> --photos <photos.json> <results.json> [<results.json> …]
//
// photos.json：{ "照片檔名": "豆子的 id" }，照片和資料列的配對由人決定，不讓程式猜。
// --notes notes.json（選填）：{ "照片檔名": { "notOnPhoto": ["roast_date", …], "differs": { "region": "說明" } } }
//   notOnPhoto：正確答案有值、但照片上根本沒有的欄位（例如你另外記的烘焙日期）。模型留空不算漏；模型填了算「猜」。
//   differs：照片上有，但正確答案不是照袋上抄的（翻成中文、另外取的）。不算進準確率，另外列出來。
// 正確答案與輸出都在 tmp-screenshots/（已經在 .gitignore），使用者的資料不進版本庫。
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { judge, FIELDS } from './judge.mjs'

const { values: args, positionals } = parseArgs({
  options: { truth: { type: 'string' }, photos: { type: 'string' }, notes: { type: 'string' }, out: { type: 'string' } },
  allowPositionals: true,
})

function parseCsv(text) {
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    }
    else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(v => v !== '')) rows.push(row)
      row = []
    }
    else cell += c
  }
  row.push(cell)
  if (row.some(v => v !== '')) rows.push(row)
  const [header, ...body] = rows
  // Supabase 匯出的空值是字串 null
  return body.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] === 'null' || r[i] === '' ? null : r[i]])))
}

const truthById = Object.fromEntries(parseCsv(fs.readFileSync(args.truth, 'utf8')).map(r => [r.id, r]))
const photoToBean = JSON.parse(fs.readFileSync(args.photos, 'utf8'))
const notes = args.notes ? JSON.parse(fs.readFileSync(args.notes, 'utf8')) : {}
const runs = positionals.map(p => JSON.parse(fs.readFileSync(p, 'utf8')))
const MODELS = runs[0].models
const results = runs.flatMap(r => r.results).filter(r => photoToBean[r.photo])

const LABEL = { name: '豆名', roaster: '咖啡店名', roast_date: '烘焙日期', roast_level: '烘焙度', country: '產國', region: '產區', processing: '處理法', variety: '品種', official_notes: '官方風味描述' }
const modelKeys = Object.keys(MODELS).filter(k => results.some(r => r.model === k))
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—')

// 逐筆判定
const judged = results.map(r => {
  const truth = truthById[photoToBean[r.photo]]
  if (!truth) throw new Error(`photos.json 的 ${r.photo} 對到的 id 不在 CSV 裡`)
  const note = notes[r.photo] ?? {}
  const withNote = (f, v) => {
    if (note.notOnPhoto?.includes(f) && ['漏', '對', '錯'].includes(v.verdict)) return { ...v, verdict: v.got === null ? '照片上沒有' : '猜' }
    if (note.differs?.[f] && ['對', '錯', '漏'].includes(v.verdict)) return { ...v, verdict: v.verdict === '對' ? '對' : '寫法不同', why: note.differs[f] }
    return v
  }
  return { ...r, truth, verdicts: r.error ? null : Object.fromEntries(FIELDS.map(f => [f, withNote(f, judge(f, truth, r.fields))])) }
})

const lines = []
const w = s => lines.push(s)
w('# 拍豆袋自動填欄位：準確度驗證')
w('')
w(`指示版本 v${runs[0].promptVersion ?? 1}；照片 ${Object.keys(photoToBean).length} 張；每個模型每張照片跑 ${Math.round(results.length / modelKeys.length / Object.keys(photoToBean).length)} 次；Claude 的 effort：${runs[0].effort}。`)
w('')
w('判定：**對**＝和正確答案一致（文字欄位忽略大小寫、空白與標點，一邊包含另一邊也算對）；**錯**＝填了不一樣的值；**漏**＝正確答案有值、模型留空；')
w('**多填**＝正確答案空著、模型有填（可能是你當初沒填、照片上其實有，**不算錯**，列在最後讓你看）；**都空**＝兩邊都空，不算進準確率。')
w('**照片上沒有**＝正確答案有值，但照片上看不到（例如另外記的烘焙日期），模型留空是對的做法，不算進準確率；**猜**＝照片上沒有、模型卻填了，算錯；')
w('**寫法不同**＝照片上有，但正確答案是翻譯或另外取的，不算進準確率，另外列出來。哪些欄位屬於這兩種是人看照片決定的（notes.json）。')
w('準確率＝對 ÷（對＋錯＋漏＋猜）。')
w('')
w('## 每個欄位的準確率')
w('')
w(`| 欄位 | ${modelKeys.map(k => MODELS[k].label).join(' | ')} |`)
w(`|---|${modelKeys.map(() => '---').join('|')}|`)
for (const f of FIELDS) {
  const cells = modelKeys.map(k => {
    const vs = judged.filter(j => j.model === k && j.verdicts).map(j => j.verdicts[f].verdict)
    const has = vs.filter(v => ['對', '錯', '漏', '猜'].includes(v)).length
    const ok = vs.filter(v => v === '對').length
    const guess = vs.filter(v => v === '猜').length
    const wrong = vs.filter(v => v === '錯').length
    const miss = vs.filter(v => v === '漏').length
    const extra = vs.filter(v => v === '多填').length
    return `${pct(ok, has)}（${ok}/${has}${wrong ? `，錯 ${wrong}` : ''}${miss ? `，漏 ${miss}` : ''}${guess ? `，猜 ${guess}` : ''}${extra ? `，多填 ${extra}` : ''}）`
  })
  w(`| ${LABEL[f]} | ${cells.join(' | ')} |`)
}
const total = k => {
  const vs = judged.filter(j => j.model === k && j.verdicts).flatMap(j => FIELDS.filter(f => f !== 'name').map(f => j.verdicts[f].verdict))
  const has = vs.filter(v => ['對', '錯', '漏', '猜'].includes(v)).length
  return `${pct(vs.filter(v => v === '對').length, has)}（${vs.filter(v => v === '對').length}/${has}）`
}
w(`| **合計（不含豆名）** | ${modelKeys.map(total).join(' | ')} |`)
w('')
w('豆名是你自己取的（例如「哥倫比亞日曬」），不是袋上印的字，比對結果只當參考，所以不算進合計。')
w('')

w('## 每張照片的成本與時間')
w('')
w('| 模型 | 平均成本 | 平均時間 | 最快 | 最慢 | 失敗 |')
w('|---|---|---|---|---|---|')
for (const k of modelKeys) {
  const ok = judged.filter(j => j.model === k && !j.error)
  const ms = ok.map(j => j.ms).sort((a, b) => a - b)
  const avg = a => a.reduce((s, x) => s + x, 0) / (a.length || 1)
  w(`| ${MODELS[k].label} | $${avg(ok.map(j => j.costUsd)).toFixed(4)}（約 NT$${(avg(ok.map(j => j.costUsd)) * 32).toFixed(2)}） | ${(avg(ms) / 1000).toFixed(1)} 秒 | ${(ms[0] / 1000).toFixed(1)} 秒 | ${(ms.at(-1) / 1000).toFixed(1)} 秒 | ${judged.filter(j => j.model === k && j.error).length} |`)
}
w('')
w('價格（每 100 萬 token，美元）：' + modelKeys.map(k => `${MODELS[k].label} 輸入 ${MODELS[k].input}／輸出 ${MODELS[k].output}`).join('；') + '。台幣用 1 美元＝32 元粗估。')
w('')

w('## 每張照片錯幾項')
w('')
w(`| 照片 | 正確答案的豆名 | ${modelKeys.map(k => MODELS[k].label).join(' | ')} |`)
w(`|---|---|${modelKeys.map(() => '---').join('|')}|`)
for (const photo of Object.keys(photoToBean)) {
  const truth = truthById[photoToBean[photo]]
  const cells = modelKeys.map(k => {
    const js = judged.filter(j => j.photo === photo && j.model === k && j.verdicts)
    const bad = js.flatMap(j => FIELDS.filter(f => f !== 'name' && ['錯', '漏', '猜'].includes(j.verdicts[f].verdict)).map(f => LABEL[f]))
    const counts = Object.entries(bad.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))
    return counts.length ? counts.map(([f, n]) => (js.length > 1 ? `${f}×${n}` : f)).join('、') : '全對'
  })
  w(`| ${photo} | ${truth.name} | ${cells.join(' | ')} |`)
}
w('')

w('## 錯與漏的明細')
w('')
for (const photo of Object.keys(photoToBean)) {
  const truth = truthById[photoToBean[photo]]
  const items = []
  for (const k of modelKeys) {
    for (const j of judged.filter(j => j.photo === photo && j.model === k)) {
      if (j.error) { items.push(`- ${MODELS[k].label} 第 ${j.run} 次：呼叫失敗（${j.error}）`); continue }
      for (const f of FIELDS) {
        const v = j.verdicts[f]
        if (f !== 'name' && ['錯', '漏', '猜'].includes(v.verdict)) items.push(`- ${MODELS[k].label}${j.run > 1 ? ` 第 ${j.run} 次` : ''}　${LABEL[f]}　${v.verdict}：正確「${v.truth}」，模型「${v.got ?? '（空）'}」`)
      }
    }
  }
  w(`### ${photo}（${truth.name}）`)
  w('')
  w(items.length ? [...new Set(items)].join('\n') : '- 沒有錯')
  w('')
}

w('## 寫法不同：正確答案不是照袋上抄的（不算進準確率）')
w('')
const differs = new Map()
for (const j of judged.filter(j => j.verdicts)) {
  for (const f of FIELDS) {
    const v = j.verdicts[f]
    if (v.verdict !== '寫法不同') continue
    const key = `${j.photo}｜${LABEL[f]}｜正確「${v.truth}」（${v.why}）`
    if (!differs.has(key)) differs.set(key, new Map())
    const byValue = differs.get(key)
    byValue.set(v.got, [...new Set([...(byValue.get(v.got) ?? []), MODELS[j.model].label])])
  }
}
for (const [key, byValue] of differs) w(`- ${key}：${[...byValue].map(([v, ms]) => `「${v ?? '（空）'}」（${ms.join('、')}）`).join('；')}`)
if (!differs.size) w('- 沒有')
w('')

w('## 多填：正確答案空著、模型有填（請你看照片判斷）')
w('')
const extras = new Map()
for (const j of judged.filter(j => j.verdicts)) {
  for (const f of FIELDS) {
    if (j.verdicts[f].verdict !== '多填') continue
    const key = `${j.photo}｜${LABEL[f]}`
    if (!extras.has(key)) extras.set(key, new Map())
    const byValue = extras.get(key)
    const val = j.verdicts[f].got
    byValue.set(val, [...new Set([...(byValue.get(val) ?? []), MODELS[j.model].label])])
  }
}
for (const [key, byValue] of extras) w(`- ${key}：${[...byValue].map(([v, ms]) => `「${v}」（${ms.join('、')}）`).join('；')}`)
if (!extras.size) w('- 沒有')
w('')

w('## 豆名對照（不算準確率）')
w('')
w(`| 照片 | 你取的豆名 | ${modelKeys.map(k => MODELS[k].label).join(' | ')} |`)
w(`|---|---|${modelKeys.map(() => '---').join('|')}|`)
for (const photo of Object.keys(photoToBean)) {
  const truth = truthById[photoToBean[photo]]
  const cells = modelKeys.map(k => [...new Set(judged.filter(j => j.photo === photo && j.model === k && j.fields).map(j => j.fields.name ?? '（空）'))].join(' ／ '))
  w(`| ${photo} | ${truth.name} | ${cells.join(' | ')} |`)
}

const out = args.out ?? path.join(path.dirname(positionals.at(-1)), 'report.md')
fs.writeFileSync(out, lines.join('\n') + '\n')
console.log(`輸出：${out}`)
