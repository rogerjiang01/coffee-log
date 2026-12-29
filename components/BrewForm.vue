<script setup lang="ts">
// 沖煮紀錄表單，/brews/new 與 /brews/[id]/edit 共用（《02-功能規格》§5）。
//
// 唯一必填是 dose。其他欄位一律可空，不加必填驗證。
//
// L1／L2 的判斷原則不是重要與否，而是變動頻率：重要但幾乎不變的欄位
// （濾紙、分享壺）交給預設值處理，不佔版面。

const props = defineProps<{
  initial?: Partial<BrewFormValues>
  initialSteps?: StepInput[]
  initialFlavorTagIds?: string[]
  submitLabel: string
  busy?: boolean
  error?: string
  /** 自動暫存的 key。沒給就不做暫存。 */
  draftKey?: string
  /**
   * 帶入常用器材（utils/defaultEquipment.ts）。新增（空白、指定豆子）才給；
   * 複製沿用來源那一筆、編輯不覆蓋當初的選擇，都不給
   */
  defaultEquipment?: boolean
  /** 碼錶（useBrewStopwatch）。只有新增頁給，編輯頁沒有碼錶（《02》§5「碼錶」） */
  stopwatch?: BrewStopwatch
}>()

const emit = defineEmits<{
  submit: [payload: {
    values: BrewFormValues
    steps: StepInput[]
    flavorTagIds: string[]
    formDurationSeconds: number
    paramsDurationSeconds: number
    tastingDurationSeconds: number
    resumed: boolean | null
  }]
  /** 表單出現了、使用者第一次改動欄位（《01》§9.3）。只有新增頁在聽。帶著這次是不是接續上次的暫存 */
  opened: [resumed: boolean | null]
  edited: [resumed: boolean | null]
}>()

const supabase = useSupabaseClient()
const cache = useQueryCache()

// 產品指標（《01》§9）：記這一筆實際互動了多少秒，閒置超過 60 秒的間隔不計入，
// 並分成參數與品飲兩段（模板上的 data-section）。使用者不可見。
// 只有新增流程會寫入，編輯頁收到也不用（見 edit.vue）
const interactionTime = useInteractionTime()

// 頁面給的初始值。**只算一次**：沖煮日期的預設是「現在」，每次重算會跟著時間變，
// 「全部清除」退回的值與判斷「有沒有動過」的基準就會對不起來
const baseValues: BrewFormValues = {
  bean_id: props.initial?.bean_id ?? null,
  brew_method_id: props.initial?.brew_method_id ?? null,
  dose: props.initial?.dose ?? null,
  water_temp: props.initial?.water_temp ?? null,
  water_type: props.initial?.water_type ?? '',
  grinder_id: props.initial?.grinder_id ?? null,
  grind_setting: props.initial?.grind_setting ?? null,
  dripper_id: props.initial?.dripper_id ?? null,
  kettle_id: props.initial?.kettle_id ?? null,
  filter_id: props.initial?.filter_id ?? null,
  server_id: props.initial?.server_id ?? null,
  total_time: props.initial?.total_time ?? null,
  stopwatch_used: props.initial?.stopwatch_used ?? false,
  brewed_at: props.initial?.brewed_at ?? toLocalInput(new Date()),
  rating: props.initial?.rating ?? null,
  is_favorite: props.initial?.is_favorite ?? false,
  tasting_notes: props.initial?.tasting_notes ?? '',
  intensity: props.initial?.intensity ?? {},
}

const values = reactive<BrewFormValues>({ ...baseValues, intensity: { ...baseValues.intensity } })

// 這個入口的初始分段。舊紀錄裡的攪拌段在這裡轉成一般段、備註前面補上「攪拌」
// （攪拌標記已經移除，utils/brewSteps.ts 的 withoutStir）。這是初始狀態的一部分，不算使用者的改動，不觸發暫存
const baseSteps = () => withoutStir(props.initialSteps ?? initialSteps())
const steps = ref<StepInput[]>(baseSteps())

// 分段的編輯子頁（全螢幕浮層）。主表單只顯示摘要
const stepsOpen = ref(false)

// 沖煮日期在介面上拆成日期與時刻兩個膠囊，寫入的仍是同一個 brewed_at（YYYY-MM-DDTHH:mm）
const brewDate = computed({
  get: () => values.brewed_at.slice(0, 10),
  set: (date: string) => { if (date) values.brewed_at = `${date}T${values.brewed_at.slice(11, 16) || '00:00'}` },
})
const brewTime = computed({
  get: () => values.brewed_at.slice(11, 16),
  set: (time: string) => { if (time) values.brewed_at = `${values.brewed_at.slice(0, 10)}T${time}` },
})

