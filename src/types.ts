export interface SteamProfile {
  account_id: number
  personaname: string
  avatar?: string
  avatarmedium?: string
  avatarfull?: string
  profileurl?: string
  realname?: string
  countrycode?: string
  last_team_avg_badge?: number | null
  matches_played_last_30d?: number
  last_updated?: string
}

export interface LastRankedMatch {
  match_id?: number
  start_time?: number
  player_rank_final_flat_progress?: number
  player_rank_desired_progress_change?: number
}

export interface RankResponse {
  rank: number
  subrank: number
  badge: number
  last_match?: LastRankedMatch | null
}

export interface AccountRank extends RankResponse {
  account_id: number
}

export interface RankAsset {
  tier: number
  name: string
  color?: string
  images?: Record<string, string | undefined>
}

export interface Hero {
  id: number
  name: string
  class_name: string
  search_name?: string
  description?: {
    lore?: string
    playstyle?: string
    role?: string
  }
  hero_type?: string
  tags?: string[]
  complexity?: number
  disabled?: boolean
  in_development?: boolean
  player_selectable?: boolean
}

export interface PlayerMatchHistoryEntry {
  match_id: number
  account_id: number
  hero_id: number
  hero_level?: number
  start_time: number
  match_duration_s: number
  game_mode?: number
  match_mode?: number
  match_result?: number
  player_match_outcome?: number
  player_team?: number
  player_kills?: number
  player_deaths?: number
  player_assists?: number
  net_worth?: number
  last_hits?: number
  denies?: number
  ranked_display_badge?: number | null
  ranked_delta?: number | null
}

export interface HeroStats {
  account_id: number
  hero_id: number
  matches_played: number
  wins: number
  kills: number
  deaths: number
  assists: number
  last_played?: number
  time_played?: number
  crit_shot_rate?: number
  accuracy?: number
}

export interface MatchInfo {
  street_brawl_rounds?: { round_duration_s?: number; winning_team?: number }[]
  team_score?: number[]
  match_id?: number | string
  start_time?: number
  duration_s?: number
  match_duration_s?: number
  winning_team?: number
  game_mode?: number | string
  match_mode?: number | string
  players?: MatchPlayer[]
}

export interface MatchStats {
  time_stamp_s?: number
  kills?: number
  deaths?: number
  assists?: number
  net_worth?: number
  player_damage?: number
  boss_damage?: number
  player_healing?: number
}

export interface MatchPlayer extends MatchStats {
  accolades?: Array<{ accolade_id?: number }> | null
  account_id?: number
  hero_id?: number
  player_slot?: number
  team?: number
  player_team?: number
  player_kills?: number
  player_deaths?: number
  player_assists?: number
  stats?: MatchStats[]
  items?: Array<{ item_id: number; sold_time_s?: number | null; game_time_s?: number; upgrade_info?: number }>
}

export interface MatchMetadata {
  match_info?: MatchInfo
  players?: MatchPlayer[]
  [key: string]: unknown
}

export interface LeaderboardEntry {
  rank: number
  account_name?: string
  possible_account_ids?: number[]
  top_hero_ids?: number[]
}

export interface Leaderboard {
  entries?: LeaderboardEntry[]
}

export type Region = 'Europe' | 'Asia' | 'NAmerica' | 'SAmerica' | 'Oceania'

export interface ResolvedPlayer {
  profile?: SteamProfile
  accountId: number
}

export interface BadgeDistributionEntry {
  badge_level: number
  total_matches: number
  unique_players: number
}

export interface BuildItemStats {
  item_id: number
  builds: number
}

export interface HeroBuildStats {
  hero_id: number
  hero_build_id: number
  bucket: number
  wins: number
  losses: number
  matches: number
  players: number
  avg_average_badge?: number | null
}

