<script setup lang="ts">
// 「和 M/D 那一杯相比」（紀錄詳情與結算頁共用；《02》§7、《03》§4.7）。
//
// 外觀是記錄表單的唯讀版（《03》§4.22）：FormSection 的標題，加一張 FormCard，每一列是 ReadonlyRow。
// 值是「舊值 → 新值」：舊值與箭頭 --text-muted，新值 --diff 加粗。箭頭是資料的一部分，不是裝飾（§1 的例外）。
//
// 兩頁的差別只有 summary 這一個 prop：
//   紀錄詳情（預設）  沒有比較對象、或沒有任何一列時整段不顯示。兩邊都有評分時評分那一列照列（相同也列）
//   結算頁（summary） 有比較對象就一定出現。參數完全相同時，標題下面是一句「參數和 M/D 那一杯相同。」，
//                     評分不同才再接一張只有評分一列的卡片（評分相同時那一列是「4 → 4」，句子已經說了相同，不再列）
//   feedback          結算頁的回饋句（utils/feedback.ts）：標題下、卡片上方；參數相同時接在那一句後面，同一段
//
// 比較本身（比較對象、哪些欄位、一邊沒填就略過）在 useBrewComparison／utils/brewDiff.ts，這裡只負責畫。
//
// **斷行**（2026-12-02，《03》§4.7）：
//   1. 「改之前 → 改之後」放得下一行就一行；放不下時改之前在第一行、「→ 改之後」換到下一行，兩行都靠右。
//      做法：改之前、「→ 改之後」各是一個 inline-block，中間一個 <wbr>——放不下時整塊換行，箭頭跟著後面的值
//   2. 一個值本身一行放不下時，只在斜線之後或空格處斷。一串值（各段累積水量、各段停水時長）的斜線是 VALUE_SLASH
//      （半形斜線，前後各一個窄空格；2026-12-09，《04》「N / M 杯」）。diffValueChunks 把值切成「36 /」「 200 /」「 270」，
//      段與段之間一個 <wbr>、每一段不斷行（white-space: nowrap）：不從數字中間斷，也不會在斜線之前斷，所以沒有一行以斜線開頭；
//      斜線後面的窄空格在下一段的開頭，斷行時不會留在行尾把右緣往左推（2026-12-09 修，原本 320px 差 2px）。
//      只有一段的值不加 nowrap，照常在空格處斷；器材與手法的名稱另外照名稱的斷行規則（NameText，2026-12-10，《03》§4.7「名稱的斷行」）。數字與單位之間換成不斷行的空格（utils/brewDiff.ts 的 diffValueChunks）。
//      整段 word-break: keep-all（不從型號、中文詞中間斷）；整串一行都放不下時才 overflow-wrap: anywhere，不撐出卡片（和對話框標題同一個原則，《03》§4.8）
//   3. 一串值（切成好幾段的）那一組 text-wrap: balance（2026-12-09）：一個值要排成兩行時，兩行的長度平均，不會剩一個數字獨佔一行
//      （320px 的「36 / 200 / 235 /」「270」→「36 / 200 /」「235 / 270」）。不支援的瀏覽器（iOS 17.4 以前）照一般的斷行，規則 1、2 不受影響。
//      器材名稱、手法名稱這些只有一段的值不套：套了之後「→ Fellow · Stagg EKG」會斷成「→ Fellow」「· Stagg EKG」，一行以「·」開頭

const props = withDefaults(defineProps<{
  comparison: Comparison
  summary?: boolean
  feedback?: string | null
}>(), { summary: false, feedback: null })

const date = computed(() => (props.comparison.target ? monthDay(props.comparison.target.brewed_at) : ''))
const same = computed(() => props.comparison.diffs.length === 0)

const rows = computed(() => {
  const { diffs, rating } = props.comparison
  if (props.summary && same.value) return rating && rating.before !== rating.after ? [rating] : []
  return rating ? [...diffs, rating] : diffs
})

// 每一列的兩個值先切好段（斷行見上面的規則 2）
const shownRows = computed(() => rows.value.map(diff => ({ ...diff, beforeChunks: diffValueChunks(diff.before), afterChunks: diffValueChunks(diff.after) })))

