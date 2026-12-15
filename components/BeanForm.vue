<script setup lang="ts">
// 豆子表單，/beans/new 與 /beans/[id]/edit 共用。
//
// 必填只有 name（《01》§3.4、《02》§0.4）。其他欄位一律可空，
// 不得加任何前端必填驗證——這是首次流程能否成立的關鍵。
//
// 豆袋照片放在最上方，不是最下方（《02》§9）。
//
// 豆子表單沒有收合區，九個欄位全部可見。
// 咖啡店名緊接在豆名之後——豆袋上的資訊結構是「某某店的某某豆」，
// 店名是豆名的所屬關係，不是並列的另一個屬性。
// 一個欄位不值得做收合區，收合區機制留給真的很長的沖煮表單。
//
// 已喝完不在表單裡，由詳情頁的開關負責。
//
// 類型（2026-12-11，《02》§9.2）：產地卡片上方的分段切換「單品／配方」。單品的四欄（產國、產區、處理法、品種）
// 和配方的組成同時留在表單裡，切換時不清空；按下儲存時才只存當下選的類型（utils/bean.ts）。

const props = defineProps<{
  initial?: Partial<BeanFormValues>
  photoUrl?: string | null
  submitLabel: string
  busy?: boolean
  error?: string
  /** 自動暫存的 key。沒給就不做暫存。 */
  draftKey?: string
}>()

const emit = defineEmits<{
  submit: [payload: { values: BeanFormValues; photo: CompressedImage | null; photoCleared: boolean }]
}>()

const supabase = useSupabaseClient()

function initialValues(): BeanFormValues {
  // 一組都沒有時也顯示一組空的：組成至少有一組
  const components = props.initial?.components?.length
    ? props.initial.components.map(c => ({ ...c }))
    : [emptyComponent()]
  return {
  bean_type: props.initial?.bean_type ?? 'single_origin',
  components,
  name: props.initial?.name ?? '',
  roaster: props.initial?.roaster ?? '',
  roast_date: props.initial?.roast_date ?? '',
  roast_level: props.initial?.roast_level ?? null,
  country_id: props.initial?.country_id ?? null,
  region: props.initial?.region ?? '',
  processing_method_id: props.initial?.processing_method_id ?? null,
  variety_id: props.initial?.variety_id ?? null,
  official_notes: props.initial?.official_notes ?? '',
  }
}

const values = reactive<BeanFormValues>(initialValues())

const photo = ref<CompressedImage | null>(null)
const photoCleared = ref(false)
/** 拍豆袋辨識讀到、對不上現有選項的處理法與品種：儲存時才建立（下面「拍豆袋辨識」） */
const pendingLookups = reactive<PendingLookups>({ processing: null, variety: null })
const resolving = ref(false)
const nameError = ref('')
// 欄位層級的錯誤留在該欄位下方，但按鈕正下方也要有一則總結：
// 長表單上使用者的視線在按鈕附近，只在上方顯示會讓人以為沒反應。
const summaryError = ref('')
// 豆名的提示（欄位下方與標籤旁的驚嘆號）：一填好就消失，不等下一次按儲存（2026-12-15）。總提示照舊
watch(() => values.name, (name) => { if (name.trim()) nameError.value = '' })

// 產區是自由文字，建議來源是使用者自己填過的值，沒有歷史就沒有建議
const regionSuggestions = ref<string[]>([])


// 查表載入失敗時要講出來，不要讓下拉默默變成空的
const lookupError = ref('')

onMounted(async () => {
  try {
    await loadLookups()
  }
  catch (e) {
    lookupError.value = `產區建議讀不到：${errorText(e)}`
  }
})

async function loadLookups() {
  // 產國由 CountrySelect 自己查（它需要 continent 與英文名，欄位與這裡不同，
  // 共用同一個快取 key 會讓後到的那份缺欄位）。這裡只剩產區建議。
  const regionResult = await supabase
    .from('beans').select('region').not('region', 'is', null).order('region')
  const seen = (regionResult.data ?? []) as unknown as { region: string | null }[]
  regionSuggestions.value = [...new Set(seen.map(row => row.region).filter((v): v is string => !!v))]
}

function onPhotoPicked(picked: CompressedImage | null) {
  photo.value = picked
  photoCleared.value = picked === null
  // 使用者自己選了（或移除了）：還原來的那張與「沒能還原」的說明都不再適用
  photoNotice.value = ''
  setRestoredUrl(null)
}

const roastOptions: { value: RoastLevel; label: string }[] = (
  ['light', 'medium_light', 'medium', 'medium_dark', 'dark'] as RoastLevel[]
).map(value => ({ value, label: roastLabels[value] }))
// 膠囊上的文字（SelectField）：沒選時是 null，膠囊寫「選填」
const roastLabel = computed(() => values.roast_level ? roastLabels[values.roast_level] : null)

// ── 類型：單品／配方（2026-12-11，《02》§9.2）────────────────────────
// 切換時不清空任何東西：單品的四欄留著，切回單品就是切換前的內容。
// 從單品切到配方、而且組成還是空的時候，產國放進組成 1，產區、處理法、品種用空格合併成組成 1 的補充。
// 組成已經有內容（切過一次、或本來就是配方）就沿用，不再帶一次。

