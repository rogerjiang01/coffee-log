<script setup lang="ts">
// 查表型欄位：處理法、品種（《02-功能規格》§10）。點了打開選擇頁（SelectSheet，2026-12-20，《03》§4.30）。
//
// 清單分「內建」「我建立的」。選填：點已選的那一列是取消選取。✓ 才換，✕ 不改。
// 搜尋即時過濾現有項目（含 aliases），打字時不分組；打完字沒有完全相符的，結果後面是「＋ 新增「…」」，
// 點了直接建立、選定、關掉選擇頁，回到表單。
//
// 模糊比對的用途是即時過濾，不是事後攔截。使用者打「厭氧」就會看到
// 厭氧日曬與厭氧水洗，自然會選既有的——減少重複建立的成本由系統承擔，
// 不丟給使用者確認。

const props = defineProps<{
  modelValue: string | null
  label: string
  table: 'processing_methods' | 'varieties'
  hint?: string
  /**
   * 拍豆袋辨識讀到、但對不上現有選項的名稱（《02》§9.1）：還沒建立，膠囊上直接顯示這個名稱，
   * 按儲存時才由豆子表單建立成自訂選項。選擇頁上它是「我建立的」的第一列、已選；使用者選了別的（或取消選取）就拿掉
   */
  pendingName?: string | null
  /** 拍豆袋辨識的佔位橫條與結果浮現（AiFillValue 的 props，《03》§4.26）。沒給就是平常的樣子 */
  fill?: Record<string, unknown>
}>()

const emit = defineEmits<{ 'update:modelValue': [string | null], 'update:pendingName': [null] }>()

/** 選擇頁上代表 pendingName 那一列的值（不是資料庫的 id） */
const PENDING = '\u0000pending'

const supabase = useSupabaseClient()
const cache = useQueryCache()
const userId = useCurrentUserId()

const items = ref<LookupItem[]>([])
const loading = ref(true)
const shown = ref(false)
const open = ref(false)
const query = ref('')
const saving = ref(false)
const saveError = ref('')
const draftId = ref<string | null>(null)
let selection = createSelection<string>(null, false, draftId)

const selected = computed(() => items.value.find(item => item.id === props.modelValue) ?? null)
const searching = computed(() => query.value.trim().length > 0)
const matches = computed(() => filterLookup(query.value, items.value))
const grouped = computed(() => splitBySource(matches.value))
const canCreate = computed(() => showCreateOption(query.value, true, hasExactMatch(query.value, items.value)))
const placeholder = computed(() => `搜尋或輸入${props.label}`)

async function fetchItems() {
  // sort_order 在使用者自建項目上一律是預設值 0，會產生並列，
  // 因此補 name 當決勝鍵，避免每次載入順序不同
  const { data, error } = await supabase
    .from(props.table)
    .select('id, name, aliases, user_id')
    .order('user_id', { nullsFirst: true })
    .order('sort_order')
    .order('name')
  if (error) throw toError(error)
  return (data ?? []) as unknown as LookupItem[]
}

async function load() {
  const { hit, settled } = cache.swr(cacheKeys.lookup(props.table), fetchItems, {
    apply: (rows) => { items.value = rows },
    onError: (e) => { saveError.value = `讀不到選項：${errorText(e)}` },
  })
  loading.value = !hit
  await settled
  loading.value = false
}

onMounted(load)

const trigger = ref<HTMLButtonElement | null>(null)

function openSheet() {
  query.value = ''
  saveError.value = ''
  selection = createSelection(props.modelValue ?? (props.pendingName ? PENDING : null), false, draftId)
  shown.value = true
  open.value = true
}

function close() {
  open.value = false
  // 焦點還給觸發按鈕，不然會掉到 <body>
  trigger.value?.focus({ preventScroll: true })
}

function done() {
  const change = selection.commit()
  if (change) commit(change.value === PENDING ? null : change.value)
  close()
}

/** 寫回表單。選了別的或取消選取：辨識讀到的名稱一起拿掉 */
function commit(id: string | null) {
  if (props.pendingName) emit('update:pendingName', null)
  emit('update:modelValue', id)
}