export interface HeroCounterStats {
  hero_id: number
  enemy_hero_id: number
  wins: number
  matches_played: number
  kills?: number
  deaths?: number
  assists?: number
  enemy_kills?: number
  enemy_deaths?: number
  enemy_assists?: number
}

export interface LaneMatchupStats {
  assigned_lane: number
  hero_ids: number[]
  enemy_hero_ids: number[]
  wins: number
  matches_played: number
  sample_time_s: number
  net_worth_diff: number
  sample_matches: number
}

export interface HeroScoreboardEntry {
  rank: number
  hero_id: number
  value: number
  matches: number
}

export interface PlayerScoreboardEntry {
  rank: number
  account_id: number
  value: number
  matches: number
  badge?: number | null
}

export interface Accolade {
  id: number
  class_name: string
  tracked_stat_name?: string
  flavor_name?: string
  description?: string
  threshold_type?: string
  enabled_game_modes?: string[]
}

export interface NpcUnit {
  id: number
  class_name: string
  name?: string
  max_health?: number
  walk_speed?: number
  run_speed?: number
  gold_reward?: number
  neutral_type?: string
  tier?: number
}

export interface RankedSeasonInterval {
  interval: number
  start_timestamp: number
  end_timestamp: number
  leaderboard_id: number
}

export interface RankedSeason {
  class_name: string
  name: string
  ranked_type: string
  min_wins: number
  min_hero_unlocks: number
  calibration_matches: number
  valid_party_sizes: number[]
  intervals?: RankedSeasonInterval[]
}

export interface HealthStatus {
  services: {
    clickhouse: boolean
    postgres: boolean
    redis: boolean
  }
}

export interface PlayerRelationStats {
  wins: number
  matches_played: number
  enemy_id?: number
  mate_id?: number
}

export interface CrosshairSettings {
  color_r?: number
  color_g?: number
  color_b?: number
  outline_color_r?: number
  outline_color_g?: number
  outline_color_b?: number
  dot_size?: number
  dot_opacity?: number
  dot_outline_border?: number
  dot_outline_gap?: number
  dot_outline_opacity?: number
  pip_width?: number
  pip_height?: number
  pip_gap?: number
  pip_gap_static?: boolean
  pip_opacity?: number
  pip_outline_border?: number
  pip_outline_gap?: number
  pip_outline_opacity?: number
  themed?: boolean
}

export interface CrosshairCode {
  code: string
}

export type ServerRegion =
  | 'europe'
  | 'eu_amsterdam'
  | 'eu_poland'
  | 'eu_stockholm'
  | 'eu_helsinki'
  | 'eu_falkenstein'
  | 'eu_spain'
  | 'eu_east'
  | 'eu_london'
  | 'south_africa'
  | 'us_west'
  | 'us_east'
  | 'us_north_central'
  | 'us_south_central'
  | 'us_south_east'
  | 'us_south_west'
  | 'australia'
  | 'singapore'
  | 'japan'
  | 'hong_kong'
  | 'mp_hong_kong'
  | 'seoul'
  | 'chile'
  | 'peru'
  | 'argentina'
  | 'south_america'

export type CustomGameMode = 'normal' | 'street_brawl'

export interface CreateCustomRoomRequest {
  server_region?: ServerRegion
  game_mode?: CustomGameMode
  min_roster_size?: number
  is_publicly_visible?: boolean
  randomize_lanes?: boolean
}

export interface CustomRoomCreated {
  party_id: string
  party_code: string
  callback_secret?: string | null
}

export interface CustomMatchIdResponse {
  match_id: number
}

export interface IngestLiveUrl {
  match_id: number
  broadcast_url: string
  lobby_id?: number | null
  started_at?: number | null
}

export interface LiveUrl extends IngestLiveUrl {
  updated_at?: number | null
}

export interface MatchSpectateResponse {
  broadcast_url: string
  lobby_id?: number | null
}

export type CustomRoomStatus = 'open' | 'ready' | 'unready' | 'started' | 'left' | 'expired' | 'finished'
