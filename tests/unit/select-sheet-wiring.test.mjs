// 選擇頁的接線（2026-12-20，《03》§4.30）。規則本身在 select-sheet.test.ts，這裡守住元件有照規則接：
//   - 六種選擇都經過共用的 SelectSheet，被取代的下拉浮層、器材選擇器不在了（不留兩套）
//   - 打開時從表單上的值建一份暫時選擇（createSelection），點一列呼叫 pick，✓（done）才 commit，✕（close）不 commit
//   - 必填的（豆子、型號）傳 required = true，選填的傳 false
//   - 已選的底色不寫在 style（寫在 style 會蓋過按下的顏色）
//   - 碼錶與選擇頁的動畫只有一份（utils/sheetMotion.ts）
//   - 風味標籤的時間特例和 tokens.css 一致

import { existsSync, readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const fn = (src, name) => (src.match(new RegExp(`function ${name}\\(\\)[^{]*\\{[\\s\\S]*?\\n}`)) || [''])[0]

export default function run() {
  const r = createReport('選擇頁的接線')

  r.section('被取代的不在了')
  for (const path of ['components/EquipmentPicker.vue', 'components/EquipmentTrigger.vue', 'composables/useAnchoredPanel.ts'])
    r.check(!existsSync(new URL(path, root)), `${path} 拿掉了`)

  r.section('✓ 才改值、✕ 不改')
  const pickers = [
    ['components/BeanSelect.vue', true],
    ['components/CatalogSelect.vue', true],
    ['components/EquipmentSelect.vue', false],
    ['components/CountrySelect.vue', false],
    ['components/LookupSelect.vue', false],
  ]
  for (const [path, required] of pickers) {
    const src = read(path)
    r.check(/<SelectSheet\b/.test(src), `${path}：用 SelectSheet`)
    r.check(new RegExp(`selection = createSelection\\([^\\n]*, ${required}, draftId\\)`).test(src), `${path}：打開時從表單上的值建暫時選擇，${required ? '必填' : '選填'}`)
    r.check(/@click="selection\.pick\(/.test(src), `${path}：點一列只改暫時選擇`)
    r.check(/selection\.commit\(\)/.test(fn(src, 'done')) && /@done="done"/.test(src), `${path}：✓ 才 commit`)
    const close = fn(src, 'close')
    r.check(close.length > 0 && !/commit|emit\('update/.test(close) && /@close="close"/.test(src), `${path}：✕ 不改表單上的值`)
    r.check(!/background: draftId ===|accent-wash\)' : undefined/.test(src.replace(/<span[\s\S]*?常用<\/span>/g, '')), `${path}：已選的底色不寫在 style`)
  }
  // 反例：把 close 改成會 commit，這一條要失敗
  {
    const bad = read('components/CountrySelect.vue').replace(/function close\(\) \{/, "function close() {\n  emit('update:modelValue', draftId.value)")
    r.check(/emit\('update/.test(fn(bad, 'close')), '反例：close 裡送 update 會被上面的檢查抓到')
  }

  r.section('搜尋框與新增')
  const placeholders = [
    ['components/BeanSelect.vue', 'search-placeholder="搜尋豆名或咖啡店"'],
    ['components/CatalogSelect.vue', 'search-placeholder="搜尋或輸入型號"'],
    ['components/CountrySelect.vue', 'search-placeholder="搜尋產國"'],
    ['components/LookupSelect.vue', '`搜尋或輸入${props.label}`'],
  ]
  for (const [path, text] of placeholders) r.check(read(path).includes(text), `${path}：${text}`)
  r.check(!/search-placeholder/.test(read('components/EquipmentSelect.vue')), '器材沒有搜尋框')
  r.check(!/showCreateOption\(|SelectSheetAction/.test(read('components/CountrySelect.vue')), '產國不能新增')
  for (const path of ['components/BeanSelect.vue', 'components/CatalogSelect.vue', 'components/LookupSelect.vue'])
    r.check(/showCreateOption\(query\.value, true, hasExactMatch\(/.test(read(path)) && /createOptionLabel\(query\)/.test(read(path)), `${path}：找不到完全相符的才有「新增「…」」`)

  r.section('外框')
  const sheet = read('components/SelectSheet.vue')
  r.check(/useModalSheet\(dialog,/.test(sheet) && /useModalSheet\(dialog,/.test(read('components/BrewStopwatch.vue')), '碼錶與選擇頁用同一個 useModalSheet')
  r.check(/sheetMotion\(el, 'in'\)/.test(read('composables/useModalSheet.ts')) && /sheetTransition\('x'\)/.test(sheet), '第一層從下方、第二層從右邊，動畫都在 utils/sheetMotion.ts')
  r.check(!/\.animate\(/.test(read('components/BrewStopwatch.vue') + sheet), '元件裡不自己寫 animate()')
  r.check(/useOpenedByTouch\(\)/.test(sheet) && /if \(focusSearch\) search\.value\?\.focus/.test(sheet), '用手指打開不聚焦搜尋框')
  r.check(/@touchmove\.passive="blurSearch"/.test(sheet), '清單被拖動時搜尋框失去焦點')
  r.check(/<DoneButton :disabled="createDisabled"/.test(sheet), '第二層的 ✓ 在必填沒填完時停用')

  r.section('已選的列')
  const css = read('assets/css/main.css')
  r.check(/\.two-line-row--selected \{\s*background-color: var\(--accent-wash\);\s*\}\s*\.two-line-row--selected\[data-pressed\] \{\s*background-color: var\(--accent-wash-pressed\);/.test(css),
    '已選 --accent-wash，按下時 --accent-wash-pressed（不是 --surface-pressed）')
  r.check(/:aria-pressed="selectable \? !!selected : undefined"/.test(read('components/TwoLineRow.vue')), '讀螢幕軟體：aria-pressed 是已選')

  r.section('選項膠囊的時間特例（2026-12-20）')
  const tokens = read('assets/css/tokens.css')
  const chipToken = Number(/--motion-duration-chip:\s*(\d+)ms/.exec(tokens)?.[1])
  const press = read('utils/pressState.ts')
  r.check(chipToken === Number(/PRESS_HOLD_CHIP_MS = (\d+)/.exec(press)?.[1]), `放開後的停留和 --motion-duration-chip（${chipToken}ms）一樣`)
  const chip = read('components/ChoiceChip.vue')
  r.check(/transition-property:\s*background-color, border-color, color;/.test(chip) && /transition-duration:\s*var\(--motion-duration-chip\)/.test(chip),
    '框線、文字、底色同一個時間一起變')

  return r.finish()
}
