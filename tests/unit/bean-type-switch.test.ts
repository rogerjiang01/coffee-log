// 豆子表單：類型和拍豆袋辨識之間的規則（utils/beanTypeSwitch.ts；Roger 2026-12-11 實測 PR #4）。
//
// 守住兩條：
// 1. 「手動改過類型」只算辨識結果出來之後的切換。辨識之前點過（包含從暫存還原的表單）不算，第一次辨識一律照結果；
//    編輯已經存成配方的豆子一開始就算選過
// 2. 填入的動畫只在填的那一次播：切到配方播一次 → 切回單品 → 再切到配方，第二次不播

import { createReport } from '../helpers/report.mjs'
import { emptyComponent, type BeanFormValues, type BeanType } from '../../utils/bean.ts'
import { applyReadFields, applyReadOrigins, type BeanReadFields, type PendingLookups } from '../../utils/beanPhotoFill.ts'
import {
  componentKey, componentReveal, fieldReveal, initialTypeState, revealDuration, pickBeanType, readBeanTypeResult, revealOrderOf, type BeanTypeState, type RevealOrder,
} from '../../utils/beanTypeSwitch.ts'

const BLEND: BeanReadFields = {
  name: 'SPECIAL BLEND', roaster: null, roast_date: null, roast_date_options: [], roast_level: null, bean_type: 'blend',
  origins: [
    { country_id: 'c-et', region: null, processing_method: { id: 'p-natural', name: '日曬' }, variety: null, estate: null },
    { country_id: 'c-br', region: null, processing_method: null, variety: null, estate: 'Fazenda Um Mundo Novo' },
  ],
  official_notes: null,
}

/** 和 BeanForm 同一個流程：onTypePick → setType、showReadResult。只留類型與浮現相關的部分 */
function form(initialType: BeanType = 'single_origin', state: BeanTypeState = initialTypeState(initialType)) {
  const values: BeanFormValues = {
    bean_type: initialType, components: [emptyComponent()], name: '', roaster: '', roast_date: '', roast_level: null,
    country_id: null, region: '', processing_method_id: null, variety_id: null, official_notes: '',
  }
  const pending: PendingLookups = { processing: null, variety: null }
  let lastOrigins: BeanReadFields['origins'] = []
  const f = {
    values, state,
    reveal: {} as RevealOrder,
    runs: 0,
    setType(next: BeanType, origins: BeanReadFields['origins'] = []) {
      if (next === values.bean_type) return
      values.bean_type = next
      const filled = applyReadOrigins(values, pending, origins)
      f.reveal = revealOrderOf(filled)
      if (filled.length) f.runs++
    },
    pick(next: BeanType) {
      pickBeanType(state)
      f.setType(next, lastOrigins)
    },
    read(fields: BeanReadFields) {
      if (readBeanTypeResult(state)) f.setType(fields.bean_type)
      const filled = applyReadFields(values, pending, fields)
      lastOrigins = fields.origins
      f.reveal = revealOrderOf(filled)
      f.runs++
    },
  }
  return f
}

