<script setup lang="ts">
// 碼錶畫面（2026-12-14，《02》§5「碼錶」、《03》§4.28；Figma 計時中 3774:3120／3774:3154、沖煮完成 3774:3188）。
//
// 全螢幕浮層，和分段子頁同一套機制（原生 <dialog> 的 showModal、useOverlayHistory）：
// **Android 的返回鍵、iOS 的返回手勢、Esc 都是「收起」**，回到表單、碼錶照樣在走，不是結束。
// 狀態與計算由 useBrewStopwatch／utils/stopwatch.ts 負責，這裡只畫。
//
// 準備（2026-12-15）：按「開始沖煮」只打開碼錶、不計時。和計時中同一個版面，只留
//   收起、總時間 0:00、第一段的名稱、大按鈕（水滴「開始注水」，下面一行「點一下開始計時」）。
//   沒有狀態膠囊、這個狀態的秒數、「復原上一動作」；「結束沖煮」在原位、停用。
// 倒數（2026-12-15）：準備狀態按大按鈕先倒數 3、2、1，倒數結束的那一刻是 0:00、注水中。
//   畫面照 Figma「碼錶草稿 v2－2 沖煮中（倒數）」3825:3148：上排（收起、停用的「結束沖煮」）和大按鈕之間只有一個大數字，
//   128px Bold、--text，水平置中、垂直放在那一段空間的正中間。不顯示「總時間」、段名、狀態膠囊、「復原上一動作」（都不佔位）。
//   大按鈕是「停止倒數」，按了回到準備。每個數字出現後停一下、在這一秒的後段淡出，下一個數字接著出現（減少動態效果時直接換）。
//   倒數結束、到 0:00 時回到計時中的版面。不發聲、不震動
// 計時中，由上到下：
//   上排      左「收起」（chevron-down，頁首的圓鈕）；右「結束沖煮」（HeaderPill）
//   總時間    開始到現在
//   目前這段  名稱（悶蒸、第 N 段）、狀態膠囊（注水中／停水中）、這個狀態已經過的時間
//   完成的段  每列「注水 m:ss　停水 m:ss」，太多時這一區自己捲
//   復原上一動作（第一次注水時按下去回到準備，所以計時中不會停用）
//   大按鈕    注水中是「開始停水」、停水中是「開始注水」，下面一行「點一下切換注水和停水」
// 沖煮完成：左上「收起」（和計時中同一顆、同一個位置）、總沖煮時間、每段一列（最後一段在停水中結束時寫「滴漏」）、
//   「填入紀錄」「繼續計時」，下面文字按鈕「重新計時」（先用 ConfirmDialog 確認，確認後回到準備）。
// **沒有暫停**（2026-12-15，《02》）：停水就是注水的暫停，碼錶記的是這一杯實際經過的時間。
//
// **大按鈕是 --accent，不照 Figma 的 accent-soft**（green-400）：上面的 13px 白字在 green-400 上只有 3.78:1，
// 《03》§2.1 寫明 green-400 不可配白字、§7 要 4.5:1。按下時 --accent-active（《03》§4.29，同色系深一階）。
// 字級下限（《03》§2.4，浮層 14px）：大按鈕下面那一行「點一下切換注水和停水」是 14px，不照 Figma 的 13px。
// 大字（總時間 88px、目前這段 56px）與大按鈕的高度依視窗高度縮放：320×568 也放得下，844 高時是 Figma 的數值。

const props = defineProps<{
  open: boolean
  stopwatch: BrewStopwatch
  /** 表單第一段的類型：決定碼錶第一段叫「悶蒸」還是「第 1 段」（stopwatchLapLabel） */
  firstStepType: StepType
}>()

