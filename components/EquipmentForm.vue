<script setup lang="ts">
// 器材表單，/equipment/new 與 /equipment/[id]/edit 共用。
//
// 原本是開在 /equipment 列表頂部的頁內表單：沒有暫存、返回鍵直接離開列表頁、
// 分頁列與新增按鈕還在——按新增會靜默換掉編輯中的內容。改成獨立路由之後
// 與豆子、沖煮紀錄的表單同一套：流程型畫面、自動暫存（《03》§3）。
//
// **儲存是頁首右上的 ✓**（2026-12-21，`DoneButton`，在兩頁的 PageHeader 的 end；原本是表單最下面的滿寬按鈕）。
// 表單裡沒有送出按鈕，存檔只有 ✓ 一個入口：頁面呼叫 defineExpose 的 submit()，停用與否看 canSubmit。
// **任何欄位按 Return 都不送出**：<form> 的 submit 一律擋下、什麼都不做。沒有送出按鈕的表單，
// 只有一個文字欄位時瀏覽器仍會在 Return 時送出（隱式送出），所以不能只靠拿掉按鈕。

const props = defineProps<{
  initial?: Partial<EquipmentFormValues>
  /** 儲存失敗的訊息（頁面給）。和「型號尚未選擇」顯示在同一個位置：表單最上面 */
  error?: string
  /** 自動暫存的 key。沒給就不做暫存。 */
  draftKey?: string
}>()

const emit = defineEmits<{
  submit: [values: EquipmentFormValues]
}>()

function initialValues(): EquipmentFormValues {
  return {
    type: props.initial?.type ?? 'grinder',
    catalog_id: props.initial?.catalog_id ?? null,
    custom_name: props.initial?.custom_name ?? '',
    note: props.initial?.note ?? '',
    is_default: props.initial?.is_default ?? false,
  }
}

const values = reactive<EquipmentFormValues>(initialValues())
const selectedCatalog = ref<CatalogRow | null>(null)
const summaryError = ref('')
// 型號標籤旁的驚嘆號：選了型號（或輸入了自訂名稱）就消失，不等下一次按儲存（2026-12-15）。表單最上面的總提示照舊。
// 「自訂名稱」那一列拿掉了（2026-12-20）：型錄沒有的型號在型號選擇頁的搜尋框直接輸入（CatalogSelect）
const nameMissing = ref(false)
watch(() => [values.catalog_id, values.custom_name] as const, ([catalog, name]) => {
  if (catalog || name.trim()) nameMissing.value = false
})

const scaleSpec = computed<GrindScaleSpec>(() => grindScaleOf(selectedCatalog.value))

// 換類型時型號跟著清掉：磨豆機的型號不能留在濾杯上。自訂名稱也是型號（2026-12-20 起從型號選擇頁輸入），一起清。
// 型號選單以類型為 key 重建，所以清除由這裡負責，而且只在使用者換類型時清——
// 暫存還原與全部清除是把整組值寫回來，型號是跟著類型一起回來的，不能清。
let writingBack = false
watch(() => values.type, () => {
  if (writingBack) return
  values.catalog_id = null
  values.custom_name = ''
  selectedCatalog.value = null
}, { flush: 'sync' })

function writeBack(data: EquipmentFormValues) {
  writingBack = true
  try {
    Object.assign(values, data)
    selectedCatalog.value = null
  }
  finally {
    writingBack = false
  }
}


/** 型錄與自訂名稱至少要有一個：頁首 ✓ 的停用與 submit() 的檢查用同一個條件 */
const canSubmit = computed(() => !!values.catalog_id || !!values.custom_name.trim())

// submit() 的檢查留著（2026-12-21）：✓ 在 canSubmit 為 false 時停用、Return 也不送出，介面上走不到這裡；
// 留著是最後一道防線——不該讓使用者看到資料庫的錯誤訊息（DB 的 name_or_catalog check 也擋）
function submit() {
  if (!canSubmit.value) {
    summaryError.value = '型號尚未選擇'
    nameMissing.value = true
    return
  }
  summaryError.value = ''
  nameMissing.value = false
  emit('submit', { ...values })
}

// 自動暫存（《02》§6）。型號是系統型錄，使用者刪不掉，不必檢查參照是否還在
// 實際存放的 key 帶使用者 id：A 的暫存 B 讀不到（utils/draft.ts）
const draftStorageKey = useScopedDraftKey(props.draftKey)
const draft = draftStorageKey
  ? useFormDraft<EquipmentFormValues>(draftStorageKey, {
      read: () => ({ ...values }),
      restore: data => writeBack({ ...initialValues(), ...data }),
      reset: () => writeBack(initialValues()),
    })
  : null

// 錯誤訊息在表單最上面（2026-12-21）：按的是右上的 ✓，視線在上面；放在表單最下面可能被鍵盤擋住。
// 出錯時捲進畫面（已經在畫面上就不動）。上緣留出頁首浮動按鈕與漸層的高度（.equipment-form__error 的 scroll-margin-top）
const errorBox = ref<HTMLElement | null>(null)
watch(() => props.error || summaryError.value, async (message) => {
  if (!message) return
  await nextTick()
  errorBox.value?.scrollIntoView({ block: 'nearest' })
})