// 沖煮日期一定有值：iOS 的選擇器有「清除」，按了輸入框會變空，但上面的 setter 不收空值，
// brewed_at 沒變、畫面也不會重畫——原生控制項和膠囊上的字對不起來。失焦時把它退回目前的值（2026-11-17）
function restoreIfCleared(event: Event, current: string) {
  const input = event.target as HTMLInputElement
  if (!input.value) input.value = current
}

// 悶蒸時間與停水時長的欄位要不要顯示，由使用者偏好決定（預設關閉）。
// **只影響顯示**：steps 裡的 holdSeconds 不管開不開都一樣保留、一樣儲存，
// 手法模板帶入的時間也照樣寫進去。這裡刻意不依開關去動 steps。
//
// 偏好由這裡持有：分段子頁的切換入口發事件上來，寫入走同一份狀態。
// 子頁的入口是唯一入口，設定頁沒有第二個控制點。
const {
  enabled: recordStepTimes,
  loaded: stepTimesLoaded,
  saving: stepTimesSaving,
  error: stepTimesError,
  set: setRecordStepTimes,
} = useRecordStepTimes()

// 切換之後不回饋（開啟、關閉都一樣，2026-11-17）：開關的位置與出現、消失的那一列已經說明了。
// 沒存成功時 enabled 會退回原值，錯誤訊息在子頁那張卡片下方（stepTimesError）
function toggleStepTimes() {
  const next = !recordStepTimes.value
  return setRecordStepTimes(next)
}

// 「濾紙與分享壺」展開了沒有：收合時那張卡片只有一列，是膠囊形
const extraEquipmentOpen = ref(false)

function equipmentName(id: string | null) {
  if (!id) return null
  const item = equipment.value.find(entry => entry.id === id)
  return item ? equipmentOptionName(item) : null
}

const flavorTagIds = ref<string[]>(props.initialFlavorTagIds ?? [])
const beanError = ref('')
const doseError = ref('')
const summaryError = ref('')
// 必填欄位的提示（欄位下方那一行與標籤旁的驚嘆號）：那個欄位一填好值就消失，不等下一次按儲存（2026-12-15）。
// 按鈕旁的總提示照舊，等下一次按儲存才重算
// （兩個一起看：手法與粉重的重算只走 watchTemplateTriggers，template-trigger-wiring.test 擋單獨 watch 粉重的寫法）
watch(() => [values.bean_id, values.dose] as const, ([bean, dose]) => {
  if (bean !== null) beanError.value = ''
  if (dose !== null) doseError.value = ''
})

// 器材：新增時各類型的常用器材自動帶入（規則見 utils/defaultEquipment.ts）
const equipment = ref<UserEquipmentRow[]>([])
const defaultEquipment = createDefaultEquipment({ enabled: props.defaultEquipment === true, values })

/**
 * 這個入口的初始狀態：頁面給的初始值，加上帶入的常用器材（《03》§4.11）。
 * 常用器材不算使用者的改動——只有它們的表單是沒動過的表單，不寫入暫存；
 * 「全部清除」退回的也是這個狀態。器材清單讀到之前，就是頁面給的初始值。
 */
function initialValues(): BrewFormValues {
  return defaultEquipment.initialFields({ ...baseValues, intensity: { ...baseValues.intensity } })
}
const methods = ref<{ id: string; name: string }[]>([])
const methodName = computed(() => methods.value.find(method => method.id === values.brew_method_id)?.name ?? null)

// 欄位與排序都走 utils/equipment.ts 的共用定義：這個查詢與器材管理頁
// 共用 equipment:all 這個快取 key，兩邊的欄位集合不一致就會靜默壞掉
async function fetchEquipment() {
  const { data, error } = await orderUserEquipment(
    supabase.from('user_equipment').select(USER_EQUIPMENT_SELECT),
  )
  if (error) throw toError(error)
  return (data ?? []) as unknown as UserEquipmentRow[]
}

async function loadEquipment() {
  await cache.swr(cacheKeys.equipmentAll(), fetchEquipment, {
    apply: (rows) => { equipment.value = rows },
  }).settled
}

// 查表載入失敗時要講出來。原本是無聲失敗——下拉變成空的，
// 使用者只會覺得「怎麼沒有選項」，不知道是網路斷了。
const lookupError = ref('')

onMounted(async () => {
  try {
    await loadLookups()
  }
  catch (e) {
    lookupError.value = `器材與手法讀不到：${errorText(e)}`
  }
})

type MethodRow = {
  id: string, name: string, default_ratio: number | null, step_template: MethodTemplate | null
}

async function fetchMethods() {
  const { data, error } = await supabase
    .from('brew_methods')
    .select('id, name, default_ratio, step_template')
    .order('sort_order').order('name')
  if (error) throw toError(error)
  return (data ?? []) as unknown as MethodRow[]
}

