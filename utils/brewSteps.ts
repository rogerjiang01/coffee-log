// 分段注水（《01-資料庫規格》§3.6、《02-功能規格》§5 區塊三）。
//
// **介面填什麼就存什麼，沒有換算層。**
//   累積水量  160 g → cumulative_water = 160
//   停水時長  30 秒 → hold_seconds = 30
//
// 停留＝注完之後到下一注之前的**停水時長**，不含注水動作本身。
//
// **唯一的例外是悶蒸（第一段、step_type = 'bloom'）**（2026-12-25）：hold_seconds 是**悶蒸時間**，
// 從開始注水到下一段開始注水，含注水；pour_seconds 一律 null。同樣寫 15 秒，有人讀成停水、
// 有人讀成整段悶蒸，所以悶蒸只留一個時間（《01》§3.6）。介面填什麼照樣存什麼。
// 2026-12-25 以前碼錶把悶蒸拆成兩欄存，讀進來時由 withBloomTime 加起來，只有那一個地方。
//
// 舊版存的是累積時間點（time_offset），「停留」被定義成「這段開始注水到
// 下一段開始注水」的全部時間。那個定義要求使用者提供一個他不知道的數字
// ——注水花了幾秒——兩位實機測試者都填不出來（「我以為是下沖的時間」；
// 被告知定義之後仍然「不知道怎麼填」）。給水速率依器材與手法而異，
// 還有行動誤差，無法預期；能預期、也真的在被調整的是停水時長。
// **換算層與它的測試一起移除了，不要再加回來。**
//
// 最後一段不存停水時長（一律 null）：最後一注之後沒有下一注，「停水」
// 這件事不存在，剩下的只是等它滴完，那段時間由 total_time 記錄。
//
// hold_seconds 可為 NULL：沒記錄就是 NULL。舊版 NOT NULL 逼得「沒記錄」
// 與「停 0 秒」共用同一個值，才需要「全為 0 視為沒記錄」那個變通。

export type StepType = 'bloom' | 'pour' | 'stir' | 'wait'

/** 介面上的一段 */
export interface StepInput {
  stepType: StepType
  cumulativeWater: number | null
  /** 停水時長；悶蒸（第一段）是悶蒸時間 */
  holdSeconds: number | null
  /**
   * 注水秒數：這一段從開始注水到注完（brew_steps.pour_seconds，2026-12-14）。只有碼錶會填（utils/stopwatch.ts），
   * 介面上沒有輸入欄位，紀錄詳情、結算頁、比較、分享都不顯示。沒用碼錶是 null。
   * 和停水時長一樣原樣存、原樣讀，不換算；兩者是兩個欄位，不相加成「段落總歷時」。
   * 悶蒸例外：一律是 null，注水那幾秒算在悶蒸時間（holdSeconds）裡，見 withBloomTime
   */
  pourSeconds: number | null
  /** 自由文字備註。與 stepType 是兩件事：前者是結構化標記，後者是自由文字。 */
  note: string
}

/**
 * 攪拌標記已經從介面移除（2026-11-16，Laeta 改版第三批）：需要的話寫在備註。
 * 資料庫的 step_type 還留著 'stir'（清理用的 migration 等 redesign 上線時處理，見 CLAUDE.md），
 * 所以舊紀錄裡還讀得到。**withoutStir 是唯一決定「舊的攪拌段在新介面長什麼樣子」的地方**：
 * 載入表單（編輯、照這次再沖一次、還原暫存）與顯示（紀錄詳情、分享頁）都先過它，
 * 清理的 migration 也照同一套規則。新的介面不會再產生 'stir'。
 *
 * **攪拌段併進相鄰的段，不留成獨立的一段。** 攪拌不注水，它的累積水量和前一段相同，
 * 單純改成一般段會多出一段「+0 g」，看起來像填錯。
 *
 *   一般情況            併進前一段：前一段的停水時長加上攪拌段的，備註後面補上「攪拌」（攪拌段自己的備註接在後面）
 *   攪拌段是第一段      併進下一段：備註前面補上「攪拌」，停水時長加到下一段
 *   連續好幾個攪拌段    都併進同一段，停水時長全部加起來；中間沒有別的備註時「攪拌」只寫一次
 *   攪拌段是最後一段    併進前一段；前一段變成最後一段，最後一段不存停水時長（toStepRows）
 *   停水時長沒記錄      null 當作沒有：兩邊都是 null 才是 null，不會憑空變成 0 秒
 *   攪拌段的累積水量比前一段多  那一段其實注了水，併掉會少算水量：留成一般段，備註前面補上「攪拌」
 *   （第一段前面的水量是 0，所以第一段攪拌段只要填了大於 0 的水量就屬於這一條）
 *   攪拌段的累積水量比前一段少  攪拌不注水，那個數字沒有意義：照樣併進前一段
 *   整組只有攪拌段      沒有可以併的對象：留一段一般段，備註「攪拌」
 */
