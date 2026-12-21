<script setup lang="ts">
// 器材的型號（2026-12-20，《02》§10、《03》§4.30；Figma F）：器材表單（EquipmentForm）與記錄表單裡的「新增{類型}」共用。
// 點了打開選擇頁「選擇型號」：搜尋框、型錄一張卡片（每列一行）。
//
// **型號必填**：一台器材不是型錄裡的型號，就是自訂名稱（user_equipment 的 name_or_catalog）。
// 「自訂名稱」那一列拿掉了：型錄沒有的型號在搜尋框直接輸入，結果後面的「＋ 新增「…」」把打的字當成這台器材的自訂名稱
// （custom_name，catalog_id 清空），選定並關掉，回到打開它的地方。
// 必填：點已選的那一列沒反應。✓ 才換，✕ 不改。目前是自訂名稱時，清單最上面是那個名稱、已選。

const props = defineProps<{
  catalogId: string | null
  customName: string
  type: EquipmentType
  /** 標籤右邊的 circle-alert：按儲存時還沒選型號 */
  error?: boolean
}>()

const emit = defineEmits<{
  'update:catalogId': [string | null]
  'update:customName': [string]
  'selected': [CatalogRow | null]
}>()

/** 選擇頁上代表目前自訂名稱那一列的值（不是資料庫的 id） */
const CUSTOM = '\u0000custom'

const supabase = useSupabaseClient()

const items = ref<CatalogRow[]>([])
const loading = ref(true)
const shown = ref(false)
const open = ref(false)
const query = ref('')
const draftId = ref<string | null>(null)
let selection = createSelection<string>(null, true, draftId)

const trigger = ref<HTMLButtonElement | null>(null)
const inputId = useId()

const selected = computed(() => items.value.find(item => item.id === props.catalogId) ?? null)
const custom = computed(() => (props.catalogId ? '' : props.customName.trim()))
const pillText = computed(() => (selected.value ? catalogDisplayName(selected.value) : custom.value))

// 借用查表欄位的過濾邏輯，把型錄列映射成同樣的形狀
const lookupShape = computed(() =>
  items.value.map(row => ({ id: row.id, name: catalogDisplayName(row), aliases: [row.brand, row.model, `${row.brand} ${row.model}`], user_id: null })))
const matches = computed(() => {
  const ids = new Set(filterLookup(query.value, lookupShape.value).map(match => match.id))
  return items.value.filter(row => ids.has(row.id))
})
const searching = computed(() => query.value.trim().length > 0)
const canCreate = computed(() => showCreateOption(query.value, true, hasExactMatch(query.value, lookupShape.value)))

// 型錄是純系統表，一個工作階段內不會變，讀過就留著
async function fetchCatalog(type: string) {
  const { data } = await supabase
    .from('equipment_catalog')
    // 欄位走 utils/equipment.ts 的共用定義：型錄的欄位少拿一個，
    // 前端就少一種刻度提示，而且不會報錯
    .select(EQUIPMENT_CATALOG_SELECT)
    .eq('type', type)
    .order('sort_order')
    .order('model')
  return (data ?? []) as unknown as CatalogRow[]
}

const systemTable = useSystemTable()

async function load() {
  loading.value = true
  try {
    const type = props.type
    items.value = await systemTable.read<CatalogRow>(`equipment_catalog:${type}`, () => fetchCatalog(type))
    // 編輯既有器材時型號早就設好了：載完補送一次，父層才拿得到刻度規格
    if (props.catalogId) emit('selected', selected.value)
  }
  finally {
    // finally：任何失敗都不能讓元件停在「讀取中」
    loading.value = false
  }
}

onMounted(load)

function openSheet() {
  query.value = ''
  selection = createSelection(props.catalogId ?? (custom.value ? CUSTOM : null), true, draftId)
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
  if (change && change.value && change.value !== CUSTOM) {
    const row = items.value.find(item => item.id === change.value) ?? null
    emit('update:catalogId', change.value)
    emit('update:customName', '')
    emit('selected', row)
  }
  close()
}

/** 「新增「…」」：打的字當成這台器材的自訂名稱，選定並關掉 */
function useCustomName() {
  emit('update:catalogId', null)
  emit('update:customName', query.value.trim())
  emit('selected', null)
  close()
}
</script>

<template>
  <div>
    <!-- 表單的一列：標籤在左，已選的型號在右側的膠囊裡；還沒選時寫「選擇型號」，不畫膠囊。
         必填的列自己寫標籤（tests/unit/required-placeholder.test.mjs 靠這個標記找必填欄位） -->
    <div class="sheet-row sheet-row--tall">
      <label class="sheet-label" :for="inputId">型號<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span><AlertIcon v-if="error" class="sheet-label-alert" /></label>
      <button
        :id="inputId"
        ref="trigger"
        type="button"
        aria-haspopup="dialog"
        :disabled="loading"
        class="sheet-trigger"
        data-press="row"
        @click="openSheet"
      >
        <SheetPill :empty="!pillText" :active="open">{{ pillText || '選擇型號' }}</SheetPill>
      </button>
    </div>

    <SelectSheet
      v-if="shown"
      v-model:query="query"
      :open="open"
      title="選擇型號"
      search-placeholder="搜尋或輸入型號"
      @done="done"
      @close="close"
      @closed="shown = false"
    >
      <div class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
        <AppCard v-if="(searching ? matches.length : items.length) || (!searching && custom)" radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-if="!searching && custom" selectable :selected="draftId === CUSTOM" @click="selection.pick(CUSTOM)">
              <template #title><span class="min-w-0 truncate">{{ custom }}</span></template>
            </TwoLineRow>
            <TwoLineRow v-for="row in (searching ? matches : items)" :key="row.id" selectable :selected="draftId === row.id" @click="selection.pick(row.id)">
              <template #title><span class="min-w-0 truncate">{{ catalogDisplayName(row) }}</span></template>
            </TwoLineRow>
          </ul>
        </AppCard>
        <SelectSheetAction v-if="canCreate" :label="createOptionLabel(query)" @click="useCustomName" />
      </div>
    </SelectSheet>
  </div>
</template>
