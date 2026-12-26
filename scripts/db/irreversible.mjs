// 找 migration 裡不可逆的操作：drop、truncate、update、delete、改欄位型別（CLAUDE.md「含不可逆操作的 migration」）。
//
// 看的是 SQL 的結構，不是整個檔案搜尋關鍵字：`on delete cascade`、`for update using (…)`、`grant update`、
// `before update on` 都不是在改資料。註解與字串不算。寧可多抓：所有的 drop 都算，包括 drop function、drop policy。
// 唯一放行的 drop 是 `alter table … alter [column] … drop not null`（2026-12-26）：只放寬限制，不動資料。
// 只放行那一個 drop，同一句裡的其他 drop 照樣算。
//
//   - `do $$ … $$` 裡面的會在套用時執行，照算；裡面的字串也看（可能是 execute 的內容）
//   - **函式的內容在套用時不會執行**，只列成提醒（notes）。但是這次要套用的檔案有呼叫它，就算（含以前的 migration 建的函式）

const blank = text => text.replace(/[^\n]/g, ' ')

/** 遮掉註解、字串與 $$ … $$，長度與換行不變，位置才對得回原檔。$$ 的內容另外放在 bodies */
function mask(sql, keepStrings) {
  const bodies = []
  let out = ''
  let i = 0
  const take = (end, keep = false) => {
    const text = sql.slice(i, end)
    out += keep ? text : blank(text)
    i = end
  }
  while (i < sql.length) {
    const rest = sql.slice(i, i + 80)
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i)
      take(end < 0 ? sql.length : end)
    }
    else if (rest.startsWith('/*')) {
      // Postgres 的區塊註解可以巢狀
      let depth = 1
      let end = i + 2
      while (end < sql.length && depth) {
        if (sql.startsWith('/*', end)) { depth++; end += 2 }
        else if (sql.startsWith('*/', end)) { depth--; end += 2 }
        else end++
      }
      take(end)
    }
    else if (rest[0] === '\'') {
      const escapes = /(^|[^\w])e$/i.test(sql.slice(Math.max(0, i - 2), i))
      let end = i + 1
      while (end < sql.length) {
        if (escapes && sql[end] === '\\') end += 2
        else if (sql[end] !== '\'') end++
        else if (sql[end + 1] === '\'') end += 2
        else break
      }
      take(Math.min(end + 1, sql.length), keepStrings)
    }
    else if (rest[0] === '"') {
      const end = sql.indexOf('"', i + 1)
      const name = sql.slice(i, end < 0 ? sql.length : end + 1)
      out += name.replace(/[^"\n]/g, 'q')
      i += name.length
    }
    else {
      const tag = !/[\w$]/.test(sql[i - 1] ?? '') && rest.match(/^\$(?:[A-Za-z_]\w*)?\$/)?.[0]
      if (tag) {
        const start = i + tag.length
        const close = sql.indexOf(tag, start)
        const end = close < 0 ? sql.length : close
        bodies.push({ start, text: sql.slice(start, end) })
        take(Math.min(end + tag.length, sql.length))
      }
      else take(i + 1, true)
    }
  }
  return { code: out, bodies }
}

function* statements(sql, keepStrings = false) {
  const { code, bodies } = mask(sql, keepStrings)
  let start = 0
  for (const part of code.split(';')) {
    const end = start + part.length
    yield { start, text: part, head: part.trim().toLowerCase(), bodies: bodies.filter(body => body.start > start && body.start <= end) }
    start = end + 1
  }
}