/** 「新增「…」」：直接建立、選定、關掉選擇頁 */
async function create() {
  const name = query.value.trim()
  if (!name || saving.value) return
  if (!userId.value) {
    saveError.value = SESSION_EXPIRED
    return
  }

  saving.value = true
  saveError.value = ''

  const row: Record<string, unknown> = { name, user_id: userId.value }

  const { data, error } = await supabase
    .from(props.table)
    .insert(row as never)
    .select('id, name, aliases, user_id')
    .single()
  saving.value = false

  if (error) {
    saveError.value = `新增失敗：${errorText(error)}`
    return
  }
  const created = data as unknown as LookupItem
  items.value = [...items.value, created]
  // 別頁的同一個查表選單也要看得到剛建好的項目
  cache.invalidateAfter({ kind: 'lookup', table: props.table })
  commit(created.id)
  close()
}
</script>

<template>
  <div>
    <!-- 表單的一列：標籤在左，已選的值在右側的膠囊裡；還沒選時不畫膠囊。選擇頁開著的時候膠囊的文字換成強調色 -->
    <!-- 裡面有膠囊：65px 的列（《03》§4.1） -->
    <div class="sheet-row sheet-row--tall">
      <label class="sheet-label" :for="`lookup-${table}`">{{ label }}</label>
      <AiFillValue v-bind="fill">
        <button
          ref="trigger"
          :id="`lookup-${table}`"
          type="button"
          aria-haspopup="dialog"
          :disabled="loading"
          class="sheet-trigger"
          data-press="row"
          @click="openSheet"
        >
          <SheetPill :empty="!selected && !pendingName" :active="open">{{ selected?.name ?? pendingName ?? '選填' }}</SheetPill>
        </button>
      </AiFillValue>
    </div>

    <FormNote v-if="hint" :field="label">{{ hint }}</FormNote>

    <SelectSheet
      v-if="shown"
      v-model:query="query"
      :open="open"
      :title="`選擇${label}`"
      :search-placeholder="placeholder"
      @done="done"
      @close="close"
      @closed="shown = false"
    >
      <p v-if="saveError" role="alert" class="form-note card-pad-x" :style="{ color: 'var(--danger)' }">{{ saveError }}</p>

      <!-- 搜尋中：不分組，結果和「新增「…」」同一區 -->
      <div v-if="searching" class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
        <AppCard v-if="matches.length" radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-for="item in matches" :key="item.id" selectable :selected="draftId === item.id" @click="selection.pick(item.id)">
              <template #title><span class="min-w-0 truncate">{{ item.name }}</span></template>
            </TwoLineRow>
          </ul>
        </AppCard>
        <SelectSheetAction v-if="canCreate" :label="saving ? '新增中' : createOptionLabel(query)" @click="create" />
      </div>

      <template v-else>
        <FormSection v-if="grouped.system.length" title="內建">
          <AppCard radius="ml" border-inside class="overflow-hidden">
            <ul>
              <TwoLineRow v-for="item in grouped.system" :key="item.id" selectable :selected="draftId === item.id" @click="selection.pick(item.id)">
                <template #title><span class="min-w-0 truncate">{{ item.name }}</span></template>
              </TwoLineRow>
            </ul>
          </AppCard>
        </FormSection>
        <FormSection v-if="grouped.mine.length || pendingName" title="我建立的">
          <AppCard radius="ml" border-inside class="overflow-hidden">
            <ul>
              <TwoLineRow v-if="pendingName" selectable :selected="draftId === PENDING" @click="selection.pick(PENDING)">
                <template #title><span class="min-w-0 truncate">{{ pendingName }}</span></template>
              </TwoLineRow>
              <TwoLineRow v-for="item in grouped.mine" :key="item.id" selectable :selected="draftId === item.id" @click="selection.pick(item.id)">
                <template #title><span class="min-w-0 truncate">{{ item.name }}</span></template>
              </TwoLineRow>
            </ul>
          </AppCard>
        </FormSection>
      </template>
    </SelectSheet>
  </div>
</template>
