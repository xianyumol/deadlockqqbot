# Deadlock 接口开放策略与数据更新规范

- 版本：1.6（增加 Q1 更新日志读取，允许接口 40 个）
- 整理日期：2026-12-21
- 依据：`E:\Downloads\Deadlock_API.json` 中的 130 个接口操作，以及当前需求清单
- 适用对象：`koishi-plugin-deadlock` QQ 机器人插件

## 1. 基本原则

1. **显式允许**：只有本规范“允许开放清单”中的接口可以开放给普通用户；其余接口一律暂不开放，需要开放时必须先修订本规范。
2. **最小暴露**：不向用户开放原始 JSON、Protobuf、SQL、内部运维数据；除自定义房间模块的必要房间操作和直播地址上报外，不开放数据写入能力；机器人只返回经过业务整理的中文摘要。
3. **先读本地库，再调外部 API**：时效性不强的数据存入本地 Koishi 数据库；需要刷新时由服务端调用 API 并更新快照。
4. **指令展示不带 `/`**：帮助、文档和示例中的机器人指令一律省略开头的 `/`，例如 `help`、`help player`、`player 76561199741257120`。API 路径不在此规则内。
5. **普通用户不能触发强制刷新**：每日更新、缓存失效和人工刷新均由插件或管理员控制，不在 QQ 指令中暴露刷新参数。

## 2. 编号核对与遗留依赖

### 2.1 无法匹配的编号

- **H7 按 H1 处理**：原清单的 H 组只有 `H1`、`H2`、`H3` 三个段位资产接口，没有 H7。经确认需求中的 H7 按 `H1`（全部段位资产）处理；H1 作为基础依赖与保留接口保留，不新增公开指令，H7 本身不登记。

### 2.2 既有指令基础依赖例外（已批准）

以下接口已被当前已上线指令使用，经确认保留为既有指令的基础依赖，仅用于维持现有功能：

| 编号 | 接口 | 当前依赖的指令 |
| --- | --- | --- |
| E1 | `GET /v1/assets/heroes` | `player`、`matches`、`match`、`hero-stats`、`leaderboard` 的英雄名映射（不提供独立英雄查询指令） |
| H1 | `GET /v1/assets/ranks` | `player`、`rank`、`ranks` 等指令的段位中文名 |
| R9 | `GET /v1/players/{account_id}/rank` | `player`、`rank` |
| N8 | `GET /v1/matches/{match_id}/metadata` | `match` |

这 4 个接口与保留清单、优先清单共同构成当前允许集合，共 25 个唯一接口。它们不新增额外功能入口，只供既有指令使用。

## 3. 硬性禁止开放的接口

以下接口对普通用户永久关闭，不因后续新增指令而开放：

| 禁止类别 | 涉及接口 | 禁止原因 |
| --- | --- | --- |
| 全部 Protobuf 原始格式 | `M2`、`M4`、`N2`、`N9` | 二进制格式需要解码，不适合 QQ 文本输出，且暴露底层数据 |
| 除自定义房间模块和直播上报外的 POST / PUT / DELETE | `T5`、`T6`、`T9`、`T10`、`T11`、`T13`、`P2` 等 | 属于数据写入、提交或异步任务，普通用户调用有副作用；自定义房间 O1–O5 与直播地址上报 N4 为 POST 例外，见 4.3 |
| 内部与 Patron 接口 | `T7` 及 `T8`–`T13` | 内部状态或需要特定 Patron API Key，属于运营能力 |
| Demo SQL 查询 | `P1`–`P4` | 可对录像执行任意 SQL，耗时且资源成本高，只适合内部工具 |
| Deprecated SQL | `T2`–`T4` | 已弃用，官方建议改用公共数据湖 |
| Deprecated Patches v1 | `Q2` | 已弃用，由 `Q1 /v2/patches` 替代 |
| 其它已弃用接口 | `A10` | 已由 `A9` 替代 |
| 未列入允许清单的其它接口 | 其余接口 | 默认不开放，需先修订规范 |

