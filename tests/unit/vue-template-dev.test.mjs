// 開發模式下的 Vue 範本編譯錯誤（2026-12-11）。
//
// PR #4 的 BeanForm.vue 把兩段 <style scoped> 貼進了 <template> 裡（bb95d98 修掉）。
// 正式建置（isProd）把它們當成沒有作用的標籤略過，不報錯；只有開發模式（nuxt dev）才報
// 「Tags with side effect (<script> and <style>) are ignored in client component templates.」。
// typecheck、pnpm test、pnpm shots（正式建置）都沒抓到——同一類的問題第二次出現前先補檢查（CLAUDE.md「同一類修正出現第二次」）。
//
// 做法：用 vue/compiler-sfc 照 Vite 開發模式的流程編譯每一個 .vue 檔（isProd: false、不內嵌範本），
// SFC 解析錯誤、範本編譯的錯誤與警告一律算失敗，訊息寫檔名與行號（行號是整個 .vue 檔的行號，不是範本裡的）。
// 掃的是專案裡全部的 .vue（node_modules、.nuxt、.output 這類產物除外），dev/ 的開發用頁面也算。
// 用 bb95d98 之前的 BeanForm.vue 驗過：第 623、829 行的兩段 <style scoped> 都會被抓到（2026-12-11）。
// NODE_ENV=production 時 Vue 的編譯器載入正式版，開發模式才有的檢查不會跑；pnpm test 不設 NODE_ENV，反例那一條會提醒。
// 看不到的：執行時才出現的警告（找不到元件、props 型別不符），那要在瀏覽器裡看 console。

import { readdirSync, statSync } from 'node:fs'
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'
import { createReport } from '../helpers/report.mjs'
import { read } from '../helpers/ui-source.mjs'

const root = new URL('../../', import.meta.url)
/** 產物、套件與暫存，不是專案自己寫的 .vue */
const SKIP = new Set(['node_modules', '.nuxt', '.output', '.git', '.vercel', 'tmp-screenshots', 'dist'])

/** 專案裡所有的 .vue 檔。不寫死資料夾：之後新增 layouts/ 這類資料夾也會被掃到 */
export function vueFiles(dir = '') {
  return readdirSync(new URL(dir || '.', root)).flatMap((name) => {
    if (SKIP.has(name)) return []
    const path = dir ? `${dir}/${name}` : name
    if (statSync(new URL(path, root)).isDirectory()) return vueFiles(path)
    return name.endsWith('.vue') ? [path] : []
  })
}

/**
 * 一個 .vue 檔 → 開發模式下的問題 [{ file, line, text }]。
 * 照 @vitejs/plugin-vue 開發模式的流程：先 compileScript 拿 bindings（不內嵌範本），再 compileTemplate
 */
export function devTemplateProblems(file, source = read(file)) {
  const problems = []
  const push = (line, text) => problems.push({ file, line, text })
  const { descriptor, errors } = parse(source, { filename: file })
  for (const e of errors) push(e.loc?.start.line ?? 1, e.message)
  const template = descriptor.template
  if (!template || template.src) return problems

  let bindingMetadata
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      bindingMetadata = compileScript(descriptor, { id: file, isProd: false, inlineTemplate: false }).bindings
    }
    catch (e) {
      push(e.loc?.start.line ?? descriptor.scriptSetup?.loc.start.line ?? 1, `script 編譯失敗：${e.message.split('\n')[0]}`)
    }
  }
  const lang = descriptor.scriptSetup?.lang ?? descriptor.script?.lang
  // 範本內容的第 1 行就是 <template> 那一行（開頭標籤後面的部分）
  const offset = template.loc.start.line - 1
  const warnings = []
  const result = compileTemplate({
    source: template.content,
    filename: file,
    id: file,
    isProd: false,
    scoped: descriptor.styles.some(s => s.scoped),
    slotted: descriptor.slotted,
    compilerOptions: {
      bindingMetadata,
      expressionPlugins: lang === 'ts' || lang === 'tsx' ? ['typescript'] : undefined,
      // 和 nuxt.config.ts 的 vue.compilerOptions 一致
      isCustomElement: tag => tag.startsWith('cropper-'),
      onWarn: w => warnings.push(w),
    },
  })
  for (const e of result.errors) {
    if (typeof e === 'string') push(template.loc.start.line, e)
    else push(offset + (e.loc?.start.line ?? 1), e.message)
  }
  for (const w of warnings) push(offset + (w.loc?.start.line ?? 1), `警告：${w.message}`)
  // SFC 解析與範本編譯會各報一次同一個錯（例如沒有關閉的標籤），同一行同一句只留一筆
  const seen = new Set()
  return problems.filter(p => !seen.has(`${p.line}\0${p.text}`) && seen.add(`${p.line}\0${p.text}`))
}

