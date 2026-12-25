import { equipmentNames } from './loadout'
import { localizedSignatures } from './help'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { Context, h } from 'koishi'
import { Config } from './config'

export const DEFAULT_OUTPUT_CENSOR_FILE = 'data/sensitive-words.json'

const SOURCE_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.ts'])
const REGEX_ALLOWING_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'case', 'do', 'else', 'yield', 'await',
])

function decodeEscapes(raw: string): string {
  let result = ''
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index]
    if (char !== '\\') {
      result += char
      continue
    }
    const next = raw[index + 1]
    if (next === undefined) break
    index += 1
    switch (next) {
      case 'n': result += '\n'; break
      case 'r': result += '\r'; break
      case 't': result += '\t'; break
      case 'b': result += '\b'; break
      case 'f': result += '\f'; break
      case 'v': result += '\v'; break
      case '0': result += '\0'; break
      case 'x': {
        const hex = raw.slice(index + 1, index + 3)
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          result += String.fromCharCode(parseInt(hex, 16))
          index += 2
        } else {
          result += 'x'
        }
        break
      }
      case 'u': {
        if (raw[index + 1] === '{') {
          const end = raw.indexOf('}', index + 2)
          const hex = end === -1 ? '' : raw.slice(index + 2, end)
          if (/^[0-9a-fA-F]+$/.test(hex)) {
            const codePoint = parseInt(hex, 16)
            if (codePoint <= 0x10ffff) {
              result += String.fromCodePoint(codePoint)
              index = end
              break
            }
          }
          result += 'u'
        } else {
          const hex = raw.slice(index + 1, index + 5)
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            result += String.fromCharCode(parseInt(hex, 16))
            index += 4
          } else {
            result += 'u'
          }
        }
        break
      }
      case '\r': {
        if (raw[index + 1] === '\n') index += 1
        break
      }
      case '\n': break
      default: result += next
    }
  }
  return result
}

function isIdentifierStart(char: string | undefined): boolean {
  if (!char) return false
  return /[A-Za-z_$]/.test(char) || char.charCodeAt(0) > 0x7f
}

function isIdentifierPart(char: string | undefined): boolean {
  if (!char) return false
  return /[A-Za-z0-9_$]/.test(char) || char.charCodeAt(0) > 0x7f
}

function isDigit(char: string | undefined): boolean {
  return Boolean(char && /[0-9]/.test(char))
}

/**
 * 从 JS/TS 源码中提取字符串字面量：
 * - 单引号/双引号字符串（解码常见转义）；
 * - 模板字符串的静态片段（跳过 `${...}` 表达式，但表达式内部再次提取）；
 * - 跳过注释、正则字面量和空白。
 */
