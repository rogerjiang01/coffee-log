// 拍豆袋自動填欄位：用真的模型跑伺服器端的判讀（server/utils/beanPhotoRead.ts），看每張照片回傳什麼。
// 走的是和 POST /api/bean-photo/read 同一段程式（照片檢查 → Haiku → 手寫改 Sonnet → 對應選項），
// 只有兩處不同：不檢查登入，選項從 migration 建出來的本機資料庫讀（系統內建的部分，不連正式庫）。
// 要金鑰、會花錢（一張約 NT$0.04，手寫的約 NT$0.6），不在 pnpm test 裡。
//
//   node --experimental-strip-types scripts/bean-photo-read/try.mjs <照片或資料夾>… [--together]
//
// --together：所有照片當成同一包豆子的不同面，一次送出（正面＋背面）。沒有的話一張一張送。
// 照片要先縮小（長邊 1568px 以內、加起來 4 MB 以內），和前端送出去的一樣；這支不幫你縮。
// 金鑰只從環境變數 LAETA_ANTHROPIC_KEY 讀，不寫進任何輸出。
// 輸出在 tmp-screenshots/bean-photo-read/<時間>/results.json（已經在 .gitignore），照片不複製過去。
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createDatabase } from '../../tests/helpers/pg.mjs'
import { checkPhotos, readBeanPhotos } from '../../server/utils/beanPhotoRead.ts'
import { claudeModelCall, KEY_ENV, MODEL_PRICES, readApiKey } from '../../server/utils/beanPhotoReadClaude.ts'

const ROOT = path.resolve(import.meta.dirname, '../..')
const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { together: { type: 'boolean', default: false } } })

const apiKey = readApiKey()
if (!apiKey) throw new Error(`沒有設定 ${KEY_ENV}`)
if (!positionals.length) throw new Error('要給照片或資料夾')

const files = positionals.flatMap((p) => {
  const full = path.resolve(p)
  return fs.statSync(full).isDirectory()
    ? fs.readdirSync(full).filter(f => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort().map(f => path.join(full, f))
    : [full]
})
const groups = args.together ? [files] : files.map(f => [f])

const { rows } = await createDatabase()
const options = {
  countries: await rows('select id, name_zh, name_en from countries order by sort_order, name_zh'),
  processing: await rows('select id, name, aliases, user_id from processing_methods order by sort_order'),
  varieties: await rows('select id, name, aliases, user_id from varieties order by sort_order'),
}
const names = {
  country: Object.fromEntries(options.countries.map(c => [c.id, c.name_zh])),
}

const results = []
for (const group of groups) {
  const label = group.map(f => path.basename(f)).join(' + ')
  const checked = checkPhotos(group.map(f => ({ bytes: new Uint8Array(fs.readFileSync(f)) })))
  if ('reason' in checked) {
    console.log(`${label}  照片沒過檢查：${checked.reason}`)
    results.push({ photos: label, error: checked.reason })
    continue
  }
  const calls = []
  const started = performance.now()
  const result = await readBeanPhotos(checked.photos, options, claudeModelCall(apiKey, record => calls.push(record)))
  const ms = Math.round(performance.now() - started)
  const costUsd = calls.reduce((sum, c) => sum + (c.inputTokens * MODEL_PRICES[c.model].input + c.outputTokens * MODEL_PRICES[c.model].output) / 1e6, 0)
  results.push({ photos: label, status: result.status, model: result.model, ms, costUsd, calls, body: result.body })

  const head = `${label}  ${(ms / 1000).toFixed(1)} 秒  $${costUsd.toFixed(4)}  ${calls.map(c => c.model).join(' → ')}`
  if ('error' in result.body) {
    console.log(`${head}\n  ${result.status} ${result.body.error.reason}：${result.body.error.message}\n`)
    continue
  }
  const f = result.body.fields
  const pick = p => (p ? `${p.name}${p.id ? '' : '（新增）'}` : '—')
  console.log(`${head}
  豆名　${f.name ?? '—'}｜咖啡店名　${f.roaster ?? '—'}
  烘焙日期　${f.roast_date ?? '—'}${f.roast_date_options.length > 1 ? `（選項：${f.roast_date_options.join('、')}）` : ''}｜烘焙度　${f.roast_level ?? '—'}
  產國　${names.country[f.country_id] ?? '—'}｜產區　${f.region ?? '—'}
  處理法　${pick(f.processing_method)}｜品種　${pick(f.variety)}
  官方風味描述　${f.official_notes ?? '—'}
`)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const outDir = path.join(ROOT, 'tmp-screenshots/bean-photo-read', stamp)
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ results }, null, 2))
const total = results.reduce((s, r) => s + (r.costUsd ?? 0), 0)
console.log(`合計 $${total.toFixed(4)}（約 NT$${(total * 32).toFixed(1)}）\n輸出：${path.relative(ROOT, outDir)}/results.json`)