export const STIR_NOTE = '攪拌'

const joinNotes = (parts: string[]) => parts.map(part => part.trim()).filter(Boolean).join('，')
const addSeconds = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0))
/** 補上「攪拌」。連續的攪拌段只寫一次 */
function withStirNote(parts: string[], note: string): string[] {
  const kept = parts.filter(part => part.trim())
  return [...(kept.at(-1) === STIR_NOTE ? kept : [...kept, STIR_NOTE]), note]
}

export function withoutStir(steps: StepInput[]): StepInput[] {
  if (!steps.some(step => step.stepType === 'stir')) return steps

  const merged: { step: StepInput, notes: string[] }[] = []
  // 開頭的攪拌段：等下一段出現再併進去
  // as：迴圈裡會重新指派，不加的話 TypeScript 把它收窄成永遠是 null
  let leading = null as { hold: number | null, notes: string[] } | null
  let water = 0

  for (const step of steps) {
    const adds = step.cumulativeWater !== null && step.cumulativeWater > water
    if (step.stepType === 'stir' && !adds) {
      const target = merged.at(-1)
      if (target) {
        target.step = { ...target.step, holdSeconds: addSeconds(target.step.holdSeconds, step.holdSeconds) }
        target.notes = withStirNote(target.notes, step.note)
      }
      else {
        leading = { hold: addSeconds(leading?.hold ?? null, step.holdSeconds), notes: withStirNote(leading?.notes ?? [], step.note) }
      }
      continue
    }
    const stirred = step.stepType === 'stir'
    merged.push({
      step: {
        ...step,
        stepType: stirred ? 'pour' : step.stepType,
        holdSeconds: addSeconds(step.holdSeconds, leading?.hold ?? null),
      },
      notes: [...(leading?.notes ?? []), ...(stirred ? [STIR_NOTE] : []), step.note],
    })
    leading = null
    if (step.cumulativeWater !== null) water = step.cumulativeWater
  }
  // 整組只有攪拌段
  if (leading) merged.push({ step: { ...emptyStep('pour'), cumulativeWater: steps[0]!.cumulativeWater, holdSeconds: leading.hold }, notes: leading.notes })

  return merged.map(({ step, notes }) => ({ ...step, note: joinNotes(notes) }))
}

/** 資料庫裡的一段 */
export interface StepRow {
  step_index: number
  /** 停水時長；悶蒸（第一段）是悶蒸時間。沒記錄是 null；最後一段永遠是 null */
  hold_seconds: number | null
  /** 注水秒數（碼錶量的）。沒量是 null；查詢沒選這一欄時是 undefined（分享頁的函式沒有回傳） */
  pour_seconds?: number | null
  cumulative_water: number
  step_type: StepType
  note: string | null
}

export function emptyStep(stepType: StepType = 'pour'): StepInput {
  return { stepType, cumulativeWater: null, holdSeconds: null, pourSeconds: null, note: '' }
}

/** 悶蒸就是 step_index = 1 且 step_type = 'bloom' 的那一筆，沒有獨立欄位 */
export function initialSteps(): StepInput[] {
  return [emptyStep('bloom'), emptyStep('pour')]
}

/**
 * 段落標題：悶蒸叫「悶蒸」，其餘從「第 1 段」數起。
 *
 * 不能直接用陣列索引當段號：那只在第一段是悶蒸時成立。四六法的第一注
 * 不是悶蒸（《01》§3.7），它的第一段是 pour，用索引會出現「第 0 段」。
 */
export function stepLabel(steps: { stepType: StepType }[], index: number): string {
  if (steps[index]?.stepType === 'bloom') return '悶蒸'
  const bloomsBefore = steps.slice(0, index).filter(step => step.stepType === 'bloom').length
  return `第 ${index + 1 - bloomsBefore} 段`
}

/** 這一段是不是悶蒸：第一段、而且 step_type 是 'bloom'。它的時間叫「悶蒸時間」，其他段叫「停水時長」 */
export function isBloomStep(steps: { stepType: StepType }[], index: number): boolean {
  return index === 0 && steps[0]?.stepType === 'bloom'
}

/** 那一段的時間叫什麼（分段子頁的欄位、摘要、紀錄詳情、分享頁） */
export function stepTimeLabel(steps: { stepType: StepType }[], index: number): string {
  return isBloomStep(steps, index) ? '悶蒸時間' : '停水時長'
}

