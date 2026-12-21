<script setup lang="ts">
// 新增器材。流程型畫面：左上 ‹ 離開（暫存保留），右上 ✓ 儲存（2026-12-21，原本在表單最下面；《03》§3）。
// ✓ 在型號還沒有時停用（EquipmentForm 的 canSubmit）；儲存中外觀不變、不能連按，讀螢幕軟體唸「儲存中」。

definePageMeta({ screen: 'flow' })

const supabase = useSupabaseClient()
const cache = useQueryCache()
const exitTo = useFlowExit()
const userId = useCurrentUserId()

const form = ref<{ clearDraft: () => void, submit: () => void, canSubmit: boolean } | null>(null)
const saving = ref(false)
const error = ref('')

async function onSubmit(values: EquipmentFormValues) {
  if (saving.value) return
  if (!userId.value) {
    error.value = SESSION_EXPIRED
    return
  }
  saving.value = true
  error.value = ''
  try {
    if (values.is_default) await clearDefaultEquipment(supabase, userId.value, values.type)
    const { error: insertError } = await supabase.from('user_equipment').insert({
      user_id: userId.value,
      type: values.type,
      catalog_id: values.catalog_id,
      custom_name: values.catalog_id ? null : values.custom_name.trim(),
      note: values.note.trim() || null,
      is_default: values.is_default,
    } as never)
    if (insertError) throw toError(insertError)
  }
  catch (e) {
    saving.value = false
    error.value = `儲存失敗：${errorText(e)}`
    return
  }
  // 存成功了，這份暫存沒有用了
  form.value?.clearDraft()
  cache.invalidateAfter({ kind: 'equipment' })
  // 上一頁就是器材列表時退回去，否則取代表單那一筆（useFlowExit）
  await exitTo('/equipment')
}
</script>

<template>
  <main class="mx-auto pt-10 pb-16" :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)' }">
    <PageHeader title="新增器材" back="/equipment" back-label="離開">
      <template #end>
        <DoneButton
          floating
          :label="saving ? '儲存中' : '儲存'"
          :busy="saving"
          :disabled="!form?.canSubmit"
          @click="form?.submit()"
        />
      </template>
    </PageHeader>

    <div class="mt-8">
      <EquipmentForm
        ref="form"
        draft-key="draft:equipment:new"
        :error="error"
        @submit="onSubmit"
      />
    </div>
  </main>
</template>