补充：自定义房间 O1–O6 仅作为专用模块开放，必须经过房间归属校验、参数白名单和本地限额；直播地址上报 N4 和查询 N7 仅作为直播模块开放，N4 只接受经过校验的 `match_id`、`broadcast_url` 和可选 `lobby_id`；`N1`、`N3`、`N5`、`N6` 等其它只读比赛接口仍未列入允许清单。

## 4. 允许开放清单

### 4.1 保留开放（P1）

| 编号 | 接口 | 用途 | 数据类别与更新策略 |
| --- | --- | --- | --- |
| A4 | `GET /v1/analytics/badge-distribution` | 段位分布 | 聚合统计，本地库按自然日更新 |
| A6 | `GET /v1/analytics/build-item-stats` | 出装物品统计 | 聚合统计，按参数键本地库每日更新 |
| A9 | `GET /v1/analytics/hero-build-stats` | 英雄构筑表现 | 聚合统计，按参数键本地库每日更新 |
| A12 | `GET /v1/analytics/hero-counter-stats` | 英雄克制关系统计 | 聚合统计，按参数键本地库每日更新 |
| A21 | `GET /v1/analytics/lane-matchup-stats` | 双人路对线统计（接口标注可能变化） | 聚合统计，本地库每日更新；校验字段后再写库 |
| A25 | `GET /v1/analytics/scoreboards/heroes` | 英雄榜单 | 聚合榜单，本地库每日更新 |
| A26 | `GET /v1/analytics/scoreboards/players` | 玩家榜单 | 聚合榜单，本地库每日更新 |
| B2 | `GET /v1/assets/accolades/by-name/{name}` | 按名称查荣誉 | 静态资产，本地库长缓存 |
| B3 | `GET /v1/assets/accolades/{accolade_id}` | 按 ID 查荣誉 | 静态资产，本地库长缓存 |
| G6 | `GET /v1/assets/npc-units` | NPC、兵线、野怪等单位资料 | 静态资产，本地库长缓存 |
| G8 | `GET /v1/assets/ranked-seasons` | 排位赛季定义 | 低频资产，本地库长缓存 |
| L2 | `GET /v1/info/health` | 服务健康检查 | 实时状态，不进数据库，最多短时内存缓存 |
| M1 | `GET /v1/leaderboard/{region}` | 地区排行榜 | 时效性不强，本地库每天只更新一次 |
| M3 | `GET /v1/leaderboard/{region}/{hero_id}` | 英雄排行榜 | 时效性不强，本地库每天只更新一次 |
| R6 | `GET /v1/players/{account_id}/enemy-stats` | 玩家常遇到的对手统计 | 玩家聚合统计，按账号和参数本地库每日更新 |
| R8 | `GET /v1/players/{account_id}/mate-stats` | 玩家常组队的队友统计 | 玩家聚合统计，按账号和参数本地库每日更新 |

### 4.2 优先完成（P0）

| 优先级 | 编号 | 接口 | 用途 | 数据类别与更新策略 |
| --- | --- | --- | --- | --- |
| P0 | R1 | `GET /v1/players/hero-stats` | 玩家常用英雄统计 | 玩家聚合统计，本地库缓存 1 小时，失败可回退旧快照 |
| P0 | R2 | `GET /v1/players/rank` | 批量查询玩家段位 | 动态数据，数据库短期缓存并合并并发请求 |
| P0 | R7 | `GET /v1/players/{account_id}/match-history` | 玩家近期比赛 | 动态数据，数据库短期缓存 |
| P0 | S1 | `GET /v1/players/steam` | 批量 Steam 资料 | 公开查询字段，数据库短期缓存 |
| P0 | S2 | `GET /v1/players/steam-search` | 搜索玩家资料 | 公开查询字段，数据库短期缓存 |

### 4.3 新增模块接口（v1.3–v1.5）