const where = p => `${p.file}:${p.line}「${p.text}」`

export default async function run() {
  const r = createReport('開發模式下的 Vue 範本編譯（isProd: false）')

  r.section('專案裡的 .vue')
  {
    const files = vueFiles()
    r.check(files.length > 50 && files.includes('components/BeanForm.vue') && files.includes('app.vue') && files.includes('dev/corners.vue'),
      `找得到要掃的檔案（${files.length} 個，含 components/、pages/、dev/、app.vue）`)
    const problems = files.flatMap(file => devTemplateProblems(file))
    r.check(problems.length === 0, problems.length
      ? `開發模式下範本編譯有錯誤或警告（正式建置會略過，只有 nuxt dev 會報）。改法：照訊息修範本，例如 <style> 移到 </template> 外面。出現在 ${problems.map(where).join('、')}`
      : `${files.length} 個 .vue 檔在開發模式下編譯沒有錯誤與警告`)
  }

  r.section('反例：檢查本身會失敗')
  {
    // PR #4 的實際情況：<style scoped> 貼在 <template> 裡
    const styleInTemplate = [
      '<template>',
      '  <div>',
      '    <p>{{ name }}</p>',
      '<style scoped>',
      '.x { color: red }',
      '</style>',
      '  </div>',
      '</template>',
      '<script setup lang="ts">',
      'const name = \'a\' as string',
      '</script>',
      '<style scoped>',
      '.y { color: blue }',
      '</style>',
    ].join('\n')
    const hits = devTemplateProblems('反例.vue', styleInTemplate)
    r.check(hits.length === 1 && hits[0].line === 4 && /side effect/.test(hits[0].text), `<style> 在 <template> 裡：會被抓到，行號是整個檔案的第 4 行（${hits.map(where).join('、') || '沒抓到'}）`)

    const unclosed = devTemplateProblems('反例.vue', '<template>\n  <div>\n    <span>\n  </div>\n</template>\n')
    r.check(unclosed.length > 0, `沒有關閉的標籤：會被抓到（${unclosed.map(where).join('、') || '沒抓到'}）`)

    const badExpr = devTemplateProblems('反例.vue', '<template>\n  <p>{{ a + }}</p>\n</template>\n<script setup lang="ts">\nconst a = 1\n</script>\n')
    r.check(badExpr.length > 0 && badExpr[0].line === 2, `範本運算式寫壞：會被抓到，行號正確（${badExpr.map(where).join('、') || '沒抓到'}）`)

    const ok = devTemplateProblems('正例.vue', '<template>\n  <p :title="(name as string)">{{ name }}</p>\n  <cropper-canvas />\n</template>\n<script setup lang="ts">\nconst name = \'a\'\n</script>\n<style scoped>\np { color: red }\n</style>\n')
    r.check(ok.length === 0, `不誤判：範本裡的 TypeScript、cropper- 元素、範本外的 <style>${ok.length ? `（誤判成 ${ok.map(where).join('、')}）` : ''}`)
  }

  return r.finish()
}