export function extractSourceLiterals(source: string): string[] {
  const literals: string[] = []
  const length = source.length
  let index = 0
  let regexAllowed = true

  const pushLiteral = (value: string) => {
    if (value.length) literals.push(value)
  }

  const skipLineComment = () => {
    while (index < length && source[index] !== '\n' && source[index] !== '\r') index += 1
  }

  const skipBlockComment = () => {
    index += 2
    while (index < length) {
      if (source[index] === '*' && source[index + 1] === '/') {
        index += 2
        return
      }
      index += 1
    }
  }

  const skipRegex = () => {
    index += 1
    let inClass = false
    while (index < length) {
      const char = source[index]
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === '[') inClass = true
      else if (char === ']') inClass = false
      else if (char === '/' && !inClass) {
        index += 1
        break
      } else if (char === '\n' || char === '\r') {
        break
      }
      index += 1
    }
    while (index < length && /[a-z]/i.test(source[index])) index += 1
  }

  const readString = (quote: string): string => {
    index += 1
    let raw = ''
    while (index < length) {
      const char = source[index]
      if (char === '\\') {
        const next = source[index + 1]
        if (next === undefined) {
          index += 1
          break
        }
        if (next === '\r' || next === '\n') {
          index += next === '\r' && source[index + 2] === '\n' ? 3 : 2
          continue
        }
        raw += char + next
        index += 2
        continue
      }
      if (char === quote) {
        index += 1
        break
      }
      if (char === '\n' || char === '\r') break
      raw += char
      index += 1
    }
    return decodeEscapes(raw)
  }

  const scanCode = (stopAtClosingBrace: boolean) => {
    let braceDepth = 0
    while (index < length) {
      const char = source[index]
      if (char === '}' && stopAtClosingBrace && braceDepth === 0) {
        index += 1
        return
      }
      if (char === '/' && source[index + 1] === '/') {
        skipLineComment()
        continue
      }
      if (char === '/' && source[index + 1] === '*') {
        skipBlockComment()
        continue
      }
      if (char === '\'' || char === '"') {
        pushLiteral(readString(char))
        regexAllowed = false
        continue
      }
      if (char === '`') {
        readTemplate()
        regexAllowed = false
        continue
      }
      if (char === '/' && regexAllowed) {
        skipRegex()
        regexAllowed = false
        continue
      }
      if (/\s/.test(char)) {
        index += 1
        continue
      }
      if (isIdentifierStart(char)) {
        const start = index
        index += 1
        while (index < length && isIdentifierPart(source[index])) index += 1
        regexAllowed = REGEX_ALLOWING_KEYWORDS.has(source.slice(start, index))
        continue
      }
      if (isDigit(char)) {
        index += 1
        while (index < length && /[0-9a-fA-FxXoObBeE_.]/.test(source[index])) index += 1
        regexAllowed = false
        continue
      }
      if (char === '{') {
        braceDepth += 1
        regexAllowed = true
        index += 1
        continue
      }
      if (char === '}') {
        if (braceDepth > 0) braceDepth -= 1
        regexAllowed = true
        index += 1
        continue
      }
      if (char === ')' || char === ']') {
        regexAllowed = false
        index += 1
        continue
      }
      if ((char === '+' && source[index + 1] === '+') || (char === '-' && source[index + 1] === '-')) {
        index += 2
        regexAllowed = false
        continue
      }
      if (char === '=' && source[index + 1] === '>') {
        index += 2
        regexAllowed = true
        continue
      }
      regexAllowed = true
      index += 1
    }
  }

  const readTemplate = () => {
    index += 1
    let raw = ''
    while (index < length) {
      const char = source[index]
      if (char === '\\') {
        const next = source[index + 1]
        if (next === undefined) {
          index += 1
          break
        }
        if (next === '\r' || next === '\n') {
          index += next === '\r' && source[index + 2] === '\n' ? 3 : 2
          continue
        }
        raw += char + next
        index += 2
        continue
      }
      if (char === '`') {
        index += 1
        break
      }
      if (char === '$' && source[index + 1] === '{') {
        pushLiteral(decodeEscapes(raw))
        raw = ''
        index += 2
        regexAllowed = true
        scanCode(true)
        continue
      }
      raw += char
      index += 1
    }
    pushLiteral(decodeEscapes(raw))
  }

  scanCode(false)
  return literals
}

function isTrustedOutputLiteral(literal: string): boolean {
  if (!literal || !literal.trim()) return false
  if (literal.length >= 2) return true
  return literal.charCodeAt(0) > 0x7f
}

/**
 * 提取机器人代码中编写的静态文案字面量：
 * - 保留所有长度至少 2 的非空白字面量（包括 ASCII 命令名、英文文案、URL 等代码文字）；
 * - 单字符仅保留非 ASCII 字符（如中文字符），避免把单字母、数字和 ASCII 标点加入白名单。
 */
export function extractTrustedOutputLiterals(source: string): string[] {
  const result = new Set<string>()
  for (const literal of extractSourceLiterals(source)) {
    if (isTrustedOutputLiteral(literal)) result.add(literal)
  }
  return Array.from(result)
}

/**
 * 递归扫描插件自身的编译目录，收集代码中编写的静态文案字面量。
 * 部署后扫描 lib 目录，测试环境扫描 .test-dist/src 目录；始终排除 .d.ts 和 source map。
 */