/**
 * 悶蒸只留一個時間（2026-12-25）。**把注水與停水加成悶蒸時間的，只有這裡。**
 *
 * 2026-12-25 以前用碼錶記的悶蒸，注水在 pour_seconds、停水在 hold_seconds。加起來放進 holdSeconds，
 * pourSeconds 清成 null——清掉之後再跑一次不會重複加。讀資料庫（toStepInputs）、還原暫存、存檔（toStepRows）都先過它。
 *
 *   停水有記     悶蒸時間 = 注水 + 停水
 *   停水沒有記   悶蒸時間是 null：不知道什麼時候開始下一段，不拿注水的秒數充當
 *   第一段不是悶蒸（四六法）、其他段   不動
 */
export function withBloomTime(steps: StepInput[]): StepInput[] {
  const bloom = steps[0]
  if (!bloom || !isBloomStep(steps, 0) || bloom.pourSeconds == null) return steps
  return [
    { ...bloom, holdSeconds: bloom.holdSeconds === null ? null : bloom.holdSeconds + bloom.pourSeconds, pourSeconds: null },
    ...steps.slice(1),
  ]
}

/**
 * 介面 → 資料庫。**沒有換算，填什麼存什麼。**
 *
 * cumulative_water 是 NOT NULL，因此沒填水量的列視為使用者沒填完，直接丟掉。
 * 最後一段的停留一律 null——介面上那一格本來就不顯示，這裡再守一次：
 * 刪掉尾段時，原本的倒數第二段會變成最後一段，它殘留的值不該被存下來。
 */
export function toStepRows(steps: StepInput[]): StepRow[] {
  const filled = withBloomTime(steps).filter(step => step.cumulativeWater !== null)

  return filled.map((step, index) => ({
    step_index: index + 1,
    hold_seconds: index === filled.length - 1 ? null : step.holdSeconds,
    // 最後一段也有注水秒數（只有停水時長是最後一段不存）；悶蒸是 null（withBloomTime）。舊暫存裡沒有這一欄，當作 null
    pour_seconds: step.pourSeconds ?? null,
    cumulative_water: step.cumulativeWater!,
    step_type: step.stepType,
    note: (step.note ?? '').trim() || null,
  }))
}

/**
 * 這筆紀錄有沒有記錄分段時間。**判斷一律走這裡，不在各處自己寫條件。**
 *
 * hold_seconds 可為 NULL，「沒記錄」直接由資料表達：全部都是 null。
 * 停 0 秒是真的 0，與沒記錄不再共用同一個值。
 *
 * 最後一段永遠是 null，所以只有一段的紀錄必然回 false——那一段本來就
 * 沒有下一注可以停。
 */
export function hasStepTiming(rows: Pick<StepRow, 'hold_seconds'>[]): boolean {
  return rows.some(row => row.hold_seconds !== null)
}

/** 資料庫 → 介面。欄位一對一；舊的碼錶紀錄把悶蒸拆成兩欄存，在這裡加起來（withBloomTime） */
export function toStepInputs(rows: StepRow[]): StepInput[] {
  return withBloomTime([...rows]
    .sort((a, b) => a.step_index - b.step_index)
    .map(row => ({
      stepType: row.step_type,
      cumulativeWater: row.cumulative_water,
      // numeric 欄位讀回來可能是字串
      holdSeconds: row.hold_seconds === null ? null : Number(row.hold_seconds),
      pourSeconds: row.pour_seconds == null ? null : Number(row.pour_seconds),
      note: row.note ?? '',
    })))
}

/**
 * 再沖一次帶入的分段：和來源紀錄一樣，**只有注水秒數不帶**——那是上一杯碼錶量的，這一杯還沒沖。
 * 悶蒸時間照帶：查詢要選 pour_seconds，舊的碼錶紀錄才加得起來
 */
export function toCopiedSteps(rows: StepRow[]): StepInput[] {
  return toStepInputs(rows).map(step => ({ ...step, pourSeconds: null }))
}

/** 分段模板裡每一段的水量基準（《01-資料庫規格》§3.7） */
export type StepBasis = 'dose' | 'total' | 'remaining'

export interface MethodTemplateStep {
  type: StepType
  basis: StepBasis
  factor: number
  /** 該段的停水時長；悶蒸那一段直接當成悶蒸時間（2026-12-25，數值沒有改）。最後一段沒有下一注，是 null */
  duration: number | null
  note?: string
}

/** 沖煮手法的分段模板 */
export interface MethodTemplate {
  steps: MethodTemplateStep[]
}

