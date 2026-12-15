<script setup lang="ts">
// 頁首的膠囊鈕（2026-12-14，《03》§3「頁首的膠囊鈕」，Figma 頁首膠囊鈕 3798:3184）：頁首圓鈕的文字版，
// 和 DoneButton、BackButton 同一類。目前只有碼錶用：新增紀錄頁首的「開始沖煮」與計時膠囊、碼錶畫面右上的「結束沖煮」。
//
//   44 高、圓角全圓（round：rounded-full，**不套 corner-shape**，和頁首的圓鈕一樣是正圓的延伸）
//   --accent 底、--on-accent 字，按下時放大到 1.06 倍（2026-12-15，main.css 的 .header-press；減少動態效果時改成 --accent-active）；陰影 --header-button-shadow（頁首按鈕家族，Figma 畫的是 Shadow-light）
//   有圖示時左內距 16、右 20（視覺置中），沒有時左右 20，圖示和文字間距 8
//   timer：計時中收起後的樣子「● 總時間　注水或停水 m:ss」，左 16、右 18（照 Figma 的 timer）
//
//   disabled（2026-12-15，Figma type=filled, state=disabled）：--control-inactive 底、--text-placeholder 字，其他（陰影、尺寸）照舊。
//     原生的 disabled：按不下去、螢幕閱讀器唸「停用」。碼錶的「結束沖煮」在準備與倒數時用
//
// 這一輪只做用得到的 filled 與 timer；Figma 的 surface 不做。

withDefaults(defineProps<{
  variant?: 'filled' | 'timer'
  /** filled 左邊的圖示。play 是 Lucide 的 play，實心 */
  icon?: 'play' | null
  /** timer：總時間（m:ss） */
  time?: string
  /** timer：目前的狀態與經過的時間（「停水 0:12」） */
  phase?: string
  /** 停用：Figma 的 state=disabled */
  disabled?: boolean
}>(), { variant: 'filled', icon: null, time: '', phase: '', disabled: false })

const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <button
    type="button"
    class="header-pill header-press"
    :class="[`header-pill--${variant}`, icon ? 'header-pill--icon' : '']"
    :disabled="disabled"
    @click="emit('click')"
  >
    <template v-if="variant === 'timer'">
      <!-- 計時中的圓點：靜態，不閃（《03》§6 只做回應操作的動態） -->
      <span class="header-pill__dot" aria-hidden="true" />
      <span class="header-pill__time"><span class="sr-only">總時間 </span>{{ time }}</span>
      <span class="header-pill__phase">{{ phase }}</span>
    </template>
    <template v-else>
      <!-- Lucide play，實心：填色加同色 2 的線條（做法同 PourStepList 的水滴） -->
      <svg
        v-if="icon === 'play'"
        width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" class="shrink-0"
        fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
      >
        <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
      </svg>
      <span><slot /></span>
    </template>
  </button>
</template>

<style scoped>
.header-pill {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  height: var(--touch-min);
  padding-inline: 20px;
  border-radius: 9999px;
  background: var(--accent);
  color: var(--on-accent);
  box-shadow: var(--header-button-shadow);
  font-size: var(--text-heading-s);
  line-height: var(--text-heading-s--line-height);
  font-weight: 500;
  font-family: var(--font-body-medium);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
/* 按下：放大（main.css 的 .header-press）。減少動態效果時改成變深——寫在這裡、不靠 main.css 的 --press-bg：
   main.css 的規則在 @layer 裡，蓋不過這裡沒有 layer 的 background（scoped 的樣式不在 layer 裡，一律比較優先） */
@media (prefers-reduced-motion: reduce) {
  .header-pill:active:not(:disabled) {
    background: var(--accent-active);
  }
}
.header-pill:disabled {
  background: var(--control-inactive);
  color: var(--text-placeholder);
}
.header-pill--icon {
  padding-left: 16px;
}
.header-pill--timer {
  padding-left: 16px;
  padding-right: 18px;
}
.header-pill__dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: currentColor;
}
.header-pill__time {
  font-size: var(--text-heading-m);
  line-height: 1;
  font-weight: 500;
  font-family: var(--font-body-medium);
  /* Figma 的時間往上 2px（pb 2），和右邊 14px 的字視覺對齊 */
  padding-bottom: 2px;
}
.header-pill__phase {
  font-size: var(--text-body-m);
  line-height: 1;
  font-weight: 400;
}
</style>
