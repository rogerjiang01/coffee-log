<script setup lang="ts">
// 拍豆袋辨識：表單一列的值，辨識中與結果剛填入時的樣子（《03》§4.26，Figma 3723:2180 B、3723:2216 C）。
//
// 包住一列右側的值（SheetText、SelectField、SheetPill…）。三種狀態：
//   - 平常：什麼都不做，原樣顯示
//   - loading（辨識中、這一欄是空白）：值的位置換成圓角的佔位橫條，亮帶由左而右掃過。
//     底下的輸入元件還在、照樣點得到：使用者自己開始填這一欄時（聚焦）橫條就讓開，填了值之後呼叫的地方會把 loading 拿掉
//   - reveal（結果剛填入）：直條游標由左而右掃過文字，文字跟著出現；柔光底（--ai-gradient）跟著游標走，掃完之後淡出。
//     由上而下每一欄錯開（reveal 是這一欄的順序）。系統開啟「減少動態效果」時不掃過，只淡入
//
// 時間在 utils/beanPhotoFill.ts（REVEAL_MS、REVEAL_STAGGER_MS、GLOW_FADE_MS）。
// 掃過的範圍是**文字實際的位置**（值靠右，整欄掃的話前半段什麼都沒有）：用 Range 量文字的外框；
// 量不到文字（多行文字的 textarea，值不是文字節點）時用整個值的寬度。
//
// 圓角（2026-12-12，《03》§2.3.1）：佔位橫條與柔光底在卡片的轉角區時，那一角是「卡片圓角 − 較小的間距」，
// 不在轉角區的角維持原本的值（橫條 --radius-sm、柔光 --radius-md）。每一欄離卡片邊緣的距離不同
// （豆名、產國／產區、官方風味描述的柔光分別是 18、8.5、22px），所以照實際位置量，不寫死。
// 規則和 pnpm radius-audit 的量法一致（scripts/radius-audit/measure.js）。

const props = defineProps<{
  loading?: boolean
  /** 結果浮現的順序（0 是第一欄）。null／undefined 是不浮現 */
  reveal?: number | null
  /** 每次填入加一：同一欄第二次填入時也要再播一次 */
  run?: number
  /** 佔位橫條的寬與高（照 Figma 每一欄不同） */
  barWidth?: string
  barHeight?: string
}>()

const root = ref<HTMLElement | null>(null)
const content = ref<HTMLElement | null>(null)
const revealing = ref(false)
const geometry = ref({ x0: 0, w: 0 })
let timer: ReturnType<typeof setTimeout> | undefined

function measure() {
  const box = root.value?.getBoundingClientRect()
  const el = content.value
  if (!box || !el) return { x0: 0, w: 0 }
  let left = Infinity
  let right = -Infinity
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      if (!rect.width) continue
      left = Math.min(left, rect.left)
      right = Math.max(right, rect.right)
    }
  }
  if (left === Infinity) return { x0: 0, w: box.width }
  return { x0: Math.max(0, left - box.left), w: Math.max(1, right - left) }
}

type Corners = { tl: number, tr: number, br: number, bl: number }

/** 最近一個有底色、有圓角的祖先（表單卡片） */
function cardOf(el: HTMLElement) {
  for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a)
    const painted = cs.backgroundColor !== 'transparent' && !/,\s*0\)$/.test(cs.backgroundColor)
    if (painted && parseFloat(cs.borderTopRightRadius) > 0.5) return a
  }
  return null
}