const typeOptions = [
  { value: 'single_origin', label: '單品' },
  { value: 'blend', label: '配方' },
] as const

/**
 * 類型和辨識結果的規則（utils/beanTypeSwitch.ts，《02》§9.1）：辨識結果出來之後自己切換過，之後再辨識才不改類型；
 * 辨識之前點的不算。編輯一支已經存成配方的豆子時一開始就算切換過。不進暫存
 */
const typeState = initialTypeState(props.initial?.bean_type)

function onTypePick(next: BeanType) {
  pickBeanType(typeState)
  setType(next, lastReadOrigins)
}

/**
 * 最近一次辨識的產地清單（Roger 2026-12-11 審 PR #4）。表單打開期間記著，切換類型時用來填新類型的空白欄位：
 * AI 判成配方、使用者切回單品，單品的欄位用第一筆填；反方向每一筆一組組成。不進暫存（重新整理之後就沒有了）
 */
let lastReadOrigins: BeanReadOrigin[] = []

/**
 * 切換類型。先用辨識的產地填新類型的空白欄位（applyReadOrigins）；
 * 切到配方、組成仍是空的，再把單品的欄位帶進組成 1（手動切換的規則）
 */
function setType(next: BeanType, origins: BeanReadOrigin[] = []) {
  if (next === values.bean_type) return
  values.bean_type = next
  // 浮現只播這次填了的欄位；其他的清掉，組成卡片（v-if）重新顯示時才不會重播上一次的
  const filled = applyReadOrigins(values, pendingLookups, origins)
  startReveal(filled)
  if (next !== 'blend' || values.components.some(hasComponentContent)) return
  const derived = singleToComponent(values, {
    processing: values.processing_method_id ? null : pendingLookups.processing,
    variety: values.variety_id ? null : pendingLookups.variety,
  })
  values.components = [derived]
  void completeDerivedNote(derived.note)
}

/** 表單裡的處理法、品種存的是 id：查到名稱之後補進組成 1 的補充（這段時間使用者動過補充就不補） */
async function completeDerivedNote(sentNote: string) {
  const ids = { processing: values.processing_method_id, variety: values.variety_id }
  if (!ids.processing && !ids.variety) return
  const [processing, variety] = await Promise.all([
    ids.processing ? supabase.from('processing_methods').select('name').eq('id', ids.processing).maybeSingle() : null,
    ids.variety ? supabase.from('varieties').select('name').eq('id', ids.variety).maybeSingle() : null,
  ])
  const first = values.components[0]
  if (!first || first.note !== sentNote || values.bean_type !== 'blend') return
  first.note = singleToComponent(values, {
    processing: (processing?.data as { name?: string } | null)?.name ?? pendingLookups.processing,
    variety: (variety?.data as { name?: string } | null)?.name ?? pendingLookups.variety,
  }).note
}

function addComponent() {
  values.components.push(emptyComponent())
}

async function removeComponent(index: number) {
  values.components.splice(index, 1)
  if (!values.components.length) values.components.push(emptyComponent())
  // 那一組不見了，焦點不能掉到 <body>：移到前一組（刪的是第一組時是新的第一組）的產國
  await nextTick()
  document.getElementById(`bean-component-country-${Math.max(0, index - 1)}`)?.focus()
}

async function submit() {
  // 錯誤訊息只在送出時顯示，不在輸入過程中即時跳出（《03》§4.1）
  nameError.value = values.name.trim() ? '' : '豆名尚未填寫'
  if (nameError.value) {
    summaryError.value = '沒有儲存：豆名尚未填寫'
    return
  }
  summaryError.value = ''
  if (resolving.value) return
  resolving.value = true
  const resolved = await resolvePendingLookups()
  resolving.value = false
  if (!resolved) return
  emit('submit', {
    values: { ...values, name: values.name.trim() },
    photo: photo.value,
    photoCleared: photoCleared.value,
  })
}

// ── 自動暫存（§6）────────────────────────────────────────
// 文字欄位進 localStorage（useFormDraft），豆袋照片進 IndexedDB（draftPhotos），
// 兩邊用同一個 key。手機瀏覽器會回收背景分頁，切去別的 app 再回來就等同
// 重新整理——照片不暫存的話，最容易遺失資料的情境正好把它弄丟。
//
// 文字暫存裡的 photo 只是「本來有照片」的標記：
//   - 照片讀不回來時靠它說明，其他欄位照常還原
//   - 只選了照片、還沒打字的表單也會被暫存——照片是逃生路徑，
//     不想打字的人第一個動作就是它
//
// photoRemoved 記的是「按過移除」。編輯頁上已上傳的那張不在 photo 裡，
// 不另外記的話，重新載入後舊照片會回來、儲存時也不會刪——
// 使用者以為移除了，實際上沒有。

type BeanDraft = BeanFormValues & {
  /** 2026-12-11 以前的暫存有這一欄（自己切換過類型）。現在不存、還原時也不用：辨識之前的切換不算 */
  typeTouched?: boolean
  photo?: boolean
  photoRemoved?: boolean
  /** 拍豆袋辨識讀到、還沒建立的處理法與品種（儲存時才建立） */
  pendingProcessing?: string | null
  pendingVariety?: string | null
}