| 编号 | 方法 | 接口 | 用途 | 数据类别与更新策略 |
| --- | --- | --- | --- | --- |
| K1 | GET | `/v1/crosshair/code/image` | 准星分享码渲染 PNG | 用户输入首次成功后缓存到 `deadlock_crosshair`，后续相同请求读本地；校验 PNG 文件头和大小 |
| K2 | GET | `/v1/crosshair/code/settings` | 准星分享码解码为设置 | 用户输入首次成功后缓存到 `deadlock_crosshair`，后续相同请求读本地；中文格式化输出 |
| K3 | GET | `/v1/crosshair/settings/code` | 准星设置编码为分享码 | 用户输入首次成功后按规范化设置缓存到 `deadlock_crosshair`；参数白名单校验 |
| K4 | GET | `/v1/crosshair/settings/image` | 准星设置渲染 PNG 预览图 | 用户输入首次成功后缓存到 `deadlock_crosshair`，按高度和倍率区分；校验 PNG 文件头和大小 |
| O1 | POST | `/v1/matches/custom/create` | 创建自定义房间 | 专用写操作；仅发送地区、模式、人数、公开、随机分路白名单字段 |
| O2 | POST | `/v1/matches/custom/{lobby_id}/leave` | Bot 离开自定义房间 | 专用写操作；仅操作当前用户自己名下的房间 |
| O3 | POST | `/v1/matches/custom/{lobby_id}/ready` | Bot 准备 | 专用写操作；仅操作自己名下房间 |
| O4 | POST | `/v1/matches/custom/{lobby_id}/start` | 开始自定义比赛 | 专用写操作；仅操作自己名下房间 |
| O5 | POST | `/v1/matches/custom/{lobby_id}/unready` | 取消准备 | 专用写操作；仅操作自己名下房间 |
| O6 | GET | `/v1/matches/custom/{party_id}/match-id` | 查询自定义比赛对局 ID | 只读辅助接口；用于 `room-start`、`room-info`、直播上报和后台结果轮询 |
| N4 | POST | `/v1/matches/live/urls` | 上报比赛直播地址 | 专用写操作；请求体为数组，只发送正整数 `match_id`、`http/https` 链接 `broadcast_url` 和可选 `lobby_id`；记录由 API 保留 1 小时 |
| N7 | GET | `/v1/matches/{match_id}/live/url` | 查询比赛直播地址 | 实时数据，不做本地持久化；使用 `live-url` 查询，仅返回直播地址和大厅 ID 摘要 |
| R10 | GET | `/v1/players/{account_id}/rank/image` | 玩家段位徽章图片 | 二进制 PNG，校验文件头与大小；仅内存缓存 5 分钟，失败时保留卡片中其他可用数据 |
| R11 | GET | `/v1/players/rank/image` | 批量玩家平均段位徽章图片 | 二进制 PNG，`account_ids` 最多 12 名（指令最多 5 名）；仅内存缓存 5 分钟，失败时保留卡片中其他可用数据 |
| Q1 | GET | `/v2/patches` | 官方论坛和 Steam 更新日志 | 原文与译文存入数据库，主动查询时先检查版本，配置推送群后按间隔检查 |

准星模块规则：

- 内置 4 个准星分享码，通过 `crosshair-presets` 查看；编号 1–4 可直接用于 `crosshair-decode` 和 `crosshair-image`。查看内置列表和分享码不消耗调用额度。
- 普通用户每个自然周（周一 00:00 按 Asia/Shanghai 重置）最多调用准星转换指令（`crosshair-image`/`crosshair-decode`/`crosshair-encode`/`crosshair-preview`）10 次，由 `crosshairWeeklyLimit` 控制；每次通过输入校验的调用计 1 次，命中本地缓存也计次；管理员白名单 `roomAdmins` 不受限制。
- 额度记录存入 `deadlock_crosshair_usage`；输入校验失败或 API 返回 400 不消耗额度。成功生成的设置、分享码和图片永久保存于 `deadlock_crosshair`，不设过期时间。

