<script setup lang="ts">
// L2 收合區（《03-介面規範》§4.2）。
// 展開狀態需記憶：使用者展開過一次，之後預設展開。
// 這是本產品唯一的使用者分級機制——用行為推斷，不用問卷詢問。
//
// 放在分組卡片裡：標題列是表單的一列（標籤的樣式、右端一個收合箭頭），
// 展開的內容接在下面，與標題列之間一條分隔線。左右內距自己帶，外面用 <FormRow flush>。
//
// v-model:open：外面的卡片要知道現在是不是收合著——收合時只有一列，卡片是膠囊形（FormCard 的 pill）。
//
// **展開與收合是高度的過渡**（2026-12-21，《03》§4.2）：內容包在一格 grid 裡，grid-template-rows 在 0fr 與 1fr 之間過渡，
// 高度不寫死（320 寬時列可能換行長高）。⌄ 的旋轉、內容的高度、外面卡片的圓角（FormCard 的 .form-card--collapsible）
// 同一組時長與曲線（--motion-duration、--motion-ease），同時開始、同時結束。過渡進行中再點一次，CSS transition 從當下的值反轉回去。
// 收合完成後內容是 visibility: hidden：Tab 與螢幕閱讀器碰不到（原本 v-show 的效果）。visibility 在過渡期間維持 visible，
// 到收合結束那一刻才變 hidden；展開時一開始就是 visible。
// 進頁面時從 localStorage 讀到「展開」：直接顯示展開的樣子，不播動畫——讀完、畫出第一格之後才加上 .collapsible--animate。
// 減少動態效果：main.css 的全域規則把 transition 縮成 0.01ms，這裡不另外寫。

const props = defineProps<{
  title: string
  storageKey: string
}>()

const open = defineModel<boolean>('open', { default: false })
const animate = ref(false)

onMounted(() => {
  try {
    open.value = localStorage.getItem(props.storageKey) === 'true'
  }
  catch {
    // 私密瀏覽等情境讀不到 localStorage，維持預設收合即可
  }
  // 展開的樣子先畫出來（沒有過渡），下一格才開始有過渡
  requestAnimationFrame(() => requestAnimationFrame(() => {
    animate.value = true
  }))
})

function toggle() {
  open.value = !open.value
  // 只記「曾經展開過」，收合不會把它忘掉
  if (open.value) {
    try {
      localStorage.setItem(props.storageKey, 'true')
    }
    catch {}
  }
}
</script>

<template>
  <section class="collapsible" :class="{ 'collapsible--open': open, 'collapsible--animate': animate }">
    <button
      type="button"
      class="sheet-row card-pad-x w-full text-left"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="sheet-label">{{ title }}</span>
      <!-- 20px、實際 2px（stroke-width 2.4），和選擇欄位的 › 同一級（《03》§3）。展開時 -180deg（2026-12-21 從 180deg 改） -->
      <svg
        class="collapsible__chevron shrink-0"
        width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"
        fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
        :style="{ color: 'var(--icon-muted)' }"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>

    <div class="collapsible__body">
      <!-- 分隔線畫在內容裡（inset 陰影），不另外佔 1px：標題列才會是 --sheet-row-h（56px，標題列沒有膠囊） -->
      <div class="collapsible__content" :style="{ boxShadow: 'inset 0 1px 0 var(--border)' }">
        <slot />
      </div>
    </div>
  </section>
</template>

<style scoped>
.collapsible__body {
  display: grid;
  grid-template-rows: 0fr;
  visibility: hidden;
}
.collapsible--open .collapsible__body {
  grid-template-rows: 1fr;
  visibility: visible;
}
.collapsible__content {
  min-height: 0;
  overflow: hidden;
}
.collapsible--open .collapsible__chevron {
  transform: rotate(-180deg);
}
.collapsible--animate .collapsible__body {
  transition:
    grid-template-rows var(--motion-duration) var(--motion-ease),
    visibility var(--motion-duration) var(--motion-ease);
}
.collapsible--animate .collapsible__chevron {
  transition: transform var(--motion-duration) var(--motion-ease);
}
</style>