function applyMethods(rows: MethodRow[]) {
  methods.value = rows.map(row => ({ id: row.id, name: row.name }))
  methodTemplates.value = new Map(
    rows.map(row => [row.id, { template: row.step_template, ratio: row.default_ratio }]),
  )
}

async function loadLookups() {
  await Promise.all([
    loadEquipment(),
    cache.swr(cacheKeys.lookup('brew_methods'), fetchMethods, { apply: applyMethods }).settled,
  ])

  // 要不要帶入由頁面決定，不看有沒有初始值：指定豆子新增有初始值（豆子），器材仍要帶入
  bySystem(() => defaultEquipment.apply(equipment.value))
}

const selectedGrinder = computed(() =>
  equipment.value.find(item => item.id === values.grinder_id) ?? null,
)
const grindSpec = computed<GrindScaleSpec>(() => grindScaleOf(selectedGrinder.value?.equipment_catalog))

// 手法選定後依粉重換算並填入分段（§3.7、§5）。
// 手法只是模板來源，帶入後使用者可自由修改，brew_method_id 不變，
// 儲存時也不檢查實際分段是否符合模板。
const methodTemplates = ref<Map<string, { template: MethodTemplate | null; ratio: number | null }>>(new Map())

const methodNotice = ref('')

/**
 * 填入這一杯的那次碼錶（開始的時間戳記），跟著暫存。換手法要用碼錶的原始時間重填第一段時，
 * 靠它確認碼錶上還是同一次——填入之後重新計時、還沒再填入的時間不能混進來（2026-12-26）
 */
const stopwatchRun = ref<number | null>(null)
/** 那次碼錶的原始時間；碼錶已經不在、或換了一次就是 null */
function filledLaps(): StopwatchLap[] | null {
  const state = props.stopwatch?.state.value
  return state && state.startedAt === stopwatchRun.value ? readStopwatch(state, Date.now()).laps : null
}

function templateResult() {
  const id = values.brew_method_id
  if (!id) return null
  const method = methodTemplates.value.get(id)
  if (!method) return null
  return stepsFromTemplate(method.template, values.dose, method.ratio)
}

// 選了手法、粉重還沒填：分段卡片與分段子頁的手法卡片說明要等粉重（PourStepsSummary、PourStepsSheet 的 awaitingDose）。
// 只看手法有沒有模板可帶；帶入的邏輯本身不動
const awaitingDose = computed(() => {
  const id = values.brew_method_id
  if (!id || values.dose !== null) return false
  const method = methodTemplates.value.get(id)
  return Boolean(method?.template?.steps?.length && method.ratio)
})

const hasSteps = computed(() => savedStepIndexes(steps.value).length > 0)

// 換手法與改粉重都走 stepsAfterTemplate：沒用過碼錶時整組換成模板；
// 用過碼錶（values.stopwatch_used）時模板只提供水量，時間與備註留著（《02》§5「碼錶」9.）
function regenerate(trigger: 'method' | 'dose') {
  const result = templateResult()
  if (!result) {
    // 粉重還沒填、算不出水量：第一段是不是悶蒸還是照手法（2026-12-26）
    const first = trigger === 'method' && values.stopwatch_used
      ? methodTemplates.value.get(values.brew_method_id ?? '')?.template?.steps?.[0]
      : undefined
    if (first) steps.value = withMethodFirstStep(steps.value, first.type, filledLaps())
    return
  }
  const next = stepsAfterTemplate(steps.value, result.steps, { trigger, stopwatchUsed: values.stopwatch_used, laps: filledLaps() })
  if (!next) return
  steps.value = next
  methodNotice.value = result.notice ?? ''
}

function applyTemplate() {
  regenerate('method')
}

// 選了手法就整組帶入；粉重還沒填時 templateResult 回 null，等粉重填好再套用。
//
// 粉重變動時整組重算——總水量由粉重決定，不重算等於留著舊粉重的分段。
// 這會蓋掉使用者手動改過的值，是刻意的取捨：規則要能被預測。
// 理由與被撤掉的逐段機制寫在 shouldRegenerateSteps 的註解裡。
// 例外：用過碼錶的這一杯只換累積水量，使用者改過水量時不動（stepsAfterTemplate）。
//
// 兩者都只在「使用者改的」時候觸發；暫存還原與全部清除走 writeBack，不重算
// （規則與原因見 utils/templateTrigger.ts）
const { writeBack: writeBackSilently } = watchTemplateTriggers({
  method: () => values.brew_method_id,
  dose: () => values.dose,
  onMethodChange: applyTemplate,
  onDoseChange: () => {
    if (!values.brew_method_id) return
    regenerate('dose')
  },
})

