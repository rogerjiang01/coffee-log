// 選擇頁的規則（utils/selectSheet.ts，2026-12-20，《03》§4.30）。
//
// 守住三件事：
//   1. 點一列與再點一次：選填的可以取消，必填的（豆子、器材的型號）點已選的沒反應
//   2. ✕ 不改表單上的值，✓ 才改；沒有改動時 ✓ 不送 update
//   3. 搜尋找不到完全相符的時候，「新增『…』」才出現；產國不能新增，永遠沒有
// 元件的接線（點一列呼叫 pick、✓ 呼叫 commit、✕ 不呼叫）由 select-sheet-wiring.test.mjs 檢查

import { createOptionLabel, createSelection, showCreateOption, toggleSelection } from '../../utils/selectSheet.ts'
import { createReport } from '../helpers/report.mjs'

export default function run() {
  const r = createReport('選擇頁的規則')

  r.section('點一列、再點一次')
  r.check(toggleSelection('a', 'b', false) === 'b', '點別的列：換成那一列')
  r.check(toggleSelection(null, 'b', false) === 'b', '沒選過：選那一列')
  r.check(toggleSelection('a', 'a', false) === null, '選填的欄位：再點已選的那一列是取消選取')
  r.check(toggleSelection('a', 'a', true) === 'a', '必填的欄位（豆子、型號）：再點已選的那一列沒反應')
  r.check(toggleSelection('a', 'b', true) === 'b', '必填的欄位：點別的列照樣換')

  r.section('✕ 與 ✓')
  {
    const s = createSelection<string>('a', false)
    s.pick('b')
    r.check(s.value === 'b', '點了別支：選擇頁上已選的是它')
    // ✕：元件不呼叫 commit，表單上的值就是打開時的 a
    r.check(s.commit()?.value === 'b', '✓：寫回表單的是 b')
  }
  {
    const s = createSelection<string>('a', false)
    r.check(s.commit() === undefined, '沒有改動就按 ✓：等於關掉（不送 update）')
    s.pick('b'); s.pick('a')
    r.check(s.commit() === undefined, '點了別支又點回原本那支：沒有改動')
  }
  {
    const s = createSelection<string>('a', false)
    s.pick('a')
    r.check(s.commit()?.value === null, '選填：取消選取之後按 ✓，表單上的值清掉')
  }
  {
    const s = createSelection<string>('a', true)
    s.pick('a')
    r.check(s.value === 'a' && s.commit() === undefined, '必填：點已選的不會清掉，✓ 也沒有改動')
  }
  {
    const s = createSelection<string>(null, true)
    r.check(s.commit() === undefined, '必填、還沒選就按 ✓：照樣可以按（關掉），值不變')
  }

  r.section('「新增『…』」出現的條件')
  r.check(showCreateOption('耶加', true, false), '打了字、沒有完全相符：出現')
  r.check(!showCreateOption('耶加', true, true), '有完全相符的（名稱或別名）：不出現')
  r.check(!showCreateOption('', true, false) && !showCreateOption('   ', true, false), '沒打字（或只有空白）：不出現')
  r.check(!showCreateOption('衣索比亞', false, false), '產國不能新增：永遠不出現')
  r.check(createOptionLabel('  耶加 ') === '新增「耶加」', '卡片上的字：新增「打的字」，前後空白去掉')

  return r.finish()
}