/** 每一角的圓角：在卡片的轉角區時是卡片圓角 − 較小的間距，否則是 fallback（px）。量不到卡片時是 null */
function cornerRadii(rect: { left: number, top: number, right: number, bottom: number }, fallback: number): Corners | null {
  const card = root.value && cardOf(root.value)
  if (!card) return null
  const box = card.getBoundingClientRect()
  const cs = getComputedStyle(card)
  const cap = Math.min(box.width, box.height) / 2
  const R = (v: string) => Math.min(parseFloat(v) || 0, cap)
  const gaps: Record<keyof Corners, [number, number, number]> = {
    tl: [R(cs.borderTopLeftRadius), rect.left - box.left, rect.top - box.top],
    tr: [R(cs.borderTopRightRadius), box.right - rect.right, rect.top - box.top],
    br: [R(cs.borderBottomRightRadius), box.right - rect.right, box.bottom - rect.bottom],
    bl: [R(cs.borderBottomLeftRadius), rect.left - box.left, box.bottom - rect.bottom],
  }
  const out = {} as Corners
  for (const [k, [r, dx, dy]] of Object.entries(gaps) as [keyof Corners, [number, number, number]][]) {
    out[k] = dx < r && dy < r ? Math.max(0, r - Math.max(0, Math.min(dx, dy))) : fallback
  }
  return out
}

const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0
const radiusText = (c: Corners | null) => c && `${c.tl}px ${c.tr}px ${c.br}px ${c.bl}px`

// 佔位橫條：出現之後量它實際的位置
const bar = ref<HTMLElement | null>(null)
const barRadius = ref<string | null>(null)
watch(() => props.loading, async (on) => {
  barRadius.value = null
  if (!on) return
  await nextTick()
  const rect = bar.value?.getBoundingClientRect()
  if (rect) barRadius.value = radiusText(cornerRadii(rect, px('--radius-sm')))
}, { immediate: true })

// 柔光底：位置由文字的外框決定（左右多 10px、上下 34px 置中，和下面的 CSS 一致）
const glowRadius = ref<string | null>(null)
function measureGlow({ x0, w }: { x0: number, w: number }) {
  const box = root.value?.getBoundingClientRect()
  if (!box) return null
  const mid = box.top + box.height / 2
  return radiusText(cornerRadii({ left: box.left + x0 - 10, right: box.left + x0 + w + 10, top: mid - 17, bottom: mid + 17 }, px('--radius-md')))
}

watch(() => [props.reveal, props.run] as const, async ([order]) => {
  clearTimeout(timer)
  revealing.value = false
  if (order === null || order === undefined) return
  await nextTick()
  geometry.value = measure()
  glowRadius.value = measureGlow(geometry.value)
  // 下一格再開始：同一欄連續兩次時，動畫要從頭播
  requestAnimationFrame(() => {
    revealing.value = true
    timer = setTimeout(() => { revealing.value = false }, order * REVEAL_STAGGER_MS + REVEAL_MS + GLOW_FADE_MS + 100)
  })
}, { immediate: true })

onBeforeUnmount(() => clearTimeout(timer))

const style = computed(() => ({
  '--ai-x0': `${geometry.value.x0}px`,
  '--ai-w': `${geometry.value.w}px`,
  '--ai-delay': `${(props.reveal ?? 0) * REVEAL_STAGGER_MS}ms`,
  '--ai-reveal-ms': `${REVEAL_MS}ms`,
  '--ai-glow-ms': `${GLOW_FADE_MS}ms`,
}))
</script>

<template>
  <span
    ref="root"
    class="ai-fill"
    :data-loading="loading || undefined"
    :data-revealing="revealing || undefined"
    :style="style"
  >
    <span v-if="revealing" class="ai-fill__glow" aria-hidden="true" :style="glowRadius ? { borderRadius: glowRadius } : undefined" />
    <span ref="content" class="ai-fill__content"><slot /></span>
    <span
      v-if="loading"
      ref="bar"
      class="ai-fill__bar"
      aria-hidden="true"
      :style="{ width: barWidth ?? '6rem', height: barHeight ?? '1.5rem', ...(barRadius ? { borderRadius: barRadius } : {}) }"
    />
    <span v-if="revealing" class="ai-fill__caret" aria-hidden="true" />
  </span>
</template>

<style scoped>
.ai-fill {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  justify-content: flex-end;
}
.ai-fill__content {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  justify-content: flex-end;
}