// 養豆天數＝沖煮日期 − 烘焙日期。衍生值，不存資料庫；
// 豆子沒有烘焙日期時不顯示，不阻擋也不報錯。
const selectedBeanRoastDate = ref<string | null>(null)
const restedDays = computed(() =>
  restDays(selectedBeanRoastDate.value, new Date(values.brewed_at || Date.now())),
)

// 粉水比即時顯示。衍生值，不可編輯、不存資料庫。
const water = computed(() => totalWater(steps.value))
const ratio = computed(() => brewRatioLabel(water.value, values.dose))

function submit() {
  // bean_id 在資料庫是 not null——一筆沖煮紀錄不掛在任何豆子上沒有意義。
  // 前端要先擋下來，不能讓它跑到資料庫才失敗。
  beanError.value = values.bean_id === null ? '豆子尚未填寫' : ''
  doseError.value = values.dose === null ? '粉重尚未填寫' : ''

  const missing = [beanError.value && '豆子', doseError.value && '粉重'].filter(Boolean)
  if (missing.length) {
    summaryError.value = `沒有儲存：${missing.join('與')}尚未填寫`
    return
  }
  summaryError.value = ''
  const duration = interactionTime.measure()
  emit('submit', {
    values: { ...values },
    steps: steps.value,
    flavorTagIds: flavorTagIds.value,
    formDurationSeconds: duration.total,
    paramsDurationSeconds: duration.params,
    tastingDurationSeconds: duration.tasting,
    resumed: draft?.resumed.value ?? null,
  })
}

// ── 自動暫存（§6）────────────────────────────────────────
// 暫存整份表單狀態，包含分段與風味標籤。沖煮表單本身沒有照片欄位
//（沖煮照片是 L2，第一版不露出）；就地新增的豆子由 BeanSelect 自己暫存
//（draft:bean:inline，豆名進 localStorage、照片進 IndexedDB）。

interface BrewDraft {
  values: BrewFormValues
  steps: StepInput[]
  flavorTagIds: string[]
  /**
   * 累計的耗時（《02》§6）。重新載入時表單內容會從暫存回來，計時器卻從零開始——
   * iOS 回收分頁再打開正是最常見的情況，那段時間會憑空消失。
   * 存的是秒數不是時間點：中斷期間的間隔本來就不該計入。
   */
  duration?: InteractionDuration
  /** 填入這一杯的那次碼錶（stopwatchRun）。不是使用者填的內容，不算有沒有動過 */
  stopwatchRun?: number | null
}

// 這些欄位存的是別筆資料的 id，還原前要確認對象還在
const REFERENCE_FIELDS = [
  'bean_id', 'brew_method_id', 'grinder_id', 'dripper_id', 'kettle_id', 'filter_id', 'server_id',
]

const draftNote = ref('')

async function sanitizeDraft(incoming: BrewDraft): Promise<BrewDraft> {
  const tagIds = incoming.flavorTagIds ?? []
  const equipmentIds = [
    incoming.values.grinder_id, incoming.values.dripper_id, incoming.values.kettle_id,
    incoming.values.filter_id, incoming.values.server_id,
  ].filter((id): id is string => !!id)

  const [beanRes, methodRes, equipmentRes, tagRes] = await Promise.all([
    incoming.values.bean_id
      ? supabase.from('beans').select('id').in('id', [incoming.values.bean_id])
      : Promise.resolve({ data: [] }),
    incoming.values.brew_method_id
      ? supabase.from('brew_methods').select('id').in('id', [incoming.values.brew_method_id])
      : Promise.resolve({ data: [] }),
    equipmentIds.length
      ? supabase.from('user_equipment').select('id').in('id', equipmentIds)
      : Promise.resolve({ data: [] }),
    tagIds.length
      ? supabase.from('flavor_tags').select('id').in('id', tagIds)
      : Promise.resolve({ data: [] }),
  ])

  const alive = new Set<string>()
  for (const result of [beanRes, methodRes, equipmentRes, tagRes]) {
    for (const row of (result.data ?? []) as unknown as { id: string }[]) alive.add(row.id)
  }

  const pruned = pruneMissingIds(
    incoming.values as unknown as Record<string, unknown>,
    REFERENCE_FIELDS,
    id => alive.has(id),
  )
  const keptTags = tagIds.filter(id => alive.has(id))

  // 指向已刪除資料的欄位留空而不是整個表單壞掉，並讓使用者知道
  if (pruned.dropped.length || keptTags.length !== tagIds.length) {
    draftNote.value = droppedFieldsMessage(pruned.dropped)
  }

  return {
    values: pruned.data as unknown as BrewFormValues,
    steps: incoming.steps ?? [],
    flavorTagIds: keptTags,
    // 耗時原樣帶過去：參照檢查管的是指向別筆資料的 id，與它無關
    duration: incoming.duration,
    stopwatchRun: incoming.stopwatchRun,
  }
}

