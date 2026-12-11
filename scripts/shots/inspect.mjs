// 在頁面裡跑的檢查（pnpm shots 的 a 與 b；2026-12-02 從 run.mjs 拆出來）。page.evaluate(inspect) 呼叫，所以整支要自給自足、不能用外面的變數。
//
//   a 畫面上的文字有資料庫格式的日期（YYYY-MM-DD、ISO 時間）
//   b 溢出（2026-12-02 第二版）：
//     1. 頁面可以橫向捲動（scrollWidth 大於視窗）——run.mjs 自己判斷
//     2. **內容或可以操作的元素被任何上層容器裁掉**：上層的 overflow 是 hidden／clip，元素超出它的內距框（左右或上下）。
//        第一版只看「超出視窗」，強度的點超出卡片 24px、只超出視窗 4px 才被抓到；超出卡片、還沒超出視窗的抓不到
//     3. 沒有被裁掉、但超出視窗左右的
//     不算的：
//     - 在會捲動的容器裡（overflow auto／scroll，比較表）：捲得到
//     - 設計上就是要截斷的框：text-overflow: ellipsis（一行截斷）、-webkit-line-clamp（多行截斷）、
//       data-wrap-clip（一行高、排不下的項目換到第二行被裁掉：BeanNameLine 的店名，2026-12-11）
//     - 只給螢幕閱讀器的（.sr-only：1px 的框）
//     - 不在被裁的範圍裡的：照 CSS 只看包含區塊那一條鏈（position: fixed、模態的 <dialog> 不會被一般的上層裁掉；
//       position: absolute 跳過中間沒有定位的上層）
//     - 被框裁掉的**純裝飾**：沒有文字、也沒有可以操作的東西（照片框裡的照片、主圖沒有照片時的豆子圖樣，《03》§4.17）
//     只列最外層的那一個（裡面的子元素跟著被裁，不重複列）

export function inspect() {
  const dates = [...new Set(document.body.innerText.match(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g) ?? [])]
  const width = document.documentElement.clientWidth
  const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)

  const INTERACTIVE = 'a, button, input, select, textarea, [role], [tabindex]'
  const describe = el => `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].slice(0, 2).join('.')}` : ''}`
  const decorative = el => !el.textContent.trim() && !el.matches(INTERACTIVE) && !el.querySelector(INTERACTIVE)
  // data-wrap-clip：一行高、排不下的項目換到第二行被裁掉（BeanNameLine 的店名，《03》§4.5.3 寫法 C）
  const designedClip = (p, cs) => cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none') || p.hasAttribute('data-wrap-clip')
    || p.getBoundingClientRect().width <= 1 || p.getBoundingClientRect().height <= 1
  const px = v => Math.round(v)

  /**
   * 第一個把 el 裁掉的上層容器，和超出多少；在設計上的截斷（ellipsis、line-clamp、.sr-only）裡是 { designed: true }。照 CSS 的規則只看 el 的包含區塊那一條鏈：
   * position: fixed 與模態的 <dialog>（top layer）不會被一般的上層裁掉；position: absolute 跳過中間沒有定位的上層。
   * 碰到會捲動的容器就停（捲得到）
   */
  function clippedBy(el, r) {
    for (let c = el; ;) {
      if (c.matches(':modal, :popover-open')) return null
      const position = getComputedStyle(c).position
      if (position === 'fixed') return null
      let p = c.parentElement
      if (position === 'absolute') {
        while (p && p !== document.body && getComputedStyle(p).position === 'static' && getComputedStyle(p).transform === 'none') p = p.parentElement
      }
      if (!p || p === document.body || p === document.documentElement) return null
      const cs = getComputedStyle(p)
      const x = cs.overflowX, y = cs.overflowY
      if (/auto|scroll/.test(x) || /auto|scroll/.test(y)) return null
      const clipX = /hidden|clip/.test(x), clipY = /hidden|clip/.test(y)
      if (clipX || clipY) {
        if (designedClip(p, cs)) return { designed: true }
        const pr = p.getBoundingClientRect()
        const left = pr.left + p.clientLeft, top = pr.top + p.clientTop
        const over = []
        if (clipX && r.right > left + p.clientWidth + 0.5) over.push(`右緣 ${px(r.right - left - p.clientWidth)}px`)
        if (clipX && r.left < left - 0.5) over.push(`左緣 ${px(left - r.left)}px`)
        if (clipY && r.bottom > top + p.clientHeight + 0.5) over.push(`下緣 ${px(r.bottom - top - p.clientHeight)}px`)
        if (clipY && r.top < top - 0.5) over.push(`上緣 ${px(top - r.top)}px`)
        if (over.length) return { p, over }
      }
      c = p
    }
  }

  const flagged = new Map()
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect()
    // 1px 以下的是只給螢幕閱讀器的（.sr-only 本身：1px、margin −1px，左緣在 −1px）
    if (!(r.width > 1 && r.height > 1)) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'contents') continue
    const clip = clippedBy(el, r)
    if (clip?.designed) continue
    if (clip) {
      if (decorative(el)) continue
      flagged.set(el, `被 ${describe(clip.p)} 裁掉：超出${clip.over.join('、')}`)
      continue
    }
    // 沒有被裁、但超出視窗左右：在會捲動的容器裡的、在只給螢幕閱讀器的框裡的不算
    let skip = false
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowX) || p.getBoundingClientRect().width <= 1) { skip = true; break }
    }
    if (skip) continue
    if (r.right > width + 0.5) flagged.set(el, `超出視窗右緣 ${px(r.right - width)}px`)
    else if (r.left < -0.5) flagged.set(el, `超出視窗左緣 ${px(-r.left)}px`)
  }
  const overflow = [...flagged].filter(([el]) => !flagged.has(el.parentElement)).map(([el, what]) => {
    const name = el.getAttribute('aria-label') || el.closest('[aria-label]')?.getAttribute('aria-label') || el.textContent.trim().replace(/\s+/g, ' ').slice(0, 16)
    return `${describe(el)}「${name}」${what}`
  })
  return { dates, scrollWidth, width, overflow }
}
