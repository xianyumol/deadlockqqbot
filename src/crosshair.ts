import { formatNumber, safe } from './format'
import { CrosshairSettings } from './types'

type FieldKind = 'int' | 'float' | 'bool' | 'color'
type FieldGroup = 'color' | 'dot' | 'pip' | 'misc'

interface CrosshairField {
  key: keyof CrosshairSettings
  label: string
  kind: FieldKind
  group: FieldGroup
}

const FIELDS: CrosshairField[] = [
  { key: 'color_r', label: '红色', kind: 'color', group: 'color' },
  { key: 'color_g', label: '绿色', kind: 'color', group: 'color' },
  { key: 'color_b', label: '蓝色', kind: 'color', group: 'color' },
  { key: 'outline_color_r', label: '描边红色', kind: 'color', group: 'color' },
  { key: 'outline_color_g', label: '描边绿色', kind: 'color', group: 'color' },
  { key: 'outline_color_b', label: '描边蓝色', kind: 'color', group: 'color' },
  { key: 'dot_size', label: '准星点大小', kind: 'int', group: 'dot' },
  { key: 'dot_opacity', label: '准星点不透明度', kind: 'float', group: 'dot' },
  { key: 'dot_outline_border', label: '准星点描边粗细', kind: 'int', group: 'dot' },
  { key: 'dot_outline_gap', label: '准星点描边间隔', kind: 'int', group: 'dot' },
  { key: 'dot_outline_opacity', label: '准星点描边不透明度', kind: 'float', group: 'dot' },
  { key: 'pip_width', label: '准星臂宽度', kind: 'int', group: 'pip' },
  { key: 'pip_height', label: '准星臂高度', kind: 'int', group: 'pip' },
  { key: 'pip_gap', label: '准星臂间隔', kind: 'int', group: 'pip' },
  { key: 'pip_gap_static', label: '准星臂固定间距', kind: 'bool', group: 'pip' },
  { key: 'pip_opacity', label: '准星臂不透明度', kind: 'float', group: 'pip' },
  { key: 'pip_outline_border', label: '准星臂描边粗细', kind: 'int', group: 'pip' },
  { key: 'pip_outline_gap', label: '准星臂描边间隔', kind: 'int', group: 'pip' },
  { key: 'pip_outline_opacity', label: '准星臂描边不透明度', kind: 'float', group: 'pip' },
  { key: 'themed', label: '英雄专属准星', kind: 'bool', group: 'misc' },
]

const FIELD_MAP = new Map(FIELDS.map(field => [field.key, field]))
export const CROSSHAIR_FIELD_KEYS = FIELDS.map(field => field.key)

export interface BuiltinCrosshair {
  index: number
  label: string
  code: string
}