export default function run() {
  const r = createReport('豆子表單：類型與辨識')

  r.section('辨識之前的切換不算「手動改過類型」')
  {
    const f = form()
    f.pick('blend')
    f.pick('single_origin')
    f.read(BLEND)
    r.check(f.values.bean_type === 'blend', '辨識之前點過「配方」再切回單品：辨識判成配方，表單切到配方')
    r.check(f.values.components.length === 2, '組成用辨識的兩個產地填好')
  }
  {
    // 從暫存還原的表單：「修正過」不在暫存裡，還原後是初始的狀態
    const f = form('single_origin', initialTypeState('single_origin'))
    f.pick('blend')
    f.pick('single_origin')
    r.check(!f.state.corrected, '還沒辨識過：點了也不算修正')
    f.read(BLEND)
    r.check(f.values.bean_type === 'blend', '從暫存還原（辨識前切換過）之後辨識判成配方：表單切到配方')
  }
  {
    const f = form()
    f.read({ ...BLEND, bean_type: 'single_origin' })
    f.pick('blend')
    r.check(f.state.corrected, '辨識結果出來之後切換：算修正 AI 的判斷')
    f.read({ ...BLEND, bean_type: 'single_origin' })
    r.check(f.values.bean_type === 'blend', '之後再辨識：不改類型')
  }
  {
    const f = form('blend')
    f.read({ ...BLEND, bean_type: 'single_origin' })
    r.check(f.values.bean_type === 'blend', '編輯已經存成配方的豆子：一開始就算選過，辨識判成單品也不改')
  }
  {
    // 反例：要是辨識之前的點擊也算（修正前的做法），表單就不會切過去
    const state = initialTypeState('single_origin')
    state.corrected = true
    const f = form('single_origin', state)
    f.read(BLEND)
    r.check(f.values.bean_type === 'single_origin', '反例：辨識前點擊也算修正的話，判成配方也停在單品（Roger 看到的問題）')
  }

  r.section('填入的動畫只在填的那一次播')
  {
    const f = form()
    f.read({ ...BLEND, bean_type: 'single_origin' })
    const runsAfterRead = f.runs
    f.pick('blend')
    r.check(f.reveal.components === 0 && f.runs === runsAfterRead + 1, '切到配方、用辨識結果填了組成：播一次')
    f.pick('single_origin')
    r.check(Object.keys(f.reveal).length === 0, '切回單品：單品的欄位辨識時已經填過，不播')
    f.pick('blend')
    r.check(Object.keys(f.reveal).length === 0 && f.runs === runsAfterRead + 1, '再切到配方：組成已經有內容，不播（卡片重新顯示也不重播）')
  }
  {
    const f = form()
    f.read(BLEND)
    r.check(f.values.bean_type === 'blend' && f.reveal.components !== undefined, '辨識判成配方：組成照常播')
    f.pick('single_origin')
    r.check(f.reveal.country_id === 0 && f.reveal.processing === 1, '切回單品、用第一個產地填了空白的單品欄位：那幾欄播一次')
    f.pick('blend')
    r.check(Object.keys(f.reveal).length === 0, '再切到配方：不重播組成')
  }

  r.section('浮現只播在這一次被 AI 填了值的欄位上（Roger 2026-12-11 第二次實測）')
  {
    // 辨識填入兩組 → 新增產地 3 → 刪除產地 1
    const f = form('blend')
    f.read(BLEND)
    const filled = new Set<object>(f.values.components)
    const [p1, p2] = f.values.components as [BeanFormValues['components'][number], BeanFormValues['components'][number]]
    const shown = (c: BeanFormValues['components'][number]) => [componentReveal(f.reveal, filled, c, c.country_id), componentReveal(f.reveal, filled, c, c.note)]
    r.check(shown(p1).every(v => v !== null) && shown(p2).every(v => v !== null), '辨識填入兩組：兩組有值的格子都播')
    const before = [...shown(p1), ...shown(p2)].join()
    const keyBefore = [componentKey(p1), componentKey(p2)]
    f.values.components.push(emptyComponent())
    const p3 = f.values.components[2]!
    r.check(shown(p3).every(v => v === null), '新增產地 3：空白的那一組不播')
    r.check([...shown(p1), ...shown(p2)].join() === before && [componentKey(p1), componentKey(p2)].join() === keyBefore.join(),
      '新增產地 3：產地 1、2 的浮現與 key 都沒變（不重新建立、不重播）')
    f.values.components.splice(0, 1)
    r.check(componentKey(f.values.components[0]!) === keyBefore[1] && shown(f.values.components[0]!).join() === shown(p2).join(),
      '刪除產地 1：原本的產地 2 變成產地 1，key 不變、浮現的值不變（不重播）')
    r.check(shown(f.values.components[1]!).every(v => v === null), '刪除產地 1：新加的那一組照樣不播')
    // 反例：要是 key 用位置，刪掉產地 1 之後產地 2 會換到另一個位置的 key
    r.check(f.values.components.indexOf(p2) !== 1, '反例：位置會變（所以 key 不能用位置）')
  }
  {
    const p = { country_id: 'c-et', note: '' }
    const filled = new Set<object>([p])
    r.check(componentReveal({ components: 0 }, filled, p, p.note) === null && componentReveal({ components: 0 }, filled, p, '   ') === null,
      '這一組是辨識填的，但補充是空的：補充那一格不播')
    r.check(componentReveal({}, filled, p, p.country_id) === null, '播完清掉之後（浮現順序是空的）：卡片重新顯示也不播')
    r.check(fieldReveal({ region: 1 }, 'region', true) === null && fieldReveal({ region: 1 }, 'region', false) === 1, '一般欄位：空白的不播，有值才播')
    r.check(revealDuration(3, 120, 400, 800) === 2 * 120 + 400 + 800 + 100, '播完的時間：最後一欄開始＋浮現＋光暈淡出')
  }

  // 表單接線（setType 一律重設浮現順序、切換與辨識經過這裡的規則）在 draft-photos-wiring.test.mjs

  return r.finish()
}
