<script setup lang="ts">
// 沖煮表單的豆子欄位（《02-功能規格》§5 區塊一）。點了打開選擇頁（SelectSheet，2026-12-20，《03》§4.30；Figma A–C）。
//
// 清單：「未喝完」不加標題、「已喝完」有標題（和豆子列表同一個分組）。每列和豆子列表同一種（TwoLineRow 加縮圖：豆名；咖啡店、養豆），沒有 ›。
// 豆子是必填：點已選的那一支沒反應（utils/selectSheet.ts）。✓ 才換，✕ 不改。
// 搜尋比對豆名與咖啡店名（filterLookup，店名當別名），打字時不分組。找不到完全相符的，結果後面是「＋ 新增「…」」。
// 清單最後是「＋ 新增豆子」，自成一區。
//
// **就地新增**（第二層，「新增豆子」）：只要豆名 ＋ 可選拍照。按 ✓ 存好、選定剛建立的那一支、整個選擇頁關掉，
// **不得跳離頁面導致已填內容遺失**——所以新增流程完全在選擇頁裡完成，不做路由跳轉。
// 從「新增「…」」進來時豆名帶入打的字（上次留下的內容優先）。‹ 回到清單，填到一半的內容留著。

interface BeanOption {
  id: string
  name: string
  /** 咖啡店名：清單每一列的第二行，搜尋也比對它（2026-12-11）。舊的快取裡沒有這一欄 */
  roaster?: string | null
  is_finished: boolean
  roast_date: string | null
  /** 縮圖（2026-12-20，選擇頁的列和豆子列表同一種）。舊的快取裡沒有這兩欄 */
  photo_path?: string | null
  roast_level?: RoastLevel | null
}

const BEAN_OPTION_SELECT = 'id, name, roaster, is_finished, roast_date, photo_path, roast_level'

const props = defineProps<{
  modelValue: string | null
  error?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [string | null]
  'selected': [BeanOption | null]
}>()

const supabase = useSupabaseClient()
const cache = useQueryCache()
const userId = useCurrentUserId()
const { upload, thumbnailUrls } = useBeanPhotos()

const beans = ref<BeanOption[]>([])
const photoUrls = ref<Map<string, string>>(new Map())
const loading = ref(true)
const loadError = ref('')

// ── 選擇頁 ──
/** 掛在 DOM 上（關閉的動畫結束才拿掉） */
const shown = ref(false)
const open = ref(false)
const query = ref('')
const creating = ref(false)
const draftId = ref<string | null>(null)
let selection = createSelection<string>(null, true, draftId)
const sheet = ref<{ revealSelected: () => boolean } | null>(null)

// 就地新增的內容關掉不清空——使用者以為那只是「填一格」，
// 不會想到還要按儲存。詳見 useInlineDraft。
interface BeanInlineDraft { name: string, photo: CompressedImage | null }
// 豆名進 localStorage、照片進 IndexedDB：分頁被回收之後回來還在。
// 沖煮表單本身會還原，這一格若消失，使用者只會看到豆子那格空了。
// 記憶體層與持久層都用帶使用者 id 的 key：沒登出就換帳號時，B 打開的不會是 A 建到一半的豆子
const inlineKey = useScopedDraftKey('draft:bean:inline')
const inlineDraft = useInlineDraft<BeanInlineDraft>(
  inlineKey ?? 'draft:bean:inline',
  () => ({ name: '', photo: null }),
  inlineKey ? { key: inlineKey, photoField: 'photo' } : undefined,
)
const restored = inlineDraft.read()

const draftName = ref(restored.name)
const draftPhoto = ref<CompressedImage | null>(restored.photo)
/** 暫存說本來有照片、照片卻讀不回來時的說明 */
const photoNotice = ref('')

/** 分頁被回收、重新載入後，把建到一半的豆子拿回來 */
async function restoreInlineDraft() {
  const recovered = await inlineDraft.restore()
  // 等 IndexedDB 的這段時間使用者已經開始填了：以他填的為準
  if (!recovered || draftName.value || draftPhoto.value) return
  draftName.value = recovered.data.name
  draftPhoto.value = recovered.data.photo
  photoNotice.value = recovered.photoLost ? PHOTO_NOT_RESTORED : ''
}

