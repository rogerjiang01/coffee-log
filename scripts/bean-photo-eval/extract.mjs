// 拍豆袋自動填欄位：把每張豆袋照片交給三個模型判讀，記下每一個欄位、花的時間與 token。
// 只在本機（或雲端 thread）手動跑，不在 pnpm test 裡，不改 app。
//
//   cd scripts/bean-photo-eval && npm install   # 第一次
//   node scripts/bean-photo-eval/extract.mjs [--photos tmp-screenshots/bean-photos] [--models haiku,sonnet,gemini] [--repeat 1]
//
// 金鑰只從環境變數讀：LAETA_ANTHROPIC_KEY、LAETA_GEMINI_KEY。不寫進任何輸出。
// 照片放在 tmp-screenshots/bean-photos/（已經在 .gitignore），不進版本庫。
// 輸出在 tmp-screenshots/bean-photo-eval/<時間>/results.json，給 score.mjs 算準確率。
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import Anthropic from '@anthropic-ai/sdk'
import { GoogleGenAI } from '@google/genai'
import { loadOptions } from './options.mjs'
import { buildPrompt, buildSchema, PROMPT_VERSION } from './prompt.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')

// 價格：每 100 萬 token 的美元。Claude 是 Anthropic 官方價目（2026-11 版）；
// Gemini 3.7 Flash 是 Google Cloud 價格頁寫的 2026-12-31 前的價格（2027-01-01 起是 1.5／7.5）。
export const MODELS = {
  haiku: { provider: 'anthropic', id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', input: 0.10, output: 0.50 },
  sonnet: { provider: 'anthropic', id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', input: 2.00, output: 10.00 },
  gemini: { provider: 'google', id: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash', input: 0.75, output: 3.75 },
}

const { values: args } = parseArgs({
  options: {
    photos: { type: 'string', default: 'tmp-screenshots/bean-photos' },
    models: { type: 'string', default: 'haiku,sonnet,gemini' },
    repeat: { type: 'string', default: '1' },
    effort: { type: 'string', default: 'medium' },
  },
})

const anthropicKey = process.env.LAETA_ANTHROPIC_KEY
const geminiKey = process.env.LAETA_GEMINI_KEY
const anthropic = anthropicKey ? new Anthropic({ apiKey: anthropicKey }) : null
const google = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : null

// 錯誤訊息寫進輸出之前把金鑰遮掉（以防 SDK 把網址或標頭帶進訊息）
const redact = text => [anthropicKey, geminiKey].filter(Boolean).reduce((t, k) => t.split(k).join('***'), text)

const mediaType = file => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic' })[path.extname(file).toLowerCase()]

async function callAnthropic(model, prompt, schema, image, type) {
  if (!anthropic) throw new Error('沒有設定 LAETA_ANTHROPIC_KEY')
  const response = await anthropic.messages.create({
    model: model.id,
    max_tokens: 16000,
    output_config: { effort: args.effort, format: { type: 'json_schema', schema } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: type, data: image.toString('base64') } },
        { type: 'text', text: prompt },
      ],
    }],
  })
  if (response.stop_reason !== 'end_turn') throw new Error(`stop_reason ${response.stop_reason}`)
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('')
  return {
    servedBy: response.model,
    fields: JSON.parse(text),
    inputTokens: response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0),
    outputTokens: response.usage.output_tokens,
  }
}

async function callGoogle(model, prompt, schema, image, type) {
  if (!google) throw new Error('沒有設定 LAETA_GEMINI_KEY')
  const response = await google.models.generateContent({
    model: model.id,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: type, data: image.toString('base64') } }, { text: prompt }] }],
    config: { responseMimeType: 'application/json', responseJsonSchema: schema },
  })
  const usage = response.usageMetadata ?? {}
  return {
    // 實際回答的模型版本（免費額度的錯誤訊息曾經寫成別的型號，記下來才查得到）
    servedBy: response.modelVersion,
    fields: JSON.parse(response.text),
    inputTokens: usage.promptTokenCount ?? 0,
    // 思考的 token 按輸出計價
    outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  }
}

async function main() {
  const options = await loadOptions()
  const prompt = buildPrompt(options)
  const schema = buildSchema(options)
  const photoDir = path.resolve(ROOT, args.photos)
  const photos = fs.readdirSync(photoDir).filter(f => mediaType(f)).sort()
  const models = args.models.split(',').map(k => ({ key: k, ...MODELS[k] }))
  if (models.some(m => !m.id)) throw new Error(`不認得的模型：${args.models}（可以用 ${Object.keys(MODELS).join(', ')}）`)

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outDir = path.join(ROOT, 'tmp-screenshots/bean-photo-eval', stamp)
  fs.mkdirSync(outDir, { recursive: true })
  const results = []

  for (const photo of photos) {
    const image = fs.readFileSync(path.join(photoDir, photo))
    for (const model of models) {
      for (let run = 1; run <= Number(args.repeat); run++) {
        const started = performance.now()
        const entry = { photo, model: model.key, run }
        try {
          const call = model.provider === 'anthropic' ? callAnthropic : callGoogle
          const r = await call(model, prompt, schema, image, mediaType(photo))
          entry.ms = Math.round(performance.now() - started)
          entry.servedBy = r.servedBy
          entry.fields = r.fields
          entry.inputTokens = r.inputTokens
          entry.outputTokens = r.outputTokens
          entry.costUsd = (r.inputTokens * model.input + r.outputTokens * model.output) / 1e6
        }
        catch (error) {
          entry.ms = Math.round(performance.now() - started)
          entry.error = redact(String(error.message ?? error)).slice(0, 600)
        }
        results.push(entry)
        console.log(`${photo}  ${model.label.padEnd(18)} ${entry.error ? `失敗：${entry.error}` : `${(entry.ms / 1000).toFixed(1)} 秒  $${entry.costUsd.toFixed(5)}  ${entry.fields.name ?? '（沒有豆名）'}`}`)
      }
    }
  }

  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ promptVersion: PROMPT_VERSION, models: MODELS, effort: args.effort, photos, results }, null, 2))
  console.log(`\n輸出：${path.relative(ROOT, outDir)}/results.json`)
}

await main()