export const BUILTIN_CROSSHAIRS: BuiltinCrosshair[] = [
  {
    index: 1,
    label: '内置准星 1',
    code: 'DL.AQBXrRSyAQLDNAL7AQINAQWik5vGAgIEdHJ1ZQINAQXG.Pf6BgIEdHJ1ZQIKAQXtn.qmBgIBMQIKAQW0xNbzDAIBMQIMAQXLpNHpBwIDLTQwAgoBBeXdmdIEAgEwAgoBBfOHp7YDAgEwAgoBBffx1KAFAgEwAgoBBdbB3b4MAgEwAgoBBZLCyfAJAgE0AgkBBNXlh3kCATECCgEFnbr69w8CATACCgEF3OCm0A8CATACCgEF2bKFqQgCATECCgEFnMH9hgECATACDAEFgYiAmQcCAzI1MgIMAQWzmvLjBAIDMjU1AgoBBZmo0_cHAgEwAgoBBdvQ4KEDAgEwAgoBBezPi.gFAgEw',
  },
  {
    index: 2,
    label: '内置准星 2',
    code: 'DL.AQDHAlrxAQLDNAL8AQINAQWik5vGAgIEdHJ1ZQINAQXG.Pf6BgIEdHJ1ZQIKAQXtn.qmBgIBMgIKAQW0xNbzDAIBNQILAQXLpNHpBwICLTcCCgEF5d2Z0gQCATECCgEF84entgMCATECCgEF9_HUoAUCATACDAEF1sHdvgwCAzAuOAIKAQWSwsnwCQIBNAIJAQTV5Yd5AgEwAgoBBZ26.vcPAgEyAgoBBdzgptAPAgEwAgoBBdmyhakIAgEwAgwBBZzB_YYBAgMxODACDAEFgYiAmQcCAzI1NQIKAQWzmvLjBAIBMAIKAQWZqNP3BwIBMAIKAQXb0OChAwIBMAIKAQXsz4voBQIBMA==',
  },
  {
    index: 3,
    label: '内置准星 3',
    code: 'DL.AQACCf5yAQLDNAL.AQINAQWik5vGAgIEdHJ1ZQINAQXG.Pf6BgIEdHJ1ZQIKAQXtn.qmBgIBMQIKAQW0xNbzDAIBNAILAQXLpNHpBwICLTgCCgEF5d2Z0gQCATECCgEF84entgMCATACCgEF9_HUoAUCATACDAEF1sHdvgwCAzAuOAIKAQWSwsnwCQIBNAIJAQTV5Yd5AgEwAgoBBZ26.vcPAgEyAgoBBdzgptAPAgEwAgoBBdmyhakIAgEwAgwBBZzB_YYBAgMyNTUCDAEFgYiAmQcCAzI1NQIMAQWzmvLjBAIDMjU1AgoBBZmo0_cHAgEwAgoBBdvQ4KEDAgEwAgoBBezPi.gFAgEw',
  },
  {
    index: 4,
    label: '内置准星 4',
    code: 'DL.AQCkGIXIAQLDNAL.AQINAQWik5vGAgIEdHJ1ZQINAQXG.Pf6BgIEdHJ1ZQIKAQXtn.qmBgIBMQIKAQW0xNbzDAIBNQILAQXLpNHpBwICLTYCDAEF5d2Z0gQCAzAuNwIKAQXzh6e2AwIBMAIKAQX38dSgBQIBMAIMAQXWwd2.DAIDMC44AgoBBZLCyfAJAgE0AgkBBNXlh3kCATACCgEFnbr69w8CATICCgEF3OCm0A8CATACCgEF2bKFqQgCATACCgEFnMH9hgECATACDAEFgYiAmQcCAzI1NQIMAQWzmvLjBAIDMjU1AgoBBZmo0_cHAgEwAgoBBdvQ4KEDAgEwAgoBBezPi.gFAgEw',
  },
]

export function findBuiltinCrosshair(input: string | undefined): BuiltinCrosshair | undefined {
  const normalized = input?.trim().toLocaleLowerCase()
  if (!normalized) return
  const match = normalized.match(/^(?:#|preset|预设|内置)?\s*([1-9]\d*)$/)
  if (!match) return
  const index = Number(match[1])
  return BUILTIN_CROSSHAIRS.find(item => item.index === index)
}

export function resolveCrosshairCodeInput(input: string | undefined): string {
  const trimmed = input?.trim() ?? ''
  return findBuiltinCrosshair(trimmed)?.code ?? trimmed
}

export function formatBuiltinCrosshairDetail(indexInput?: string): string {
  if (!indexInput?.trim()) return formatBuiltinCrosshairList()
  const found = findBuiltinCrosshair(indexInput)
  if (!found) {
    return `未找到内置准星“${safe(indexInput.trim())}”，可选编号：${BUILTIN_CROSSHAIRS.map(item => item.index).join('、')}。`
  }
  return [
    `【${found.label}】`,
    '分享码：',
    found.code,
    `查看设置：crosshair-decode ${found.index}`,
    `渲染图片：crosshair-image ${found.index}`,
  ].join('\n')
}

export function formatBuiltinCrosshairList(): string {
  const lines = ['【内置准星】']
  for (const item of BUILTIN_CROSSHAIRS) {
    const preview = item.code.length > 28 ? `${item.code.slice(0, 28)}…` : item.code
    lines.push(`${item.index}. ${item.label}｜${preview}`)
  }
  lines.push('查看设置：crosshair-decode 编号｜渲染图片：crosshair-image 编号｜完整分享码：crosshair-presets 编号')
  return lines.join('\n')
}

const TRUE_VALUES = new Set(['true', '1', 'on', 'yes', '是', '开'])
const FALSE_VALUES = new Set(['false', '0', 'off', 'no', '否', '关'])

function parseBoolean(value: string): boolean | undefined {
  const normalized = value.toLocaleLowerCase()
  if (TRUE_VALUES.has(normalized)) return true
  if (FALSE_VALUES.has(normalized)) return false
}

export function parseCrosshairSettingsInput(input: string | undefined): CrosshairSettings | string {
  const text = input?.trim() ?? ''
  if (!text) return {}
  const tokens = text.split(/[\s;；,，]+/).filter(Boolean)
  const settings: Record<string, number | boolean> = {}

  for (const token of tokens) {
    const index = token.search(/[=＝]/)
    if (index <= 0 || index === token.length - 1) {
      return `参数“${safe(token)}”格式应为 键=值，例如 dot_size=4。输入 help crosshair-encode 查看可用项。`
    }
    const key = token.slice(0, index).trim().toLocaleLowerCase()
    const rawValue = token.slice(index + 1).trim()
    const field = FIELD_MAP.get(key as keyof CrosshairSettings)
    if (!field) {
      return `未知准星设置项“${safe(key)}”。可用项：${CROSSHAIR_FIELD_KEYS.join('、')}。`
    }
    if (!rawValue) return `准星设置项“${safe(key)}”缺少值。`

    if (field.kind === 'bool') {
      const value = parseBoolean(rawValue)
      if (value === undefined) return `“${safe(key)}”必须是 true/false、1/0 或 开/关。`
      settings[key] = value
      continue
    }

    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(rawValue)) {
      return `“${safe(key)}”必须是数字。`
    }
    const value = Number(rawValue)
    if (!Number.isFinite(value)) return `“${safe(key)}”必须是有效数字。`
    if (field.kind === 'float') {
      if (value < 0 || value > 1) return `“${safe(key)}”必须在 0 到 1 之间。`
    } else {
      if (!Number.isInteger(value)) return `“${safe(key)}”必须是整数。`
      if (field.kind === 'color') {
        if (value < 0 || value > 255) return `“${safe(key)}”必须在 0 到 255 之间。`
      } else if (value < 0 || value > 100000) {
        return `“${safe(key)}”必须在 0 到 100000 之间。`
      }
    }
    settings[key] = value
  }

  return settings as CrosshairSettings
}

function percent(value: number | undefined): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—'
  return `${formatNumber(value * 100, Number.isInteger(value * 100) ? 0 : 1)}%`
}

