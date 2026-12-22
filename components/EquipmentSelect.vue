<script setup lang="ts">
// 沖煮表單上的器材欄位（磨豆機、濾杯、手沖壺、濾紙、分享壺）。點了打開選擇頁（SelectSheet，2026-12-20，《03》§4.30；Figma D、E）。
// 取代原本的 EquipmentTrigger ＋ 全頁器材選擇器（EquipmentPicker）。
//
// 表單的一列：標籤在左，已選的器材在右側的膠囊裡；還沒選時是「選填」，不畫膠囊（《03》§4.1）。
//
// 選擇頁：沒有搜尋框（每類通常只有幾台）。一張卡片，每列和器材列表同一種（名稱加「常用」；第二行備註、上次用過），沒有 ›。
// 選填：點已選的那一台是取消選取。✓ 才換，✕ 不改。清單最後是「＋ 新增{類型}」，自成一區。
//
// **就地新增**（第二層，「新增{類型}」）：型號（必填）、備註、設為常用。規格沒填完時右上的 ✓ 停用；
// 按 ✓ 存好、選定剛建立的那一台、整個選擇頁關掉。整個流程留在這一頁：沖煮表單已填的內容完全不動。
// 填到一半的內容關掉不清空，與豆子的就地新增同一個理由（見 useInlineDraft）；依器材類型分開存。

const props = defineProps<{
  label: string
  type: EquipmentType
  modelValue: string | null
  /** 已選的那一台顯示在膠囊上的名稱（沖煮表單的器材清單查出來的） */
  name: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [string | null]
  /** 新增了一台：父層重新讀器材清單，膠囊才查得到名稱 */
  'created': []
}>()

const supabase = useSupabaseClient()
const cache = useQueryCache()
const userId = useCurrentUserId()

const id = useId()
const trigger = ref<HTMLButtonElement | null>(null)

const items = ref<UserEquipmentRow[]>([])
const lastUsed = ref<Map<string, string>>(new Map())
const usageKnown = ref(false)
const loading = ref(true)
const loadError = ref('')

const shown = ref(false)
const open = ref(false)
const creating = ref(false)
const draftId = ref<string | null>(null)
let selection = createSelection<string>(null, false, draftId)

const typeLabel = computed(() => equipmentLabels[props.type])

// ── 就地新增 ──
interface EquipmentInlineDraft {
  catalog_id: string | null
  custom_name: string
  note: string
  is_default: boolean
}
const emptyDraft = (): EquipmentInlineDraft =>
  ({ catalog_id: null, custom_name: '', note: '', is_default: false })
// 只在記憶體，但記憶體跨帳號存活（站內跳轉不重新載入），所以一樣帶使用者 id
const inlineDraft = computed(() =>
  useInlineDraft<EquipmentInlineDraft>(`${userId.value ?? ''}:equipment:${props.type}`, emptyDraft))
const form = reactive<EquipmentInlineDraft>(emptyDraft())
// 每次改動都寫回去：關閉的路徑不只一條（‹、✕、返回鍵、Esc）
watch(form, () => inlineDraft.value.save({ ...form }), { deep: true })
const saving = ref(false)
const formError = ref('')
const modelMissing = computed(() => !form.catalog_id && !form.custom_name.trim())

async function fetchPickerData(type: string) {
  // 器材清單與「上次用過」都只靠 type，互不相依，一起發
  const column = `${type}_id`
  const [listResult, brewResult] = await Promise.all([
    // 欄位與排序走 utils/equipment.ts 的共用定義
    orderUserEquipment(
      supabase.from('user_equipment').select(USER_EQUIPMENT_SELECT).eq('type', type),
    ),
    supabase
      .from('brews')
      .select(`${column}, brewed_at`)
      .not(column, 'is', null)
      .order('brewed_at', { ascending: false }),
  ])
  if (listResult.error) throw toError(listResult.error)
  return {
    items: (listResult.data ?? []) as unknown as UserEquipmentRow[],
    // 上次用過取不到不該讓整個選擇頁失敗：那時不寫（usageKnown 是 false）
    lastUsed: brewResult.error ? null : [...lastUsedFromBrews((brewResult.data ?? []) as unknown as Record<string, string | null>[], [column])],
  }
}

async function load() {
  loadError.value = ''
  const type = props.type
  const { hit, settled } = cache.swr(cacheKeys.equipment(type), () => fetchPickerData(type), {
    apply: ({ items: rows, lastUsed: pairs }) => {
      items.value = rows
      lastUsed.value = new Map(pairs ?? [])
      usageKnown.value = pairs !== null
    },
    onError: (e) => { loadError.value = `讀不到器材：${errorText(e)}` },
  })
  loading.value = !hit
  await settled
  loading.value = false
}

const usage = (row: UserEquipmentRow) => equipmentUsage(lastUsed.value.get(row.id), usageKnown.value)

function openSheet() {
  creating.value = false
  formError.value = ''
  selection = createSelection(props.modelValue, false, draftId)
  shown.value = true
  open.value = true
  load()
}

function close() {
  open.value = false
  creating.value = false
  trigger.value?.focus({ preventScroll: true })
}

function done() {
  const change = selection.commit()
  if (change) emit('update:modelValue', change.value)
  close()
}

function startCreate() {
  creating.value = true
  formError.value = ''
  // 不清空，改成把上次留下的內容放回來
  Object.assign(form, inlineDraft.value.read())
}