defineExpose({ clearDraft: () => draft?.clear(), submit, canSubmit })

</script>

<template>
  <!-- 送出一律擋下、不做事：存檔只有頁首的 ✓（上面的註解） -->
  <form novalidate @submit.prevent>
    <p
      v-if="error || summaryError"
      ref="errorBox"
      role="alert"
      class="equipment-form__error mb-6 flex items-start gap-2 rounded-sm border px-3 py-3 text-sm"
      :style="{ color: 'var(--danger)', borderColor: 'var(--danger)' }"
    >
      <AlertIcon class="mt-0.5" />
      <span>{{ error || summaryError }}</span>
    </p>

    <DraftBanner
      v-if="draft?.recovered.value"
      class="mb-6"
      @clear-all="draft.clearAll()"
    />

    <DraftOverlay
      v-if="draft"
      :open="draft.pending.value !== null"
      @accept="draft.accept()"
      @discard="draft.discard()"
    />

    <!-- 與豆子表單同一套分組卡片（Figma 沒有畫這張表單）：是哪一台／名稱與備註，卡片之間 --gap-group。
         不另外下標題（頁面標題已經是新增／編輯器材）。說明用 FormNote，顯示在所在卡片的下方 -->
    <div class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
    <FormCard>
      <FormRow>
        <!-- 必填的列自己寫標籤（tests/unit/required-placeholder.test.mjs 靠這個標記找必填欄位） -->
        <div class="sheet-row sheet-row--tall">
          <label class="sheet-label" for="equipment-type">類型<span :style="{ color: 'var(--danger)' }" aria-hidden="true">*</span><span class="sr-only">必填</span></label>
          <div class="sheet-value">
            <SelectField :text="equipmentLabels[values.type]">
              <select id="equipment-type" v-model="values.type">
                <option v-for="type in equipmentTypes" :key="type" :value="type">
                  {{ equipmentLabels[type] }}
                </option>
              </select>
            </SelectField>
          </div>
        </div>
      </FormRow>

      <FormRow>
        <CatalogSelect
          :key="values.type"
          v-model:catalog-id="values.catalog_id"
          v-model:custom-name="values.custom_name"
          :type="values.type"
          :error="nameMissing"
          @selected="selectedCatalog = $event"
        />
      </FormRow>
      <!-- 型錄存在的唯一目的是讓刻度這個數字可以被正確解讀（§3.2）。
           無刻度的機型不說「這台面板沒有刻度標示」：不顯示範圍提示本身就已經表達了 -->
      <template v-if="values.type === 'grinder' && selectedCatalog">
        <FormNote v-if="!isFreeformScale(scaleSpec)">
          <span>刻度範圍 {{ grindScaleRangeLabel(scaleSpec) }}</span>
          <span v-if="scaleSpec.increment !== null">最小間隔 {{ scaleSpec.increment }}</span>
          <span v-else>連續無段</span>
          <span v-if="grindScaleSuggestionLabel(scaleSpec)">{{ grindScaleSuggestionLabel(scaleSpec) }}</span>
        </FormNote>
        <FormNote v-if="scaleSpec.note" :field="isFreeformScale(scaleSpec) ? '型號' : undefined">{{ scaleSpec.note }}</FormNote>
      </template>
      <!-- 型錄沒有的型號從搜尋框輸入（2026-12-20，取代「自訂名稱」那一列）：一直顯示，讓人知道缺型號時怎麼辦 -->
      <FormNote v-else>型錄裡找不到的型號，可以在搜尋框直接輸入</FormNote>
    </FormCard>

    <FormCard>
      <FormRow label="備註" for="equipment-note">
        <SheetText id="equipment-note" v-model="values.note" />
      </FormRow>
      <FormNote field="備註">例如換刀盤、加裝配件</FormNote>
    </FormCard>

    <!-- 設為常用：開關一張卡片（2026-11-17，取代原本的兩態按鈕，《03》§4.0.1）。
         沒有任何常用是合法狀態，新使用者本來就沒有。不阻止關掉。 -->
    <DefaultEquipmentCard v-model="values.is_default" />
    </div>

    <!-- 暫存狀態：留在表單最下面、最後一張卡片的下方（2026-12-21，儲存移到頁首右上之後；《03》§4.11）。
         左側和卡片下方的小字對齊（--card-pad），和卡片的距離 --gap-group -->
    <DraftStatus
      v-if="draft"
      :status="draft.status.value"
      :style="{ marginTop: 'var(--gap-group)', paddingInline: 'var(--card-pad)' }"
    />
  </form>
</template>

<style scoped>
/* 捲進畫面時停在頁首浮動按鈕與上緣漸層的下面（漸層高度：安全區 + 112px，《03》§3「頁首」） */
.equipment-form__error {
  scroll-margin-top: calc(env(safe-area-inset-top) + 112px);
}
</style>