function onDraftPhotoPicked(picked: CompressedImage | null) {
  draftPhoto.value = picked
  photoNotice.value = ''
}

// 每次改動都寫回去，而不是只在關閉時寫：關閉的路徑不只一條
//（‹、✕、返回鍵、整個元件被卸載），漏掉任何一條都會掉資料
watch([draftName, draftPhoto], () => {
  inlineDraft.save({ name: draftName.value, photo: draftPhoto.value })
})

// 已經留著內容時，照片要看得見才知道它還在。Blob 換成可以放進 <img> 的網址
const draftPhotoUrl = ref<string | null>(null)
watch(draftPhoto, (value) => {
  if (draftPhotoUrl.value) URL.revokeObjectURL(draftPhotoUrl.value)
  draftPhotoUrl.value = value ? URL.createObjectURL(value.blob) : null
}, { immediate: true })
onBeforeUnmount(() => {
  if (draftPhotoUrl.value) URL.revokeObjectURL(draftPhotoUrl.value)
})
const saving = ref(false)
const createError = ref('')

const selected = computed(() => beans.value.find(bean => bean.id === props.modelValue) ?? null)
const searching = computed(() => query.value.trim().length > 0)
const lookupShape = computed(() => beans.value.map(bean => ({
  // 咖啡店名當成別名比對：打店名也找得到這支豆子
  id: bean.id, name: bean.name, aliases: bean.roaster?.trim() ? [bean.roaster.trim()] : [], user_id: null,
})))
const matches = computed(() => {
  const ids = new Set(filterLookup(query.value, lookupShape.value).map(match => match.id))
  return beans.value.filter(bean => ids.has(bean.id))
})
const active = computed(() => matches.value.filter(bean => !bean.is_finished))
const finished = computed(() => matches.value.filter(bean => bean.is_finished))
const canCreate = computed(() => showCreateOption(query.value, true, hasExactMatch(query.value, lookupShape.value)))

async function fetchBeans() {
  const { data, error } = await supabase
    .from('beans')
    .select(BEAN_OPTION_SELECT)
    .order('is_finished', { ascending: true })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
  if (error) throw toError(error)
  return (data ?? []) as unknown as BeanOption[]
}

async function loadPhotos(rows: BeanOption[]) {
  try {
    photoUrls.value = await thumbnailUrls(rows.map(bean => bean.photo_path ?? null))
  }
  catch {
    photoUrls.value = new Map()
  }
}

async function load() {
  const { hit, settled } = cache.swr(cacheKeys.beanOptions(), fetchBeans, {
    apply: (rows) => {
      beans.value = rows
      // 編輯既有紀錄時 modelValue 早就設好了，載完要補送一次，
      // 否則父層拿不到烘焙日期，養豆天數不會顯示
      if (props.modelValue) {
        emit('selected', rows.find(bean => bean.id === props.modelValue) ?? null)
      }
      // 縮圖只在選擇頁開著時才要（用不到就不發請求）
      if (shown.value) loadPhotos(rows)
    },
    onError: (e) => { loadError.value = `讀不到豆子：${errorText(e)}` },
  })
  loading.value = !hit
  await settled
  loading.value = false
}

onMounted(() => {
  load()
  void restoreInlineDraft()
})

const photoUrl = (bean: BeanOption) => bean.photo_path ? (photoUrls.value.get(bean.photo_path) ?? null) : null
const rest = (bean: BeanOption) => beanListRest(bean.roast_date, bean.is_finished)
const rowLabel = (bean: BeanOption) => beanRowLabel({ name: bean.name, roaster: bean.roaster ?? null, rest: rest(bean) })

const trigger = ref<HTMLButtonElement | null>(null)

function openSheet() {
  query.value = ''
  creating.value = false
  createError.value = ''
  selection = createSelection(props.modelValue, true, draftId)
  shown.value = true
  open.value = true
  loadPhotos(beans.value)
}

/** ✕、返回鍵：關掉，這次的改動不算 */
function close() {
  open.value = false
  creating.value = false
  // 焦點還給觸發按鈕。不還的話焦點會掉到 <body>：使用者按 Tab 會從整份文件的最上面重來
  trigger.value?.focus({ preventScroll: true })
}

