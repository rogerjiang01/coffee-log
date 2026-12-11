// 給三個模型的同一份指示與輸出格式。欄位照《01》§3.4 的豆子表單順序、名稱照《04》詞彙表。
import { ROAST_LEVELS } from './options.mjs'

// 改了指示就把版本加一，結果檔會記下來，前後才比得出差別。
// v1：烘焙日期只收明確標示的。v2：標籤上唯一的日期（Date／沒有標示）也算，民國年換算成西元年。
export const PROMPT_VERSION = 2

const nullable = schema => ({ anyOf: [schema, { type: 'null' }] })

export function buildSchema(options) {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'name', 'roaster', 'roast_date', 'roast_level', 'country', 'region',
      'processing_method', 'processing_unlisted', 'variety', 'variety_unlisted', 'official_notes',
    ],
    properties: {
      name: nullable({ type: 'string' }),
      roaster: nullable({ type: 'string' }),
      roast_date: nullable({ type: 'string', description: 'YYYY-MM-DD' }),
      roast_level: nullable({ type: 'string', enum: ROAST_LEVELS }),
      country: nullable({ type: 'string', enum: options.countries.map(c => c.name_zh) }),
      region: nullable({ type: 'string' }),
      processing_method: nullable({ type: 'string', enum: options.processing.map(p => p.name) }),
      processing_unlisted: nullable({ type: 'string' }),
      variety: nullable({ type: 'string', enum: options.varieties.map(v => v.name) }),
      variety_unlisted: nullable({ type: 'string' }),
      official_notes: nullable({ type: 'string' }),
    },
  }
}

const list = items => items.map(i => (i.aliases?.length ? `${i.name}（也寫作：${i.aliases.join('、')}）` : i.name)).join('\n')

export function buildPrompt(options) {
  return `這是一張咖啡豆袋的照片。請讀出豆袋上印的資訊，填進一張豆子表單，以 JSON 回答。

最重要的規則：只填照片上看得到的東西。讀不出來、看不清楚、袋子上沒寫的欄位一律填 null，不要猜、不要用常識補（例如不要因為是衣索比亞就填水洗）。

欄位：
- name（豆名）：這支豆子的名稱，通常是產國＋產區／莊園／批次，例如「哥倫比亞 艾爾米德斯」或「Ethiopia Guji Hambela」。照袋上印的寫，不要翻譯；袋上有中文就用中文，簡體字轉成繁體字。
- roaster（咖啡店名）：烘這支豆子的店或品牌名稱，照袋上印的寫。
- roast_date（烘焙日期）：YYYY-MM-DD。這些情況要填：袋上標示是烘焙日（「烘焙日」「Roasted on」「Roast date」「焙煎日」）；或是標籤上只有一個日期，標示是「Date」「日期」或沒有標示（台灣的烘豆店常把烘焙日寫在標籤上，手寫的也是）。有兩個以上沒有標示的日期、或日期標示的是賞味期限／有效期限／包裝日，填 null。台灣常用民國年：年份是 2 到 3 位數時（例如 115.08.13、115.9/28）加 1911（115 年 → 2026 年）。年份沒寫、或字看不清楚，填 null。
- roast_level（烘焙度）：只能是 ${ROAST_LEVELS.join('、')} 其中一個。袋上有寫烘焙度（文字或刻度標記）才填。Light＝淺焙、Medium Light＝中淺焙、Medium＝中焙、Medium Dark＝中深焙、Dark＝深焙；中文「淺烘焙」「淺度烘焙」＝淺焙，其他級數同理；日文「浅煎り」＝淺焙、「中煎り」＝中焙、「深煎り」＝深焙；介於兩級之間選比較接近的那一個。
- country（產國）：只能從產國清單裡選，用清單上的中文名稱。
- region（產區）：產國以下的地區、莊園、合作社、處理廠等，照袋上印的寫（不要翻譯），多個用空格分開。
- processing_method（處理法）：只能從處理法清單裡選。袋上的處理法不在清單裡（也不是清單裡某一項的別名），processing_method 填 null，把袋上的原文填進 processing_unlisted；在清單裡的話 processing_unlisted 填 null。
- variety（品種）：只能從品種清單裡選。袋上有好幾個品種、或品種不在清單裡，variety 填 null，把袋上的原文填進 variety_unlisted（多個品種用「、」分開）；只有一個而且在清單裡的話 variety_unlisted 填 null。
- official_notes（官方風味描述）：袋上印的風味描述，原文照抄（中文、英文、日文都照原文，簡體字轉成繁體字）；有好幾種語言時，優先抄中文，沒有中文再抄英文。

產國清單：
${options.countries.map(c => `${c.name_zh}（${c.name_en}）`).join('、')}

處理法清單：
${list(options.processing)}

品種清單：
${list(options.varieties)}`
}