const BEAN_REFERENCE_FIELDS = ['country_id', 'processing_method_id', 'variety_id']
const draftNote = ref('')
const photoNotice = ref('')
/** 從暫存還原的照片。預覽優先用它，其次才是已經上傳的那張 */
const restoredPhotoUrl = ref<string | null>(null)
/** 「全部清除」時換 key 讓 PhotoField 重建，連它自己的預覽一起清掉 */
const photoFieldKey = ref(0)
/** 已經寫進 IndexedDB 的那張——還原回來的不必再寫一次 */
let persistedPhoto: CompressedImage | null = null

function setRestoredUrl(url: string | null) {
  if (restoredPhotoUrl.value) URL.revokeObjectURL(restoredPhotoUrl.value)
  restoredPhotoUrl.value = url
}
onBeforeUnmount(() => setRestoredUrl(null))

async function restorePhoto(storageKey: string) {
  const image = await draftPhotos.load(storageKey)
  // 等 IndexedDB 的這段時間使用者已經自己選了照片：以他選的為準
  if (photo.value) return
  if (!image) {
    photoNotice.value = PHOTO_NOT_RESTORED
    return
  }
  persistedPhoto = image
  photo.value = image
  photoCleared.value = false
  setRestoredUrl(URL.createObjectURL(image.blob))
}

function resetPhoto() {
  photo.value = null
  photoCleared.value = false
  photoNotice.value = ''
  setRestoredUrl(null)
  photoFieldKey.value++
}

async function sanitizeDraft(incoming: BeanDraft): Promise<BeanDraft> {
  const alive = new Set<string>()
  // 舊版的暫存沒有類型與組成：當成單品、一組空的組成
  const components = Array.isArray(incoming.components) && incoming.components.length
    ? incoming.components.map(c => ({ country_id: c?.country_id ?? null, note: typeof c?.note === 'string' ? c.note : '' }))
    : [emptyComponent()]
  const countryIds = [incoming.country_id, ...components.map(c => c.country_id)].filter((id): id is string => !!id)
  const [countryRes, processingRes, varietyRes] = await Promise.all([
    countryIds.length
      ? supabase.from('countries').select('id').in('id', countryIds)
      : Promise.resolve({ data: [] }),
    incoming.processing_method_id
      ? supabase.from('processing_methods').select('id').in('id', [incoming.processing_method_id])
      : Promise.resolve({ data: [] }),
    incoming.variety_id
      ? supabase.from('varieties').select('id').in('id', [incoming.variety_id])
      : Promise.resolve({ data: [] }),
  ])
  for (const result of [countryRes, processingRes, varietyRes]) {
    for (const row of (result.data ?? []) as unknown as { id: string }[]) alive.add(row.id)
  }

  const pruned = pruneMissingIds(
    incoming as unknown as Record<string, unknown>,
    BEAN_REFERENCE_FIELDS,
    id => alive.has(id),
  )
  // 組成裡的產國：產國表是系統表，正常不會不見；不見了就清掉，不另外說明
  const data = pruned.data as unknown as BeanDraft
  data.bean_type = incoming.bean_type === 'blend' ? 'blend' : 'single_origin'
  data.components = components.map(c => ({ ...c, country_id: c.country_id && alive.has(c.country_id) ? c.country_id : null }))
  if (pruned.dropped.length) {
    draftNote.value = droppedFieldsMessage(pruned.dropped)
  }
  return data
}

// 實際存放的 key 帶使用者 id：A 的暫存與照片 B 讀不到（utils/draft.ts）
const storageKey = useScopedDraftKey(props.draftKey)
const draft = storageKey
  ? useFormDraft<BeanDraft>(storageKey, {
      read: () => ({
        ...values,
        photo: photo.value !== null,
        photoRemoved: photoCleared.value,
        pendingProcessing: pendingLookups.processing,
        pendingVariety: pendingLookups.variety,
      }),
      restore: ({ photo: hadPhoto, photoRemoved, pendingProcessing, pendingVariety, typeTouched: _oldTouched, ...data }) => {
        Object.assign(values, data)
        if (!values.components?.length) values.components = [emptyComponent()]
        pendingLookups.processing = pendingProcessing ?? null
        pendingLookups.variety = pendingVariety ?? null
        // 兩者互斥：移除後再選一張，photoCleared 就回到 false
        if (photoRemoved) photoCleared.value = true
        else if (hadPhoto) void restorePhoto(storageKey)
      },
      reset: () => {
        Object.assign(values, initialValues())
        Object.assign(typeState, initialTypeState(props.initial?.bean_type))
        draftNote.value = ''
        resetPhoto()
        resetRead()
      },
      // 儲存成功、重新開始、全部清除都走這裡：照片與文字一起刪
      onClear: () => {
        persistedPhoto = null
        void draftPhotos.remove(storageKey)
      },
      sanitize: sanitizeDraft,
    })
  : null