const emit = defineEmits<{
  /** 填入紀錄：總時間與每一段 */
  fill: [result: { total: number, laps: StopwatchLap[] }]
  /** 收起之後動畫結束、<dialog> 關上了：父層可以把它拿掉 */
  closed: []
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const list = ref<HTMLElement | null>(null)

// 返回鍵與返回手勢：收起（《03》§3「浮層與返回鍵」）。準備狀態收起是關掉碼錶（useBrewStopwatch）
useOverlayHistory(() => props.open, () => props.stopwatch.collapse())

// 打開：從下方 40px 往上移到定位、同時淡入；收起：往下 40px、同時淡出（2026-12-16，《03》§6、§4.28）。
// 打開 --motion-duration-sheet（250ms）、--motion-ease（快進、慢停）；收起 --motion-duration-sheet-out（200ms）、--motion-ease-in（慢起、快離）。
// 不做整個畫面高度的位移：Safari 的網頁最多每秒約 60 格，長距離的位移每一格跳得很大，看得到一格一格（2026-12-16 實機確認）。
// 減少動態效果時不動，直接出現與消失。
// **收起時 <dialog> 等動畫結束才 close()**：history 那一筆在收起的當下就退掉（useOverlayHistory 跟著 open，flush: 'sync'），
// 畫面只是晚 200ms 消失。收起的途中又打開（再點一次頁首的膠囊）：停掉收起的動畫、不 close，留在原位
let closing: Animation | null = null

function slide(el: HTMLElement, direction: 'in' | 'out'): Animation | null {
  if (typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  const root = getComputedStyle(document.documentElement)
  // 建置之後 250ms 可能被壓成 .25s：照單位換成毫秒
  const raw = root.getPropertyValue(direction === 'in' ? '--motion-duration-sheet' : '--motion-duration-sheet-out').trim()
  const duration = (raw.endsWith('ms') ? Number.parseFloat(raw) : Number.parseFloat(raw) * 1000) || (direction === 'in' ? 250 : 200)
  const easing = root.getPropertyValue(direction === 'in' ? '--motion-ease' : '--motion-ease-in').trim() || (direction === 'in' ? 'ease-out' : 'ease-in')
  const frames = [{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }]
  return el.animate(direction === 'in' ? frames : frames.reverse(), { duration, easing, fill: direction === 'out' ? 'forwards' : 'none' })
}

watch(() => props.open, (open) => {
  nextTick(async () => {
    const el = dialog.value
    if (!el) return
    if (open) {
      if (closing) {
        closing.cancel()
        closing = null
      }
      if (el.open) return
      el.showModal()
      // showModal() 會聚焦第一個按鈕（收起），準備狀態一打開 ⌄ 就有焦點框。改放在 dialog 本身（不畫焦點框），
      // 和置中對話框把焦點放在標題同一個理由（《03》§4.8）；Tab 照樣從收起開始
      el.focus({ preventScroll: true })
      slide(el, 'in')
      return
    }
    if (!el.open || closing) return
    const animation = slide(el, 'out')
    if (!animation) {
      el.close()
      emit('closed')
      return
    }
    closing = animation
    try {
      await animation.finished
    }
    catch {
      return // 被 cancel：收起途中又打開了
    }
    if (closing !== animation) return
    closing = null
    el.close()
    animation.cancel() // 拿掉 fill: forwards 留下的位移，下次打開從頭滑
    emit('closed')
  })
}, { immediate: true })

const reading = computed(() => props.stopwatch.reading.value)
const ready = computed(() => props.stopwatch.ready.value)
/** 倒數中的數字（3、2、1）；不在倒數是 null */
const countdown = computed(() => props.stopwatch.countdown.value)
const counting = computed(() => countdown.value !== null)
/** 還沒開始計時：準備、倒數。「結束沖煮」停用 */
const notStarted = computed(() => ready.value || counting.value)
const ended = computed(() => props.stopwatch.state.value?.endedAt != null)
/** 大按鈕按下去會切到注水：準備、停水中 */
const toPour = computed(() => ready.value || reading.value?.phase === 'hold')

// 重新計時：先確認（這次量的時間不保留）
const confirmRestart = ref(false)
function restart() {
  confirmRestart.value = false
  props.stopwatch.restart()
}
const undoable = computed(() => (props.stopwatch.state.value ? canUndo(props.stopwatch.state.value) : false))

const clock = (seconds: number) => secondsToClock(seconds)
const label = (index: number) => stopwatchLapLabel(props.firstStepType, index)

/** 計時中：目前這一段之前、已經完成的段 */
const done = computed(() => (reading.value?.laps ?? []).slice(0, -1))
const current = computed(() => (reading.value ? reading.value.laps.length - 1 : 0))

// 完成的段多到要捲時，捲到最新那一列
watch(() => done.value.length, () => nextTick(() => {
  if (list.value) list.value.scrollTop = list.value.scrollHeight
}))

/** 摘要的一列：「注水 m:ss　停水 m:ss」；最後一段在停水中結束是「滴漏」，在注水中結束只寫注水 */
function lapText(lap: StopwatchLap, last: boolean) {
  const pour = `注水 ${clock(lap.pour)}`
  if (lap.hold === null) return pour
  return `${pour}　${last ? '滴漏' : '停水'} ${clock(lap.hold)}`
}

function fill() {
  if (!reading.value) return
  emit('fill', { total: reading.value.total, laps: reading.value.laps })
}
</script>

<template>
  <dialog
    ref="dialog"
    class="sheet outline-none"
    tabindex="-1"
    aria-label="碼錶"
    @cancel.prevent="stopwatch.collapse()"
  >
    <div class="flex flex-col" :style="{ background: 'var(--bg)' }">
      <div
        v-if="notStarted || (reading && !ended)"
        class="stopwatch mx-auto flex min-h-0 w-full flex-1 flex-col"
        :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)' }"
      >
        <div class="flex shrink-0 items-center justify-between">
          <!-- 收起：頁首的圓鈕（.header-icon-button）。Lucide chevron-down，24px、實際 2px -->
          <button type="button" class="header-icon-button" aria-label="收起" @click="stopwatch.collapse()">
            <svg
              width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"
              fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <!-- 準備、倒數：「結束沖煮」在原位、停用（還沒開始計時，沒有東西可以結束） -->
          <HeaderPill :disabled="notStarted" @click="stopwatch.end()">結束沖煮</HeaderPill>
        </div>

        <!-- 倒數：只有一個大數字，放在上排和大按鈕之間的正中間（Figma 3825:3148）。key 跟著數字換，每個數字重新播一次淡出 -->
        <div v-if="counting" class="stopwatch__countdown-area flex min-h-0 flex-1 items-center justify-center">
          <p class="stopwatch__countdown-value" role="timer" aria-live="assertive">
            <span :key="countdown!" class="stopwatch__countdown">{{ countdown }}</span>
          </p>
        </div>

        <template v-else>
        <div class="stopwatch__total shrink-0">
          <p class="text-heading-s text-muted">總時間</p>
          <p class="stopwatch__total-value">{{ clock(reading?.total ?? 0) }}</p>
        </div>

        <div class="stopwatch__current shrink-0">
          <div class="flex items-center" :style="{ gap: '10px' }">
            <p class="text-heading-l font-medium">{{ label(current) }}</p>
            <p v-if="reading" class="stopwatch__status" aria-live="polite">
              <!-- 圖示的框一律 20×20（2026-12-15）。注水中：Figma 的水滴（3389:1355，不是 Lucide）；停水中：Lucide pause，實心。
                   圖形在框裡的比例照各自的圖示（viewBox 不改），不拉伸 -->
              <svg
                v-if="reading.phase === 'pour'"
                width="20" height="20" viewBox="-3 -1 16 16" aria-hidden="true" fill="currentColor"
              >
                <path fill-rule="evenodd" clip-rule="evenodd" :d="WATER_DROP" />
              </svg>
              <svg
                v-else
                width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"
                fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
              >
                <rect x="14" y="3" width="5" height="18" rx="1" />
                <rect x="5" y="3" width="5" height="18" rx="1" />
              </svg>
              {{ reading.phase === 'pour' ? '注水中' : '停水中' }}
            </p>
          </div>
          <p v-if="reading" class="stopwatch__phase-value">{{ clock(reading.phaseSeconds) }}</p>
        </div>

        <!-- 完成的段：多到放不下時這一區自己捲，大按鈕永遠在原位 -->
        <div ref="list" class="stopwatch__done min-h-0 flex-1 overflow-y-auto">
          <div v-for="(lap, index) in done" :key="index" class="stopwatch__done-row">
            <span class="text-muted">{{ label(index) }}</span>
            <span>{{ lapText(lap, false) }}</span>
          </div>
        </div>
        </template>

        <div class="shrink-0">
          <button v-if="reading" type="button" class="stopwatch__undo" :disabled="!undoable" @click="stopwatch.undo()">
            <!-- Lucide undo-2，20px、實際 1.5px -->
            <svg
              width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"
              fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            >
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
            復原上一動作
          </button>
          <button type="button" class="stopwatch__toggle" @click="stopwatch.press()">
            <!-- 注水中：Lucide pause 36px；準備、停水中：Figma 的水滴 36px。兩個都是實心。
                 倒數中沒有圖示（「停止倒數」沒有對應的圖示，§3 的圖示是封閉清單），位置留著、按鈕不跳 -->
            <span v-if="counting" class="block" :style="{ width: '36px', height: '36px' }" aria-hidden="true" />
            <svg
              v-else-if="!toPour"
              width="36" height="36" viewBox="0 0 24 24" aria-hidden="true"
              fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
            >
              <rect x="14" y="3" width="5" height="18" rx="1" />
              <rect x="5" y="3" width="5" height="18" rx="1" />
            </svg>
            <svg
              v-else
              width="36" height="36" viewBox="-3 -1 16 16" aria-hidden="true" fill="currentColor"
            >
              <path fill-rule="evenodd" clip-rule="evenodd" :d="WATER_DROP" />
            </svg>
            <span class="stopwatch__toggle-label">{{ counting ? '停止倒數' : toPour ? '開始注水' : '開始停水' }}</span>
            <span class="text-body-m">{{ counting ? '倒數結束後開始計時' : ready ? '點一下開始計時' : '點一下切換注水和停水' }}</span>
          </button>
        </div>
      </div>

      <!-- 沖煮完成 -->
      <div
        v-else-if="reading"
        class="stopwatch stopwatch--done mx-auto flex min-h-0 w-full flex-1 flex-col"
        :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)', gap: '20px' }"
      >
        <!-- 收起：和計時中同一顆、同一個位置。收起後頁首膠囊照結束狀態顯示，點了回到這裡 -->
        <div class="flex shrink-0 items-center">
          <button type="button" class="header-icon-button" aria-label="收起" @click="stopwatch.collapse()">
            <svg
              width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"
              fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
        <h2 class="stopwatch__title text-heading-l font-medium">沖煮完成</h2>
        <AppCard class="flex shrink-0 flex-col items-center py-5" :style="{ gap: '2px' }">
          <p class="text-body-m text-muted">總沖煮時間</p>
          <p class="stopwatch__phase-value">{{ clock(reading.total) }}</p>
        </AppCard>
        <AppCard class="card-pad-x min-h-0 shrink overflow-y-auto">
          <div v-for="(lap, index) in reading.laps" :key="index" class="stopwatch__summary-row">
            <span>{{ label(index) }}</span>
            <span>{{ lapText(lap, index === reading.laps.length - 1) }}</span>
          </div>
        </AppCard>
        <div class="flex-1" />
        <div class="flex shrink-0 flex-col" :style="{ gap: '12px' }">
          <AppButton block @click="fill">填入紀錄</AppButton>
          <AppButton block variant="outline" @click="stopwatch.resume()">繼續計時</AppButton>
          <AppButton block variant="text" @click="confirmRestart = true">重新計時</AppButton>
        </div>
      </div>
      <!-- 放在內層：<dialog class="sheet"> 的直接子元素會被撐滿（main.css 的 dialog:modal.sheet > *） -->
      <ConfirmDialog
        :open="confirmRestart"
        title="重新計時"
        body="重新計時後無法復原，本次的計時紀錄不會保留。"
        confirm-label="重新計時"
        @cancel="confirmRestart = false"
        @confirm="restart"
      />
    </div>
  </dialog>