function colorText(r: number | undefined, g: number | undefined, b: number | undefined): string {
  if (r === undefined || g === undefined || b === undefined) return '—'
  const hex = [r, g, b].map(value => Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0')).join('')
  return `RGB(${r}, ${g}, ${b})｜#${hex.toUpperCase()}`
}

function boolText(value: boolean | undefined): string {
  if (value === undefined || value === null) return '—'
  return value ? '是' : '否'
}

function numberText(value: number | undefined): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—'
  return formatNumber(value)
}

export function formatCrosshairSettings(settings: CrosshairSettings): string {
  return [
    '【准星设置】',
    `颜色：${colorText(settings.color_r, settings.color_g, settings.color_b)}`,
    `描边颜色：${colorText(settings.outline_color_r, settings.outline_color_g, settings.outline_color_b)}`,
    `准星点：大小 ${numberText(settings.dot_size)}｜不透明度 ${percent(settings.dot_opacity)}｜` +
      `描边粗细 ${numberText(settings.dot_outline_border)}｜描边间隔 ${numberText(settings.dot_outline_gap)}｜` +
      `描边不透明度 ${percent(settings.dot_outline_opacity)}`,
    `准星臂：宽度 ${numberText(settings.pip_width)}｜高度 ${numberText(settings.pip_height)}｜` +
      `间隔 ${numberText(settings.pip_gap)}｜固定间距 ${boolText(settings.pip_gap_static)}｜` +
      `不透明度 ${percent(settings.pip_opacity)}`,
    `准星臂描边：粗细 ${numberText(settings.pip_outline_border)}｜间隔 ${numberText(settings.pip_outline_gap)}｜` +
      `不透明度 ${percent(settings.pip_outline_opacity)}`,
    `英雄专属：${boolText(settings.themed)}`,
    '生成分享码：crosshair-encode 键=值',
  ].join('\n')
}

export function formatCrosshairCode(code: string): string {
  return [
    '【准星分享码】',
    safe(code),
    '在游戏 设置 → 准星 中导入。',
    '查看图片预览：crosshair-image 准星码',
  ].join('\n')
}

export function formatCrosshairImageCaption(
  kind: 'code' | 'settings',
  height: number,
  scale: number,
  label?: string,
): string {
  const prefix = label ? `${label}｜` : ''
  return `【${kind === 'code' ? '准星图片' : '准星预览'}】${prefix}屏幕高度 ${height}｜放大 ${scale} 倍`
}

export function crosshairSettingsFieldLabel(key: string): string {
  return FIELD_MAP.get(key as keyof CrosshairSettings)?.label ?? key
}