/** 第二層的 ✓：存好、選定剛建立的那一台、整個選擇頁關掉 */
async function create() {
  if (saving.value || modelMissing.value) return
  if (!userId.value) {
    formError.value = SESSION_EXPIRED
    return
  }
  saving.value = true
  formError.value = ''
  try {
    // 同類型只能有一台常用，先清掉既有的再設，避免撞上唯一索引
    if (form.is_default) await clearDefaultEquipment(supabase, userId.value, props.type)

    const { data, error } = await supabase
      .from('user_equipment')
      .insert({
        user_id: userId.value,
        type: props.type,
        catalog_id: form.catalog_id,
        custom_name: form.catalog_id ? null : form.custom_name.trim(),
        note: form.note.trim() || null,
        is_default: form.is_default,
      } as never)
      .select('id')
      .single()
    if (error) throw toError(error)
    if (!data) throw new Error('沒有拿到新建立的器材')

    const created = (data as unknown as { id: string }).id
    // 存成功了才清，否則下次開會看到已經建好的那一台
    inlineDraft.value.clear()
    Object.assign(form, emptyDraft())
    cache.invalidateAfter({ kind: 'equipment' })
    emit('created')
    // 新增完直接選起來，不要求使用者再點一次
    emit('update:modelValue', created)
    close()
  }
  catch (e) {
    formError.value = `儲存失敗：${errorText(e)}`
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <!-- 裡面有膠囊：65px 的列（《03》§4.1） -->
    <div class="sheet-row sheet-row--tall">
      <label class="sheet-label" :for="id">{{ label }}</label>
      <button :id="id" ref="trigger" type="button" aria-haspopup="dialog" class="sheet-trigger" data-press="row" @click="openSheet">
        <SheetPill :empty="!name" :active="open">{{ name ?? '選填' }}</SheetPill>
      </button>
    </div>

    <SelectSheet
      v-if="shown"
      :open="open"
      :title="`選擇${typeLabel}`"
      :creating="creating"
      :create-title="`新增${typeLabel}`"
      :create-disabled="modelMissing || saving"
      @done="done"
      @close="close"
      @back="creating = false"
      @create-done="create"
      @closed="shown = false"
    >
      <p v-if="loadError" role="alert" class="form-note card-pad-x" :style="{ color: 'var(--danger)' }">{{ loadError }}</p>
      <!-- 骨架：和清單同一個版面（兩行的列），第一次讀的時候才有 -->
      <AppCard v-else-if="loading" radius="ml" border-inside aria-busy="true" aria-label="讀取中" class="overflow-hidden">
        <ul>
          <li v-for="n in 2" :key="n" class="card-pad-x flex flex-col" :style="{ paddingBlock: 'var(--sheet-pad-two-line)', gap: '2px' }">
            <span class="flex items-center" :style="{ height: 'var(--sheet-line)' }"><SkeletonBlock width="55%" height="1.125rem" /></span>
            <span class="flex items-center" :style="{ height: 'calc(var(--text-body-m) * var(--text-body-m--line-height))' }"><SkeletonBlock width="30%" height="0.875rem" /></span>
          </li>
        </ul>
      </AppCard>
      <AppCard v-else-if="items.length" radius="ml" border-inside class="overflow-hidden">
        <ul>
          <TwoLineRow
            v-for="row in items" :key="row.id" selectable :selected="draftId === row.id"
            :aria-label="equipmentRowLabel({ name: equipmentOptionName(row), isDefault: row.is_default, isSample: row.is_sample, note: row.note, usage: usage(row) }).replace(/^編輯 /, '')"
            @click="selection.pick(row.id)"
          >
            <!-- 標籤緊跟名稱，和器材列表一樣。已選的列（--accent-wash 底）上「常用」改 --surface 底，不然和列同色 -->
            <template #title>
              <span class="min-w-0 truncate">{{ equipmentOptionName(row) }}</span>
              <span
                v-if="row.is_default" class="shrink-0 rounded-sm px-2 py-0.5 text-sm"
                :style="{ background: draftId === row.id ? 'var(--surface)' : 'var(--accent-wash)', color: 'var(--on-accent-wash)' }"
              >常用</span>
              <SampleBadge v-if="row.is_sample" />
            </template>
            <template v-if="row.note?.trim() || usage(row)" #meta>
              <span v-if="row.note?.trim()" class="min-w-0 truncate">{{ row.note }}</span>
              <span v-if="usage(row)" class="shrink-0 tabular-nums">{{ usage(row) }}</span>
            </template>
          </TwoLineRow>
        </ul>
      </AppCard>
      <SelectSheetAction :label="`新增${typeLabel}`" @click="startCreate" />

      <template #create>
        <!-- 照 Figma E：型號與備註一張卡片、設為常用一張卡片 -->
        <div class="flex flex-col" :style="{ gap: 'var(--gap-group)' }">
          <FormCard>
            <FormRow>
              <CatalogSelect
                v-model:catalog-id="form.catalog_id"
                v-model:custom-name="form.custom_name"
                :type="type"
              />
            </FormRow>
            <FormRow label="備註" :for="`${id}-note`">
              <SheetText :id="`${id}-note`" v-model="form.note" />
            </FormRow>
            <FormNote v-if="type === 'grinder' && form.catalog_id">研磨刻度規格隨型號帶入</FormNote>
            <FormNote v-else>型錄裡找不到的型號，可以在搜尋框直接輸入</FormNote>
          </FormCard>

          <DefaultEquipmentCard v-model="form.is_default" />

          <p v-if="formError" role="alert" class="form-note card-pad-x" :style="{ color: 'var(--danger)' }">{{ formError }}</p>
        </div>
      </template>
    </SelectSheet>
  </div>
</template>