export function collectTrustedLiterals(rootDir: string = __dirname): string[] {
  const literals = new Set<string>()

  const visit = (dir: string, depth: number) => {
    if (depth > 8) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
        visit(join(dir, entry.name), depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.map')) continue
      if (!SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue
      try {
        const source = readFileSync(join(dir, entry.name), 'utf8')
        for (const literal of extractTrustedOutputLiterals(source)) literals.add(literal)
      } catch {
        continue
      }
    }
  }

  visit(rootDir, 0)
  return Array.from(literals)
}

function normalizeTrustedLiterals(literals: Iterable<string> | undefined): string[] {
  const unique = new Set<string>()
  for (const literal of literals ?? []) {
    if (typeof literal === 'string' && literal.length > 0) unique.add(literal)
  }
  return Array.from(unique).sort((a, b) => b.length - a.length || a.localeCompare(b))
}

function buildTrustedCoverage(content: string, sortedLiterals: Iterable<string>): boolean[] {
  const coverage = new Array<boolean>(content.length).fill(false)
  for (const literal of sortedLiterals) {
    let from = 0
    while (from <= content.length - literal.length) {
      const position = content.indexOf(literal, from)
      if (position === -1) break
      for (let index = position; index < position + literal.length; index += 1) {
        coverage[index] = true
      }
      from = position + 1
    }
  }
  return coverage
}

function isTrustedMatch(
  match: CensorMatch,
  coverage: boolean[],
): boolean {
  for (let index = match.start; index < match.end; index += 1) {
    if (!coverage[index]) return false
  }
  return true
}

interface CensorNode {
  children: Map<string, number>
  fail: number
  output: number[]
}

export interface CensorMatch {
  start: number
  end: number
  word: string
}

export interface CensorSession {
  content?: string
  elements?: Array<{ type?: string }>
}

export class AhoCorasick {
  private nodes: CensorNode[] = [{ children: new Map(), fail: 0, output: [] }]

  constructor(words: string[] = []) {
    for (const word of words) {
      if (typeof word !== 'string' || !word || !word.trim()) continue
      this.insert(word)
    }
    this.build()
  }

  private insert(word: string) {
    let state = 0
    for (let index = 0; index < word.length; index += 1) {
      const char = word[index]
      let next = this.nodes[state].children.get(char)
      if (next === undefined) {
        next = this.nodes.length
        this.nodes.push({ children: new Map(), fail: 0, output: [] })
        this.nodes[state].children.set(char, next)
      }
      state = next
    }
    if (!this.nodes[state].output.includes(word.length)) {
      this.nodes[state].output.push(word.length)
    }
  }

  private build() {
    const queue: number[] = []
    const root = this.nodes[0]
    for (const child of root.children.values()) {
      this.nodes[child].fail = 0
      queue.push(child)
    }

    let head = 0
    while (head < queue.length) {
      const state = queue[head]
      head += 1
      const node = this.nodes[state]

      for (const [char, child] of node.children) {
        let fail = node.fail
        while (fail && !this.nodes[fail].children.has(char)) {
          fail = this.nodes[fail].fail
        }
        const target = this.nodes[fail].children.get(char)
        this.nodes[child].fail = target !== undefined ? target : 0
        if (this.nodes[child].fail && this.nodes[this.nodes[child].fail].output.length) {
          for (const length of this.nodes[this.nodes[child].fail].output) {
            if (!this.nodes[child].output.includes(length)) {
              this.nodes[child].output.push(length)
            }
          }
        }
        queue.push(child)
      }
    }
  }

  findAll(text: string): CensorMatch[] {
    const matches: CensorMatch[] = []
    if (typeof text !== 'string' || !text.length || this.nodes.length <= 1) return matches

    let state = 0
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index]
      while (state && !this.nodes[state].children.has(char)) {
        state = this.nodes[state].fail
      }
      state = this.nodes[state].children.get(char) ?? 0

      if (this.nodes[state].output.length) {
        for (const length of this.nodes[state].output) {
          const start = index - length + 1
          matches.push({
            start,
            end: index + 1,
            word: text.slice(start, index + 1),
          })
        }
      }
    }
    return matches
  }

  contains(text: string): boolean {
    if (typeof text !== 'string' || !text.length || this.nodes.length <= 1) return false

    let state = 0
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index]
      while (state && !this.nodes[state].children.has(char)) {
        state = this.nodes[state].fail
      }
      state = this.nodes[state].children.get(char) ?? 0
      if (this.nodes[state].output.length) return true
    }
    return false
  }

  replace(text: string, mask = '*', matches = this.findAll(text)): string {
    if (typeof text !== 'string') return text
    if (!matches.length) return text

    const ranges: Array<{ start: number; end: number }> = []
    for (const match of matches.sort((a, b) => a.start - b.start || b.end - a.end)) {
      const previous = ranges[ranges.length - 1]
      if (previous && match.start < previous.end) {
        previous.end = Math.max(previous.end, match.end)
      } else {
        ranges.push({ start: match.start, end: match.end })
      }
    }

    let result = ''
    let cursor = 0
    for (const range of ranges) {
      result += text.slice(cursor, range.start)
      result += mask.repeat(Array.from(text.slice(range.start, range.end)).length)
      cursor = range.end
    }
    return result + text.slice(cursor)
  }
}

