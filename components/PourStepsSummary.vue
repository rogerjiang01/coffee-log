<script setup lang="ts">
// 分段注水的摘要（《02》§5、《03》§4.4，Figma 記錄表單裡的分段卡片）。
//
// 主表單只顯示各段的摘要，唯讀；編輯在子頁（PourStepsSheet）。
// 卡片的第一列是標題：選了沖煮手法就寫手法名稱（照名稱的斷行規則，NameText），沒選寫「分段注水」。
// 每一段的寫法在 PourStepList（紀錄詳情與分享頁共用同一個）。
// **進入子頁的入口固定在標題列的右邊**（2026-12-28，Figma 3940:7216、3939:6040）：每一段都空著寫「新增」，有內容寫「編輯」
// （只有時間、沒有水量也算有內容，2026-12-26）。無障礙名稱是完整的「新增分段」「編輯分段」。
// 原本是最下面一列：選了手法回來，卡片長出好幾段，入口跟著往下移出畫面，會以為選了手法就不能改水量。
// **整張卡片都可以點**：入口按鈕的 ::after 蓋住整張卡片，所以鍵盤只有一個停留點，段落的內容照常讀得到。
//
// awaitingDose（2026-12-12）：選了沖煮手法、粉重還沒填時，標題下面一列說明「填入粉重後帶入分段」。
// 帶入要等粉重（stepsFromTemplate），沒有這一句的話選了手法什麼都沒發生，看起來像壞掉（Roger 實測時以為壞了）。
// 系統口吻的陳述句、次要文字色（《03》§5.5，《04》五）。粉重填了就由表單照原本的邏輯帶入，這一列跟著消失。
//
// readonly（2026-11-25，紀錄詳情與分享頁的「沖煮」卡片）：同一個標題列與段落，但沒有入口、不能點，
// 每一段多一個增量水量（「+ 120 g」，PourStepList 的 increments）。它在唯讀卡片的 <dl> 裡：
// 標題是 <dt>、段落是 <dd>。舊紀錄的攪拌段由呼叫端先併掉（withoutStir）。

const props = withDefaults(defineProps<{
  steps: StepInput[]
  /** 沖煮手法的名稱。沒選是 null */
  methodName: string | null
  /** 顯示悶蒸時間與停水時長（使用者偏好）。關閉時不顯示，資料照樣留著 */
  showTimes?: boolean
  readonly?: boolean
  /** 選了手法、粉重還沒填：顯示「填入粉重後帶入分段」 */
  awaitingDose?: boolean
}>(), { showTimes: true, readonly: false, awaitingDose: false })

const emit = defineEmits<{ open: [] }>()

const hasSteps = computed(() => savedStepIndexes(props.steps).length > 0)
</script>

<template>
  <div :class="{ 'steps-summary': !readonly }">
    <component
      :is="readonly ? 'dt' : 'div'"
      class="card-pad-x summary-title"
      :class="{ 'summary-line': readonly || hasSteps || awaitingDose }"
    >
      <p class="sheet-label summary-method"><NameText v-if="methodName" :name="methodName" /><template v-else>分段注水</template></p>
      <button
        v-if="!readonly"
        type="button"
        class="summary-open text-heading-m"
        data-press="row"
        :aria-label="hasSteps ? '編輯分段' : '新增分段'"
        @click="emit('open')"
      >{{ hasSteps ? '編輯' : '新增' }}</button>
    </component>

    <p v-if="awaitingDose && !readonly" class="card-pad-x summary-hint" :class="{ 'summary-line': hasSteps }">填入粉重後帶入分段</p>

    <component :is="readonly ? 'dd' : 'div'">
      <PourStepList :steps="steps" :show-times="showTimes" in-card :increments="readonly" />
    </component>
  </div>
</template>

<style scoped>
/* 手法名稱是使用者自己取的，可能比一行長：照名稱的斷行規則換行（.sheet-label 預設不換行、不縮），不撐出卡片 */
.summary-method {
  flex-shrink: 1;
  min-width: 0;
  white-space: normal;
}
.summary-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: var(--sheet-row-h);
  /* 手法名稱換行時列跟著長高，上下留白和一行時一樣（《03》§4.1「列的上下內距固定」） */
  padding-block: var(--sheet-pad-text);
}
/* 說明列：和其他文字列同一個上下內距，次要文字色 */
.summary-hint {
  padding-block: var(--sheet-pad-text);
  font-size: var(--text-body-m);
  line-height: var(--text-body-m--line-height);
  color: var(--text-muted);
}
/* 底下還有東西時才畫線：卡片只剩這一列時（膠囊形）不畫 */
.summary-line {
  box-shadow: inset 0 -1px 0 var(--border);
}
/* 入口：不縮、不換行，換行的是手法名稱。對齊名稱的第一行，名稱多長它都在同一個位置 */
.summary-open {
  flex-shrink: 0;
  align-self: flex-start;
  white-space: nowrap;
  color: var(--accent-text);
}
/* 可以點的範圍是整張卡片 */
.steps-summary {
  position: relative;
}
.summary-open::after {
  position: absolute;
  inset: 0;
  content: "";
}
/* 焦點框跟著可以點的範圍：畫在卡片內側（卡片的 overflow-hidden 會裁掉外側的） */
.summary-open:focus-visible {
  outline: none;
}
.summary-open:focus-visible::after {
  border-radius: var(--radius-card-lg);
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>