// 選照片、換照片、移除照片都立刻寫進 IndexedDB，不等 debounce：
// 照片是整份表單裡最難重來的東西
if (storageKey) {
  watch(photo, (value) => {
    if (value === persistedPhoto) return
    persistedPhoto = value
    if (value) void draftPhotos.save(storageKey, value)
    else void draftPhotos.remove(storageKey)
  })
}

// 儲存成功後由頁面呼叫
defineExpose({ clearDraft: () => draft?.clear() })

// ── 拍豆袋辨識（V2，2026-12-10；《02》§9.1、《03》§4.26）──────────────────
// 狀態依「有沒有封面」決定，不分新增或編輯：
//   沒有封面：照片框裡只有一顆「拍攝照片並進行影像辨識」。選好照片後，裁切封面和辨識同時開始（辨識用原圖）
//   已有封面：照片下方另一顆「拍攝照片以填寫空白欄位」：照片只拿來辨識，不保存、不裁切。
//             沒有空白欄位、或累計 4 張之後不顯示
// 結果只填空白的欄位（utils/beanPhotoFill.ts）；辨識進行中使用者自己填了的欄位不覆蓋。

const supabaseUserId = useCurrentUserId()
const cache = useQueryCache()

const photoField = ref<{ crop: (file: File) => void } | null>(null)
const formEl = ref<HTMLElement | null>(null)
// 浮動列的 teleport 目標（tests/unit/portal.test.mjs）
const portalTarget = usePortalTarget(formEl)
const readInput = ref<HTMLInputElement | null>(null)
/** 這一次選的照片要不要同時當封面 */
const readMode = ref<'cover' | 'fill'>('fill')
const reading = ref(false)
/** 超過 10 秒：浮動列問要不要取消 */
const readSlow = ref(false)
const readFailure = ref<BeanReadFailure | null>(null)
/** 手寫提示。不擋操作，存檔後消失（離開這一頁） */
const readWarning = ref('')
/** 這張表單累計送去辨識的照片數 */
const readCount = ref(0)
/** 這一次開始辨識時是空白的欄位：只有它們顯示佔位橫條 */
const readTargets = ref<ReadonlySet<BeanReadField>>(new Set())
/** 結果浮現的順序（由上而下）與第幾次 */
const revealOrder = ref<Partial<Record<BeanReadField, number>>>({})
const revealRun = ref(0)
/** 這一次填進來的那幾組產地（物件本身）。之後新增的組不在裡面，不播（utils/beanTypeSwitch.ts） */
const revealedComponents = shallowRef<Set<object>>(new Set())
let revealClearTimer: ReturnType<typeof setTimeout> | undefined

/**
 * 開始一次浮現：只播 filled 這幾欄（沒填就是清空，例如切換類型時沒有用辨識結果填任何欄位）。
 * 播完就清掉標記，之後卡片重新顯示、新增或刪除產地都沒有東西可以播
 */
function startReveal(filled: BeanReadField[]) {
  clearTimeout(revealClearTimer)
  revealOrder.value = revealOrderOf(filled)
  revealedComponents.value = new Set(filled.includes('components') ? values.components.map(c => toRaw(c)) : [])
  if (!filled.length) return
  revealRun.value++
  revealClearTimer = setTimeout(() => {
    revealOrder.value = {}
    revealedComponents.value = new Set()
  }, revealDuration(filled.length, REVEAL_STAGGER_MS, REVEAL_MS, GLOW_FADE_MS))
}
/** 讀到兩個以上的烘焙日期：烘焙日期的選單 */
const roastDateOptions = ref<string[]>([])

/** 上一次送出的照片（壓縮過的）：「重試」用同一張 */
let lastReadPhoto: Blob | null = null
let readController: AbortController | null = null
let slowTimer: ReturnType<typeof setTimeout> | undefined

const hasCover = computed(() => photo.value !== null || (!photoCleared.value && !!(restoredPhotoUrl.value ?? props.photoUrl)))
const blankCount = computed(() => beanBlankFields(values, pendingLookups).length)
const canReadMore = computed(() => readCount.value < MAX_READ_PHOTOS && blankCount.value > 0)
/** 照片框裡的辨識按鈕（沒有封面） */
const showCoverRead = computed(() => !hasCover.value && (reading.value || canReadMore.value))
/** 照片下方的辨識按鈕（已有封面） */
const showFillRead = computed(() => hasCover.value && (reading.value || canReadMore.value))

function openReadPicker(mode: 'cover' | 'fill') {
  readMode.value = mode
  readInput.value?.click()
}

async function onReadPick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 同一張再選一次時 change 才會再觸發
  input.value = ''
  if (!file) return
  if (readMode.value === 'cover') photoField.value?.crop(file)
  readFailure.value = null
  let image: Blob
  try {
    // 和封面同一套壓縮（長邊 1600、0.8、WebP，Safari 是 JPEG）：壓得更小的話手寫會讀錯（/bean-photo-api.md）
    image = (await compressBeanPhoto(file)).blob
  }
  catch (e) {
    // 依原因分開：超過 2MB、裝置暫時無法處理（畫布、轉檔、能解的格式卻解碼失敗）、瀏覽器解不開的格式（例如不是 Safari 的 HEIC）
    console.warn('[bean-photo-read] 照片壓縮沒有成功', e)
    readFailure.value = beanReadFailureFromPhoto(e)
    return
  }
  readCount.value++
  lastReadPhoto = image
  void runRead(image)
}