</template>

<script lang="ts">
/**
 * 「注水中」與「開始注水」的水滴：Figma 原本的水滴（3389:1355），**不是 Lucide**（《03》§3「圖示的來源」）。
 * 原本的 viewBox 是 0 0 10 14，中間的高光是鏤空（fill-rule evenodd）。用的地方把 viewBox 擴成 -3 -1 16 16
 * （置中在正方形裡，水滴高 14／16 格，和 Lucide 水滴在 24 格裡的比例相近），和旁邊 Lucide 的 pause 一樣放在正方形的格子裡。
 * 分段列（PourStepList）的 Lucide droplet 不換
 */
const WATER_DROP = 'M 4.631 0.128 C 4.851 -0.043 5.149 -0.043 5.369 0.128 L 5 0.667 L 5.369 0.129 L 5.37 0.13 C 5.37 0.13 5.373 0.132 5.374 0.133 C 5.377 0.135 5.381 0.138 5.386 0.142 C 5.396 0.15 5.41 0.161 5.428 0.176 C 5.463 0.205 5.514 0.247 5.578 0.301 C 5.705 0.409 5.885 0.567 6.099 0.77 C 6.526 1.174 7.096 1.761 7.668 2.493 C 8.798 3.94 10 6.039 10 8.461 C 10 9.921 9.48 11.327 8.545 12.368 C 7.609 13.409 6.335 14 5 14 C 3.666 14 2.391 13.41 1.455 12.368 C 0.52 11.327 0 9.921 0 8.462 C 0 6.039 1.202 3.94 2.332 2.493 C 2.904 1.761 3.474 1.174 3.901 0.77 C 4.115 0.567 4.295 0.409 4.422 0.301 C 4.486 0.247 4.537 0.205 4.572 0.176 C 4.59 0.161 4.604 0.15 4.614 0.142 C 4.619 0.138 4.623 0.135 4.626 0.133 C 4.627 0.132 4.63 0.13 4.63 0.13 L 4.631 0.128 Z M 7.499 7.59 C 7.154 7.591 6.875 7.89 6.875 8.258 C 6.876 8.895 6.644 9.508 6.229 9.967 C 5.999 10.218 5.72 10.41 5.411 10.531 C 5.087 10.657 4.92 11.04 5.038 11.385 C 5.156 11.731 5.515 11.909 5.839 11.783 C 6.324 11.594 6.764 11.292 7.124 10.897 L 7.125 10.896 C 7.768 10.188 8.126 9.24 8.125 8.255 C 8.124 7.887 7.844 7.589 7.499 7.59 Z'
</script>

