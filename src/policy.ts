export type EndpointStatus = 'base' | 'priority' | 'retained' | 'module'

export interface EndpointDefinition {
  id: EndpointId
  method: 'GET' | 'POST'
  path: string
  status: EndpointStatus
}

export type EndpointId =
  | 'E1' | 'E2' | 'H1' | 'R9' | 'N8' | 'N9'
  | 'R1' | 'R2' | 'R7' | 'S1' | 'S2'
  | 'A4' | 'A6' | 'A9' | 'A12' | 'A21' | 'A25' | 'A26' | 'A30' | 'A31' | 'A32'
  | 'B2' | 'B3' | 'B4' | 'G6' | 'G8' | 'L2' | 'M1' | 'M3' | 'R6' | 'R8'
  | 'K1' | 'K2' | 'K3' | 'K4'
  | 'O1' | 'O2' | 'O3' | 'O4' | 'O5' | 'O6'
  | 'N4' | 'N7' | 'R10' | 'R11' | 'Q1'

const definitions: EndpointDefinition[] = [
  { id: 'E1', method: 'GET', path: '/v1/assets/heroes', status: 'base' },
  { id: 'E2', method: 'GET', path: '/v1/assets/items/by-type/upgrade', status: 'base' },
  { id: 'N9', method: 'GET', path: '/v1/matches/{match_id}/salts', status: 'module' },
  { id: 'H1', method: 'GET', path: '/v1/assets/ranks', status: 'base' },
  { id: 'R9', method: 'GET', path: '/v1/players/{account_id}/rank', status: 'base' },
  { id: 'N8', method: 'GET', path: '/v1/matches/{match_id}/metadata', status: 'base' },

  { id: 'R1', method: 'GET', path: '/v1/players/hero-stats', status: 'priority' },
  { id: 'R2', method: 'GET', path: '/v1/players/rank', status: 'priority' },
  { id: 'R7', method: 'GET', path: '/v1/players/{account_id}/match-history', status: 'priority' },
  { id: 'S1', method: 'GET', path: '/v1/players/steam', status: 'priority' },
  { id: 'S2', method: 'GET', path: '/v1/players/steam-search', status: 'priority' },

  { id: 'A30', method: 'GET', path: '/v1/analytics/hero-stats', status: 'retained' },
  { id: 'A31', method: 'GET', path: '/v1/analytics/item-stats', status: 'retained' },
  { id: 'A32', method: 'GET', path: '/v1/analytics/ability-order-stats', status: 'retained' },
  { id: 'A4', method: 'GET', path: '/v1/analytics/badge-distribution', status: 'retained' },
  { id: 'A6', method: 'GET', path: '/v1/analytics/build-item-stats', status: 'retained' },
  { id: 'A9', method: 'GET', path: '/v1/analytics/hero-build-stats', status: 'retained' },
  { id: 'A12', method: 'GET', path: '/v1/analytics/hero-counter-stats', status: 'retained' },
  { id: 'A21', method: 'GET', path: '/v1/analytics/lane-matchup-stats', status: 'retained' },
  { id: 'A25', method: 'GET', path: '/v1/analytics/scoreboards/heroes', status: 'retained' },
  { id: 'A26', method: 'GET', path: '/v1/analytics/scoreboards/players', status: 'retained' },
  { id: 'B4', method: 'GET', path: '/v1/builds', status: 'retained' },
  { id: 'B2', method: 'GET', path: '/v1/assets/accolades/by-name/{name}', status: 'retained' },
  { id: 'B3', method: 'GET', path: '/v1/assets/accolades/{accolade_id}', status: 'retained' },
  { id: 'G6', method: 'GET', path: '/v1/assets/npc-units', status: 'retained' },
  { id: 'G8', method: 'GET', path: '/v1/assets/ranked-seasons', status: 'retained' },
  { id: 'L2', method: 'GET', path: '/v1/info/health', status: 'retained' },
  { id: 'M1', method: 'GET', path: '/v1/leaderboard/{region}', status: 'retained' },
  { id: 'M3', method: 'GET', path: '/v1/leaderboard/{region}/{hero_id}', status: 'retained' },
  { id: 'R6', method: 'GET', path: '/v1/players/{account_id}/enemy-stats', status: 'retained' },
  { id: 'R8', method: 'GET', path: '/v1/players/{account_id}/mate-stats', status: 'retained' },

  { id: 'K1', method: 'GET', path: '/v1/crosshair/code/image', status: 'module' },
  { id: 'K2', method: 'GET', path: '/v1/crosshair/code/settings', status: 'module' },
  { id: 'K3', method: 'GET', path: '/v1/crosshair/settings/code', status: 'module' },
  { id: 'K4', method: 'GET', path: '/v1/crosshair/settings/image', status: 'module' },

  { id: 'O1', method: 'POST', path: '/v1/matches/custom/create', status: 'module' },
  { id: 'O2', method: 'POST', path: '/v1/matches/custom/{lobby_id}/leave', status: 'module' },
  { id: 'O3', method: 'POST', path: '/v1/matches/custom/{lobby_id}/ready', status: 'module' },
  { id: 'O4', method: 'POST', path: '/v1/matches/custom/{lobby_id}/start', status: 'module' },
  { id: 'O5', method: 'POST', path: '/v1/matches/custom/{lobby_id}/unready', status: 'module' },
  { id: 'O6', method: 'GET', path: '/v1/matches/custom/{party_id}/match-id', status: 'module' },

  { id: 'N4', method: 'POST', path: '/v1/matches/live/urls', status: 'module' },
  { id: 'N7', method: 'GET', path: '/v1/matches/{match_id}/live/url', status: 'module' },
  { id: 'R10', method: 'GET', path: '/v1/players/{account_id}/rank/image', status: 'module' },
  { id: 'R11', method: 'GET', path: '/v1/players/rank/image', status: 'module' },
  { id: 'Q1', method: 'GET', path: '/v2/patches', status: 'module' },
]

export const ENDPOINTS: Readonly<Record<EndpointId, EndpointDefinition>> = definitions
  .reduce((result, definition) => {
    result[definition.id] = definition
    return result
  }, {} as Record<EndpointId, EndpointDefinition>)

export function resolveEndpoint(id: string): EndpointDefinition {
  if (!Object.prototype.hasOwnProperty.call(ENDPOINTS, id)) {
    throw new Error(`接口未在开放策略中登记：${id}`)
  }
  return ENDPOINTS[id as EndpointId]
}

export function buildEndpointPath(id: EndpointId, pathParams: Record<string, string | number> = {}): string {
  const endpoint = resolveEndpoint(id)
  const path = endpoint.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = pathParams[name]
    if (value === undefined) throw new Error(`接口 ${id} 缺少路径参数：${name}`)
    return encodeURIComponent(String(value))
  })
  if (/\{\w+\}/.test(path)) throw new Error(`接口 ${id} 路径参数不完整。`)
  return path
}