const RULES = [
  { kind: 'drop', pattern: /\bdrop\b/gi },
  // grant／revoke 的權限名稱、trigger 的事件不算
  { kind: 'truncate', pattern: /\btruncate\b/gi, skip: /^(grant|revoke|alter\s+default|create\s+(or\s+replace\s+)?(constraint\s+)?trigger)\b/ },
  // update <表> [別名] set，與 on conflict do update set、merge 的 then update set。外鍵的 on update set null 不算
  { kind: 'update', pattern: /(?<!\bon\s+)\bupdate\s+(?:only\s+)?(?:[^\s;]+\s+(?:\*\s+)?(?:as\s+)?(?:[^\s;]+\s+)?)?set\b/gi },
  { kind: 'delete', pattern: /\bdelete\s+from\b|\bthen\s+delete\b/gi },
  { kind: '改欄位型別', pattern: /\balter\s+(?:column\s+)?(?:"[^"]*"|\w+)\s+(?:set\s+data\s+)?type\b/gi },
]

/** alter table … alter [column] <欄位> drop not null 的那一個 drop */
const loosensNotNull = (text, head, at) => /^alter\s+table\b/.test(head)
  && /\balter\s+(?:column\s+)?(?:"[^"]*"|\w+)\s+$/i.test(text.slice(0, at))
  && /^drop\s+not\s+null\b/i.test(text.slice(at))

const matches = ({ text, head, start }, offset) => RULES.flatMap(({ kind, pattern, skip }) =>
  skip?.test(head) ? [] : [...text.matchAll(pattern)]
    .filter(match => kind !== 'drop' || !loosensNotNull(text, head, match.index))
    .map(match => ({ kind, at: offset + start + match.index })))

const FUNCTION = /^create\s+(?:or\s+replace\s+)?(?:function|procedure)\s+(?:"?\w+"?\.)?"?(\w+)"?/

/** 一段 SQL：會執行的（hits）、寫在函式裡的（functions）、會執行到的程式碼（calls，用來看呼叫了誰） */
function read(sql, offset = 0, keepStrings = false) {
  const found = { hits: [], functions: [], calls: [] }
  for (const statement of statements(sql, keepStrings)) {
    const name = statement.head.match(FUNCTION)?.[1]
    const inner = statement.bodies.map(body => read(body.text, offset + body.start, true))
    found.hits.push(...matches(statement, offset))
    if (name) {
      found.functions.push({ name, hits: inner.flatMap(part => part.hits) })
      continue
    }
    if (!/^(create|drop|alter|grant|revoke|comment)\b/.test(statement.head)) found.calls.push({ text: statement.text, at: offset + statement.start })
    for (const part of inner) for (const key of Object.keys(found)) found[key].push(...part[key])
  }
  return found
}

/**
 * @param {{ name: string, sql: string }[]} files 全部的 migration，照套用的順序
 * @param {string[]} pending 其中這次要套用的檔名
 * @returns {{ hits: object[], notes: object[] }} 每一項是 { file, line, kind, text }；hits 是不可逆的，notes 是函式內容裡的
 */
export function findIrreversible(files, pending) {
  const parsed = files.map(file => ({ ...file, ...read(file.sql) }))
  const changing = new Map()
  for (const { functions } of parsed) for (const { name, hits } of functions) changing.set(name, hits.length > 0)

  const result = { hits: [], notes: [] }
  for (const { name: file, sql, hits, functions, calls } of parsed.filter(({ name }) => pending.includes(name))) {
    const place = ({ kind, at }) => {
      const line = sql.slice(0, at).split('\n').length
      return { file, line, kind, text: sql.split('\n')[line - 1].trim() }
    }
    const called = calls.flatMap(({ text, at }) => [...text.matchAll(/\b(\w+)"?\s*\(/g)]
      .filter(match => changing.get(match[1].toLowerCase()))
      .map(match => ({ kind: `呼叫 ${match[1]}()，裡面會改資料`, at: at + match.index })))
    const tidy = list => list.map(place).sort((a, b) => a.line - b.line)
      .filter((item, i, all) => !all.slice(0, i).some(other => other.line === item.line && other.kind === item.kind))
    result.hits.push(...tidy([...hits, ...called]))
    result.notes.push(...tidy(functions.flatMap(fn => fn.hits)))
  }
  return result
}