export function loadSensitiveWords(filename: string, onRepair?: () => void): string[] {
  const raw = readFileSync(filename, 'utf8')
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    // Match entire string tokens so commas inside quoted terms are preserved.
    const repaired = raw.replace(/("(?:\\[\s\S]|[^"\\])*")(?:([ \t\r\n]*,)(?:[ \t\r\n]*,)+(?=[ \t\r\n]*")|(?:[ \t\r\n]*,)+(?=[ \t\r\n]*\][ \t\r\n]*$))?/g,
      (_match, word: string, separator?: string) => word + (separator ?? ''),
    )
    const invalid = new Error('词库 JSON 格式无效，请检查引号和分隔符')
    if (repaired === raw) throw invalid
    try {
      data = JSON.parse(repaired)
    } catch {
      throw invalid
    }
    if (!Array.isArray(data) || !data.every(word => typeof word === 'string')) throw invalid
    onRepair?.()
  }
  if (!Array.isArray(data)) throw new Error('词库必须是 JSON 字符串数组')
  return data.filter((word): word is string =>
    typeof word === 'string' && word.length > 0 && Boolean(word.trim()),
  )
}

export function isPlainTextMessage(session: CensorSession | undefined): boolean {
  if (!session || typeof session.content !== 'string') return false
  const elements = session.elements
  if (!Array.isArray(elements) || !elements.length) return false
  return elements.every(element => element && element.type === 'text')
}

export interface OutputCensorHandlerOptions {
  /** 整条消息精确匹配白名单：内容完全相等时直接放行 */
  exact?: Iterable<string>
  /** 整条消息正则白名单：自动锚定为 ^(?:pattern)$ 并启用 s 标志 */
  patterns?: Iterable<string | RegExp>
  /** 机器人代码静态文案片段：命中的违禁词完整落入这些片段时才豁免 */
  trustedLiterals?: Iterable<string>
  /** 是否记录命中的词条和原始文本，默认开启 */
  showMatches?: boolean
  /** 白名单正则无效时的回调 */
  onInvalidPattern?: (pattern: string, error: unknown) => void
}

export function formatOutputCensorNotice(words: Iterable<string> = []): string {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const word of words) {
    if (typeof word !== 'string' || !word.length || seen.has(word)) continue
    seen.add(word)
    unique.push(word)
  }
  return unique.length ? `[替换] 命中违禁词：${unique.join('、')}` : '[替换] 命中违禁词'
}

// 在渲染或分段之前检查完整的可见文字，返回 Koishi 转义后的文本。
export function maskOutput(text: string, censor?: (session: CensorSession) => void): string {
  if (!censor) return text
  const content = h.unescape(text)
  const check = { content, elements: [{ type: 'text' }] }
  censor(check)
  return check.content === content ? text : h.escape(check.content)
}

export interface OutputCensorRegistrationOptions {
  /** 自动白名单代码扫描目录，默认当前编译目录（部署后为 lib） */
  codeRoot?: string
  /** 测试或调用方直接指定的可信静态片段，提供时不再扫描目录 */
  trustedLiterals?: Iterable<string>
}