自定义房间安全约束：

- 普通用户创建前必须已绑定 Steam 账户，并受 `roomMaxActive` 和 `roomCreateCooldown` 限制；`roomAdmins` 白名单管理员不受绑定、数量和冷却限制，但仍只能操作自己创建的房间，且不会绕过 API 限流。
- 用户指令只接受自己名下房间的 `party_code` 进行选择，不能传入任意 `lobby_id`；房间归属按 `platform:userId` 隔离。
- 不开放 `callback_url`、`callback_secret`、`cheats_enabled`、`corrupted_item_shop_spawn_minutes`、`disable_auto_ready` 等字段；模式只允许 `normal`、`street_brawl`，拒绝内部模式。
- 房间固定 15 分钟有效期（API Bot 自动离开）；未开始房间超过有效期后本地标记为 `expired` 并拒绝操作；已开始房间持续轮询直至比赛结束或超过约 3 小时等待上限。
- API 文档标注房间创建/操作约 `IP 10req/h`、`Key 100req/30min`、`Global 1000req/h`，属于共享限流；遇到 429 保留 `Retry-After` 中文提示。

直播、段位图片与结果推送规则（v1.5）：

- `live-publish <直播地址> [比赛ID或房间码]` 通过 N4 上报，直播地址必须为 `http://` 或 `https://` 且不含空白字符；目标省略时使用自己最新开始的自定义房间，房间目标需校验归属并通过 O6 解析 `match_id`。
- `live-url [比赛ID或房间码]` 通过 N7 查询，未上报、未开播或比赛无效时返回明确中文提示；直播地址不做本地持久化。
- `player`、`rank` 使用 R10，`ranks` 使用 R11 附带段位 PNG 图片；图片获取失败（400/403/404/500、非 PNG）不影响文字摘要输出。
- 房间创建时记录 `platform`、`selfId`、`channelId`、`guildId`、`ownerUserId`、`isDirect`；后台按 `roomResultPollInterval` 轮询 `started` 房间，经 O6 获取 `match_id`，经 N8 确认比赛结束后格式化结果并在创建房间的频道 @ 创建者推送一次，随后状态改为 `finished`，避免重复推送。N8 未返回完整结果（无玩家或无时长/获胜队伍）时不缓存为最终结果并继续等待。

### 4.4 当前实现状态

- **全部允许接口已实现（共 40 个）**：E1、H1、R9、N8 基础依赖；R1 为本地库 1 小时快照；R2 用于 `ranks`；R7、S1、S2 使用数据库短期缓存；M1/M3 和 A4、A6、A9、A12、A21、A25、A26、R6、R8 使用 `deadlock_snapshot` 每日快照；B2、B3、G6、G8 使用 `deadlock_asset` 静态缓存；L2 仅内存缓存 30 秒；K1–K4 成功后永久缓存到 `deadlock_crosshair` 并执行每周额度；O1–O6 为自定义房间专用接口；N4/N7 为直播地址接口；R10/R11 为段位图片接口；Q1 为更新日志接口。
- **指令映射**：`player`、`rank`、`ranks`、`bind`、`unbind`、`matches`、`match`、`hero-stats`、`leaderboard`、`rank-distribution`、`build-items`、`hero-builds`、`counters`、`lane-matchups`、`hero-rank`、`top-players`、`accolade`、`npc`、`seasons`、`api-status`、`enemies`、`mates`、`live-url`、`live-publish`、`crosshair-image`、`crosshair-decode`、`crosshair-encode`、`crosshair-preview`、`crosshair-presets`、`room-create`、`room-info`、`room-ready`、`room-unready`、`room-start`、`room-leave`、`help`。已删除 `hero` 指令及 `dl.*`/`deadlock.*` 命名。
- **不开放**：H7 及其它未列入允许清单的接口；除 O1–O5 和 N4 外的所有 POST/PUT/DELETE。
- 运行时代码通过 `src/policy.ts` 的编号白名单校验请求，未登记编号会被拒绝；仅 O1–O5 和 N4 允许 POST，其余允许接口为 GET。
- PostgreSQL 配置由独立 `@koishijs/plugin-database-postgres` 插件提供，本插件只通过 `ctx.database` 使用数据库。

