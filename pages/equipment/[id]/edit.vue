<script setup lang="ts">
// 編輯器材。流程型畫面：左上 ‹ 離開（暫存保留），右上 ✓ 儲存（2026-12-21，原本在表單最下面；《03》§3）。
// ✓ 只在表單畫出來（ready）時才有；型號還沒有時停用（EquipmentForm 的 canSubmit）；儲存中外觀不變、不能連按。
//
// 器材沒有詳情頁，刪除放在這裡：表單最下面（暫存狀態之後），權重最低的位置。
// 刪除單獨留在頁面最下面，所以是紅框紅字的外框膠囊（2026-12-21，《03》§4.18）；在一疊按鈕裡的刪除（紀錄詳情、豆子詳情）維持文字按鈕。

definePageMeta({ screen: 'flow' })

const route = useRoute()
const supabase = useSupabaseClient()
const cache = useQueryCache()
const exitTo = useFlowExit()
const userId = useCurrentUserId()

const id = computed(() => String(route.params.id))

const initial = ref<Partial<EquipmentFormValues> | null>(null)
const currentName = ref<string | null>(null)
const loading = ref(true)
const loadError = ref('')
const notFound = ref(false)
const form = ref<{ clearDraft: () => void, submit: () => void, canSubmit: boolean } | null>(null)
const saving = ref(false)
const error = ref('')
const confirmOpen = ref(false)
const deleting = ref(false)
const actionError = ref('')

// 只有資料到位才渲染表單（utils/loadState.ts）：讀不到卻顯示空白表單，
// 按下儲存就會把這台的名稱與備註覆蓋掉
const view = computed(() => loadView({
  loading: loading.value,
  loadError: loadError.value,
  notFound: notFound.value,
  loaded: initial.value !== null,
}))

async function load() {
  loading.value = true
  loadError.value = ''
  notFound.value = false
  initial.value = null
  try {
    const result = await supabase
      .from('user_equipment')
      .select(USER_EQUIPMENT_SELECT)
      .eq('id', id.value)
      .maybeSingle()
    const failed = firstQueryError(result)
    if (failed) throw toError(failed)
    if (!result.data) {
      notFound.value = true
      return
    }
    const row = result.data as unknown as UserEquipmentRow
    currentName.value = equipmentOptionName(row)
    initial.value = {
      type: row.type,
      catalog_id: row.catalog_id,
      custom_name: row.custom_name ?? '',
      note: row.note ?? '',
      is_default: row.is_default,
    }
  }
  catch (e) {
    initial.value = null
    loadError.value = `讀不到資料：${errorText(e)}`
  }
  finally {
    // finally：任何失敗都不能讓頁面停在「讀取中」
    loading.value = false
  }
}

onMounted(load)

async function onSubmit(values: EquipmentFormValues) {
  if (saving.value) return
  if (!userId.value) {
    error.value = SESSION_EXPIRED
    return
  }
  saving.value = true
  error.value = ''
  try {
    if (values.is_default) await clearDefaultEquipment(supabase, userId.value, values.type, id.value)
    const { error: updateError } = await supabase
      .from('user_equipment')
      .update({
        type: values.type,
        catalog_id: values.catalog_id,
        custom_name: values.catalog_id ? null : values.custom_name.trim(),
        note: values.note.trim() || null,
        is_default: values.is_default,
      } as never)
      .eq('id', id.value)
    if (updateError) throw toError(updateError)
  }
  catch (e) {
    saving.value = false
    error.value = `儲存失敗：${errorText(e)}`
    return
  }
  form.value?.clearDraft()
  cache.invalidateAfter({ kind: 'equipment' })
  // 上一頁就是器材列表時退回去，否則取代表單那一筆（useFlowExit）
  await exitTo('/equipment')
}

async function destroy() {
  deleting.value = true
  const { error: deleteError } = await supabase.from('user_equipment').delete().eq('id', id.value)
  deleting.value = false
  confirmOpen.value = false
  if (deleteError) {
    actionError.value = `刪除失敗：${errorText(deleteError)}`
    return
  }
  form.value?.clearDraft()
  cache.invalidateAfter({ kind: 'equipment' })
  // 上一頁就是器材列表時退回去，否則取代表單那一筆（useFlowExit）
  await exitTo('/equipment')
}
</script>

<template>
  <main class="mx-auto pt-10 pb-16" :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)' }">
    <!-- 離開的入口不跟著資料走：讀取中、讀取失敗、找不到都要看得到 -->
    <PageHeader
      :title="view === 'notFound' ? '找不到這個器材' : '編輯器材'"
      back="/equipment"
      back-label="離開"
    >
      <template v-if="view === 'ready'" #end>
        <DoneButton
          floating
          :label="saving ? '儲存中' : '儲存'"
          :busy="saving"
          :disabled="!form?.canSubmit"
          @click="form?.submit()"
        />
      </template>
    </PageHeader>

    <div v-if="view === 'loading'" aria-busy="true" aria-label="讀取中" class="mt-8">
      <div
        class="form-card-corners border p-5"
        :style="{ borderColor: 'var(--border)', background: 'var(--surface)' }"
      >
        <div class="space-y-4">
          <SkeletonBlock v-for="row in 4" :key="row" height="1.5rem" />
        </div>
      </div>
    </div>

    <!-- 讀取失敗不渲染表單（loadState.ts） -->
    <div v-else-if="view === 'error'" class="mt-8">
      <p role="alert" class="text-sm" :style="{ color: 'var(--danger)' }">{{ loadError }}</p>
      <AppButton variant="outline" block
        class="mt-4"
        @click="load"
      >
        重試
      </AppButton>
    </div>

    <template v-else-if="view === 'ready'">
      <div class="mt-8">
        <EquipmentForm
          ref="form"
          :draft-key="`draft:equipment:${id}`"
          :initial="initial ?? undefined"
          :error="error"
          @submit="onSubmit"
        />
      </div>

      <p v-if="actionError" role="alert" class="mt-4 text-sm" :style="{ color: 'var(--danger)' }">{{ actionError }}</p>

      <!-- 低頻且不可復原：放在表單最下面（暫存狀態之後），和上面的距離 --gap-section。
           刪除單獨留在頁面最下面時用紅框外框膠囊（danger 的 outline、滿寬 56px）：底下沒有別的按鈕可以對照，
           只有紅字的話看起來像一行說明；在一疊按鈕裡（紀錄詳情、豆子詳情）用文字按鈕，權重低於上面的編輯（2026-12-21，《03》§4.18） -->
      <AppButton variant="outline" tone="danger" block
        :style="{ marginTop: 'var(--gap-section)' }"
        @click="confirmOpen = true"
      >
        刪除
      </AppButton>

      <ConfirmDialog
        :open="confirmOpen"
        :title="`刪除「${currentName ?? ''}」`"
        body="刪除後無法復原。相關沖煮紀錄會保留，但不再顯示這個器材。"
        confirm-label="刪除"
        :busy="deleting"
        @cancel="confirmOpen = false"
        @confirm="destroy"
      />
    </template>
  </main>
</template>