function compileWhitelistPattern(pattern: string | RegExp): RegExp {
  if (pattern instanceof RegExp) {
    const flags = pattern.flags.replace(/[gy]/g, '')
    const withDotAll = flags.includes('s') ? flags : `${flags}s`
    return new RegExp(`^(?:${pattern.source})$`, withDotAll)
  }
  return new RegExp(`^(?:${pattern})$`, 's')
}

export function createBeforeSendHandler(
  automaton: AhoCorasick,
  log: (message: string) => void = message => console.log(message),
  whitelist: OutputCensorHandlerOptions = {},
) {
  const exact = new Set<string>()
  for (const entry of whitelist.exact ?? []) {
    if (typeof entry === 'string' && entry.length > 0) exact.add(entry)
  }

  const patterns: RegExp[] = []
  for (const item of whitelist.patterns ?? []) {
    if (typeof item !== 'string' && !(item instanceof RegExp)) continue
    if (typeof item === 'string' && !item.trim()) continue
    try {
      patterns.push(compileWhitelistPattern(item))
    } catch (error) {
      whitelist.onInvalidPattern?.(item instanceof RegExp ? item.toString() : item, error)
    }
  }

  const trustedLiterals = normalizeTrustedLiterals(whitelist.trustedLiterals)
  const showMatches = whitelist.showMatches !== false

  return (session: CensorSession) => {
    if (!isPlainTextMessage(session)) return
    const content = session.content
    if (!content) return

    if (exact.has(content) || patterns.some(pattern => pattern.test(content))) return

    const matches = automaton.findAll(content).filter(match => match.word !== '.com')
    if (!matches.length) return
    // Include the full matched span so a dictionary entry such as "123" or
    // the last two characters of an item cannot corrupt a longer data field.
    const equipment = buildTrustedCoverage(content, equipmentNames)
    for (const token of content.matchAll(/[+\-−]?\p{Nd}+(?:[.,，:：/－-]\p{Nd}+)*[%％kKmM]?/gu)) {
      equipment.fill(true, token.index, token.index! + token[0].length)
    }
    const coverage = trustedLiterals.length ? buildTrustedCoverage(content, trustedLiterals) : []
    const hits = matches.filter(m => !isTrustedMatch(m, equipment) && !isTrustedMatch(m, coverage))
    if (!hits.length) return
    session.content = automaton.replace(content, '*', hits)
    const logNotice = formatOutputCensorNotice(showMatches ? hits.map(match => match.word) : [])
    log(showMatches ? `${logNotice}。原始消息：${JSON.stringify(content)}` : logNotice)
  }
}

export function registerOutputCensor(
  ctx: Context,
  config: Config,
  options: OutputCensorRegistrationOptions = {},
) {
  if (config.outputCensorEnabled === false) return
  const configured = (config.outputCensorWordFile ?? DEFAULT_OUTPUT_CENSOR_FILE).trim()
  if (!configured) return

  const filename = isAbsolute(configured)
    ? configured
    : resolve(ctx.baseDir || process.cwd(), configured)

  let automaton: AhoCorasick
  try {
    automaton = new AhoCorasick(loadSensitiveWords(filename, () => {
      ctx.logger.warn('出站违禁词词库含有多余的分隔逗号，已在内存中修正并加载')
    }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    ctx.logger.warn(`出站违禁词词库加载失败，已跳过输出过滤：${message}`)
    return
  }

  let trustedLiterals: string[] = []
  if (config.outputCensorAutoWhitelist !== false) {
    try {
      trustedLiterals = options.trustedLiterals
        ? Array.from(options.trustedLiterals)
        : collectTrustedLiterals(options.codeRoot ?? __dirname).concat(localizedSignatures)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`出站违禁词自动白名单收集失败，已跳过自动白名单：${message}`)
    }
  }

  const handler = createBeforeSendHandler(automaton, undefined, {
    exact: config.outputCensorWhitelist,
    patterns: config.outputCensorWhitelistPatterns,
    trustedLiterals,
    showMatches: config.outputCensorShowMatches,
    onInvalidPattern: (pattern, error) => {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`出站违禁词白名单正则无效，已忽略：${pattern}（${message}）`)
    },
  })
  ctx.on('before-send', handler)
  return handler
}