## 5. 指令与输出要求

1. 指令展示不带 `/`：帮助标题、用法、示例、错误提示均写 `help`、`help player`、`player 76561199741257120`、`matches -n 3 76561199741257120` 这类形式，不使用 `dl.` 或 `deadlock.` 前缀。所有已注册命令（含后续新增命令）在输入时兼容开头加一个 `/`，例如 `/help` 与 `help` 等价；统一由 attach 前置解析处理，未识别的 `/xxx` 返回“未找到指令”提示。
2. 不直接返回 API 原始响应、原始字段名、内部 ID 或枚举值；所有输出由插件格式化层生成中文业务摘要。
3. 每条回复应有明确标题，字段精炼，空值使用统一占位符，列表类结果限制条数或分页。
4. 缓存数据在输出中标注更新时间（如 `数据更新于 2026-12-20`），避免用户误认为是实时结果。
5. 接口失败时给出简短中文原因（参数错误、未找到、限流、服务繁忙、超时等），不把堆栈、API Key、内部路径返回给用户。
6. 回复长度遵循 QQ 消息限制，沿用现有自动分段机制。

## 6. 数据更新规范

### 6.1 时间基准

- 自然日统一按 **Asia/Shanghai** 计算，日键格式为 `YYYY-MM-DD`。
- 所有数据库时间保存为本地时间戳或 UTC 时间戳并在展示时转换，不依赖服务器默认时区。

### 6.2 缓存分层

| 层级 | 数据特征 | 代表接口 | 存储 | 更新规则 |
| --- | --- | --- | --- | --- |
| S1 静态资产 | 版本内基本不变 | B2、B3、G6、G8，以及既有 E1、H1 | Koishi 本地数据库 `deadlock_asset` | 默认 TTL 24 小时；可随客户端版本变化失效；请求时发现过期只刷新一次 |
| S2 每日快照 | 汇总统计、榜单，时效性不强 | A4、A6、A9、A12、A21、A25、A26、M1、M3、R6、R8 | 本地数据库快照表（新增 `deadlock_snapshot`） | 每个数据键每自然日最多刷新一次；当天后续请求只读库 |
| S3 短期快照 | 玩家聚合数据，变化较慢 | R1 | 本地数据库快照表 | TTL 1 小时；失败可回退 24 小时内旧数据 |
| S4 动态数据 | 段位、比赛历史、Steam 资料等 | R2、R7、S1、S2、既有 R9 | 本地数据库短期快照 | TTL 60–300 秒并合并在途请求；超过 7 天的记录在清理时删除 |
| S5 不可变数据 | 完整比赛元数据 | 既有 N8 | 本地数据库 `deadlock_match` | 含玩家数据时缓存；后台结果轮询要求包含时长或获胜队伍等结束信息时才视为最终结果 |
| S6 实时状态 | 服务健康 | L2 | 仅进程内短缓存 | 最多 30 秒，不做数据库持久化 |
| S7 用户数据 | QQ 用户与 Steam 绑定、房间状态 | 无外部缓存 | 本地数据库 `deadlock_binding`、`deadlock_room` | 按 `platform:userId` 隔离；未开始房间 15 分钟惰性过期；已开始房间由后台轮询结果，结束后标记 `finished` 并保留记录 |
| S8 准星缓存 | 准星设置、分享码、PNG 图片 | K1–K4 | 本地数据库 `deadlock_crosshair` | 首次成功后永久保存；解码/编码/图片按输入和参数生成键，后续请求不再调用 API |
| S9 准星额度 | 普通用户每周调用次数 | 无外部接口 | 本地数据库 `deadlock_crosshair_usage` | 按 `platform:userId` + 北京时间自然周记录；默认每周 10 次，管理员豁免 |
| S10 实时扩展 | 直播地址与段位图片 | N4、N7、R10、R11 | 仅进程内短缓存 | 直播 URL 不持久化；段位图片内存缓存 5 分钟，失败文字降级 |

