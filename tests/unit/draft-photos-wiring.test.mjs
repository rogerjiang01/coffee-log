// 照片暫存的接線（結構檢查）。
//
// 儲存層與 useInlineDraft 的行為在 draft-photos.test.ts、inline-draft.test.ts 驗過；
// 這裡守住元件有沒有接上。接線斷掉時不會報錯，只會在分頁被回收之後
// 發現照片又不見了。

import { readFileSync } from 'node:fs'
import { createReport } from '../helpers/report.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

export default function run() {
  const r = createReport('照片暫存的接線')

  r.section('豆子表單（draft:bean:new、draft:bean:{id}）')
  const form = read('components/BeanForm.vue')
  // 2026-12-10：拍豆袋辨識另外帶還沒建立的處理法與品種（pendingProcessing、pendingVariety），兩個照片標記照舊
  // 2026-12-11：「自己切換過類型」不進暫存（utils/beanTypeSwitch.ts）；舊暫存裡的 typeTouched 還原時丟掉
  r.check(/read: \(\) => \(\{\s*\.\.\.values,\s*photo: photo\.value !== null,\s*photoRemoved: photoCleared\.value,/.test(form),
    '文字暫存帶「有照片」與「按過移除」兩個標記——只選了照片、還沒打字的表單也會被暫存')
  r.check(/restore: \(\{ photo: hadPhoto, photoRemoved, (?:pendingProcessing, pendingVariety, )?(?:typeTouched: _oldTouched, )?\.\.\.data \}\) => \{[\s\S]*?if \(photoRemoved\) photoCleared\.value = true/.test(form),
    '還原時維持移除後的樣子——否則重新載入後舊照片回來，儲存時也不會刪')
  r.check(!/typeTouched: typeTouched|typeTouched\.value =|typeState[^\n]*_oldTouched/.test(form) && !/read: \(\) => \(\{[^}]*typeState/.test(form),
    '類型的「修正過 AI」不進暫存、不從暫存還原：辨識之前的切換不算（Roger 2026-12-11 實測）')
  {
    // 類型與辨識（utils/beanTypeSwitch.ts，規則的測試在 bean-type-switch.test.ts）
    const setType = form.slice(form.indexOf('function setType('), form.indexOf('async function completeDerivedNote'))
    r.check(/applyReadOrigins\(values, pendingLookups, origins\)\n\s*startReveal\(filled\)/.test(setType),
      '切換類型時一律重設浮現（沒填就清空），產地卡片重新顯示時才不會重播（Roger 2026-12-11 實測）')
    const start = form.slice(form.indexOf('function startReveal('), form.indexOf('function startReveal(') + 900)
    r.check(/revealOrder\.value = revealOrderOf\(filled\)/.test(start) && /setTimeout\(\(\) => \{\s*revealOrder\.value = \{\}/.test(start),
      '浮現播完就清掉標記：之後新增、刪除產地、卡片重新顯示都沒有東西可以播')
    r.check(/v-for="\(component, index\) in values\.components" :key="componentKey\(toRaw\(component\)\)"/.test(form),
      '產地的 key 是那一組本身，不是位置：刪掉產地 1，原本的產地 2 不重新建立、不重播')
    r.check(/fillComponent\(component, component\.country_id,/.test(form) && /fillComponent\(component, component\.note,/.test(form) && !/fill\('components'/.test(form.slice(form.indexOf('<template>'))),
      '產地的每一格都經過 fillComponent（這一次填進來的組、有值才播），不直接用欄位名稱 components')
    r.check(/reveal: fieldReveal\(revealOrder\.value, field, isBeanFieldBlank\(/.test(form), '一般欄位：空白的不播')
    r.check(/function onTypePick[\s\S]*?pickBeanType\(typeState\)/.test(form) && /if \(readBeanTypeResult\(typeState\)\) setType\(fields\.bean_type\)/.test(form),
      '切換與辨識結果都經過 beanTypeSwitch 的規則')
  }
  r.check(/:preview-url="photoCleared \? null :/.test(form),
    '移除後預覽不退回已上傳的那張，與儲存時的實際行為一致')
  r.check(/draftPhotos\.load\(/.test(form) && /PHOTO_NOT_RESTORED/.test(form),
    '還原時從 IndexedDB 讀回照片；讀不回來就說明，其他欄位照常還原')
  r.check(/watch\(photo,[\s\S]*?draftPhotos\.save\(storageKey, value\)[\s\S]*?draftPhotos\.remove\(storageKey\)/.test(form),
    '選照片、換照片、移除照片都立刻寫進 IndexedDB')
  r.check(/onClear: \(\) => \{[\s\S]*?draftPhotos\.remove\(storageKey\)/.test(form),
    '儲存成功、重新開始、全部清除都會刪掉照片')
  r.check(/options\.onClear\?\.\(\)/.test(read('composables/useFormDraft.ts')),
    'useFormDraft 清暫存時會通知呼叫端——照片不在 localStorage，它自己清不到')

  r.section('就地新增（draft:bean:inline）')
  const select = read('components/BeanSelect.vue')
  r.check(/const inlineKey = useScopedDraftKey\('draft:bean:inline'\)/.test(select)
    && /useInlineDraft<BeanInlineDraft>\(\s*inlineKey \?\? 'draft:bean:inline',[\s\S]*?inlineKey \? \{ key: inlineKey, photoField: 'photo' \}/.test(select),
    '就地新增的豆子持久化在 draft:{user_id}:bean:inline，記憶體層也用同一個帶使用者的 key')
  r.check(/inlineDraft\.restore\(\)/.test(select) && /PHOTO_NOT_RESTORED/.test(select),
    '掛載時從持久層還原；照片讀不回來就說明')
  // 2026-12-20：就地新增的「取消」拿掉了（選擇頁的第二層只有 ‹ 與 ✓）：‹、✕ 都保留內容，存好才清
  r.check(!/function cancelCreate/.test(select), '沒有「取消」：‹ 與 ✕ 都保留填到一半的內容')
  const create = (select.match(/async function create\(\) \{[\s\S]*?\n}/) || [''])[0]
  r.check(/inlineDraft\.clear\(\)/.test(create), '存好之後清掉兩層（否則下次打開會看到已經建好的那一筆）')

  r.section('範圍')
  r.check(/useInlineDraft<EquipmentInlineDraft>\(`\$\{userId\.value \?\? ''\}:equipment:\$\{props\.type\}`, emptyDraft\)/.test(read('components/EquipmentSelect.vue')),
    '器材的就地新增沒有持久化——這一條沒有要求；記憶體層的 key 帶使用者 id')

  r.section('登出（pages/settings.vue）')
  const settings = read('pages/settings.vue')
  const signOut = settings.match(/async function signOut\(\) \{[\s\S]*?\n\}/)?.[0] ?? ''
  r.check(/clearAllDrafts\(localStorage\)[\s\S]*?await draftPhotos\.clear\(\)[\s\S]*?supabase\.auth\.signOut\(\)/.test(signOut),
    '登出前先清 localStorage 的 draft: 與 IndexedDB 的暫存照片——共用裝置上下一個人不會看到')
  r.check(/supabase\.auth\.signOut\(\)[\s\S]*?cache\.clear\(\)[\s\S]*?navigateTo\('\/login'\)/.test(signOut),
    '登出後清空查詢快取——站內跳轉不重新載入，不清的話下一個帳號會先看到前一個人的資料')

  return r.finish()
}
