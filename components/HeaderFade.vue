<script setup lang="ts">
// 上緣漸層（2026-12-16，《03》§3「上緣漸層」）：有浮動按鈕的頁首才放（PageHeader 在有 ‹ 或右側動作時放；
// 全螢幕浮層的標題列自己放）。樣式與數值在 main.css 的 .header-fade。
//
// **只在離開頂端之後出現**（Figma 3833:3765「捲到頂端」沒有這一層）：捲到頂端時版面和以前一樣，標題不被蓋淡。
// 捲動的是誰：往上找第一個能捲的祖先（全螢幕浮層的內容區），找不到就是頁面本身。
// rAF 節流，和 DraftBanner 同一個寫法；回彈時捲動位置是負的，算在頂端。

const root = ref<HTMLElement | null>(null)
const shown = ref(false)

let frame = 0
let target: HTMLElement | Window | null = null

function scrollTop(): number {
  if (!target) return 0
  return target instanceof Window ? target.scrollY : target.scrollTop
}

function onScroll() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    shown.value = scrollTop() > 0
  })
}

function scrollParent(el: HTMLElement): HTMLElement | Window {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return node
  }
  return window
}

onMounted(() => {
  if (!root.value) return
  target = scrollParent(root.value)
  target.addEventListener('scroll', onScroll, { passive: true })
  shown.value = scrollTop() > 0
})

onBeforeUnmount(() => {
  if (frame) cancelAnimationFrame(frame)
  target?.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div ref="root" class="header-fade" :class="{ 'is-shown': shown }" aria-hidden="true" />
</template>