<style scoped>
/* 上下：和分段子頁的標題列一樣，離安全區 8px；底部 20px（Figma 34 含 home indicator，安全區由 .sheet 另外留） */
.stopwatch {
  padding-top: 8px;
  padding-bottom: 20px;
  font-variant-numeric: tabular-nums;
}
.stopwatch__total {
  padding-top: 32px;
}
/* 大字：844 高時是 Figma 的 88／96、56／64；矮的視窗依高度縮，最小 56、40 */
.stopwatch__total-value {
  font-size: clamp(56px, 10.5dvh, 88px);
  line-height: 1.09;
  font-weight: 700;
}
.stopwatch__current {
  padding-top: clamp(16px, 3.3dvh, 28px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.stopwatch__phase-value {
  font-size: clamp(40px, 6.6dvh, 56px);
  line-height: 1.14;
  font-weight: 700;
}
/* 倒數的數字（Figma 3825:3148）：128px、Taipei Sans TC Beta Bold（700 就是台北黑體的 Bold，--font-body）、--text。
   行高 96px 照 Figma 的文字框。上排和大按鈕之間的空間由 .stopwatch__countdown-area（flex-1）撐開，數字在裡面置中 */
.stopwatch__countdown-value {
  font-size: 128px;
  line-height: 96px;
  font-weight: 700;
  color: var(--text);
}
/* 每一秒：出現（不淡入）→ 停到這一秒的 50% → 淡出到 90% → 留白，下一個數字接著出現。1000ms 一輪、--motion-ease-in（慢起、快離），
   forwards：下一個數字晚一點出來（計時器 100ms 一次）時停在透明，不會再閃回來。減少動態效果時不淡出，直接換數字 */
.stopwatch__countdown {
  display: inline-block;
  animation: stopwatch-countdown 1000ms linear forwards;
}
@keyframes stopwatch-countdown {
  0%,
  50% {
    opacity: 1;
    /* --motion-ease-in 的值（keyframes 裡不用 var()：舊版 WebKit 不吃） */
    animation-timing-function: cubic-bezier(0.3, 0, 0.8, 0.15);
  }
  90%,
  100% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .stopwatch__countdown {
    animation: none;
  }
}
/* 狀態膠囊：疊在 --accent-wash 上的字與圖示用 --on-accent-wash（Figma 寫 accent/text，對比不夠，《03》§2.2） */
.stopwatch__status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 12px 4px 10px;
  border-radius: 9999px;
  background: var(--accent-wash);
  color: var(--on-accent-wash);
  font-size: var(--text-heading-s);
  line-height: var(--text-heading-s--line-height);
  font-weight: 500;
  font-family: var(--font-body-medium);
  white-space: nowrap;
}
.stopwatch__done {
  margin-top: 20px;
}
.stopwatch__done-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding-block: 10px;
  border-top: 1px solid var(--border);
  font-size: var(--text-heading-s);
  line-height: var(--text-heading-s--line-height);
  white-space: nowrap;
}
.stopwatch__undo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--touch-min);
  color: var(--text-muted);
  -webkit-tap-highlight-color: transparent;
  transition: color var(--motion-duration) var(--motion-ease);
  font-size: var(--text-body-m);
  line-height: var(--text-body-m--line-height);
  font-weight: 500;
  font-family: var(--font-body-medium);
}
.stopwatch__undo:active:not(:disabled) {
  color: var(--text-muted-active);
}
.stopwatch__undo:disabled {
  color: var(--text-placeholder);
}
.stopwatch__toggle {
  display: flex;
  width: 100%;
  height: clamp(140px, 30dvh, 252px);
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: var(--radius-lg);
  background: var(--accent);
  color: var(--on-accent);
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: background-color var(--motion-duration) var(--motion-ease);
}
.stopwatch__toggle:active {
  background: var(--accent-active);
}
.stopwatch__toggle-label {
  font-size: var(--text-display-s);
  line-height: var(--text-display-s--line-height);
  font-weight: 500;
  font-family: var(--font-body-medium);
}
.stopwatch__summary-row {
  display: flex;
  min-height: var(--sheet-row-h);
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-block: 12px;
  font-size: var(--text-heading-m);
  line-height: var(--text-heading-m--line-height);
  white-space: nowrap;
}
.stopwatch__summary-row:not(:last-child) {
  border-bottom: 1px solid var(--border);
}
</style>
