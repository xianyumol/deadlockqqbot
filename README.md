# koishi-plugin-deadlock

用于 Koishi QQ 机器人的 Deadlock 数据查询插件。支持玩家资料、段位与段位图片、近期比赛、单场详情、英雄统计、构筑与对位分析、赛季、NPC、荣誉、玩家关系、排行榜和比赛直播地址，并提供 QQ 用户独立的 Steam 账户绑定、准星 Crosshair 工具和自定义房间管理（比赛结束后自动推送结果并 @ 创建者），使用 Koishi 数据库服务持久化低时效性数据和用户绑定/房间状态。

> 数据源为 [Deadlock API](https://api.deadlock-api.com/docs#description/introduction)。该服务在其文档中声明为社区项目，不受 Valve 认可；比赛数据可能存在延迟。

## 环境与安装

- Node.js 20 或更高版本
- Koishi 4.18.x
- 已配置并正常工作的 Koishi QQ 官方适配器
- `@koishijs/plugin-http`
- SQLite 数据库插件 `@koishijs/plugin-database-sqlite`（Koishi 默认模板通常已自带；无需安装 PostgreSQL）

在本插件目录构建：

```bash
npm install
npm run build
```

在你的 Koishi 应用目录安装本地插件、HTTP 服务和 SQLite 适配器：

```bash
npm install /path/to/koishi-plugin-deadlock
npm install @koishijs/plugin-http @koishijs/plugin-database-sqlite
```

依赖仅从 npm registry 安装。如果网络工具要求从 GitHub 下载 Koishi SDK，请先暂停并自行处理网络访问，不要改用来源不明的镜像或包。

## 配置

默认只需要 `http`、`database-sqlite` 和 `deadlock` 三个插件段。将 [`koishi.example.yml`](./koishi.example.yml) 合并到现有 Koishi 应用的 `koishi.yml`：

```yaml
plugins:
  http: {}

  database-sqlite:
    path: data/koishi.db

  deadlock:
    apiKey: ${{ env.DEADLOCK_API_KEY }}
    baseUrl: https://api.deadlock-api.com
    language: schinese
    timeout: 10000
    defaultMatchCount: 5
    maxMatchCount: 10
    assetCacheTtl: 86400000
    maxMessageLength: 400
    roomAdmins: []
    roomCreateCooldown: 300000
    roomMaxActive: 1
    roomResultPollInterval: 15000
    crosshairWeeklyLimit: 10
    outputCensorEnabled: true
    outputCensorWordFile: data/sensitive-words.json
    outputCensorShowMatches: true
    outputCensorAutoWhitelist: true
    outputCensorWhitelist: []
    outputCensorWhitelistPatterns: []
```

在 Koishi 应用目录的 `.env` 或运行环境中设置：

```dotenv
DEADLOCK_API_KEY=你的_Deadlock_API_Key
```

也可以直接在 `koishi.yml` 中填写字符串。`role('secret')` 只会在控制台隐藏 API Key，不会加密配置文件，请勿提交真实凭据。

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `apiKey` | 空 | Deadlock API Key；通过 `X-API-KEY` 请求头发送，建议填写以获得更高限额 |
| `outputMode` | `image` | 图片模式优先发送数据卡片和帮助图片，选择 `text` 可切换为文字模式。绑定和房间管理提示使用文字 |
| `commandCooldownSeconds` | 15 | 同一用户重复执行同一指令和查询目标的冷却秒数，0 关闭 |
| `commandLimitWindowMinutes` | 1 | 每位用户的滚动次数统计窗口，单位分钟 |
| `commandLimitCount` | 10 | 每个窗口内每位用户最多执行的指令次数，0 关闭。现有 `roomAdmins` 名单豁免这两项限制 |
| `autoAcceptFriends` | 关闭 | 自动接受收到的好友申请，需要适配器支持请求事件和处理接口 |
| `autoAcceptGroupInvites` | 关闭 | 自动接受邀请机器人加入群组的请求，需要适配器支持 |
| `更新PollMinutes` / `patch` | 10 | 检查游戏更新的间隔，单位分钟 |
| `更新PushEnabled` / `patch` | 开启 | 向所在 OneBot 群发送游戏更新 |
| `更新ExcludedGroups` / `patch` | 空 | 排除游戏更新的群号，每项一个 |
| `更新PushTargets` / `patch` | 空 | 兼容其他平台的额外推送目标，格式 `平台:机器人ID:频道ID`。OneBot 自动获取群列表 |
| `botUpdateEnabled` | 开启 | 部署到新 Git 提交后向所在群发送更新说明 |
| `botUpdateExcludedGroups` | 空 | 排除机器人通报的群号 |
| `群发ExcludedGroups` / `broadcast` | 空 | 排除管理员群发的群号 |
| `uapiKey` | 空 | 在 Koishi 的 deadlock 插件配置中填写 UApi 平台密钥，无需加 Bearer 前缀。留空时头像显示昵称首字 |
| `baseUrl` | `https://api.deadlock-api.com` | API 服务地址 |
| `language` | `schinese` | 英雄、段位资产语言 |
| `timeout` | `10000` | 单次请求超时，毫秒 |
| `defaultMatchCount` | `5` | 近期比赛默认条数；实际取其与 `maxMatchCount` 的较小值 |
| `maxMatchCount` | `10` | 近期比赛最大条数，Schema 允许 1–20 |
| `assetCacheTtl` | `86400000` | 数据库英雄/段位缓存有效期，毫秒，默认 24 小时 |
| `maxMessageLength` | `400` | 单条回复的最大字符数，超出时自动分段（最多 4 段）；QQ 群聊对消息长度有限制 |
| `roomAdmins` | `[]` | 管理员标识列表，匹配 `platform:userId` 或 `userId`；管理员无需绑定 Steam，不受房间数量和创建冷却限制，也不受准星每周调用次数限制。QQ 官方适配器的 `userId` 通常是平台 openid，不是真实 QQ 号，可在 `bind` 输出中查看自己的标识 |
| `roomCreateCooldown` | `300000` | 普通用户创建自定义房间的冷却时间（毫秒），默认 5 分钟；管理员不受限制 |
| `roomMaxActive` | `1` | 普通用户同时可保留的有效自定义房间数量上限；管理员不受限制 |
| `roomResultPollInterval` | `15000` | 自定义比赛开始后轮询对局 ID 和比赛结果的间隔（毫秒），Schema 允许 100–600000；比赛结束后自动在创建房间的频道输出结果并 @ 创建者 |
| `crosshairWeeklyLimit` | `10` | 普通用户每个自然周（周一 00:00 北京时间重置）可调用准星转换指令的次数；管理员白名单不受限制 |
| `outputCensorEnabled` | `true` | 出站违禁词检测总开关；设为 `false` 时不加载词库，也不注册 `before-send` 过滤器 |
| `outputCensorWordFile` | `data/sensitive-words.json` | 出站违禁词词库 JSON 文件路径（字符串数组），相对 Koishi 应用目录。设为空字符串可禁用。插件启动时构建 Aho–Corasick 自动机，将每个命中的字符替换为 `*`，保留其余内容 |
| `outputCensorShowMatches` | `true` | 在控制台记录原始消息和去重后的命中词条。设为 `false` 时，控制台只记录通用提示 |
| `outputCensorAutoWhitelist` | `true` | 自动扫描插件自身编译代码，将代码中编写的静态文案字面量加入可信片段白名单；仅当命中的违禁词完整落在这些静态片段内时豁免，其余动态数据和用户输入仍严格过滤 |
| `outputCensorWhitelist` | `[]` | 精确白名单：字符串数组，整条纯文本消息与某一项完全相等时无条件放行；不做包含、去空白或通配匹配 |
| `outputCensorWhitelistPatterns` | `[]` | 正则白名单：正则表达式源码数组，对整条消息完整匹配（自动锚定 `^(?:...)$` 并启用 `s` 标志）时无条件放行；非法表达式启动时警告并忽略 |

### 数据库选择

插件只通过 Koishi 的 `ctx.database` 读写数据，不依赖 PostgreSQL 专有功能，**默认推荐直接使用 SQLite**：

```yaml
database-sqlite:
  path: data/koishi.db
```

- 无需安装和启动 PostgreSQL 服务；数据保存在 Koishi 应用目录的 `data/koishi.db` 文件中，备份时复制该文件即可。
- 首次启动会自动创建 `deadlock_asset`、`deadlock_match`、`deadlock_snapshot`、`deadlock_binding`、`deadlock_room`、`deadlock_crosshair`、`deadlock_crosshair_usage` 七张表，无需手动建表。
- 适合单个机器人进程的常规使用；如果将来需要多个机器人进程共享同一个数据库，再考虑切换 PostgreSQL。

PostgreSQL 是**可选项**，不是运行插件的必需条件。它的连接配置由 Koishi 官方 `@koishijs/plugin-database-postgres` 独立插件管理，不属于 `deadlock` 插件配置。该插件的官方配置字段为：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `host` | `localhost` | PostgreSQL 主机 |
| `port` | `5432` | PostgreSQL 端口 |
| `user` | `root` | 用户名（不是 `username`） |
| `password` | 无 | 密码，建议使用 `${{ env.POSTGRES_PASSWORD }}` |
| `database` | 必填 | 数据库名 |

如果以后确实要使用 PostgreSQL：安装并启用 `database-postgres`，同时禁用 `database-sqlite`（在配置键前加 `~`），避免同时提供多个数据库服务。驱动默认使用 `public` schema；`ssl`、`schema` 不是该插件的配置表单字段。开发环境 `koishi.yml` 中默认启用 SQLite，`~database-postgres` 只是禁用的可选模板。

## 指令

带编号的数字支持直接复制。查询后 5 分钟内，私聊直接回复编号，群聊请 @机器人 再回复编号。机器人只发送该号码的纯文本。同一会话的下一条指令会替换原来的编号。战绩列表沿用行号，战报中 1 为比赛 ID，后续编号对应双方玩家的 SteamID3。帮助菜单和出装方案仍使用各自的序号。自动推送的约战结果由房主回复编号。

QQ 群聊中请先 @机器人，再输入指令或帮助菜单的分类序号。私聊可以直接发送指令或分类序号。所有业务指令都使用顶层短名（例如 `help`、`player 76561199741257120`）。

为兼容习惯输入，所有已注册命令（包括后续新增命令和别名）都支持在指令名前加一个 `/`，例如 `/help` 与 `help`、`/player 76561199741257120` 与 `player 76561199741257120` 行为完全一致；参数、选项和匹配优先级保持不变。若 `/xxx` 不对应任何已注册命令，会明确回复“未找到指令”并提示输入 `help` 查看帮助。

| 指令 | 说明 |
| --- | --- |
| `帮助 [指令]` / `help` | 显示分类菜单（回复序号弹出二级指令菜单）；带指令名查看单条用法 |
| `绑定 [玩家]` / `bind` | 绑定或查看本人 Steam 账户；不带参数时显示当前绑定和用户标识 |
| `解绑` / `unbind` | 解除本人 Steam 账户绑定 |
| `查询 [玩家]` / `player` | 昵称、段位、近 30 天场次、胜率和爆头率。图片模式还展示头像、段位徽章、常用英雄、最近排位及该场荣誉、最常组队好友。省略玩家时查询本人绑定账户 |
| `段位 [玩家]` / `rank` | 图片模式下是 `player` 的兼容别名。文字模式下分条发送段位摘要、最近排位和常用英雄 |
| `批量查询 [玩家1,玩家2]` / `ranks` | 一次查询最多 5 名玩家的段位，图片模式下附带平均段位徽章。省略参数时查询本人绑定账户 |
| `战绩 [-n 数量] [玩家]` / `matches` | 近期比赛的胜负、英雄、KDA、时长、净资产和排位变化；省略玩家时使用绑定账户 |
| `比赛 比赛ID` / `match` | 按阵营查看昵称、SteamID3、英雄、击杀/死亡/助攻、玩家伤害、目标伤害、治疗、净资产和终局出装。图片右侧另列英雄技能 |
| `回放 比赛ID` / `demo` | 返回可复制的 Valve 回放下载地址。也可用 `比赛回放` 或 `录像` |
| `比赛分析 比赛ID` / `match-analysis` | [经济曲线和队内贡献](docs/previews/analysis.jpg)，仅用双方全员都有经济数据的时刻 |
| `英雄分析 阿紫` / `hero-analysis` | [出场情况、优势和劣势对位、常购道具](docs/previews/hero.jpg) |
| `推荐出装 阿紫 [序号]` / `guide` | 默认展开[第 1 套完整出装](docs/previews/guide.jpg)。发送 `推荐出装 阿紫 2` 查看[第 2 套](docs/previews/guide-2.jpg)，也可在 5 分钟内直接回复序号。群聊仍需 @机器人。`技能加点` 共用此功能 |
| `道具详情 秘术爆发` / `item` | [价格、属性、效果与合成路线](docs/previews/item.jpg)，支持战报和攻略里的中文装备名 |
| `版本强度` / `meta` | [胜率前十与环境变化](docs/previews/meta.jpg)，用最新游戏公告估算版本起点，和此前等长的时间段对比 |
| `实力对比 玩家A 玩家B` / `compare` | 两人的段位、综合胜率、爆头率、近期胜率与 KDA。昵称含空格时用英文双引号包住 |
| `近期状态 [玩家]` / `form` | 取最近 20 场有胜负的对局，比较最近和此前各至多 5 场，省略玩家时查本人 |
| `游戏更新 [页码]` / `patch` | 最新 Deadlock 游戏补丁和中文翻译，保留 `更新` 别名 |
| `查询机器人更新` / `bot-update` | 部署包中最近六条公开 Git 更新。别名有 `机器人更新`、`更新日志` |
| `常用英雄 [玩家]` / `hero-stats` | 场次最多的 5 名英雄及胜率、场均 KDA；省略玩家时使用绑定账户 |
| `排行榜 [地区] [--hero 英雄名]` / `leaderboard` | 每天更新的地区或英雄排行榜前 10 名 |
| `段位分布` / `rank-distribution` | 各段位对局数和独立玩家数 |
| `圣诞物品 [筛选条件]` / `christmas` | [圣诞图鉴](docs/previews/christmas.jpg) 按武器、活力、元灵分组，另列关联形态。多个条件用空格隔开，例如 `圣诞物品 武器 800`、`圣诞物品 元灵 主动 四阶` 或 `圣诞物品 雪橇`。名称为中文暂译，图鉴不代表当前商店库存。 |
| `出装 [英雄名]` / `build-items` | 常用道具前 5 名，显示中文名、图标和构筑数量 |
| `英雄构筑 [英雄名]` / `hero-builds` | 英雄构筑表现前 5 |
| `英雄对位 [--enemy 英雄名] 英雄名` / `counters` | 英雄对位、克制数据前 5 |
| `对线组合 --enemy 敌方1,敌方2 [--lane 分路] 我方1,我方2` / `lane-matchups` | 双人路对线组合数据 |
| `英雄榜 [指标]` / `hero-rank` | 英雄指标榜单前 10，默认胜率 |
| `玩家榜 [--hero 英雄名] [指标]` / `top-players` | 玩家指标榜单前 10，默认段位 |
| `荣誉 名称或ID` / `accolade` | 荣誉名称、说明、统计项和阈值类型 |
| `野怪 [-p 页码] [名称]` / `npc` | NPC、野怪和首领列表或单个单位资料 |
| `赛季` / `seasons` | 排位赛季类型、要求和时间区间 |
| `接口状态` / `api-status` | Deadlock API 各服务状态 |
| `admins` 或 `管理员` | 显示 `roomAdmins` 配置的机器人管理员标识 |
| `broadcast 公告内容` 或 `群发 公告内容` | 限机器人管理员使用，立即向机器人所在且允许接收的群发送公告 |
| `对手 [玩家]` / `enemies` | 交手次数最多的 5 名对手；省略玩家时使用绑定账户 |
| `队友 [--party] [玩家]` / `mates` | 同队次数最多的 5 名队友；省略玩家时使用绑定账户 |
| `准星图片 [--height 高度] [--scale 倍率] 准星码` / `crosshair-image` | 将准星分享码或内置准星编号渲染为 PNG 图片 |
| `准星解码 准星码` / `crosshair-decode` | 将准星分享码或内置准星编号解码为中文设置摘要 |
| `准星生成 [键=值 ...]` / `crosshair-encode` | 将准星设置编码为分享码 |
| `准星预览 [--height 高度] [--scale 倍率] [键=值 ...]` / `crosshair-preview` | 将准星设置渲染为 PNG 预览图 |
| `内置准星 [编号]` / `crosshair-presets` | 查看内置准星列表或完整分享码 |
| `创建房间 [--region 地区] [--mode 模式] [--min-roster 人数] [--public] [--random-lanes]` / `room-create` | 创建自定义比赛房间 |
| `房间信息 [房间码]` / `room-info` | 查看自己的自定义房间和对局 ID |
| `准备 [房间码]` / `room-ready` | 让房间 Bot 准备 |
| `取消准备 [房间码]` / `room-unready` | 取消房间 Bot 准备 |
| `开始比赛 [房间码]` / `room-start` | 开始自定义房间比赛、尝试获取对局 ID，并在结束后自动推送结果并 @ 创建者 |
| `关闭房间 [房间码]` / `room-leave` | 让房间 Bot 提前离开房间 |
| `比赛直播 [比赛ID或房间码]` / `live-url` | 查询比赛直播观看地址；省略时使用自己最新开始的自定义房间 |
| `上报直播 <直播地址> [比赛ID或房间码]` / `live-publish` | 为比赛上报直播观看地址（记录保留 1 小时）；省略目标时使用自己的自定义房间 |

带空格昵称可使用引号；涉及文本参数的选项建议写在参数前，例如：

```text
player 76561199741257120
player "纽约的阿紫本人"
ranks 76561199741257120
matches -n 3 76561199741257120
leaderboard Asia --hero 亚伯拉姆斯
counters --enemy 黑爪 亚伯拉姆斯
lane-matchups --enemy 黑爪,暗影 亚伯拉姆斯,奇点
top-players --hero 亚伯拉姆斯 胜率
```

玩家标识支持 SteamID3、SteamID64、`[U:1:账号ID]` 以及 `https://steamcommunity.com/profiles/<SteamID64>/` 形式的 Steam 社区个人资料链接（会自动转换为对应的 SteamID64 / 账号 ID）。昵称不唯一时，插件会列出候选 SteamID3，不会任意选择一名玩家。

### QQ 账户绑定

每个用户按 `platform:userId` 独立保存 Steam 绑定，互不影响。QQ 官方适配器中该标识通常是平台 openid，而不是真实 QQ 号；同一机器人下保持稳定，切换机器人或平台后需要重新绑定。

```text
bind 76561199741257120
bind
player
rank
matches -n 3
hero-stats
unbind
```

- `bind 玩家`：支持 SteamID3、SteamID64、`[U:1:账号ID]`、Steam 社区个人资料链接或昵称；重名时列出候选，不会保存。
- `bind`：查看当前绑定和用户标识；用户标识可填入 `roomAdmins`。
- 未指定玩家的 `player`、`rank`、`ranks`、`matches`、`hero-stats`、`enemies`、`mates` 默认查询本人绑定账户；显式填写玩家时始终优先使用填写的玩家。
- 解除绑定使用 `unbind`。

### 准星 Crosshair

准星模块提供五个顶层指令，并内置 4 个可编号引用的准星分享码：

```text
crosshair-presets
crosshair-decode 1
crosshair-image 1
crosshair-encode dot_size=4 color_r=255 color_g=0 color_b=0
crosshair-preview --height 1080 --scale 2 dot_size=4 pip_gap=6
```

- 设置项使用 `key=value`，空格、分号或逗号分隔；支持 `dot_size`、`dot_opacity`、`dot_outline_border`、`dot_outline_gap`、`dot_outline_opacity`、`pip_width`、`pip_height`、`pip_gap`、`pip_gap_static`、`pip_opacity`、`pip_outline_border`、`pip_outline_gap`、`pip_outline_opacity`、`color_r/g/b`、`outline_color_r/g/b`、`themed`。省略项使用游戏默认值。
- 颜色取值为 0–255，不透明度为 0–1，布尔值可用 `true/false` 或 `开/关`。
- 内置准星编号为 1–4，可直接用于 `crosshair-decode 1`、`crosshair-image 1`；`crosshair-presets` 查看列表，`crosshair-presets 1` 查看完整分享码（查看列表和分享码不消耗调用额度）。
- **本地缓存**：解码结果、编码分享码和 PNG 图片在首次成功后永久写入本地数据库 `deadlock_crosshair`，后续相同请求直接读取本地缓存，不再调用 Deadlock API；图片缓存按屏幕高度和倍率区分。
- **每周额度**：普通用户每个自然周（周一 00:00 按北京时间重置）最多调用准星转换指令 10 次，由 `crosshairWeeklyLimit` 配置；每次通过输入校验的 `crosshair-image`、`crosshair-decode`、`crosshair-encode`、`crosshair-preview` 调用计 1 次（命中本地缓存也计次）。达到上限后本周内拒绝，管理员白名单 `roomAdmins` 不受限制。额度记录保存在 `deadlock_crosshair_usage`。
- `crosshair-image` 和 `crosshair-preview` 会发送 PNG 图片，依赖当前机器人适配器的图片发送/媒体上传能力；失败时会返回文字提示。遇到 API 400（准星码或设置无效）不会消耗调用额度。
- 屏幕高度范围 480–4320，倍率范围 1–16，选项写在准星码或设置参数前。

### 自定义房间

自定义房间模块通过 Deadlock API 的 Bot 账号创建并管理房间，房间在创建 15 分钟后由 API 自动关闭。可以直接按示例使用：

```text
# 1. 创建房间（三种写法任选）
room-create
room-create --region 新加坡 --mode normal --min-roster 8
room-create --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes

# 2. 查看房间信息（地区、模式、最低人数、公开/随机分路、有效期、对局 ID）
room-info
room-info CODE1

# 3. 管理房间
room-ready
room-unready
room-start
room-leave
```

- `room-create` 创建成功后会输出房间码、地区、模式、最低人数、是否公开、是否随机分路、有效期，并直接给出下一步示例指令（`room-start CODE1`、`room-info CODE1`、`room-leave CODE1` 等）。
- `room-info` 详情会显示地区（中文名 + API 值）、模式（`normal` 普通模式 / `street_brawl` 街头乱斗）、最低人数、公开房间、随机分路、创建/结束时间、有效期和对局 ID；等待玩家或准备阶段还会列出可复制的操作示例。
- 没有房间记录时，`room-info` 会直接给出默认房、普通房、街头乱斗公开房的创建示例。
- `help 4` 的“自定义约战房间”分类也会附带常用示例指令。
- 普通用户必须先 `bind` 绑定 Steam 账户，默认最多同时保留 1 个有效房间（`roomMaxActive`），创建冷却默认 5 分钟（`roomCreateCooldown`）。
- 管理员白名单 `roomAdmins` 无需绑定 Steam，不受数量和冷却限制；仍只能操作自己创建的房间，并受 API 限流约束。匹配值为 `platform:userId` 或 `userId`，可在 `bind` 输出中查看自己的标识。
- 每个用户只能管理自己名下的房间；带房间码可指定自己的某个房间，但不会接受其他用户的内部房间 ID。
- 创建请求不开放回调地址、回调密钥、作弊开关等高级参数。地区支持新加坡、香港、日本、首尔、美西、美东、欧洲、澳洲、南美或 API 英文地区值；模式仅支持 `normal`（普通，默认）、`street_brawl`（街头乱斗）；最低人数 1–12。
- API 对房间接口有严格共享限流（创建/操作约每 IP 每小时 10 次、每 Key 每 30 分钟 100 次、全局每小时 1000 次）。插件无法绕过 API 限流，遇到 429 会提示按 `Retry-After` 稍后重试。
- `room-start` 成功后会尝试通过 O6 `GET /v1/matches/custom/{party_id}/match-id` 查询并保存对局 ID，稍后可用 `match 对局ID` 查询比赛详情；数据入库可能有延迟。
- **比赛结束自动推送**：创建房间时会保存平台、机器人、频道和创建者信息。后台按 `roomResultPollInterval` 轮询已开始房间：先用 O6 获取 `match_id`，再用 N8 读取比赛元数据；确认比赛结束后在创建房间的频道输出对局 ID、时长、获胜队伍和双方玩家数据，并 @ 房间创建者。每个房间只推送一次，推送成功后本地状态改为 `finished`；等待结果最长约 3 小时，过期后将不再轮询。
- **约战诊断**：服务器控制台会实时记录带有 `[约战]` 的操作、API 请求结果、轮询进度和适配器发送确认。用相同的 `room` 标识串起同一房间的记录。日志省略原始请求和回复、密钥及聊天账号标识。看到 `API 失败` 时查看接口编号和 HTTP 状态，看到 `发送结果失败` 时查看适配器错误码。`NO_MESSAGE_ID` 表示 Koishi 未返回发送确认，房间会继续等待重试。
- QQ 群聊中 @ 创建者优先使用适配器支持的 at 元素；官方 QQ 群适配器无法编码普通文本 at 元素时，会尝试使用带 `<qqbot-at-user>` 的 Markdown 消息，失败时降级为可见的 `@用户标识` 文本。
- `live-url` 通过 N7 查询直播地址；`live-publish` 通过 N4 上报直播地址（请求体为数组，只发送 `match_id`、`broadcast_url` 和可选 `lobby_id`），地址必须是 `http://` 或 `https://` 链接。上报记录由 API 保留 1 小时，比赛仍在进行时需要定期重新上报。

### 查询卡片与文字模式

预览使用匿名化或模拟数据，可查看 [街头乱斗](docs/previews/match.jpg)、[六人队战报](docs/previews/match-6v6.jpg)、[玩家档案](docs/previews/player.jpg)、[近期比赛](docs/previews/history.jpg) 和 [帮助菜单](docs/previews/help.jpg)。

- `match` 在有回合记录时显示分回合用时，其他比赛显示整场时长。金色和蓝色分别代表隐王和源祖。星芒标记队内最高值，死亡数不参与标记。缺少统计时保留横线。
- 终局装备按物品记录显示图标和中文名。缺少官方中文名时采用 scripts/item-names.zh.json 中的暂译，缺图的旧弹匣使用通用图标。统计时，排除已出售物品、重复记录和技能。装备下方的色条区分类别。四个圆形技能图标下的亮点表示升级次数，缺少升级记录时图标暗显。
- 圣诞图鉴、出装和战报共用 `GET /v1/assets/items/by-type/upgrade?language=schinese` 的数据。查询时按小时刷新，失败时优先读取七天内的快照，其次使用插件内置图鉴。圣诞分类依据图片资源目录，关联形态依据内部名称。活动物品下架后可查看标有“活动存档”的图鉴。
- 英雄、技能和装备图标取自 [Deadlock API](https://api.deadlock-api.com/docs) 的公开游戏资源。图集尚未收录的新装备会尝试读取 API 提供的图片，成功后在内存中缓存 24 小时。无图时保留中文名。装备名和数字免于敏感词替换，构筑标题、分组名和昵称仍按原规则过滤。开发者可执行 `node scripts/build-card-icons.mjs`，将更新后的 `assets/card-icons.json` 与 `assets/card-icons.webp` 一起提交。
- 发送 `战绩` 找到比赛 ID，输入 `回放 12345678`。默认只查 API 已收录的地址，`回放 --steam 12345678` 允许 API 尝试从 Steam 补查，会消耗回源额度。两种查询分别缓存 2 分钟。机器人检查匹配比赛 ID 的 Valve 地址，只请求文件响应头。404 或 410 时提示文件不可用，超时时附带待验证的地址。回放和直播链接使用文字发送。

- 旧配置升级后默认启用图片模式。服务器需有可用的中文字体和 `@napi-rs/canvas` 对应平台的原生依赖。渲染失败、内容超长或发送失败时自动返回文字。参数错误和绑定提示直接返回文字。
- 在 Koishi 控制台打开 deadlock 插件，填写 `uapiKey` 后保存即可使用 [UApi Steam 用户摘要](https://uapis.cn/docs/api-reference/get-game-steam-summary) 获取头像。插件按 [UApi 认证说明](https://uapis.cn/docs/api-reference/faq) 发送平台密钥。请勿将密钥写入示例文件或提交到 Git。
- 图片模式下，`player` 按使用场次展示前 5 名英雄。荣誉取自最近一场排位中该玩家的记录，接口未提供时显示“未知”。最常组队好友按 `mates --party` 的同队场次排序。Deadlock API 通过比赛开始时的 Steam 好友关系判断组队，结果为估算。
- `player` 使用 R10 获取段位徽章，`ranks` 使用 R11 获取平均段位徽章。单独缺少头像或徽章时继续发送其他可用数据。
- `查询`、`段位` 和 `实力对比` 的爆头率按 R1 的英雄强击率加权。公式为 Σ(`crit_shot_rate` × 英雄场次) ÷ 有强击率记录的总场次。此值无法直接反映逐发命中情况。
- 实战攻略按近 7 天 `hero-build-stats` 场次选择前 5 套，通过 `/v1/builds` 读取最新发布的装备分组与作者加点。每组展示完整条目，备选装备按需购买。`item-stats` 按所选构筑统计平均购买时间、购入胜率和出售比例。统计与构筑均缓存 1 小时。出售比例为 `sold / matches`。英雄高胜率参考独立使用近 7 天 `ability-order-stats`，完整 16 步路线至少 100 场，从最常用的 10 条中选取胜率最高且能识别图标的路线。只完成部分升级的比赛不计入该路线胜率。
- 版本统计使用 `analytics/hero-stats`，缓存 30 分钟。没有可用的公告时间时取最近 7 天。出场率按 6v6 每局 12 个英雄席位估算。对位使用单独的每日对位统计。

`help` 由本插件自行注册和实现，不依赖 Koishi 自带的 help 插件。应用 `koishi.yml` 中的内置 `help` 插件必须禁用（在对应配置键前加 `~`，例如 `~help:xxxx: {}`），否则会与自定义 `help` 指令同名冲突。

`帮助` 显示六个分类及各自的用途。5 分钟内回复序号或分类名可以查看对应指令，回复 `0` 关闭。也可用 `帮助 2` 或 `帮助 账户与绑定` 直接打开分类，用 `帮助 查询` 查看单条指令的用法和示例。默认用图片呈现首页、分类页和单条用法，文字模式或发图失败时显示完整文字。发送 `帮助 6` 可查看准星工具。

### 出站违禁词替换与白名单

- 已内置在 `deadlock` 插件中，不需要额外的插件条目；插件启动时从 `outputCensorWordFile` 指定的路径一次性加载 JSON 词库并构建 Aho–Corasick 自动机。
- 可通过 `outputCensorEnabled: false` 关闭整个检测；设为 `false` 时不会读取词库文件，也不会注册 `before-send` 过滤器。`outputCensorWordFile` 为空字符串同样会禁用过滤。
- 监听 `before-send`，仅处理 `typeof session.content === 'string'` 且全部元素为文本的纯文本出站消息（图片等含非文本元素的消息跳过，避免扫描 base64）。
- 命中词中的每个字符替换为一个 `*`，重叠部分只计算一次。查询图片、帮助图片和群发消息在生成图片或分段前执行替换。控制台默认记录命中词条和原始消息。将 `outputCensorShowMatches` 设为 `false` 可让控制台只记录通用提示。
- 命中词展示不会引入额外扫描：AC 自动机原本就会通过 `findAll` 一次性返回所有命中的 `start/end/word`（白名单覆盖判断也依赖这些命中），收集、去重和拼接命中词只与命中数量相关，复杂度为 O(k)，相比消息长度 n 的单次扫描可忽略。
- 词库不存在或格式无效时只输出简短警告并跳过过滤，不影响插件启动。

#### 白名单规则

1. **自动代码文案白名单（`outputCensorAutoWhitelist: true`，默认开启）**
   - 插件启动时递归扫描自身编译输出目录（部署后为插件 `lib/`，测试编译后为 `.test-dist/src/`），提取单引号/双引号字符串和模板字符串中的静态片段，跳过注释与正则字面量，并解码 `\n`、`\uXXXX` 等转义。
   - 保留所有长度至少 2 的非空白字面量（包括命令名、英文文案、URL 等 ASCII 代码文字），单字符仅保留非 ASCII 字符（如中文字符），空白字面量跳过，避免把单字母、数字和 ASCII 标点加入白名单。
   - 匹配规则为**片段级精确覆盖匹配**：先对整条原始消息运行 AC 自动机，只有每个命中的违禁词区间都完整落在可信静态片段出现位置内时才放行；只要任一命中区间包含任意非可信字符（模板插入的 API 数据、玩家昵称、用户输入等），该命中区间会被完整替换。
   - 因此机器人代码编写的固定文案（包括 `bind`、`unbind`、`player`、`live-publish` 等 ASCII 命令名和英文文案）即使命中词库也会被无条件放行；模板中插入的 API 数据、玩家昵称、用户输入等动态内容仍然严格过滤。整条消息若全部由可信片段组成则直接通过。
   - 帮助文本等输出中的 `<...>` 需要避免被 Koishi 当作元素解析；`help 2` 中的 `live-publish 直播地址 [比赛ID或房间码]` 已改为不使用尖括号，避免解析出额外的闭合标签导致未覆盖的代码文字。
2. **精确白名单（`outputCensorWhitelist`）**
   - 字符串数组；整条纯文本消息与其中任意一项**逐字符完全相等**时直接放行，不做包含、去首尾空白或通配匹配。
   - 适用于后台固定回复、公告等整条由管理员确认的内容；不要填写可能被用户原样复述的内容。
3. **正则白名单（`outputCensorWhitelistPatterns`）**
   - 正则表达式源码数组；对整条纯文本消息做**完整匹配**（内部编译为 `^(?:表达式)$` 并启用 `s` 标志，`.` 可匹配换行），命中时直接放行。
   - 非法表达式在启动时输出警告并被忽略，不会影响插件启动；由于会整条无条件放行，不要编写过于宽泛的模式（例如 `.*`）或包含用户可控输入的模式。

#### 优先级

纯文本消息进入 `before-send` 后的处理顺序：

1. 命中精确白名单或正则白名单 → 直接放行，不再扫描违禁词；
2. 用 AC 自动机扫描整条原始消息；
3. 若存在命中，检查每个命中区间是否完整落在自动白名单的可信静态片段内：全部覆盖则放行，包含非可信字符的命中区间参与替换；
4. 合并重叠区间，替换命中内容并记录日志，继续发送消息。

白名单内的内容保持原样。未显式配置为整条放行的消息中，只有机器人代码编写的静态片段被豁免，其余动态内容和用户输入仍按原规则严格校验。

## 缓存与限流

- 英雄、段位、荣誉、NPC、排位赛季等静态资产存入 `deadlock_asset`，按 `assetCacheTtl` 过期。
- 单场 metadata 在返回玩家数据后存入 `deadlock_match`，后续及重启后不再请求该场比赛；不完整响应不会缓存。
- **每日快照**：排行榜 M1/M3、段位分布 A4、出装物品 A6、英雄构筑 A9、英雄对位 A12、对线组合 A21、英雄榜单 A25、玩家榜单 A26、常遇对手 R6、常组队队友 R8 存入 `deadlock_snapshot`，按 Asia/Shanghai 自然日在当天首次查询时刷新；当天后续查询只读数据库并显示数据日期，刷新失败回退旧快照且当天不重试。
- 玩家常用英雄统计 R1 存入数据库快照，1 小时内直接复用；刷新失败可回退 24 小时内旧数据。
- 玩家段位、批量查询、近期比赛、玩家搜索和 Steam 资料使用 `deadlock_snapshot` 短期缓存，重启后可复用。Steam 资料有效期 5 分钟，其余为 1 分钟。旧查询记录在下次清理时回收，清理每天最多运行一次，保留最近 7 天写入的记录。API 状态只用 30 秒内存缓存。
- Steam 头像保存在 Koishi 数据目录的 `data/deadlock-cache/steam-avatars/`，按 SteamID64 各存一张 JPEG。30 天内直接复用，过期后有查询才刷新。刷新失败或暂未配置密钥时，有旧图就继续使用。头像缓存目录会被 Git 忽略。
- 查询卡片使用有效的结构化数据按需生成 PNG，发送后不保留整张图片文件。段位徽章继续使用 5 分钟内存缓存。准星工具仍使用自己的持久化缓存。
- 对线组合接口 A21 标注字段可能变化，适配层会校验字段，异常时提示统计暂不可用而不污染快照。
- 直播地址 N4/N7 属于实时数据，不做本地持久化缓存；QQ 用户绑定存入 `deadlock_binding`，按 `platform:userId` 隔离；自定义房间状态存入 `deadlock_room`，保留过期/关闭/已结束记录用于冷却、最近对局查询和比赛结果推送。两张表不参与 API 快照缓存。
- 准星解码设置、分享码和 PNG 图片成功生成后存入 `deadlock_crosshair` 并长期复用；普通用户每周调用次数记录在 `deadlock_crosshair_usage`。两张表不参与每日快照，也没有过期时间。
- 自定义房间接口和直播地址上报 N4 包含专用 POST 白名单，其他写接口仍被接口策略拒绝。
- 插件不会自动使用 `force_refetch` 或 Steam 强制刷新；429、503、504 会显示 `Retry-After`（如果 API 提供），不会在指令内长时间等待或反复重试。

### 更新日志与通知

- `patch` 每次先检查 Deadlock API 的 `/v2/patches`，按官方论坛和 Steam 更新源的发布时间取最新公告。内容未变时使用现有数据库中的译文，接口异常时显示缓存并提示本次检查失败。
- 配置已有的 `uapiKey` 后通过 UApi 智能翻译生成中文。长篇公告按段翻译并分页，使用 `patch 2` 等查看后续页。翻译不可用时显示原文，失败后至少间隔 30 分钟再尝试。
- LLBot 通过 OneBot 11 提供机器人所在群列表。首次运行记录当前游戏公告和机器人版本，后续自动发送更新，每类群发各有一份排除列表。管理员群发也使用群列表。已确认的自动通知按群记录在数据库中。
- 使用 `push-to-gitee.cmd` 时，更新说明留空或只输入空格会静默更新。部署脚本读取最近 50 条提交，合并发送上次部署以来手动填写的标题。上次版本超出记录范围时只检查最新提交。静默更新也会记录部署版本，重启后不会补发。
- 查询和自动推送沿用 `outputMode`，默认图片优先，失败后用文字。好友和群邀请开关独立设置。
- 自动接受功能需要适配器上报待审批事件。OneBot 上报好友申请时插件使用请求 `flag`。官方 QQ 适配器的 `friend-added` 和 `guild-added` 表示添加已经完成，无法用来审批。启动时控制台显示两个开关的实际状态，发生申请时记录适配器和处理结果。

## 部署到本地 Koishi 开发环境

插件目录中的部署脚本会把当前插件构建、打包并离线安装到本地 Koishi 开发环境，默认目标为 `koishi_dev_env/deadlockbotV1.0`。开发环境和常规单进程部署直接复用 SQLite 数据库文件即可，无需安装 PostgreSQL；只有在需要多个机器人进程共享数据库时再考虑切换 PostgreSQL。

```bash
npm run deploy:dev
```

部署后在前台启动开发机器人并查看日志：

```bash
npm run deploy:dev:start
```

指定其它 Koishi 项目目录：

```powershell
npm run deploy:dev -- E:\path\to\koishi-app
```

也可以设置环境变量后使用默认部署脚本（PowerShell 写法）：

```powershell
$env:KOISHI_DEV_DIR = "E:\path\to\koishi-app"
npm run deploy:dev
```

脚本会重新构建并生成 tarball，将插件安装到目标项目的 `node_modules/koishi-plugin-deadlock`，不修改目标的 `package.json` 和锁文件。首次部署时如果 `koishi.yml` 中没有 `deadlock` 配置，会在 `plugins` 下追加默认配置；已有配置不会被覆盖。脚本不会读取或输出 QQ 适配器凭据。

- 部署前先停止正在运行的开发机器人，重新部署后必须重启才会加载新代码。
- 目标 `koishi.yml` 必须禁用 Koishi 内置 `help` 插件；部署脚本检测到其仍启用时会拒绝部署并提示加 `~` 禁用。
- 在目标项目的 `.env` 中填写 `DEADLOCK_API_KEY` 后重启；脚本检测到该变量时会写入 `${{ env.DEADLOCK_API_KEY }}`，否则先以空 Key 运行。
- 这是写入 `node_modules` 的开发安装；目标项目以后重新安装依赖时可能移除插件，需要重新运行部署脚本。
- 安装过程使用 npm 的离线模式，不会自动从 GitHub 下载 SDK；需要重新安装插件自身依赖时仍应在插件目录手动执行 `npm install`。

部署完成后在 QQ 测试群验证：

```text
@机器人 help
@机器人 player 76561199741257120
@机器人 ranks 76561199741257120
@机器人 leaderboard
```

## 验证

```bash
npm run check
npm run build
npm test
```

测试使用内存数据库、本地 HTTP 服务和 Koishi mock，不访问真实 Deadlock API，也不需要真实 API Key 或外部数据库。

真实环境验收建议在 Koishi 测试群依次执行：

```text
@机器人 help
@机器人 bind 76561199741257120
@机器人 player
@机器人 ranks 76561199741257120
@机器人 hero-stats
@机器人 matches -n 3
@机器人 crosshair-presets
@机器人 crosshair-decode 1
@机器人 crosshair-encode dot_size=4 color_r=255 color_g=0 color_b=0
@机器人 crosshair-preview dot_size=4 pip_gap=6
@机器人 room-info
@机器人 live-url 12345678
@机器人 rank-distribution
```

QQ 官方机器人的连接、Intents、消息权限和被动回复窗口由现有适配器及 QQ 平台配置决定，本插件的 mock 测试无法覆盖这些平台行为。