### 6.3 排行榜每日更新规则

排行榜数据（M1、M3）必须存入本地数据库，禁止每次查询直接请求 API：

1. **数据键**：M1 使用 `leaderboard:{region}`；M3 使用 `leaderboard:{region}:{hero_id}`。
2. **每日一次**：每个数据键在每个自然日最多向外部 API 发起一次刷新请求，无论成功或失败都记录当日已尝试，不在当天自动重试。
3. **读取流程**：收到查询先读数据库；若已有当日快照直接返回；若没有则尝试刷新一次并写库后返回；若刷新失败则返回最近一次旧快照，并标明更新时间；没有旧快照时提示“排行榜数据暂不可用”。
4. **并发合并**：同一数据键的并发查询共享同一个刷新 Promise，避免同时发起多次请求。
5. **人工刷新**：只允许管理员通过运维手段清理指定快照，不在普通用户指令中提供刷新入口。
6. **输出标注**：排行榜输出包含数据日期，如 `数据日期：2026-12-20`。

### 6.4 每日及长期快照的刷新流程

1. 用接口编号、规范化后的查询参数和语言生成缓存键，例如 `analytics:hero-counter:hero_id=1&min_unix_timestamp=...:schinese`。指令只开放固定筛选维度，不接受任意参数拼接。
2. 读库命中且未过期：直接格式化返回，不请求 API。
3. 未命中或过期：同一缓存键只允许一个刷新任务；请求成功后写入数据、`updated_at` 和 `refresh_date`，再返回结果。
4. 刷新失败：缓存层记录 `refresh_date = 今日` 防止当天重复调用；有旧快照则按旧快照返回并标注日期，没有旧快照则返回简短错误提示。
5. 进程重启不清空数据库快照；仅内存缓存和未完成任务丢失。
6. 缓存中保存经过校验的响应数据，不保存 API Key、请求头或用户隐私信息；对外输出仍必须经过格式化层。

### 6.5 建议的数据库记录结构

新增通用快照表 `deadlock_snapshot`，至少包含：

| 字段 | 含义 |
| --- | --- |
| `key` | 缓存键，主键 |
| `data` | 经过校验的 JSON 快照 |
| `updated_at` | 最近一次成功更新时间 |
| `refresh_date` | 最近一次刷新尝试的日期（Asia/Shanghai） |
| `status` | 最近一次刷新结果，如 `ok`、`error` |
| `last_error` | 最近一次失败的简短原因，仅内部使用 |

既有 `deadlock_asset` 和 `deadlock_match` 继续用于静态资产和完整比赛元数据。

## 7. 安全与审计要求

- API Key 只通过服务端 `X-API-KEY` 请求头发送，不写入日志、数据库快照或用户回复；优先用环境变量配置。
- 除自定义房间模块与直播上报白名单指令外，禁止把 SQL、Demo 查询、GraphQL、Protobuf 接口暴露为自然语言参数或普通指令参数。自定义房间必须保持参数白名单、归属校验、限额和冷却，不开放回调地址/密钥和作弊参数；N4 直播上报必须校验 URL 协议、长度、比赛 ID 和房间归属，仅发送白名单字段。
- QQ 绑定信息仅按 `platform:userId` 存储和读取，不跨用户查询；`bind` 输出中的用户标识仅用于本人查看和配置管理员白名单，不写入日志或 API 请求。
- 对 A21、A19 等标注“可能变化/实验性”的接口，适配层必须做字段校验；字段缺失或类型变化时降级提示，不能导致指令异常。
- 记录缓存刷新失败和限流日志，日志中不包含凭据；遇到 429、503、504 时遵循 `Retry-After`，不在指令中长时间等待或反复重试。
- 每次新增或调整开放接口，都应更新本规范中的允许清单和缓存层级。

