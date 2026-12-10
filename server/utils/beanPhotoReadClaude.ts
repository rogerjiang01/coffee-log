// server/utils/beanPhotoRead.ts 的模型呼叫：Anthropic 的 Messages API，結構化輸出（output_config.format）。
//
// **金鑰只從環境變數 LAETA_ANTHROPIC_KEY 讀**，本機、雲端與正式環境（Vercel）同一個名字。
// 這個檔案在 server/ 底下，只會打包進伺服器端。金鑰不寫進任何回應、記錄或錯誤訊息。
// 刻意不用 SDK 預設的 ANTHROPIC_API_KEY：那個名字太通用，機器上別的工具設的金鑰會被悄悄拿來用。

import Anthropic from '@anthropic-ai/sdk'
import type { ModelCall, ModelKey } from './beanPhotoRead.ts'

export const KEY_ENV = 'LAETA_ANTHROPIC_KEY'

/**
 * 每次呼叫時才從環境變數讀（不走 runtimeConfig：那會在建置時把值寫進產物）。
 * 專案沒有裝 Node 的型別，所以經 globalThis 取 process
 */
export function readApiKey(): string | null {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.[KEY_ENV] || null
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** 模型 ID 照 Anthropic 官方的模型表（2026-11） */
export const MODEL_IDS: Record<ModelKey, string> = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
}

/** 每 100 萬 token 的美元（官方價目，2026-11）。只給試跑腳本算成本 */
export const MODEL_PRICES: Record<ModelKey, { input: number, output: number }> = {
  haiku: { input: 0.10, output: 0.50 },
  sonnet: { input: 2.00, output: 10.00 },
}

/**
 * 單次呼叫的上限。前端 10 秒沒結果會問使用者要不要繼續等，所以這裡不必很短；
 * 但也不能無限等：Vercel 的 function 有執行時間上限，到了會被直接切斷、前端拿不到白話的原因
 */
const TIMEOUT_MS = 30_000

export interface CallRecord {
  model: ModelKey
  ms: number
  inputTokens: number
  outputTokens: number
}

export function claudeModelCall(apiKey: string, onCall?: (record: CallRecord) => void): ModelCall {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1 })
  return async (model, { prompt, schema, photos }) => {
    const started = Date.now()
    try {
      const response = await client.messages.create({
        model: MODEL_IDS[model],
        max_tokens: 16000,
        // 驗證時用的就是 medium（Haiku 的預設也是 medium；Sonnet 的預設是 high，明寫才一致）
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: schema as Record<string, unknown> } },
        messages: [{
          role: 'user',
          content: [
            ...photos.map(photo => ({
              type: 'image' as const,
              source: { type: 'base64' as const, media_type: photo.type, data: toBase64(photo.bytes) },
            })),
            { type: 'text' as const, text: prompt },
          ],
        }],
      })
      onCall?.({
        model,
        ms: Date.now() - started,
        inputTokens: response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens,
      })
      if (response.stop_reason === 'refusal') return { ok: false, reason: 'refused' }
      if (response.stop_reason !== 'end_turn') return { ok: false, reason: 'invalid' }
      const text = response.content.flatMap(block => (block.type === 'text' ? [block.text] : [])).join('')
      try {
        return { ok: true, output: JSON.parse(text) }
      }
      catch {
        return { ok: false, reason: 'invalid' }
      }
    }
    catch (error) {
      // 只記類別與狀態碼，不記訊息內容
      const status = error instanceof Anthropic.APIError ? error.status ?? '-' : '-'
      console.error(`[bean-photo-read] ${MODEL_IDS[model]} 呼叫失敗：${error instanceof Error ? error.constructor.name : typeof error} ${status}`)
      // 照片本身有問題（例如尺寸超過上限）是 400：再試一次也一樣，當成讀不出來
      if (error instanceof Anthropic.BadRequestError) return { ok: false, reason: 'invalid' }
      // 其餘：連不上、超時、過載（529）、限流（429）、金鑰無效（401、403）、服務出錯（5xx）
      return { ok: false, reason: 'unavailable' }
    }
  }
}