/** ✓：確定並關掉 */
function done() {
  const change = selection.commit()
  if (change) commit(change.value)
  close()
}

function commit(id: string | null) {
  emit('update:modelValue', id)
  emit('selected', beans.value.find(bean => bean.id === id) ?? null)
}

function startCreate() {
  creating.value = true
  createError.value = ''
  // 上次留下的內容優先。完全空白時才拿搜尋字串當豆名——
  // 否則使用者打字搜尋一次就會把他上次填到一半的豆名蓋掉
  if (!draftName.value && !draftPhoto.value) draftName.value = query.value.trim()
}

/** 第二層的 ✓：存好、選定剛建立的那一支、整個選擇頁關掉 */
async function create() {
  if (saving.value) return
  const name = draftName.value.trim()
  if (!name) return
  if (!userId.value) {
    createError.value = SESSION_EXPIRED
    return
  }

  saving.value = true
  createError.value = ''
  const { data, error } = await supabase
    .from('beans')
    .insert({ user_id: userId.value, name } as never)
    .select(BEAN_OPTION_SELECT)
    .single()

  if (error || !data) {
    saving.value = false
    createError.value = `儲存失敗：${errorText(error)}`
    return
  }
  const created = data as unknown as BeanOption

  if (draftPhoto.value) {
    try {
      const path = await upload(userId.value, created.id, draftPhoto.value)
      await supabase.from('beans').update({ photo_path: path } as never).eq('id', created.id)
      created.photo_path = path
    }
    catch {
      // 豆子已經建好，照片失敗不該讓整個流程回不去
    }
  }

  saving.value = false
  // 存成功了，留著的內容要清掉，否則下次開會看到已經建好的那一筆
  inlineDraft.clear()
  draftName.value = ''
  draftPhoto.value = null
  photoNotice.value = ''
  beans.value = [created, ...beans.value]
  // 就地新增的豆子要出現在豆子列表與總覽的沖煮中的豆子
  cache.invalidateAfter({ kind: 'bean' })
  commit(created.id)
  close()
}

// 清單晚一點才讀到：已選的那一列出現時捲到它
watch(() => beans.value.length, () => {
  if (open.value) nextTick(() => sheet.value?.revealSelected())
})
</script>