function stopReading() {
  clearTimeout(slowTimer)
  reading.value = false
  readSlow.value = false
  readTargets.value = new Set()
  readController = null
}

async function runRead(image: Blob) {
  readFailure.value = null
  // 送出前就判斷離線，不等逾時（Roger 2026-12-10）
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    readFailure.value = beanReadFailure('offline')
    return
  }
  readController?.abort()
  const mine = new AbortController()
  readController = mine
  reading.value = true
  readSlow.value = false
  readTargets.value = new Set(beanBlankFields(values, pendingLookups))
  clearTimeout(slowTimer)
  slowTimer = setTimeout(() => { if (readController === mine) readSlow.value = true }, READ_SLOW_MS)
  try {
    const body = new FormData()
    body.append('photos', image, image.type === 'image/webp' ? 'photo.webp' : 'photo.jpg')
    const response = await fetch('/api/bean-photo/read', { method: 'POST', body, signal: mine.signal, credentials: 'same-origin' })
    const json: unknown = await response.json().catch(() => null)
    if (mine.signal.aborted) return
    if (!response.ok) {
      readFailure.value = beanReadFailureFromResponse(response.status, json)
      return
    }
    const parsed = parseReadSuccess(json)
    if (!parsed) {
      readFailure.value = beanReadFailure('service_unavailable')
      return
    }
    showReadResult(parsed.fields, parsed.warning)
  }
  catch {
    if (mine.signal.aborted) return
    readFailure.value = beanReadFailure(navigator.onLine === false ? 'offline' : 'service_unavailable')
  }
  finally {
    if (readController === mine) stopReading()
  }
}

function showReadResult(fields: BeanReadFields, warning: string | null) {
  // 類型跟著辨識的結果走，除非辨識結果出來之後使用者自己切換過（utils/beanTypeSwitch.ts）。
  // 這張表單第一次辨識一律照結果。切換的規則和手動切換一樣（setType）：從單品切到配方、組成還是空的時候，單品的欄位帶進組成 1
  if (readBeanTypeResult(typeState)) setType(fields.bean_type)
  const filled = applyReadFields(values, pendingLookups, fields)
  lastReadOrigins = fields.origins
  if (filled.includes('roast_date') && fields.roast_date_options.length >= 2) roastDateOptions.value = fields.roast_date_options
  startReveal(filled)
  if (warning) readWarning.value = warning
}

/** 取消辨識：欄位回到空白（結果不會再填進來），照片保留 */
function cancelRead() {
  readController?.abort()
  stopReading()
}

function onReadAction() {
  const action = readFailure.value?.action
  if (action === 'retry' && lastReadPhoto) void runRead(lastReadPhoto)
  else if (action === 'retake') openReadPicker(hasCover.value ? 'fill' : 'cover')
}
/** 「重新拍攝」也是再送一張照片：累計 4 張之後不配 */
const readActionLabel = computed(() => {
  const failure = readFailure.value
  if (!failure?.actionLabel) return null
  if (failure.action === 'retry' && !lastReadPhoto) return null
  if (failure.action === 'retake' && readCount.value >= MAX_READ_PHOTOS) return null
  return failure.actionLabel
})

function resetRead() {
  cancelRead()
  readFailure.value = null
  readWarning.value = ''
  clearTimeout(revealClearTimer)
  revealOrder.value = {}
  revealedComponents.value = new Set()
  roastDateOptions.value = []
  lastReadOrigins = []
  pendingLookups.processing = null
  pendingLookups.variety = null
}

onBeforeUnmount(() => {
  readController?.abort()
  clearTimeout(slowTimer)
})

/** AiFillValue 的 props：這一欄的佔位橫條與結果浮現 */
function fill(field: BeanReadField, barWidth: string, barHeight?: string) {
  return {
    loading: reading.value && readTargets.value.has(field) && isBeanFieldBlank(field, values, pendingLookups),
    // 空白的欄位（顯示「選填」）一律不播
    reveal: fieldReveal(revealOrder.value, field, isBeanFieldBlank(field, values, pendingLookups)),
    run: revealRun.value,
    barWidth,
    barHeight,
  }
}

/** 產地的一格：這一組是這一次填進來的、而且這一格有值才播；佔位橫條和其他欄位一樣看整個「產地」是不是空白 */
function fillComponent(component: BeanComponentValue, value: string | null, barWidth: string) {
  return { ...fill('components', barWidth), reveal: componentReveal(revealOrder.value, revealedComponents.value, toRaw(component), value) }
}

// ── 烘焙日期的選單：讀到兩個以上的日期時 ──
const OTHER_DATE = '__other'
const roastDateChoiceList = computed(() => roastDateChoices(roastDateOptions.value, values.roast_date))
const otherDateInput = ref<HTMLInputElement | null>(null)