## 8. 已确认决策与实施状态

1. `H7` 无对应接口，按 `H1` 处理；H1 保留为段位基础资产，不新增公开指令。
2. E1、H1、R9、N8 保留为既有基础依赖；`hero` 指令已删除，E1 只用于英雄名映射。
3. 时区固定为 **Asia/Shanghai**；每日快照采用“当天首次查询时惰性刷新”，每个数据键每自然日最多一次外部请求，失败当天不重试。
4. 排行榜 M1/M3、A4/A6/A9/A12/A21/A25/A26/R6/R8 为本地数据库每日快照；R1 为 1 小时快照；R2、R7、S1、S2 使用数据库短期缓存；L2 仅内存缓存 30 秒；B2/B3/G6/G8 使用静态资产缓存。
5. 动态缓存 TTL 采用代码常量：R2/R7/S2/R9 为 60 秒，S1 为 5 分钟，L2 为 30 秒，不新增插件配置项。
6. 指令使用顶层短名，不保留 `dl.*` 或 `deadlock.*` 前缀；帮助与文档中的机器人指令不带 `/`。
7. 数据库默认为 SQLite（`database-sqlite`，数据文件 `data/koishi.db`），无需 PostgreSQL；PostgreSQL 作为可选项，由独立 `database-postgres` 插件配置，官方字段为 `host`、`port`、`user`、`password`、`database`。插件只通过 `ctx.database` 访问数据库，两种数据库均支持上述七张表。
8. A21 字段可能变化，适配层校验失败时提示“统计暂不可用”，不把无效数据写入快照。
9. v1.3 新增准星模块：K1–K4 四个 GET 接口分别对应 `crosshair-image`、`crosshair-decode`、`crosshair-encode`、`crosshair-preview`；不缓存，图片依赖适配器发送能力，失败时文字降级。
10. v1.3 新增自定义房间模块：仅对 O1–O5 的 POST 和 O6 的 GET 放行，作为“全部 POST 禁止”的唯一例外；普通用户需绑定 Steam 并受数量/冷却限制，管理员 `roomAdmins` 白名单无限制；仅操作自己名下房间，不暴露回调与作弊参数。
11. 用户绑定和房间状态分别存于 `deadlock_binding`、`deadlock_room`，与快照缓存分离；所有指令保持顶层短名且展示不带 `/`。
12. v1.4 准星结果（设置、分享码、PNG）首次成功后保存到本地数据库 `deadlock_crosshair`，后续相同请求优先读取本地缓存，不再请求 API。
13. 普通用户每个自然周（Asia/Shanghai 周一 00:00 重置）最多调用准星转换指令 10 次，默认由 `crosshairWeeklyLimit` 控制；管理员白名单 `roomAdmins` 豁免；额度记录存于 `deadlock_crosshair_usage`。
14. 内置用户提供的 4 个准星分享码，通过 `crosshair-presets` 查看；编号 1–4 可用于 `crosshair-decode` 和 `crosshair-image`；查看内置列表和分享码不消耗额度。
15. v1.5 新增直播地址接口：N4 上报（仅 HTTP/HTTPS 链接、数组请求体、白名单字段）和 N7 查询，分别对应 `live-publish` 与 `live-url`；自定义房间可通过 O6 解析比赛 ID 后上报或查询。
16. v1.5 段位查询附带段位图片：`player`、`rank` 使用 R10，`ranks` 使用 R11；图片失败或适配器不支持时降级为文字摘要。
17. v1.5 自定义比赛结束后自动推送结果：房间记录保存平台、机器人、频道、创建者信息；后台轮询 O6 与 N8，结束后在创建房间频道 @ 创建者并输出中文结果摘要，状态改为 `finished` 且只推送一次。
