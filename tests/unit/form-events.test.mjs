// 新增紀錄的打開、第一次改動、存成功（brew_form_events，《01》§9.3）。
//
//   1. 第一次改動只算使用者改的，程式寫回表單不算，而且只回報一次
//   2. 這次是不是接續上次的暫存（useFormDraft 的 resumed）
//   3. 寫入失敗不影響表單與儲存

import * as vue from 'vue'
import { readFileSync } from 'node:fs'
import * as draft from '../../utils/draft.ts'
import { watchFirstEdit } from '../../utils/userEdit.ts'
import { createReport } from '../helpers/report.mjs'

const { createRenderer, defineComponent, nextTick, reactive } = vue
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const storage = new Map()
const g = globalThis
g.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => { storage.set(key, value) },
  removeItem: key => { storage.delete(key) },
}
for (const name of ['ref', 'watch', 'onMounted', 'onBeforeUnmount']) g[name] = vue[name]
Object.assign(g, draft)
let client = null
let userId = 'me'
g.useSupabaseClient = () => client
g.useCurrentUserId = () => ({ get value() { return userId } })

const { useFormDraft } = await import('../../composables/useFormDraft.ts')
const { useBrewFormEvents } = await import('../../composables/useBrewFormEvents.ts')

const { createApp } = createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {},
  patchProp() {}, insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
})

const KEY = 'draft:brew:new'
/** 和 BrewForm 同一種接法 */
function mountForm() {
  const seen = { opened: [], edited: [] }
  const values = reactive({ dose: '', grinder: '' })
  let api
  let bySystem
  const app = createApp(defineComponent({
    setup() {
      ({ bySystem } = watchFirstEdit(() => values, () => seen.edited.push(api.resumed.value)))
      api = useFormDraft(KEY, {
        read: () => ({ ...values }),
        restore: data => bySystem(() => Object.assign(values, data)),
        reset: () => bySystem(() => Object.assign(values, { dose: '', grinder: '' })),
      })
      vue.onMounted(() => seen.opened.push(api.resumed.value))
      return () => null
    },
  }))
  app.mount({})
  return { app, values, api, seen, bySystem }
}
const settle = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 0)); await nextTick() }
const putDraft = minutesAgo => storage.set(KEY, draft.packDraft({ dose: '15', grinder: '' }, Date.now() - minutesAgo * 60_000))