function onRoastDateChoice(event: Event) {
  const select = event.target as HTMLSelectElement
  if (select.value !== OTHER_DATE) {
    values.roast_date = select.value
    return
  }
  // 「選擇其他日期…」：選單回到目前的值，開原生的日期選擇器
  select.value = values.roast_date
  const input = otherDateInput.value
  if (!input) return
  input.value = values.roast_date
  try {
    input.showPicker()
  }
  catch {
    input.focus()
    input.click()
  }
}

// ── 儲存時才建立對不上現有選項的處理法、品種 ──
const LOOKUPS = [
  { key: 'processing', table: 'processing_methods', idField: 'processing_method_id' },
  { key: 'variety', table: 'varieties', idField: 'variety_id' },
] as const

async function resolvePendingLookups(): Promise<boolean> {
  for (const { key, table, idField } of LOOKUPS) {
    const name = pendingLookups[key]?.trim()
    if (!name || values[idField]) continue
    if (!supabaseUserId.value) {
      summaryError.value = SESSION_EXPIRED
      return false
    }
    // 已經有同名的（系統內建或自己建過的）就用那一筆，不建第二筆
    const found = await supabase.from(table).select('id').eq('name', name).limit(1)
    let id = ((found.data ?? []) as unknown as { id: string }[])[0]?.id
    if (!id) {
      const { data: created, error: createError } = await supabase
        .from(table)
        .insert({ name, user_id: supabaseUserId.value } as never)
        .select('id')
        .single()
      const createdId = (created as unknown as { id: string } | null)?.id
      if (createError || !createdId) {
        summaryError.value = `沒有儲存：新增「${name}」失敗：${errorText(createError)}`
        return false
      }
      id = createdId
      cache.invalidateAfter({ kind: 'lookup', table })
    }
    values[idField] = id
    pendingLookups[key] = null
  }
  return true
}


</script>

