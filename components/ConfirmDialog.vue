<script setup lang="ts">
// 自訂對話框（《03-介面規範》§4.8）。
// 規格禁止使用瀏覽器原生的 alert / confirm / prompt。
// 內文是陳述句：先說「刪除後無法復原。」，有連帶影響再說明；按鈕寫「刪除」，
// 刪除的對象已經在標題裡。
//
// 外觀（2026-12-15，Figma 確認對話框 A 3816:3166）：卡片 .dialog-card（最寬 330、內距 24）；
// 標題 20px Medium（Heading L）、內文 16px（Heading S），都是 --text；標題到內文 12、內文到按鈕 24；
// 按鈕兩顆等寬、間距 12、44 高：取消是中性色的外框（tone="neutral"，只用在這裡）、確認是 --danger 實心 16px Medium。

const props = defineProps<{
  open: boolean
  title: string
  body: string
  confirmLabel: string
  busy?: boolean
}>()

const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const heading = ref<HTMLElement | null>(null)

// 返回鍵等同「取消」：不刪
useOverlayHistory(() => props.open, () => emit('cancel'))

watch(() => props.open, (value) => {
  if (!dialog.value) return
  if (value && !dialog.value.open) {
    dialog.value.showModal()
    // showModal() 預設聚焦第一個按鈕（取消），觸控開啟也會出現焦點框。
    // 改放在標題：它不是互動元素，不畫焦點框；焦點不在刪除按鈕上，按 Enter 也不會誤刪
    heading.value?.focus()
  }
  if (!value && dialog.value.open) dialog.value.close()
})
</script>

<template>
  <!-- dialog 本身是滿版的置中容器（樣式在 main.css），卡片是內層這一個 -->
  <dialog
    ref="dialog"
    class="backdrop:bg-[var(--overlay-scrim)]"
    @cancel.prevent="emit('cancel')"
  >
    <div class="dialog-card w-full">
      <h2 ref="heading" tabindex="-1" class="text-heading-l font-medium text-balance break-keep wrap-anywhere outline-none">{{ title }}</h2>
      <!-- 內文只在標點後面換行（ClauseText，《03》§4.8） -->
      <p class="mt-3 text-heading-s"><ClauseText :text="body" /></p>

      <div class="mt-6 flex gap-3">
        <AppButton variant="outline" tone="neutral"
          class="flex-1"
          @click="emit('cancel')"
        >
          取消
        </AppButton>
        <AppButton tone="danger"
          :busy="busy"
          class="flex-1"
          @click="emit('confirm')"
        >
          {{ busy ? '刪除中' : confirmLabel }}
        </AppButton>
      </div>
    </div>
  </dialog>
</template>
