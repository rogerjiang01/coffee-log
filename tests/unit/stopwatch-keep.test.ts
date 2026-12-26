// 填入紀錄之後碼錶還在（2026-12-20，《02》§5「碼錶」9.）。
//
// 原本「填入紀錄」會把碼錶清掉，頁首回到「開始沖煮」；現在填入是收起（collapse），
// 碼錶維持結束的狀態、頁首是計時膠囊，重新整理之後也還在。清掉只有三種時候：
// 儲存成功、表單暫存被放棄（重新開始、全部清除）、重新計時。
//
// 前半掛的是真的 useBrewStopwatch（和 form-draft-unmount 同一種做法：Nuxt 自動匯入的名字先放到 globalThis，
// 用一個什麼都不畫的 renderer 掛載，讓 onMounted 照真實順序讀 localStorage）；
// 後半檢查 BrewForm.vue 把「填入紀錄」接到 collapse、把三個清掉的時機接到 clear。

import * as vue from 'vue'
import * as draft from '../../utils/draft.ts'
import * as sw from '../../utils/stopwatch.ts'
import { createReport } from '../helpers/report.mjs'
import { read } from '../helpers/ui-source.mjs'

const { createRenderer, defineComponent } = vue

class MemoryStorage {
  #map = new Map<string, string>()
  getItem(key: string) { return this.#map.get(key) ?? null }
  setItem(key: string, value: string) { this.#map.set(key, String(value)) }
  removeItem(key: string) { this.#map.delete(key) }
}

const g = globalThis as Record<string, unknown>
const storage = new MemoryStorage()
g.localStorage = storage
g.document ??= { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
for (const name of ['ref', 'computed', 'watch', 'onMounted', 'onBeforeUnmount'] as const) g[name] = vue[name]
Object.assign(g, draft, sw)
const USER = 'u-test'
g.useScopedDraftKey = (key: string | undefined) => (key ? draft.scopeDraftKey(USER, key) : undefined)

const { useBrewStopwatch } = await import('../../composables/useBrewStopwatch.ts')
type Stopwatch = ReturnType<typeof useBrewStopwatch>

type Node = { children: Node[], parent: Node | null }
const node = (): Node => ({ children: [], parent: null })
const { createApp } = createRenderer<Node, Node>({
  createElement: node,
  createText: node,
  createComment: node,
  setText() {},
  setElementText() {},
  patchProp() {},
  insert(child, parent) { child.parent = parent; parent.children.push(child) },
  remove(child) {
    const list = child.parent?.children
    if (list) list.splice(list.indexOf(child), 1)
  },
  parentNode: child => child.parent,
  nextSibling: () => null,
})

const FORM_KEY = 'draft:brew:new'
const STORE_KEY = draft.scopeDraftKey(USER, sw.stopwatchDraftKey(FORM_KEY))

function mount() {
  let stopwatch!: Stopwatch
  const app = createApp(defineComponent({
    setup() {
      stopwatch = useBrewStopwatch(FORM_KEY)
      return () => null
    },
  }))
  app.mount(node())
  return { app, sw: stopwatch }
}

/** 已經結束的碼錶：兩段，按過「結束沖煮」 */
function seedEnded() {
  const t0 = Date.now() - 200_000
  let state = sw.startStopwatch(t0)
  for (const s of [8, 40, 50, 68]) state = sw.switchPhase(state, t0 + s * 1000)
  state = sw.endStopwatch(state, t0 + 150_000)
  storage.setItem(STORE_KEY, draft.packDraft(state))
  return state
}

const stored = () => draft.unpackDraft<unknown>(storage.getItem(STORE_KEY))

export default function run() {
  const r = createReport('填入紀錄之後碼錶還在')

  r.section('填入紀錄＝收起，碼錶維持結束的狀態')
  const seeded = seedEnded()
  const first = mount()
  r.check(first.sw.state.value?.endedAt === seeded.endedAt, '前提：恢復成結束的狀態')
  first.sw.expand()
  r.check(first.sw.expanded.value, '前提：點計時膠囊展開沖煮完成')
  first.sw.collapse() // BrewForm 的 fillFromStopwatch 呼叫的就是這個
  r.check(!first.sw.expanded.value, '填入之後碼錶畫面收起、回到表單')
  r.check(first.sw.state.value !== null && first.sw.state.value.endedAt === seeded.endedAt, '填入之後碼錶的狀態還在（頁首是計時膠囊，不是「開始沖煮」）')
  r.check(sw.isStopwatchState(stored()), '填入之後暫存的狀態還在')
  r.check(first.sw.reading.value?.total === 150, '總時間和填入前一樣')
  first.sw.expand()
  r.check(first.sw.expanded.value, '填入之後再點膠囊，可以再打開沖煮完成')
  first.sw.collapse()
  first.app.unmount()

  r.section('重新整理之後仍是計時膠囊')
  const reload = mount()
  r.check(reload.sw.state.value?.endedAt === seeded.endedAt, '重新整理之後恢復成結束的狀態')
  r.check(!reload.sw.expanded.value, '恢復時是收起的')

  r.section('儲存成功才清掉')
  reload.sw.clear() // 儲存成功、重新開始、全部清除都走 BrewForm → clear
  r.check(reload.sw.state.value === null, '儲存成功之後碼錶關掉（頁首回到「開始沖煮」）')
  r.check(stored() === null, '儲存成功之後暫存的狀態清掉')
  reload.app.unmount()
  const afterSave = mount()
  r.check(afterSave.sw.state.value === null, '儲存之後再開新增紀錄：沒有碼錶')
  afterSave.app.unmount()

  r.section('重新計時回到準備')
  seedEnded()
  const restart = mount()
  restart.sw.expand()
  restart.sw.restart()
  r.check(restart.sw.ready.value && restart.sw.state.value === null, '重新計時之後是準備狀態')
  r.check(stored() === null, '重新計時之後暫存的狀態清掉')
  restart.app.unmount()

  r.section('BrewForm 的接法')
  const form: string = read('components/BrewForm.vue')
  const strip = (text: string) => text.replace(/(^|\s)\/\/.*$/gm, '$1')
  const body = (name: string) => strip(form.match(new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '')
  const fill = body('fillFromStopwatch')
  r.check(fill !== '', '前提：找得到 fillFromStopwatch')
  r.check(/stopwatch\?\.collapse\(\)/.test(fill), '填入紀錄收起碼錶（collapse）')
  r.check(!/\.clear\(\)/.test(fill), '填入紀錄不清掉碼錶（《02》§5「碼錶」9.：只有儲存成功、放棄暫存、重新計時才清）')
  r.check(/stopwatch\?\.clear\(\)/.test(body('discardDraft')), '「重新開始」清掉碼錶')
  r.check(/stopwatch\?\.clear\(\)/.test(body('clearAllDraft')), '「全部清除」清掉碼錶')
  const expose = strip(form.match(/defineExpose\(\{ firstStepType, clearDraft: \(\) => \{([\s\S]*?)\} \}\)/)?.[1] ?? '')
  r.check(/stopwatch\?\.clear\(\)/.test(expose), '儲存成功（clearDraft）清掉碼錶')
  r.check((strip(form).match(/stopwatch\?\.clear\(\)/g) ?? []).length === 3, 'BrewForm 只在這三個地方清掉碼錶')

  // 反例：舊的寫法（填入之後 clear）要被擋下
  const old = 'function fillFromStopwatch() {\n  values.stopwatch_used = true\n  props.stopwatch?.clear()\n}'
  const oldFill = strip(old.match(/function fillFromStopwatch\([^)]*\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? '')
  r.check(/\.clear\(\)/.test(oldFill) && !/collapse/.test(oldFill), '反例：填入之後 clear 的寫法會被抓到')

  return r.finish()
}