export interface TemplateResult {
  steps: StepInput[]
  /** 觸發邊界保護時的提示，介面要顯示出來 */
  notice: string | null
}

/** 悶蒸吃掉超過這個比例的水就不合理，觸發邊界保護 */
const BLOOM_LIMIT = 0.5

/**
 * 依手法模板換算成實際分段。
 *
 * **基準由模板自己宣告，不由系統統一決定**，因為兩種需求本質不同：
 *   dose       水量 = 粉重 × factor。悶蒸是物理需求——要讓粉床濕透、
 *              排出二氧化碳，需求量由粉重決定，跟總水量無關。
 *   total      水量 = 總水量 × factor。4:6 的第一注不是悶蒸，
 *              它是「前 40% 分兩注」這個結構的一部分，綁粉重會破壞手法本身。
 *   remaining  水量 = 該組基準 × factor。基準在**該組第一段時算一次**
 *              （總水量 − 當時已分配），之後固定不變。
 *
 * remaining 的基準為什麼固定而不是每段重算：規格要求同一組 remaining 的
 * factor 總和為 1。若每段都用「當下剩餘」重算，四個 0.25 會得到
 * 60/45/34/101 這種遞減後暴增的分配，總和為 1 這條規則不產生任何保證，
 * 而且五個手法的描述（等分四注、高頻補水小水量）全部對不上。
 * 基準固定時四個 0.25 就是實實在在的四等分。
 *
 * 兩個計算規則：
 *   一、每段四捨五入到整數 ml。
 *   二、**最後一段用「總水量 − 前面所有段的累計」**而不是公式計算，
 *       確保總和精確等於總水量，不讓小數誤差累積。
 *
 * 帶入之後使用者可以自由修改任何數值、增減段數，brew_method_id 保持不變。
 * 系統不得在儲存時檢查實際分段是否符合模板（§3.7）。
 */
export function stepsFromTemplate(
  template: MethodTemplate | null,
  dose: number | null,
  defaultRatio: number | null,
): TemplateResult | null {
  if (!template?.steps?.length || dose === null || defaultRatio === null) return null
  if (dose <= 0 || defaultRatio <= 0) return null

  const total = dose * defaultRatio
  let notice: string | null = null
  let allocated = 0
  // 每一組連續的 remaining 共用一個基準，在該組第一段時決定
  let remainingBase: number | null = null

  const increments = template.steps.map((step, index) => {
    // 最後一段一律用剩下的全部，不套公式——這樣總和才會精確等於總水量
    if (index === template.steps.length - 1) {
      return Math.max(0, Math.round(total - allocated))
    }

    let amount: number
    if (step.basis === 'dose') {
      amount = dose * step.factor
      // 邊界保護：粉水比極端到悶蒸會吃掉一半的水時，不採用這個數值
      if (amount > total * BLOOM_LIMIT) {
        amount = total * BLOOM_LIMIT
        notice = '粉水比偏低，請確認悶蒸水量是否合理'
      }
    }
    else if (step.basis === 'total') {
      amount = total * step.factor
    }
    else {
      if (remainingBase === null) remainingBase = total - allocated
      amount = remainingBase * step.factor
    }

    // 離開 remaining 群組時把基準清掉，下一組會重新計算
    if (step.basis !== 'remaining') remainingBase = null

    const rounded = Math.max(0, Math.round(amount))
    allocated += rounded
    return rounded
  })

  let cumulative = 0
  const steps = template.steps.map((step, index) => {
    cumulative += increments[index]!
    return {
      stepType: step.type,
      // 磅秤讀的是累積數字，這裡直接給累積值
      cumulativeWater: cumulative,
      // 模板的 duration 直接給，不換算：悶蒸是悶蒸時間，其他段是停水時長
      holdSeconds: step.duration ?? null,
      // 模板沒有注水秒數：那只有碼錶量得到
      pourSeconds: null,
      note: step.note ?? '',
    }
  })

  return { steps, notice }
}

/** 每段增量水量。第一段即其本身（§8）。 */
export function incrementalWater(steps: StepInput[]): (number | null)[] {
  let previous = 0
  return steps.map((step) => {
    if (step.cumulativeWater === null) return null
    const delta = step.cumulativeWater - previous
    previous = step.cumulativeWater
    return delta
  })
}