// 使用者第一次改動欄位。帶入常用器材（bySystem）、還原暫存與全部清除（writeBack）是程式寫的，不算（utils/userEdit.ts）
const { bySystem } = watchFirstEdit(
  () => ({ values, steps: steps.value, flavorTagIds: flavorTagIds.value }),
  () => emit('edited', draft?.resumed.value ?? null),
)

/** 程式把整份表單寫回（暫存還原、全部清除）：不重算分段，也不算使用者改的 */
function writeBack(fn: () => void) {
  bySystem(() => writeBackSilently(fn))
}

// 實際存放的 key 帶使用者 id：A 的暫存 B 讀不到（utils/draft.ts）
const draftStorageKey = useScopedDraftKey(props.draftKey)
const draft = draftStorageKey
  ? useFormDraft<BrewDraft>(draftStorageKey, {
      read: () => ({
        values: { ...values },
        steps: steps.value,
        flavorTagIds: flavorTagIds.value,
        duration: interactionTime.snapshot(),
        stopwatchRun: stopwatchRun.value,
      }),
      restore: (data) => {
        // 以暫存內容為準：器材清單晚到也不再帶入常用器材，暫存裡沒選的欄位維持沒選
        defaultEquipment.draftRestored()
        // 接著累積，不是從零開始。放在 writeBack 外面：它與表單狀態無關
        if (data.duration) interactionTime.carryOver(data.duration)
        stopwatchRun.value = data.stopwatchRun ?? null
        writeBack(() => {
          Object.assign(values, data.values)
          // 碼錶之前（2026-12-14 以前）的暫存沒有 pourSeconds：補成 null。
          // 2026-12-25 以前填入的暫存，悶蒸的注水與停水還是分開的：withBloomTime 加起來
          if (data.steps?.length) steps.value = withoutStir(withBloomTime(data.steps.map(step => ({ ...step, pourSeconds: step.pourSeconds ?? null }))))
          flavorTagIds.value = data.flavorTagIds ?? []
        })
      },
      // 沒動過的表單不寫入暫存。初始狀態含帶入的常用器材，所以每次現算（useFormDraft 的 initial）
      initial: () => ({
        values: initialValues(),
        steps: baseSteps(),
        flavorTagIds: props.initialFlavorTagIds ?? [],
      }),
      // 全部清除是還原，不是改參數：分段退回初始值，不依手法重算。
      // 退回的是這個入口的初始狀態，包含常用器材
      reset: () => writeBack(() => {
        Object.assign(values, initialValues())
        defaultEquipment.reset()
        stopwatchRun.value = null
        steps.value = baseSteps()
        flavorTagIds.value = props.initialFlavorTagIds ?? []
        methodNotice.value = ''
        draftNote.value = ''
      }),
      sanitize: sanitizeDraft,
      // 耗時不算「使用者填的內容」：打了字又刪回空白時，內容與初始狀態相同、
      // 秒數卻不同，不排除的話會對著一張空表單顯示「未儲存的內容已恢復」
      identity: ({ values: v, steps: st, flavorTagIds: tags }) => ({ values: v, steps: st, flavorTagIds: tags }),
      // 暫存被清掉（重新開始、全部清除、儲存成功）時耗時跟著歸零：
      // 那些動作的意思都是「先前那一輪不算了」
      onClear: () => interactionTime.reset(),
    })
  : null

// 排在 useFormDraft 之後：它的 onMounted 先跑，那時已經知道有沒有暫存
onMounted(() => emit('opened', draft?.resumed.value ?? null))

// ── 碼錶的「填入紀錄」（2026-12-14，《02》§5「碼錶」）──────────────
// 規則在 utils/stopwatch.ts 的 stepsFromStopwatch：同位置的累積水量與備註保留，表單多出來的段有水量或備註就留著，
// 停水時長、注水秒數用碼錶的（悶蒸是注水加停水的悶蒸時間），最後一段的停水時長照舊是 null。沖煮時間是按「結束沖煮」的時間。
// 「記錄悶蒸與停水」關著就打開（偏好，寫進 profiles）：填進去的停水時長要看得到。
// 不經過 writeBack：沖煮時間與分段都不是手法模板的觸發條件，填進去之後照常寫入暫存
/** 碼錶畫面在 DOM 裡：展開時放進來，收起的動畫結束（BrewStopwatch 的 closed）才拿掉 */
const stopwatchShown = ref(false)
watch(() => props.stopwatch?.expanded.value, (expanded) => {
  if (expanded) stopwatchShown.value = true
}, { immediate: true })

