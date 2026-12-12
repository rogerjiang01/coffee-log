// 拍豆袋自動填欄位：用真的模型跑伺服器端的判讀（server/utils/beanPhotoRead.ts），看每張照片回傳什麼。
// 走的是和 POST /api/bean-photo/read 同一段程式（照片檢查 → Haiku → 對應選項 → 手寫的提示），
// 只有兩處不同：不檢查登入，選項從 migration 建出來的本機資料庫讀（系統內建的部分，不連正式庫）。
// 要金鑰、會花錢（一張約 NT$0.04），不在 pnpm test 裡。
//
//   node --experimental-strip-types scripts/bean-photo-read/try.mjs <照片或資料夾>… [--together]
//
// --together：所有照片當成同一包豆子的不同面，一次送出（正面＋背面）。沒有的話一張一張送。
// --history <json>：假裝這位使用者填過的豆子（最近的在前），[{ "region": "…", "roaster": "…", "country": "哥倫比亞" }]。
//   用來試產區與店名的比對；沒給就是沒填過。風味標籤用系統內建的。
// 照片要先縮小（長邊 1568px 以內、加起來 4 MB 以內），和前端送出去的一樣；這支不幫你縮。
// 金鑰只從環境變數 LAETA_ANTHROPIC_KEY 讀，不寫進任何輸出。
// 輸出在 tmp-screenshots/bean-photo-read/<時間>/results.json（已經在 .gitignore），照片不複製過去。
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createDatabase } from '../../tests/helpers/pg.mjs'
import { buildHistory, checkPhotos, readBeanPhotos } from '../../server/utils/beanPhotoRead.ts'
import { claudeModelCall, KEY_ENV, MODEL_PRICE, readApiKey } from '../../server/utils/beanPhotoReadClaude.ts'

const ROOT = path.resolve(import.meta.dirname, '../..')
const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { together: { type: 'boolean', default: false }, history: { type: 'string' } } })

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
  flavorTags: await rows('select name, category, user_id from flavor_tags order by sort_order'),
}
const pastBeans = args.history ? JSON.parse(fs.readFileSync(path.resolve(args.history), 'utf8')) : []
options.history = buildHistory(
  pastBeans.map(b => ({ region: b.region ?? null, roaster: b.roaster ?? null, country_id: options.countries.find(c => c.name_zh === b.country)?.id ?? null })),
  options.countries,
)
console.log(`填過的豆子 ${pastBeans.length} 支 → 產區 ${options.history.regions.length}、店名 ${options.history.roasters.length}；風味標籤 ${options.flavorTags.length}`)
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
  const costUsd = calls.reduce((sum, c) => sum + (c.inputTokens * MODEL_PRICE.input + c.outputTokens * MODEL_PRICE.output) / 1e6, 0)
  results.push({ photos: label, status: result.status, ms, costUsd, calls, body: result.body })

  const head = `${label}  ${(ms / 1000).toFixed(1)} 秒  $${costUsd.toFixed(4)}`
  if ('error' in result.body) {
    console.log(`${head}\n  ${result.status} ${result.body.error.reason}：${result.body.error.message}\n`)
    continue
  }
  const f = result.body.fields
  const pick = p => (p ? `${p.name}${p.id ? '' : '（新增）'}` : '—')
  console.log(`${head}
  豆名　${f.name ?? '—'}｜咖啡店名　${f.roaster ?? '—'}
  烘焙日期　${f.roast_date ?? '—'}${f.roast_date_options.length > 1 ? `（選項：${f.roast_date_options.join('、')}）` : ''}｜烘焙度　${f.roast_level ?? '—'}
  類型　${f.bean_type === 'blend' ? '配方' : '單品'}｜產地 ${f.origins.length} 組
${f.origins.map((o, i) => `  產地 ${i + 1}　產國 ${names.country[o.country_id] ?? '—'}｜產區 ${o.region ?? '—'}｜處理法 ${pick(o.processing_method)}｜品種 ${pick(o.variety)}｜莊園 ${o.estate ?? '—'}`).join('\n') || '  產地　—'}
  官方風味描述　${f.official_notes ?? '—'}
  提示　${result.body.warning ?? '—'}
`)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const outDir = path.join(ROOT, 'tmp-screenshots/bean-photo-read', stamp)
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ results }, null, 2))
const total = results.reduce((s, r) => s + (r.costUsd ?? 0), 0)
console.log(`合計 $${total.toFixed(4)}（約 NT$${(total * 32).toFixed(1)}）\n輸出：${path.relative(ROOT, outDir)}/results.json`)