export default async function run() {
  const r = createReport('新增紀錄的打開、第一次改動、存成功')
  const json = JSON.stringify

  r.section('沒有暫存')
  const fresh = mountForm()
  await settle()
  r.check(json(fresh.seen) === json({ opened: [false], edited: [] }), '打開：不是接續的，還沒有改動')
  fresh.bySystem(() => { fresh.values.grinder = '常用的那一台' })
  await settle()
  r.check(fresh.seen.edited.length === 0, '帶入常用器材不算')
  fresh.values.dose = '1'
  await settle()
  fresh.values.dose = '15'
  await settle()
  r.check(json(fresh.seen.edited) === '[false]', '使用者改了：回報一次，之後再改不再回報')
  fresh.app.unmount()

  r.section('剛離開（30 分鐘內）：直接還原')
  putDraft(1)
  const recent = mountForm()
  await settle()
  r.check(recent.values.dose === '15' && json(recent.seen) === json({ opened: [true], edited: [] }), '打開就知道是接續的，還原不算改動')
  recent.api.clearAll()
  await settle()
  r.check(recent.values.dose === '' && recent.seen.edited.length === 0, '全部清除不算改動')
  recent.values.dose = '2'
  await settle()
  r.check(json(recent.seen.edited) === '[false]', '清除之後再填：不是接續的了')
  recent.app.unmount()

  r.section('隔了一段時間：先問')
  putDraft(60)
  const accepted = mountForm()
  await settle()
  r.check(json(accepted.seen.opened) === '[null]', '還沒回答：不知道')
  await accepted.api.accept()
  await settle()
  r.check(accepted.values.dose === '15' && accepted.seen.edited.length === 0 && accepted.api.resumed.value === true, '接著填：是接續的，還原不算改動')
  accepted.values.dose = '16'
  await settle()
  r.check(json(accepted.seen.edited) === '[true]', '接著改：回報')
  accepted.app.unmount()
  putDraft(60)
  const discarded = mountForm()
  await settle()
  discarded.api.discard()
  r.check(discarded.api.resumed.value === false, '重新開始：不是接續的')
  discarded.app.unmount()

  r.section('寫入')
  const calls = []
  const fake = behaviour => ({
    from: table => ({
      insert(row) {
        calls.push({ table, row })
        if (behaviour === 'throw') throw new Error('連不上')
        return Promise.resolve({ error: behaviour === 'error' ? { message: '沒權限' } : null })
      },
    }),
  })
  client = fake('ok')
  const events = useBrewFormEvents('copy')
  await events.record('open', null)
  await events.record('input', true)
  await events.record('save', true)
  const ids = new Set(calls.map(call => call.row.form_id))
  r.check(calls.every(call => call.table === 'brew_form_events') && ids.size === 1 && /^[0-9a-f-]{36}$/.test(String([...ids][0])), '三種事件同一個 form_id')
  r.check(json(calls.map(({ row }) => [row.user_id, row.entry, row.event, row.resumed])) === json([['me', 'copy', 'open', null], ['me', 'copy', 'input', true], ['me', 'copy', 'save', true]]), '入口、事件、有沒有接續')
  r.check(Object.keys(calls[0].row).sort().join() === 'entry,event,form_id,resumed,user_id', '沒有其他欄位：不存填寫的內容')
  await useBrewFormEvents('blank').record('open', false)
  r.check(calls.at(-1).row.form_id !== calls[0].row.form_id, '再打開一次是另一個 form_id')

  calls.length = 0
  await useBrewFormEvents(null).record('open', false)
  await useBrewFormEvents('edit').record('open', false)
  userId = null
  await useBrewFormEvents('blank').record('open', false)
  userId = 'me'
  r.check(calls.length === 0, '認不出入口、編輯、沒登入：不記')

  let threw = false
  try {
    for (const behaviour of ['error', 'throw']) {
      client = fake(behaviour)
      await useBrewFormEvents('blank').record('save', false)
    }
  }
  catch { threw = true }
  r.check(!threw && calls.length === 2, '寫入失敗：不丟例外、不重試')

  r.section('接線')
  const page = read('pages/brews/new.vue')
  r.check(/await Promise\.all\(\[\s*saveEvent\.record\([\s\S]*?formEvents\.record\('save', resumed\),\s*\]\)/.test(page)
    && page.indexOf('formEvents.record(\'save\'') < page.indexOf('await navigateTo('), 'save 和 saveEvent.record 一起送，換頁前送完')
  r.check(/@opened="formEvents\.record\('open', \$event\)"/.test(page) && /@edited="formEvents\.record\('input', \$event\)"/.test(page), 'open 與 input 不等')
  r.check(!/useBrewFormEvents|@opened|@edited/.test(read('pages/brews/[id]/edit.vue')), '編輯頁不記')
  const form = read('components/BrewForm.vue')
  r.check(/bySystem\(\(\) => defaultEquipment\.apply\(/.test(form) && /function writeBack\(fn: \(\) => void\) \{\s*bySystem\(\(\) => writeBackSilently\(fn\)\)/.test(form),
    '帶入常用器材、還原暫存與全部清除（writeBack）都不算使用者改的')
  r.check(form.indexOf('useFormDraft<BrewDraft>(') < form.indexOf('emit(\'opened\''), 'opened 排在 useFormDraft 之後：那時已經知道有沒有暫存')

  return r.finish()
}
