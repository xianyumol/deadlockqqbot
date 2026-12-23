import { createHash } from 'node:crypto'
import { Context } from 'koishi'

type Detail = string | number | boolean | undefined

export function roomReference(id: string | number | undefined): string | undefined {
  if (id === undefined || id === '') return
  return createHash('sha256').update(String(id)).digest('hex').slice(0, 10)
}

export function logRoom(ctx: Context, event: string, details: Record<string, Detail>, level: 'info' | 'warn' = 'info') {
  const fields = Object.entries(details)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(' ')
  ctx.logger[level](`[约战] ${event} ${fields}`)
}

// Adapter exceptions can include headers, URLs, message bodies and open IDs.
// Only extract status and provider codes. AggregateError often wraps adapter failures.
export function roomErrorDetails(error: unknown): Record<string, Detail> {
  const status = new Set<number>()
  const codes = new Set<string>()
  function collect(value: unknown, depth: number) {
    if (!value || typeof value !== 'object' || depth > 2) return
    const item = value as {
      status?: unknown; code?: unknown; err_code?: unknown; retcode?: unknown
      response?: { status?: unknown; data?: unknown }; errors?: unknown; cause?: unknown
    }
    for (const candidate of [item.status, item.response?.status]) {
      if (typeof candidate === 'number' && Number.isInteger(candidate)) status.add(candidate)
    }
    for (const candidate of [item.code, item.err_code, item.retcode]) {
      if (typeof candidate === 'number' && Number.isSafeInteger(candidate)) codes.add(String(candidate))
      if (typeof candidate === 'string' && /^(?:-?\d{1,9}|[A-Z_]{2,32})$/.test(candidate)) codes.add(candidate)
    }
    collect(item.response?.data, depth + 1)
    collect(item.cause, depth + 1)
    if (Array.isArray(item.errors)) {
      for (const cause of item.errors.slice(0, 5)) collect(cause, depth + 1)
    }
  }
  collect(error, 0)
  return {
    errorType: error instanceof Error ? error.name : typeof error,
    httpStatus: status.size ? [...status].join(',') : undefined,
    code: codes.size ? [...codes].join(',') : undefined,
  }
}