function fillFromStopwatch({ total, laps }: { total: number, laps: StopwatchLap[] }) {
  steps.value = stepsFromStopwatch(steps.value, laps)
  values.total_time = total
  values.stopwatch_used = true
  stopwatchRun.value = props.stopwatch?.state.value?.startedAt ?? null
  if (!recordStepTimes.value) void setRecordStepTimes(true)
  // 碼錶不清掉（2026-12-20）：收起、回到表單，維持結束的狀態，頁首是計時膠囊（總時間與最後一段）。
  // 點膠囊打開沖煮完成的畫面，可以再按一次「填入紀錄」，照同樣的規則覆蓋
  props.stopwatch?.collapse()
}

// 碼錶的狀態只在這三種時候清掉（《02》§5「碼錶」）：表單暫存被放棄（「重新開始」「全部清除」）、儲存成功，
// 以及碼錶自己的「重新計時」（useBrewStopwatch 的 restart）。填入紀錄不清
function discardDraft() {
  draft?.discard()
  props.stopwatch?.clear()
}
function clearAllDraft() {
  draft?.clearAll()
  props.stopwatch?.clear()
}

/** 表單第一段的類型：碼錶第一段是不是悶蒸由它決定（碼錶畫面，以及新增頁頁首收起後的膠囊） */
const firstStepType = computed(() => steps.value[0]?.stepType ?? 'bloom')

// clearDraft：儲存成功後由頁面呼叫，清掉這份暫存
defineExpose({ firstStepType, clearDraft: () => {
  draft?.clear()
  props.stopwatch?.clear()
} })

</script>