// 使用者自己取的名稱（器材、手法）：只在名稱規則允許的空格斷（utils/nameBreak.ts，《03》§4.7「名稱的斷行」）
const NAME_FIELDS = new Set(['grinder_id', 'dripper_id', 'kettle_id', 'brew_method_id', 'water_type'])

const visible = computed(() => !!props.comparison.target && (props.summary || rows.value.length > 0))

// 結算頁標題下的那一段：參數相同的那一句、回饋句，同一段
const note = computed(() => {
  if (!props.summary) return ''
  return `${same.value ? `參數和 ${date.value} 那一杯相同。` : ''}${props.feedback ?? ''}`
})
</script>

<template>
  <FormSection v-if="visible" :title="`和 ${date} 那一杯相比`">
    <!-- 左右和標題、列文字對齊（--card-pad） -->
    <p v-if="note" class="card-pad-x text-body-l">{{ note }}</p>
    <FormCard v-if="rows.length">
      <dl>
        <ReadonlyRow v-for="diff in shownRows" :key="diff.field" :label="diff.label">
          <!-- 器材與手法的名稱：照名稱的斷行規則（NameText），「→」併進新值的第一段 -->
          <span v-if="NAME_FIELDS.has(diff.field)" class="compare-value">
            <span class="compare-group" :style="{ color: 'var(--text-muted)' }"><NameText :name="diff.before" /></span><wbr><span class="compare-group"><NameText class="compare-after compare-after--name font-medium" :name="diff.after" :style="{ color: 'var(--diff)' }"><template #lead><span class="mx-2 font-normal" :style="{ color: 'var(--text-muted)' }">→</span></template></NameText></span>
          </span>
          <span v-else class="compare-value">
            <span class="compare-group" :class="{ 'compare-group--list': diff.beforeChunks.length > 1 }" :style="{ color: 'var(--text-muted)' }"><template v-for="(chunk, i) in diff.beforeChunks" :key="i"><wbr v-if="i"><span :class="{ 'whitespace-nowrap': diff.beforeChunks.length > 1 }">{{ chunk }}</span></template></span><wbr><span class="compare-group" :class="{ 'compare-group--list': diff.afterChunks.length > 1 }"><span class="mx-2" :style="{ color: 'var(--text-muted)' }">→</span><span class="compare-after font-medium" :style="{ color: 'var(--diff)' }"><template v-for="(chunk, i) in diff.afterChunks" :key="i"><wbr v-if="i"><span :class="{ 'whitespace-nowrap': diff.afterChunks.length > 1 }">{{ chunk }}</span></template></span></span>
          </span>
        </ReadonlyRow>
      </dl>
    </FormCard>
  </FormSection>
</template>

<style scoped>
/* 斷行見 script 開頭的說明。兩組各是一個 inline-block：放不下時整組換到下一行，組裡再照 <wbr> 與空格斷（一串值另外平均兩行的長度）；
   靠右對齊跟著 .sheet-value（ReadonlyRow） */
.compare-value {
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.compare-group {
  display: inline-block;
  max-width: 100%;
}
/* 一串值（有好幾段）才平均兩行的長度（規則 3）。器材名稱、手法名稱不套：它們照原本的斷行 */
.compare-group--list {
  text-wrap: balance;
}
/* 新值是 Noto Sans TC Medium，前面的舊值與箭頭是台北黑體：兩種字型的上下緣不同，混在同一行時行高會從 26 撐成 27，
   單行的列就變成 57px（2026-11-26，列的上下內距改成固定的 15px 之後才看得出來）。
   行高設成 1 只縮小這一段在行裡佔的高度，字的基線不動；這一行的高度回到台北黑體的 26 */
.compare-after {
  line-height: 1;
}
/* 名稱的一段比整行還寬、在段裡換行時（NameText），段裡的行距回到一般的行高；只有一行時不影響這一列的高度 */
.compare-after--name :deep(.name-segment) {
  line-height: var(--text-heading-m--line-height);
  vertical-align: top;
}
</style>
