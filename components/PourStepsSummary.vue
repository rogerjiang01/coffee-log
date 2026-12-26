<script setup lang="ts">
// 分段注水的摘要（《02》§5、《03》§4.4，Figma 記錄表單裡的分段卡片）。
//
// 主表單只顯示各段的摘要，唯讀；編輯在子頁（PourStepsSheet）。
// 卡片的第一列是標題：選了沖煮手法就寫手法名稱（照名稱的斷行規則，NameText），沒選寫「分段注水」。
// 每一段的寫法在 PourStepList（紀錄詳情與分享頁共用同一個）。
// 最下面一列進入子頁：有分段寫「編輯分段」，每一段都空著寫「新增分段」（只有時間、沒有水量也算有內容，2026-12-26）。
//
// awaitingDose（2026-12-12）：選了沖煮手法、粉重還沒填時，標題下面一列說明「填入粉重後帶入分段」。
// 帶入要等粉重（stepsFromTemplate），沒有這一句的話選了手法什麼都沒發生，看起來像壞掉（Roger 實測時以為壞了）。
// 系統口吻的陳述句、次要文字色（《03》§5.5，《04》五）。粉重填了就由表單照原本的邏輯帶入，這一列跟著消失。
//
// readonly（2026-11-25，紀錄詳情與分享頁的「沖煮」卡片）：同一個標題列與段落，但沒有「編輯分段」那一列，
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
  <div>
    <component :is="readonly ? 'dt' : 'div'" class="card-pad-x summary-title">
      <p class="sheet-label summary-method"><NameText v-if="methodName" :name="methodName" /><template v-else>分段注水</template></p>
    </component>

    <p v-if="awaitingDose && !readonly" class="card-pad-x summary-hint">填入粉重後帶入分段</p>

    <component :is="readonly ? 'dd' : 'div'">
      <PourStepList :steps="steps" :show-times="showTimes" in-card :increments="readonly" />
    </component>

    <button
      v-if="!readonly"
      type="button"
      class="card-pad-x sheet-row w-full text-left"
      data-press="row"
      :class="{ 'summary-action--below-steps': hasSteps }"
      :style="{ color: 'var(--accent-text)' }"
      @click="emit('open')"
    >
      <span class="text-heading-m">{{ hasSteps ? '編輯分段' : '新增分段' }}</span>
    </button>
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
  min-height: var(--sheet-row-h);
  /* 手法名稱換行時列跟著長高，上下留白和一行時一樣（《03》§4.1「列的上下內距固定」） */
  padding-block: var(--sheet-pad-text);
  box-shadow: inset 0 -1px 0 var(--border);
}
/* 說明列：和其他文字列同一個上下內距，次要文字色。和下面的段落或「新增分段」之間一條線 */
.summary-hint {
  padding-block: var(--sheet-pad-text);
  font-size: var(--text-body-m);
  line-height: var(--text-body-m--line-height);
  color: var(--text-muted);
  box-shadow: inset 0 -1px 0 var(--border);
}
/* 最後一段底下不畫線（PourStepList），和段落之間的那條線畫在這一列的上面 */
.summary-action--below-steps {
  box-shadow: inset 0 1px 0 var(--border);
}
</style>