<template>
  <!-- 間距兩層（《03》§2.3）：區塊之間 --gap-section，區塊內由 FormSection 排 --gap-group -->
  <form novalidate class="flex flex-col" :style="{ gap: 'var(--gap-section)' }" @submit.prevent="submit">
    <!-- 短時間離開：已經填入，只是告知 -->
    <DraftBanner
      v-if="draft?.recovered.value"
      :note="draftNote"
      @clear-all="clearAllDraft"
    />

    <p
      v-else-if="draftNote"
      class="rounded-sm px-3 py-2 text-sm"
      :style="{ background: 'var(--accent-wash)', color: 'var(--on-accent-wash)' }"
    >
      {{ draftNote }}
    </p>

    <!-- 隔了一段時間：意圖不明，開口問 -->
    <DraftOverlay
      v-if="draft"
      :open="draft.pending.value !== null"
      @accept="draft.accept()"
      @discard="discardDraft"
    />
    <!--
      data-section 是記錄耗時的分段依據（《01》§9），不是樣式，也不影響任何顯示。
      params ＝ 參數、tasting ＝ 品飲、other ＝ 兩者都不算但計入總耗時。
      沒有標記的地方（捲動、teleport 出去的浮層、送出按鈕）沿用上一次的區段，
      所以浮層不必自己標——打開它的那個觸發元素已經在某一段裡了。

      卡片的分組照 Figma 的「記錄表單」：Figma 分開的卡片這裡也分開（2026-11-16）。
      說明、提示、錯誤、衍生值都用 FormNote，顯示在所在卡片的下方。
    -->
    <!-- 時間戳最前面：事後補記時可能要先改日期，越早改完，
         後面的填寫都在正確的時間脈絡下。 -->
    <FormSection title="這杯紀錄">
      <FormCard>
        <!-- 日期是 other：事後補記時改日期可能要翻行事曆，那不是參數記錄的時間 -->
        <FormRow data-section="other" label="沖煮日期" for="brew-at" tall>
          <!-- 日期與時刻各一個膠囊，寫入的是同一個 brewed_at。膠囊上的字自己寫（YYYY/MM/DD、24 小時制 HH:mm，
               utils/formDate.ts），原生的日期與時刻透明蓋在上面，點了照樣開系統的選擇器 -->
          <!-- 日期、時刻各自不斷行；320px 放不下時時刻換到下一行（flex-wrap），不在數字中間斷開（2026-11-26） -->
          <div class="flex min-w-0 flex-wrap items-center justify-end gap-x-2">
            <SelectField class="select-field--nowrap" :text="pillDate(brewDate) ?? '選填'" :empty="!pillDate(brewDate)">
              <input id="brew-at" v-model="brewDate" type="date" @blur="restoreIfCleared($event, brewDate)">
            </SelectField>
            <SelectField class="select-field--nowrap" :text="pillTime(brewTime) ?? '選填'" :empty="!pillTime(brewTime)">
              <input v-model="brewTime" type="time" aria-label="時刻" @blur="restoreIfCleared($event, brewTime)">
            </SelectField>
          </div>
        </FormRow>
        <FormRow data-section="params">
          <BeanSelect
            v-model="values.bean_id"
            :error="beanError"
            @selected="selectedBeanRoastDate = $event?.roast_date ?? null"
          />
        </FormRow>
        <FormNote v-if="restedDays !== null">養豆 {{ restedDays }} 天</FormNote>
      </FormCard>
    </FormSection>

    <!-- 研磨刻度緊接磨豆機：刻度的驗證依賴磨豆機型錄，
         兩者分開會讓刻度失去上下文。依賴關係優先於變動頻率。 -->
    <FormSection title="器材" data-section="params">
      <FormCard>
        <FormRow>
          <EquipmentSelect
            v-model="values.grinder_id"
            label="磨豆機"
            type="grinder"
            :name="equipmentName(values.grinder_id)"
            @created="loadEquipment"
          />
        </FormRow>
        <FormRow>
          <GrindSettingInput
            v-model="values.grind_setting"
            :spec="grindSpec"
            :has-catalog="!!selectedGrinder?.catalog_id"
          />
        </FormRow>
      </FormCard>
      <FormCard>
        <FormRow>
          <EquipmentSelect
            v-model="values.dripper_id"
            label="濾杯"
            type="dripper"
            :name="equipmentName(values.dripper_id)"
            @created="loadEquipment"
          />
        </FormRow>
        <FormRow>
          <EquipmentSelect
            v-model="values.kettle_id"
            label="手沖壺"
            type="kettle"
            :name="equipmentName(values.kettle_id)"
            @created="loadEquipment"
          />
        </FormRow>
      </FormCard>
      <!-- 收合區自己一張卡片：這組裡的次要項目（幾乎不變，交給預設值）。
           收合時只有一列，膠囊形；展開後是多列，一般的圓角（2026-11-17） -->
      <FormCard :pill="!extraEquipmentOpen">
        <FormRow flush>
          <CollapsibleSection v-model:open="extraEquipmentOpen" title="濾紙與分享壺" storage-key="brewForm.equipment.expanded">
            <FormRow>
              <EquipmentSelect
                v-model="values.filter_id"
                label="濾紙"
                type="filter"
                :name="equipmentName(values.filter_id)"
                @created="loadEquipment"
              />
            </FormRow>
            <FormRow>
              <EquipmentSelect
                v-model="values.server_id"
                label="分享壺"
                type="server"
                :name="equipmentName(values.server_id)"
                @created="loadEquipment"
              />
            </FormRow>
          </CollapsibleSection>
        </FormRow>
      </FormCard>
    </FormSection>

    <!-- 分段緊接粉重與水溫：手法選定後會依粉重換算並填入分段，兩者相隔太遠使用者看不到這件事發生。
         沖煮時間在分段正下方：最後一注之後的時間不由分段表達（最後一段沒有停水時長），
         它就是沖煮時間的一部分。Figma 早期在這個位置畫過「開啟碼錶」；碼錶的入口後來放在新增紀錄頁首右側的
         「開始沖煮」（2026-12-14，pages/brews/new.vue），這裡維持沖煮時間。 -->
    <FormSection title="沖煮" data-section="params">
      <FormCard>
        <FormRow>
          <!-- 必填的列自己寫標籤，不用 FormRow 的 label：
               tests/unit/required-placeholder.test.mjs 靠這個標記找出必填欄位 -->
          <div class="sheet-row">
            <label class="sheet-label" for="brew-dose">粉重<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span><AlertIcon v-if="doseError" class="sheet-label-alert" /></label>
            <div class="sheet-value">
              <NumberField id="brew-dose" v-model="values.dose" unit="g" placeholder="輸入粉重" />
            </div>
          </div>
        </FormRow>
        <FormNote v-if="doseError" tone="error">{{ doseError }}</FormNote>
        <FormNote v-if="ratio">粉水比 {{ ratio }}</FormNote>
        <FormRow label="水溫" for="brew-temp">
          <!-- 最多一位小數、三位整數（brews.water_temp 是 numeric(4,1)，2026-12-21）；多打的位數打不進去 -->
          <NumberField
            id="brew-temp"
            v-model="values.water_temp"
            unit="°C"
            :decimals="WATER_TEMP_DECIMALS"
            :max-integer-digits="WATER_TEMP_INTEGER_DIGITS"
          />
        </FormRow>
        <!-- 使用水（2026-12-21）：選填、自由輸入，緊接水溫。存的時候前後空白去掉、空字串存成 null（waterTypeForSave） -->
        <FormRow label="使用水" for="brew-water-type">
          <SheetText id="brew-water-type" v-model="values.water_type" :maxlength="WATER_TYPE_MAX_LENGTH" />
        </FormRow>
      </FormCard>

      <!-- 分段：這裡只有摘要，編輯在子頁（PourStepsSheet）。沖煮手法的下拉也在子頁最上面。
           還沒有分段、也沒有說明列時卡片只有標題一列，是膠囊形；多一列就換成一般的圓角 -->
      <FormCard :pill="!hasSteps && !awaitingDose">
        <PourStepsSummary
          :steps="steps"
          :method-name="methodName"
          :awaiting-dose="awaitingDose"
          :show-times="recordStepTimes"
          @open="stepsOpen = true"
        />
        <!-- 總水量是衍生值，不設輸入欄位、不存資料庫 -->
        <FormNote v-if="water !== null">總水量 {{ water }} g</FormNote>
        <!-- 不擋儲存，所以是 --notice 不是 --danger（《03》§4.1） -->
        <FormNote v-if="methodNotice" tone="notice">{{ methodNotice }}</FormNote>
      </FormCard>

      <!-- 只有一列的卡片是膠囊形（FormCard 的 pill，2026-11-17）：沖煮時間、心得筆記、評分、收藏。
           沖煮時間的分秒框是膠囊：65px 的列，卡片圓角 32.5px（tall，2026-11-23） -->
      <FormCard pill tall>
        <FormRow label="沖煮時間" for="brew-total-time" tall>
          <DurationPicker id="brew-total-time" v-model="values.total_time" />
        </FormRow>
      </FormCard>
    </FormSection>

    <FormSection title="品飲" data-section="tasting">
      <FormCard>
        <IntensityPicker v-model="values.intensity" />
      </FormCard>
      <FormCard>
        <FlavorTagPicker v-model="flavorTagIds" />
      </FormCard>
      <!-- 打成好幾行、卡片變高時圓角不變（--radius-pill 是單列基本高度 56px 的一半，不是 9999px） -->
      <FormCard pill>
        <FormRow label="心得筆記" for="brew-notes">
          <textarea
            id="brew-notes"
            v-model="values.tasting_notes"
            rows="3"
            placeholder="選填"
            class="sheet-input"
          />
        </FormRow>
      </FormCard>
      <FormCard pill>
        <FormRow>
          <StarRating v-model="values.rating" />
        </FormRow>
      </FormCard>
    </FormSection>

    <!-- 收藏不在「品飲」裡：它不是品飲判斷，是「還想不想再沖」的實用決定，
         跟儲存這個動作在同一個心理時刻。照 Figma 自己一張卡片、一個開關，說明在卡片下方。 -->
    <div>
      <FormCard pill data-section="tasting">
        <FormRow>
          <ToggleSwitch v-model="values.is_favorite" label="收藏" row />
        </FormRow>
        <FormNote>還想再沖一次</FormNote>
      </FormCard>

      <!-- 表單最下方的儲存：滿寬，所以是膠囊形（AppButton 的 block，《03》§4.18） -->
      <AppButton block
        type="submit"
        :busy="busy"
        :style="{ marginTop: 'var(--gap-group)' }"
      >
        {{ busy ? '儲存中' : submitLabel }}
      </AppButton>

      <!-- 暫存狀態：使用者在按儲存之前擔心東西安不安全，視線在這裡（《03》§4.11） -->
      <DraftStatus v-if="draft" :status="draft.status.value" class="mt-2" />

      <p
        v-if="error || summaryError || lookupError"
        role="alert"
        class="mt-3 flex items-start gap-2 rounded-sm border px-3 py-3 text-sm"
        :style="{ color: 'var(--danger)', borderColor: 'var(--danger)' }"
      >
        <AlertIcon class="mt-0.5" />
        <span>{{ error || summaryError || lookupError }}</span>
      </p>
    </div>

    <!-- 碼錶畫面（新增頁才有）。收起後不在 DOM 裡，碼錶照樣在走（狀態在 useBrewStopwatch）。
         收起時等收起的動畫結束（closed）才拿掉，否則動畫還沒開始就被卸載（2026-12-15） -->
    <BrewStopwatch
      v-if="stopwatch && stopwatchShown"
      :open="stopwatch.expanded.value"
      :stopwatch="stopwatch"
      :first-step-type="firstStepType"
      @fill="fillFromStopwatch"
      @closed="stopwatchShown = false"
    />

    <PourStepsSheet
      v-if="stepsOpen"
      v-model="steps"
      v-model:method-id="values.brew_method_id"
      :open="stepsOpen"
      :dose="values.dose"
      :methods="methods"
      :method-notice="methodNotice"
      :awaiting-dose="awaitingDose"
      :show-times="recordStepTimes"
      :times-pending="!stepTimesLoaded || stepTimesSaving"
      :times-error="stepTimesError"
      @toggle-times="toggleStepTimes"
      @close="stepsOpen = false"
    />
  </form>
</template>