<template>
  <form ref="formEl" novalidate @submit.prevent="submit">
    <DraftBanner
      v-if="draft?.recovered.value"
      :note="draftNote"
      class="mb-6"
      @clear-all="draft.clearAll()"
    />

    <p
      v-else-if="draftNote"
      class="mb-6 rounded-sm px-3 py-2 text-sm"
      :style="{ background: 'var(--accent-wash)', color: 'var(--on-accent-wash)' }"
    >
      {{ draftNote }}
    </p>

    <DraftOverlay
      v-if="draft"
      :open="draft.pending.value !== null"
      @accept="draft.accept()"
      @discard="draft.discard()"
    />
    <!-- 逃生路徑：放在最上方，且不進卡片——它是媒體區塊不是欄位列，
         塞進卡片會變成框中框。 -->
    <!-- 按了「移除」就不再退回已上傳的那張：儲存時它會被刪掉，預覽要與之一致 -->
    <PhotoField
      ref="photoField"
      :key="photoFieldKey"
      :preview-url="photoCleared ? null : (restoredPhotoUrl ?? photoUrl ?? null)"
      :notice="photoNotice"
      @picked="onPhotoPicked"
    >
      <!-- 沒有封面：照片框裡只有辨識按鈕（Figma D）。選好照片後裁切封面和辨識同時開始 -->
      <template v-if="showCoverRead" #empty>
        <PhotoReadButton inset :busy="reading" @click="openReadPicker('cover')">
          {{ reading ? '辨識中' : '拍攝照片並進行影像辨識' }}
        </PhotoReadButton>
      </template>

    </PhotoField>

    <!-- 辨識用的檔案輸入（封面有自己的，在 PhotoField 裡）。tabindex -1 的理由同 PhotoField -->
    <input
      ref="readInput"
      type="file"
      accept="image/*"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onReadPick"
    >

    <!-- 已有封面：另一顆按鈕，照片只拿來辨識、不保存（Figma A、B、C）。
         錯誤與手寫提示都在辨識按鈕下方（沒有封面時在照片框下方） -->
    <div
      v-if="showFillRead || readFailure || readWarning"
      class="flex flex-col gap-3"
      :style="{ marginTop: 'var(--gap-group)' }"
    >
      <PhotoReadButton v-if="showFillRead" :busy="reading" @click="openReadPicker('fill')">
        {{ reading ? '辨識中' : '拍攝照片以填寫空白欄位' }}
      </PhotoReadButton>
      <!-- 錯誤：文字加右側一個按鈕（重試／重新拍攝）。圖示和第一行對齊，訊息換行時不會被擠到圖示下面 -->
      <div v-if="readFailure" class="flex items-center gap-3">
        <p role="alert" class="flex min-w-0 flex-1 items-start gap-2 text-sm" :style="{ color: 'var(--danger)' }">
          <AlertIcon :size="14" class="mt-1" :style="{ color: 'var(--danger-icon)' }" />
          <span class="min-w-0">{{ readFailure.message }}</span>
        </p>
        <AppButton v-if="readActionLabel" variant="outline" @click="onReadAction">{{ readActionLabel }}</AppButton>
      </div>
      <FormNote v-if="readWarning" tone="notice">{{ readWarning }}</FormNote>
    </div>

    <!-- 卡片的分組（Figma 沒有畫這張表單，照記錄表單的做法與 iOS inset grouped 列表的慣例分）：
         這支豆子是誰／烘焙／產地與處理／官方風味描述。卡片之間 --gap-group。
         說明與錯誤用 FormNote，顯示在所在卡片的下方 -->
    <div class="flex flex-col" :style="{ gap: 'var(--gap-group)', marginTop: 'var(--gap-group)' }">
    <FormCard>
      <FormRow>
        <!-- 只有必填欄位有標示，其他不標，讓對比本身說明「其他都可空」。
             必填的列自己寫標籤（tests/unit/required-placeholder.test.mjs 靠這個標記找必填欄位） -->
        <div class="sheet-row">
          <label class="sheet-label" for="bean-name">豆名<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span><AlertIcon v-if="nameError" class="sheet-label-alert" /></label>
          <div class="sheet-value">
            <AiFillValue v-bind="fill('name', '8rem')">
              <SheetText id="bean-name" v-model="values.name" placeholder="輸入豆名" />
            </AiFillValue>
          </div>
        </div>
      </FormRow>
      <FormNote v-if="nameError" tone="error">{{ nameError }}</FormNote>

      <FormRow label="咖啡店名" for="bean-roaster">
        <AiFillValue v-bind="fill('roaster', '7rem')">
          <SheetText id="bean-roaster" v-model="values.roaster" />
        </AiFillValue>
      </FormRow>

    </FormCard>

    <FormCard>
      <FormRow label="烘焙日期" for="bean-roast-date" tall>
        <!-- 膠囊上的字自己寫（utils/formDate.ts）：沒填是「選填」（iOS 的空日期什麼都不畫），
             填了是 YYYY/MM/DD，寬度貼合文字。原生的日期透明蓋在上面，點了照樣開系統的選擇器 -->
        <AiFillValue v-bind="fill('roast_date', '7rem')">
          <!-- 拍豆袋辨識讀到兩個以上的日期：原生的選單列出讀到的日期，最後一項「選擇其他日期…」開原生的日期選擇器（《02》§9.1） -->
          <SelectField class="select-field--nowrap" :text="pillDate(values.roast_date) ?? '選填'" :empty="!pillDate(values.roast_date)" v-if="roastDateChoiceList.length">
            <select id="bean-roast-date" :value="values.roast_date" @change="onRoastDateChoice">
              <option v-if="!values.roast_date" value="" disabled>選填</option>
              <option v-for="date in roastDateChoiceList" :key="date" :value="date">{{ pillDate(date) }}</option>
              <option :value="OTHER_DATE">選擇其他日期…</option>
            </select>
          </SelectField>
          <SelectField class="select-field--nowrap" :text="pillDate(values.roast_date) ?? '選填'" :empty="!pillDate(values.roast_date)" v-else>
            <input
              id="bean-roast-date"
              v-model="values.roast_date"
              type="date"
            >
          </SelectField>
        </AiFillValue>
        <input
          v-if="roastDateChoiceList.length"
          ref="otherDateInput"
          type="date"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          @change="values.roast_date = ($event.target as HTMLInputElement).value"
        >
      </FormRow>
      <FormNote field="烘焙日期">填寫後顯示養豆天數</FormNote>

      <FormRow label="烘焙度" for="bean-roast-level" tall>
        <AiFillValue v-bind="fill('roast_level', '4rem')">
          <SelectField :text="roastLabel ?? '選填'" :empty="!roastLabel">
            <select id="bean-roast-level" v-model="values.roast_level">
              <option :value="null">選填</option>
              <option v-for="option in roastOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </SelectField>
        </AiFillValue>
      </FormRow>

    </FormCard>

    <!-- 類型與產地（2026-12-11，Figma 3740:2337、3740:2373、3750:2705）：分段切換在產地卡片外面的上方，和卡片包成一組，間距 12 -->
    <div class="flex flex-col gap-3">
      <SegmentedControl
        :model-value="values.bean_type"
        :options="typeOptions"
        label="豆子類型"
        @update:model-value="onTypePick"
      />

      <FormCard v-if="values.bean_type === 'single_origin'">
        <FormRow>
          <CountrySelect v-model="values.country_id" :fill="fill('country_id', '4.5rem')" />
        </FormRow>

        <FormRow label="產區" for="bean-region">
          <AiFillValue v-bind="fill('region', '8rem')">
            <SheetText id="bean-region" v-model="values.region" list="bean-region-options" />
          </AiFillValue>
          <!-- 建議來自使用者填過的值，沒有歷史就沒有建議，不擋任何輸入 -->
          <datalist id="bean-region-options">
            <option v-for="suggestion in regionSuggestions" :key="suggestion" :value="suggestion" />
          </datalist>
        </FormRow>

        <FormRow>
          <LookupSelect
            v-model="values.processing_method_id"
            v-model:pending-name="pendingLookups.processing"
            label="處理法"
            table="processing_methods"
            :fill="fill('processing', '4rem')"
          />
        </FormRow>

        <FormRow>
          <LookupSelect
            v-model="values.variety_id"
            v-model:pending-name="pendingLookups.variety"
            label="品種"
            table="varieties"
            :fill="fill('variety', '6rem')"
          />
        </FormRow>

      </FormCard>

      <!-- 配方：沒有產國、產區、處理法、品種，改成產地（2026-12-11 第二版，Figma 3740:2337、3740:2373）。
           每一組一張卡片，上面一行在卡片外：「產地 N」＋垃圾桶（只剩一組時沒有），和分段子頁的每一段同一種做法（PourStepsSheet）。
           卡片裡是產國（選單）和補充（輸入），最下面是「新增產地」的膠囊列。一組都沒有時也顯示一組空的 -->
      <template v-else>
        <!-- key 是那一組本身，不是位置：刪掉前面的，後面的不重新建立、不重播浮現 -->
        <div v-for="(component, index) in values.components" :key="componentKey(toRaw(component))">
          <div class="card-pad-x mb-2 flex min-h-11 items-center gap-3">
            <p class="flex-1 text-heading-m font-medium text-muted">產地 {{ index + 1 }}</p>
            <!-- 刪除這一組：垃圾桶（Lucide 的 trash-2，《03》§3），和分段子頁同一個 -->
            <button
              v-if="values.components.length > 1"
              type="button"
              class="-mr-3 shrink-0"
              :style="{ color: 'var(--icon-muted)', minHeight: 'var(--touch-min)', minWidth: 'var(--touch-min)' }"
              :aria-label="`刪除產地 ${index + 1}`"
              @click="removeComponent(index)"
            >
              <svg
                width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" class="mx-auto"
                fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"
              >
                <path d="M10 11v6" />
                <path d="M14 11v6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                <path d="M3 6h18" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>
          </div>
          <FormCard>
            <FormRow>
              <CountrySelect :id="`bean-component-country-${index}`" v-model="component.country_id" :fill="fillComponent(component, component.country_id, '4.5rem')" />
            </FormRow>
            <FormRow label="補充" :for="`bean-component-note-${index}`">
              <AiFillValue v-bind="fillComponent(component, component.note, '8rem')">
                <SheetText :id="`bean-component-note-${index}`" v-model="component.note" />
              </AiFillValue>
            </FormRow>
          </FormCard>
        </div>

        <!-- 新增產地：只有一列的動作，膠囊形（FormCard 的 pill），--accent-text、靠左（Figma 3762:2861） -->
        <FormCard pill>
          <button type="button" class="component-add card-pad-x text-heading-m" @click="addComponent">新增產地</button>
        </FormCard>
      </template>
    </div>

    <!-- 只有一列：膠囊形（FormCard 的 pill）。打成好幾行時圓角不變 -->
    <FormCard pill>
      <FormRow label="官方風味描述" for="bean-notes">
        <AiFillValue v-bind="fill('official_notes', '9rem')">
          <textarea
            id="bean-notes"
            v-model="values.official_notes"
            rows="3"
            placeholder="選填"
            class="sheet-input"
          />
        </AiFillValue>
      </FormRow>
    </FormCard>
    </div>

    <!-- 表單最下方的儲存：滿寬，所以是膠囊形（AppButton 的 block，《03》§4.18） -->
    <AppButton block
      type="submit"
      :busy="busy || resolving"
      :style="{ marginTop: 'var(--gap-section)' }"
    >
      {{ busy || resolving ? '儲存中' : submitLabel }}
    </AppButton>

    <!-- 暫存狀態：使用者在按儲存之前擔心東西安不安全，視線在這裡（《03》§4.11） -->
    <DraftStatus v-if="draft" :status="draft.status.value" class="mt-2" />

    <!-- 錯誤訊息在按鈕正下方。放上方時長表單一捲動就看不到，
         使用者會以為「按了沒反應」。 -->
    <p
      v-if="error || summaryError || lookupError"
      role="alert"
      class="mt-3 flex items-start gap-2 rounded-sm border px-3 py-3 text-sm"
      :style="{ color: 'var(--danger)', borderColor: 'var(--danger)' }"
    >
      <AlertIcon class="mt-0.5" />
      <span>{{ error || summaryError || lookupError }}</span>
    </p>

    <!-- 辨識超過 10 秒：下方的浮動列（Figma B）。樣式和頁面層級的提示一樣（BrewShare 的頁底提示）：
         表單頁沒有分頁列，貼著螢幕底、避開 iPhone 底部的橫線 -->
    <Teleport :to="portalTarget">
      <div
        v-if="reading && readSlow"
        role="status"
        class="fixed z-40 flex items-center justify-between gap-1 rounded-md py-2 pl-5 pr-1"
        :style="{
          bottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 12px)',
          left: 'var(--fixed-left)',
          right: 'var(--fixed-right)',
          background: 'var(--surface)',
          boxShadow: 'var(--overlay-shadow)',
        }"
      >
        <p class="min-w-0 text-body-l">辨識時間稍長，是否取消辨識？</p>
        <AppButton variant="text" @click="cancelRead">取消辨識</AppButton>
      </div>
    </Teleport>
  </form>
</template>

<style scoped>
/* 新增產地（Figma 3762:2861）：一列 56px（--sheet-row-h），整列都可以點 */
.component-add {
  display: flex;
  align-items: center;
  width: 100%;
  height: var(--sheet-row-h);
  color: var(--accent-text);
  text-align: left;
}
</style>