/**
 * 手法模板要不要重算這一組分段。
 *
 * 只有一條規則：**段數與模板一致就重算，不一致就不動。**
 * 不一致代表使用者自己增減過段落，結構已經與模板無關。
 *
 * 曾經做過逐段快照、只重算「沒被手動改過」的那幾段。撤掉了：
 * 使用者不記得自己改過哪幾格，也看不到系統記著什麼，
 * 所以每次改粉重的結果他都無法預測，實測起來時有時無。
 * 整組重算偶爾會蓋掉他的修改，但那是他能在腦中模擬的規則。
 *
 * 整組還空白時一律重算——那是「選了手法但粉重晚點才填」的情況，
 * 此時段數本來就還停在預設的兩段。
 *
 * 例外（2026-12-14）：這一杯用過碼錶時，重算只換累積水量，不整組換掉（見 stepsAfterTemplate）。
 */
export function shouldRegenerateSteps(current: StepInput[], templateLength: number): boolean {
  if (current.every(step => step.cumulativeWater === null)) return true
  return current.length === templateLength
}

/**
 * 手法模板觸發重算時，分段要換成什麼（BrewForm 的換手法與改粉重都走這裡）。
 * 回傳 null 是不動分段。
 *
 *   trigger 'method'（使用者換手法）：一律重算
 *   trigger 'dose'（使用者改粉重、或選了手法之後粉重晚填）：照 shouldRegenerateSteps 決定要不要重算
 *
 * 要重算時：
 *   - **沒用過碼錶**（stopwatchUsed false）：整組換成模板的分段，和原本一樣
 *   - **用過碼錶**（2026-12-14，《02》§5「碼錶」）：**只更新累積水量**。
 *     段數、停水時長、注水秒數、備註、第一段的類型都維持碼錶填入的；模板第 n 段的累積水量給第 n 段。
 *     理由：碼錶量的是這一杯當下的實際時間，蓋掉就補不回來；手法模板提供的是水量的參考值
 *   - **用過碼錶、段數和模板不一樣時不動水量**（2026-12-15，回傳 null）：照位置帶入的話，最後一段拿到的
 *     不是總水量（碼錶的段比模板少時是模板中間某一段的水量，多時最後幾段沿用舊值），粉水比會算錯。
 *     換手法也一樣（換手法原本一律重算，但用過碼錶時段數不是模板決定的）
 *
 * 要不要重算（shouldRegenerateSteps）沒用過碼錶時照舊：段數和模板不同、而且已經有水量時，改粉重不動分段。
 */
export function stepsAfterTemplate(
  current: StepInput[],
  template: StepInput[],
  options: { trigger: 'method' | 'dose', stopwatchUsed: boolean },
): StepInput[] | null {
  if (options.trigger === 'dose' && !shouldRegenerateSteps(current, template.length)) return null
  if (!options.stopwatchUsed) return template
  if (current.length !== template.length) return null
  return current.map((step, index) => ({ ...step, cumulativeWater: template[index]!.cumulativeWater }))
}

/**
 * 累積水量遞減的提示。
 *
 * 磅秤上的數字只會往上加，後段小於前段代表填錯了。
 * **只提示不阻擋儲存**，與刻度驗證同一個原則——使用者可能有我們想不到的
 * 記法，擋住輸入的代價高於容忍異常值。
 *
 * 只比對注水段：stir 不注水，它的累積水量與前一段相同是合法的，
 * 不參與比對也不會被標記。相等不提示，只有嚴格遞減才提示。
 *
 * （step_type 的 wait 目前介面不露出；之後若露出，它同樣不注水，
 * 需要比照 stir 排除。）
 */
export function waterOrderHints(steps: StepInput[]): (string | null)[] {
  let previous: number | null = null

  return steps.map((step) => {
    if (step.stepType === 'stir') return null
    if (step.cumulativeWater === null) return null

    const hint = previous !== null && step.cumulativeWater < previous
      ? '填寫磅秤顯示的累積水量'
      : null

    previous = step.cumulativeWater
    return hint
  })
}

/** 總水量＝最後一段的累積水量。衍生值，不設輸入欄位、不存資料庫。 */
export function totalWater(steps: StepInput[]): number | null {
  const values = steps.map(step => step.cumulativeWater).filter((v): v is number => v !== null)
  return values.length ? Math.max(...values) : null
}

/** 粉水比，顯示成 1:15.0。衍生值，不可編輯、不存資料庫。 */
export function brewRatioLabel(water: number | null, dose: number | null): string | null {
  if (water === null || dose === null || dose <= 0) return null
  return `1:${(water / dose).toFixed(1)}`
}

/** 沖煮時間的顯示與輸入都是分:秒，資料庫存秒數 */
export function secondsToClock(total: number | null): string {
  if (total === null || total < 0) return ''
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function clockToSeconds(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(\d+):([0-5]?\d)$/)
  if (match) return Number(match[1]) * 60 + Number(match[2])
  // 只打數字時當成秒
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  return null
}
