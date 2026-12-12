<script setup lang="ts">
// 編輯豆子。與新增共用同一個表單，差別只在初始值與照片已存在。
//
// 流程型畫面（《03》§3）：左上 ‹ 離開（暫存保留），沒有分頁列，底部是儲存。

definePageMeta({ screen: 'flow' })

const route = useRoute()
const supabase = useSupabaseClient()
const cache = useQueryCache()
const exitTo = useFlowExit()
const userId = useCurrentUserId()
const { upload, remove, signedUrl } = useBeanPhotos()

const id = computed(() => String(route.params.id))

const initial = ref<Partial<BeanFormValues> | null>(null)
const existingPath = ref<string | null>(null)
const photoUrl = ref<string | null>(null)
const loading = ref(true)
const loadError = ref('')
const notFound = ref(false)
const form = ref<{ clearDraft: () => void } | null>(null)
const saving = ref(false)
const error = ref('')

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
      .from('beans')
      .select('name, photo_path, roaster, roast_date, roast_level, bean_type, country_id, region, processing_method_id, variety_id, official_notes, bean_components ( component_index, country_id, note )')
      .eq('id', id.value)
      .maybeSingle()

    // 查詢失敗不是「找不到」：supabase-js 不拋例外，要自己看 error（loadState.ts）
    const failed = firstQueryError(result)
    if (failed) throw toError(failed)

    const data = result.data
    if (!data) {
      notFound.value = true
      return
    }
    const bean = data as unknown as Record<string, unknown>
    existingPath.value = (bean.photo_path as string | null) ?? null
    photoUrl.value = await signedUrl(existingPath.value)
    const components = ((bean.bean_components as { component_index: number, country_id: string | null, note: string | null }[] | null) ?? [])
      .sort((a, b) => a.component_index - b.component_index)
      .map(c => ({ country_id: c.country_id, note: c.note ?? '' }))
    initial.value = {
      bean_type: (bean.bean_type as BeanType | null) ?? 'single_origin',
      components,
      name: (bean.name as string) ?? '',
      roaster: (bean.roaster as string | null) ?? '',
      roast_date: (bean.roast_date as string | null) ?? '',
      roast_level: (bean.roast_level as RoastLevel | null) ?? null,
      country_id: (bean.country_id as string | null) ?? null,
      region: (bean.region as string | null) ?? '',
      processing_method_id: (bean.processing_method_id as string | null) ?? null,
      variety_id: (bean.variety_id as string | null) ?? null,
      official_notes: (bean.official_notes as string | null) ?? '',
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

async function onSubmit(
  { values, photo, photoCleared }: { values: BeanFormValues; photo: CompressedImage | null; photoCleared: boolean },
) {
  if (!userId.value) {
    error.value = SESSION_EXPIRED
    return
  }
  saving.value = true
  error.value = ''

  let path = existingPath.value

  if (photo) {
    try {
      path = await upload(userId.value, id.value, photo)
    }
    catch (e) {
      saving.value = false
      error.value = errorText(e)
      return
    }
  }
  else if (photoCleared && existingPath.value) {
    await remove(existingPath.value)
    path = null
  }

  const { error: updateError } = await supabase
    .from('beans')
    .update({
      name: values.name,
      roaster: values.roaster.trim() || null,
      roast_date: values.roast_date || null,
      roast_level: values.roast_level,
      // 類型與產地：存成配方時單品的四欄是空值（utils/bean.ts）
      ...beanTypeColumns(values),
      official_notes: values.official_notes.trim() || null,
      photo_path: path,
    } as never)
    .eq('id', id.value)

  if (updateError) {
    saving.value = false
    error.value = `儲存失敗：${errorText(updateError)}`
    return
  }

  // 組成：整份刪掉再寫當下的（和分段一樣）。存成單品時只刪不寫
  const { error: clearError } = await supabase.from('bean_components').delete().eq('bean_id', id.value)
  const components = componentInsertRows(id.value, userId.value, values)
  const { error: componentError } = clearError || !components.length
    ? { error: clearError }
    : await supabase.from('bean_components').insert(components as never)
  saving.value = false
  if (componentError) {
    // 豆子的其他欄位已經存了；暫存留著，再按一次儲存會重寫組成
    error.value = `組成儲存失敗：${errorText(componentError)}`
    return
  }
  form.value?.clearDraft()
  // 豆名與烘焙日期被內嵌在沖煮查詢裡，時間軸與紀錄詳情也要重來
  cache.invalidateAfter({ kind: 'bean' })
  // 上一頁就是這支豆子時退回去，不多一筆（useFlowExit）
  await exitTo(`/beans/${id.value}`)
}
</script>

<template>
  <main class="mx-auto py-10" :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)' }">
    <!-- ‹ 在所有狀態判斷之外。它是「離開」不是「取消」：暫存留著，回來還在（《04》）。
         有上一頁就退回上一頁，沒有才去那支豆子。
         找不到這一筆時直接去豆子列表，不看上一頁——回到它的詳情頁只會再看到一次「找不到」 -->
    <PageHeader
      :title="view === 'notFound' ? '找不到這支豆子' : '編輯豆子'"
      :back="view === 'notFound' ? BEAN_BACK_FALLBACK : `/beans/${id}`"
      back-label="離開"
      :back-direct="view === 'notFound'"
    />

    <template v-if="view !== 'notFound'">
      <div v-if="view === 'loading'" aria-busy="true" aria-label="讀取中" class="mt-8 space-y-4">
        <div
          v-for="card in 2" :key="card"
          class="form-card-corners border p-5"
          :style="{ borderColor: 'var(--border)', background: 'var(--surface)' }"
        >
          <SkeletonBlock width="5rem" height="0.875rem" />
          <div class="mt-4 space-y-4">
            <SkeletonBlock v-for="row in 3" :key="row" height="1.5rem" />
          </div>
        </div>
      </div>

      <!-- 讀取失敗不渲染表單（loadState.ts）：那張表單可以儲存，
           而儲存會用空白的內容覆蓋這支豆子 -->
      <div v-else-if="view === 'error'" class="mt-8">
        <p role="alert" class="text-sm" :style="{ color: 'var(--danger)' }">{{ loadError }}</p>
        <AppButton variant="outline" block
          class="mt-4"
          @click="load"
        >
          重試
        </AppButton>
      </div>

      <div v-else-if="view === 'ready'" class="mt-8">
        <BeanForm
          ref="form"
          :draft-key="`draft:bean:${id}`"
          :initial="initial ?? undefined"
          :photo-url="photoUrl"
          submit-label="儲存"
          :busy="saving"
          :error="error"
          @submit="onSubmit"
        />
      </div>
    </template>
  </main>
</template>
