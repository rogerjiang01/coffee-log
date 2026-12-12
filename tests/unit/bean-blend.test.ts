// 配方豆：表單切換類型、儲存的欄位、唯讀列（utils/bean.ts、utils/summary.ts 的 firstCupBean；2026-12-11）。
//
// 守住 Roger 定的幾條：切到配方時產國進組成 1、產區處理法品種合併成補充；存成配方時單品的四欄是空值；
// 存成單品時沒有組成；產國和補充兩個都空的組不存；詳情頁與結算頁「組成 N」「產國 補充」，沒有組成就不顯示。

import { createReport } from '../helpers/report.mjs'
import {
  beanTypeColumns, componentInsertRows, componentReadonlyRows, emptyComponent, hasComponentContent, singleToComponent,
  type BeanFormValues,
} from '../../utils/bean.ts'
import { firstCupBean } from '../../utils/summary.ts'

const form = (more: Partial<BeanFormValues> = {}): BeanFormValues => ({
  bean_type: 'single_origin', components: [emptyComponent()], name: 'x', roaster: '', roast_date: '', roast_level: null,
  country_id: 'c-et', region: ' 西達摩 ', processing_method_id: 'p1', variety_id: 'v1', official_notes: '', ...more,
})

export default function run() {
  const r = createReport('配方豆')

  r.section('從單品切到配方：組成 1')
  r.check(JSON.stringify(singleToComponent(form(), { processing: '日曬', variety: '74158' })) === '{"country_id":"c-et","note":"西達摩 日曬 74158"}',
    '產國放進組成 1，產區、處理法、品種用空格合併成補充')
  r.check(singleToComponent(form({ region: '' }), { processing: null, variety: '藝伎' }).note === '藝伎', '空的跳過，不留多的空格')
  r.check(!hasComponentContent(singleToComponent(form({ country_id: null, region: '' }), { processing: null, variety: null })),
    '單品什麼都沒填：組成 1 是空的')

  r.section('儲存：只存當下選的類型')
  {
    const blend = beanTypeColumns(form({ bean_type: 'blend' }))
    r.check(blend.bean_type === 'blend' && blend.country_id === null && blend.region === null && blend.processing_method_id === null && blend.variety_id === null,
      '存成配方：單品的四欄存空值（表單裡的值還在，切回單品看得到）')
    const single = beanTypeColumns(form())
    r.check(single.country_id === 'c-et' && single.region === '西達摩' && single.variety_id === 'v1', '存成單品：四欄照存（產區去掉前後空白）')
    r.check(beanTypeColumns(form({ region: '  ' })).region === null, '空白的產區存 null')
  }
  {
    const components = [{ country_id: 'c-et', note: ' 日曬 ' }, emptyComponent(), { country_id: null, note: 'Fazenda Um Mundo Novo' }, { country_id: null, note: '   ' }]
    const rows = componentInsertRows('b1', 'u1', form({ bean_type: 'blend', components }))
    r.check(rows.length === 2, '產國和補充兩個都空（含只有空白）的組不存')
    r.check(rows.map(row => row.component_index).join() === '1,2', '第幾組照剩下的順序重新從 1 編')
    r.check(rows[0]!.note === '日曬' && rows[1]!.country_id === null && rows[1]!.bean_id === 'b1' && rows[1]!.user_id === 'u1', '內容與擁有者')
    r.check(componentInsertRows('b1', 'u1', form({ components })).length === 0, '存成單品：沒有組成（頁面刪掉這支豆子的組成）')
  }

  r.section('詳情頁與結算頁的唯讀列')
  const db = [
    { component_index: 2, note: 'Fazenda Um Mundo Novo', countries: { name_zh: '巴西' } },
    { component_index: 1, note: '日曬', countries: { name_zh: '衣索比亞' } },
  ]
  r.check(JSON.stringify(componentReadonlyRows(db)) === '[{"label":"產地 1","value":"衣索比亞 日曬"},{"label":"產地 2","value":"巴西 Fazenda Um Mundo Novo"}]',
    '每組一列「組成 N」，值是「產國 補充」，照順序')
  r.check(componentReadonlyRows([{ component_index: 1, note: null, countries: { name_zh: '肯亞' } }])[0]!.value === '肯亞', '只有產國')
  r.check(componentReadonlyRows([]).length === 0 && componentReadonlyRows(null).length === 0, '沒有組成：一列都沒有（不寫「未標示」）')

  const bean = { name: 'SPECIAL BLEND', roast_level: 'medium' as const, roast_date: null, region: null, countries: null, processing_methods: null }
  const blendRows = firstCupBean({ ...bean, bean_type: 'blend', bean_components: db }, '2026-12-01T00:00:00Z', []).rows
  r.check(blendRows.map(row => row.label).join() === '產地 1,產地 2,烘焙度', '結算頁的「這支豆子」：產地在產國那幾列的位置，烘焙度照舊')
  r.check(firstCupBean({ ...bean, bean_type: 'blend', bean_components: [] }, '2026-12-01T00:00:00Z', []).rows.map(row => row.label).join() === '烘焙度',
    '配方沒有組成：只剩烘焙度')
  r.check(firstCupBean({ ...bean, countries: { name_zh: '肯亞' }, bean_components: db }, '2026-12-01T00:00:00Z', []).rows[0]!.label === '產國',
    '反例：單品不看組成')

  return r.finish()
}
