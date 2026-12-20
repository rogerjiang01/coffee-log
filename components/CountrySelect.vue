<script setup lang="ts">
// 產國（《02-功能規格》§10.1）。點了打開選擇頁（SelectSheet，2026-12-20，《03》§4.30）。
//
// 和處理法、品種（LookupSelect）的兩個差別（§10.2）：
//   1. **不能新增。** countries 是純系統表（《01》§4.4），所以搜尋找不到時沒有「新增「…」」
//   2. **分組依洲別**，不是內建／我建立的
// 外框（選擇頁）、選取規則（utils/selectSheet.ts）、比對（filterLookup）都共用，這裡只剩資料與分組。
// 選填：點已選的那一列是取消選取。✓ 才換，✕ 不改。打字時不分組，結果直接排出來。

const props = defineProps<{
  modelValue: string | null
  /** 拍豆袋辨識的佔位橫條與結果浮現（AiFillValue 的 props，《03》§4.26）。沒給就是平常的樣子 */
  fill?: Record<string, unknown>
  /** 觸發按鈕的 id（標籤對應用）。配方的組成一頁有好幾個產國，各給一個（2026-12-11） */
  id?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [string | null] }>()

const supabase = useSupabaseClient()
const systemTable = useSystemTable()

const items = ref<CountryOption[]>([])
const loading = ref(true)
const loadError = ref('')
const shown = ref(false)
const open = ref(false)
const query = ref('')
const draftId = ref<string | null>(null)
let selection = createSelection<string>(null, false, draftId)

const trigger = ref<HTMLButtonElement | null>(null)

const selected = computed(() => items.value.find(item => item.id === props.modelValue) ?? null)

// 比對名稱、英文名與 ISO 碼
const matches = computed(() => {
  const ids = new Set(filterLookup(query.value, toLookupShape(items.value)).map(m => m.id))
  return items.value.filter(item => ids.has(item.id))
})

// **搜尋時不分組。** 分組是給瀏覽用的；使用者已經打了字，
// 代表他知道要什麼，這時再讓他跨過三個標題找那一筆是多餘的。
const searching = computed(() => query.value.trim().length > 0)
const groups = computed(() => groupByContinent(matches.value))

async function fetchCountries() {
  // 排序在資料庫做：sort_order 是依台灣市場常見度排的，前端不重排
  const { data, error } = await supabase
    .from('countries')
    .select('id, name_zh, name_en, iso_code, continent')
    .order('sort_order')
    .order('name_zh')
  if (error) throw toError(error)
  return (data ?? []) as unknown as CountryOption[]
}

async function load() {
  try {
    // countries 是純系統表，一個工作階段內不會變
    items.value = await systemTable.read<CountryOption>('countries', fetchCountries)
  }
  catch (e) {
    loadError.value = `讀不到產國：${errorText(e)}`
  }
  finally {
    loading.value = false
  }
}

onMounted(load)

function openSheet() {
  query.value = ''
  selection = createSelection(props.modelValue, false, draftId)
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
  if (change) emit('update:modelValue', change.value)
  close()
}
</script>

<template>
  <div>
    <!-- 表單的一列：標籤在左，已選的值在右側的膠囊裡；還沒選時不畫膠囊。選擇頁開著的時候膠囊的文字換成強調色 -->
    <!-- 裡面有膠囊：65px 的列（《03》§4.1） -->
    <div class="sheet-row sheet-row--tall">
      <label class="sheet-label" :for="id ?? 'bean-country'">產國</label>
      <AiFillValue v-bind="fill">
        <button
          :id="id ?? 'bean-country'"
          ref="trigger"
          type="button"
          aria-haspopup="dialog"
          :disabled="loading"
          class="sheet-trigger"
          data-press="row"
          @click="openSheet"
        >
          <SheetPill :empty="!selected" :active="open">{{ selected?.name_zh ?? '選填' }}</SheetPill>
        </button>
      </AiFillValue>
    </div>

    <FormNote v-if="loadError" tone="error">{{ loadError }}</FormNote>

    <SelectSheet
      v-if="shown"
      v-model:query="query"
      :open="open"
      title="選擇產國"
      search-placeholder="搜尋產國"
      @done="done"
      @close="close"
      @closed="shown = false"
    >
      <!-- 搜尋時直接平鋪：使用者已經知道要什麼，不必再跨過三個標題 -->
      <template v-if="searching">
        <AppCard v-if="matches.length" radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-for="item in matches" :key="item.id" selectable :selected="draftId === item.id" @click="selection.pick(item.id)">
              <template #title><span class="min-w-0 truncate">{{ item.name_zh }}</span></template>
            </TwoLineRow>
          </ul>
        </AppCard>
        <p v-else class="form-note card-pad-x">找不到相符的</p>
      </template>

      <!-- 瀏覽時依洲別分組 -->
      <FormSection v-for="group in groups" v-else :key="group.key" :title="group.label">
        <AppCard radius="ml" border-inside class="overflow-hidden">
          <ul>
            <TwoLineRow v-for="item in group.items" :key="item.id" selectable :selected="draftId === item.id" @click="selection.pick(item.id)">
              <template #title><span class="min-w-0 truncate">{{ item.name_zh }}</span></template>
            </TwoLineRow>
          </ul>
        </AppCard>
      </FormSection>
    </SelectSheet>
  </div>
</template>