/* ── 辨識中：佔位橫條 ── */
/* 值還在底下（看不見但點得到）。聚焦在這一欄時橫條讓開、值回來：使用者自己開始填了 */
.ai-fill[data-loading] > .ai-fill__content {
  opacity: 0;
}
.ai-fill[data-loading]:focus-within > .ai-fill__content {
  opacity: 1;
}
.ai-fill[data-loading]:focus-within > .ai-fill__bar {
  display: none;
}
.ai-fill__bar {
  position: absolute;
  top: 50%;
  right: 0;
  max-width: 100%;
  transform: translateY(-50%);
  border-radius: var(--radius-sm);
  pointer-events: none;
  /* 照 Figma：stone-100 → sand-30（55%）→ stone-100。亮帶比橫條寬三倍，從左邊外面掃到右邊外面 */
  background: linear-gradient(90deg, var(--ai-placeholder) 0%, var(--ai-placeholder) 35%, var(--ai-placeholder-shine) 50%, var(--ai-placeholder) 65%, var(--ai-placeholder) 100%);
  background-size: 300% 100%;
  background-position: 100% 0;
  animation: ai-shimmer 1.6s ease-in-out infinite;
}
@keyframes ai-shimmer {
  from { background-position: 100% 0; }
  to { background-position: 0% 0; }
}

/* ── 結果剛填入：游標掃過、文字跟著出現、柔光底跟著游標走然後淡出 ── */
.ai-fill[data-revealing] > .ai-fill__content {
  animation: ai-reveal var(--ai-reveal-ms) linear var(--ai-delay) both;
}
@keyframes ai-reveal {
  from { clip-path: inset(-8px calc(100% - var(--ai-x0)) -8px -8px); }
  to { clip-path: inset(-8px -8px -8px -8px); }
}
.ai-fill__caret {
  position: absolute;
  top: 50%;
  left: var(--ai-x0);
  width: 2px;
  height: 1.5rem;
  margin-top: -0.75rem;
  border-radius: 1px;
  background: var(--ai-caret);
  opacity: 0;
  pointer-events: none;
  animation: ai-caret var(--ai-reveal-ms) linear var(--ai-delay);
}
@keyframes ai-caret {
  from { transform: translateX(0); opacity: 1; }
  to { transform: translateX(var(--ai-w)); opacity: 1; }
}
/* 照 Figma C：文字外面左右多 10px、上下多 4px（34px 高）、圓角 12、模糊 2.5px、40%。
   在卡片轉角區的角由程式改成「卡片圓角 − 間距」（measureGlow） */
.ai-fill__glow {
  position: absolute;
  top: 50%;
  left: calc(var(--ai-x0) - 10px);
  width: calc(var(--ai-w) + 20px);
  height: 34px;
  margin-top: -17px;
  border-radius: var(--radius-md);
  background: var(--ai-gradient);
  filter: blur(2.5px);
  opacity: 0;
  pointer-events: none;
  animation:
    ai-glow-sweep var(--ai-reveal-ms) linear var(--ai-delay) backwards,
    ai-glow-fade var(--ai-glow-ms) ease-out calc(var(--ai-delay) + var(--ai-reveal-ms)) forwards;
}
@keyframes ai-glow-sweep {
  from { clip-path: inset(-6px 100% -6px -6px); opacity: 0.4; }
  to { clip-path: inset(-6px -6px -6px -6px); opacity: 0.4; }
}
@keyframes ai-glow-fade {
  from { opacity: 0.4; }
  to { opacity: 0; }
}

/* 減少動態效果：不掃過、亮帶不動。文字淡入，柔光淡入再淡出 */
@media (prefers-reduced-motion: reduce) {
  .ai-fill__bar {
    animation: none;
    background: var(--ai-placeholder);
  }
  .ai-fill[data-revealing] > .ai-fill__content {
    animation: ai-fade-in var(--ai-reveal-ms) ease-out var(--ai-delay) both;
  }
  .ai-fill__caret {
    display: none;
  }
  .ai-fill__glow {
    animation: ai-glow-pulse calc(var(--ai-reveal-ms) + var(--ai-glow-ms)) ease-out var(--ai-delay) both;
  }
}
@keyframes ai-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes ai-glow-pulse {
  0% { opacity: 0; }
  33% { opacity: 0.4; }
  100% { opacity: 0; }
}
</style>