<template>
  <div>
    <!-- 表單的一列：標籤在左，已選的值在右側的膠囊裡；還沒選時不畫膠囊。選擇頁開著的時候膠囊的文字換成強調色 -->
    <!-- 裡面有膠囊：65px 的列（《03》§4.1） -->
    <div class="sheet-row sheet-row--tall">
      <label class="sheet-label" for="brew-bean">豆子<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span><AlertIcon v-if="error" class="sheet-label-alert" /></label>
      <button
        ref="trigger"
        id="brew-bean"
        type="button"
        aria-haspopup="dialog"
        :disabled="loading"
        class="sheet-trigger"
        data-press="row"
        @click="openSheet"
      >
        <!-- 豆子是必填（《02》§0），不寫「選填」：那是選填欄位還沒選時的字，
             與標籤上的 * 互相矛盾（tests/unit/required-placeholder.test.mjs） -->
        <SheetPill :empty="!selected" :active="open">{{ selected?.name ?? '選擇豆子' }}</SheetPill>
      </button>
    </div>

    <!-- 錯誤顯示在卡片下方（FormNote 會傳送過去），這一列的標籤右邊有 circle-alert -->
    <FormNote v-if="error" tone="error">{{ error }}</FormNote>
    <FormNote v-else-if="loadError" tone="error">{{ loadError }}</FormNote>

    <SelectSheet
      v-if="shown"
      ref="sheet"
      v-model:query="query"
      :open="open"
      title="選擇豆子"
      search-placeholder="搜尋豆名或咖啡店"
      :creating="creating"
      create-title="新增豆子"
      :create-disabled="!draftName.trim() || saving"
      @done="done"
      @close="close"
      @back="creating = false"
      @create-done="create"
      @closed="shown = false"
    >
      <!-- 搜尋中：不分組，結果和「新增「…」」同一區 -->
      <div v-if="searching" class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
        <AppCard v-if="matches.length" radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-for="bean in matches" :key="bean.id" selectable :selected="draftId === bean.id" :aria-label="rowLabel(bean)" @click="selection.pick(bean.id)">
              <template #start>
                <span class="bean-row-thumb block size-16 shrink-0 overflow-hidden">
                  <BeanThumb :photo-url="photoUrl(bean)" :roast-level="bean.roast_level ?? null" alt="" />
                </span>
              </template>
              <template #title><span class="min-w-0 line-clamp-2 wrap-break-word">{{ bean.name }}</span></template>
              <template v-if="bean.roaster?.trim() || rest(bean)" #meta>
                <span v-if="bean.roaster?.trim()" class="min-w-0 truncate">{{ bean.roaster }}</span>
                <span v-if="rest(bean)" class="shrink-0 tabular-nums">{{ rest(bean) }}</span>
              </template>
            </TwoLineRow>
          </ul>
        </AppCard>
        <SelectSheetAction v-if="canCreate" :label="createOptionLabel(query)" @click="startCreate" />
      </div>

      <template v-else>
        <AppCard v-if="active.length" radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-for="bean in active" :key="bean.id" selectable :selected="draftId === bean.id" :aria-label="rowLabel(bean)" @click="selection.pick(bean.id)">
              <template #start>
                <!-- 豆名就在旁邊，縮圖不另外唸一次（alt 留空） -->
                <span class="bean-row-thumb block size-16 shrink-0 overflow-hidden">
                  <BeanThumb :photo-url="photoUrl(bean)" :roast-level="bean.roast_level ?? null" alt="" />
                </span>
              </template>
              <template #title><span class="min-w-0 line-clamp-2 wrap-break-word">{{ bean.name }}</span></template>
              <template v-if="bean.roaster?.trim() || rest(bean)" #meta>
                <span v-if="bean.roaster?.trim()" class="min-w-0 truncate">{{ bean.roaster }}</span>
                <span v-if="rest(bean)" class="shrink-0 tabular-nums">{{ rest(bean) }}</span>
              </template>
            </TwoLineRow>
          </ul>
        </AppCard>
        <FormSection v-if="finished.length" title="已喝完">
          <AppCard radius="ml" border-inside class="overflow-hidden">
            <ul>
              <TwoLineRow v-for="bean in finished" :key="bean.id" selectable :selected="draftId === bean.id" :aria-label="rowLabel(bean)" @click="selection.pick(bean.id)">
                <template #start>
                  <span class="bean-row-thumb block size-16 shrink-0 overflow-hidden">
                    <BeanThumb :photo-url="photoUrl(bean)" :roast-level="bean.roast_level ?? null" alt="" />
                  </span>
                </template>
                <template #title><span class="min-w-0 line-clamp-2 wrap-break-word">{{ bean.name }}</span></template>
                <template v-if="bean.roaster?.trim()" #meta>
                  <span class="min-w-0 truncate">{{ bean.roaster }}</span>
                </template>
              </TwoLineRow>
            </ul>
          </AppCard>
        </FormSection>
        <SelectSheetAction label="新增豆子" @click="startCreate" />
      </template>

      <template #create>
        <!-- 就地新增：只要豆名，照片可選，全程留在這一頁 -->
        <div class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
          <FormCard>
            <FormRow>
              <div class="sheet-row">
                <label class="sheet-label" for="new-bean-name">豆名<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span></label>
                <div class="sheet-value">
                  <SheetText id="new-bean-name" v-model="draftName" placeholder="輸入豆名" />
                </div>
              </div>
            </FormRow>
          </FormCard>
          <PhotoField :preview-url="draftPhotoUrl" :notice="photoNotice" @picked="onDraftPhotoPicked" />
          <p v-if="createError" role="alert" class="form-note card-pad-x" :style="{ color: 'var(--danger)' }">{{ createError }}</p>
        </div>
      </template>
    </SelectSheet>
  </div>
</template>

<style scoped>
/* 縮圖和豆子列表的一樣（《03》§2.3.1 例外 a：照片與縮圖） */
.bean-row-thumb {
  border-radius: var(--radius-md);
}
</style>
