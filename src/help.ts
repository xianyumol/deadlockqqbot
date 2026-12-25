import { safe } from './format'

export interface HelpEntry {
  key: string
  title: string
  signature: string
  summary: string
  details: string[]
  examples: string[]
  lookup: string[]
}

export const HELP_ENTRIES: HelpEntry[] = [
  {
    key: 'help',
    title: '指令帮助',
    signature: 'help [指令]',
    summary: '查看全部指令或单条指令用法',
    details: ['不带参数列出全部指令；带指令名查看该指令的用法和示例，例如 help player。'],
    examples: ['help', 'help player'],
    lookup: ['help', '帮助'],
  },
  {
    key: 'patch',
    title: '游戏更新',
    signature: 'patch [页码]',
    summary: '查看最新 Deadlock 更新日志和中文翻译',
    details: ['先检查 Deadlock API 是否有新公告。内容未变化时复用本地译文。较长的日志可以翻页。'],
    examples: ['patch', 'patch 2'],
    lookup: ['patch', '游戏更新', '更新', '补丁', 'patches'],
  },
  {
    key: 'bot-update', title: '查询机器人更新', signature: 'bot-update', summary: '机器人功能更新与修复记录',
    details: ['只显示有公开标题的更新。游戏补丁请用 游戏更新。'], examples: ['bot-update'],
    lookup: ['bot-update', '查询机器人更新', '机器人更新', '更新日志'],
  },
  {
    key: 'hero-analysis', title: '英雄分析', signature: 'hero-analysis 英雄名', summary: '胜率、出场率、优势与劣势对位、常购装备',
    details: ['查看实战出装与升级路线请用 推荐出装。'], examples: ['hero-analysis 阿紫'],
    lookup: ['hero-analysis', '英雄分析'],
  },
  {
    key: 'guide', title: '实战攻略', signature: 'guide 英雄名 [序号]', summary: '选一套完整出装，查看备选装备和技能加点',
    details: ['默认展示首套完整方案。5 分钟内可直接回复序号切换，群聊请先 @机器人。技能加点 与 推荐出装 共用一张卡。发送 道具详情 加装备名称可查合成关系。'],
    examples: ['guide 阿紫', 'guide 阿紫 2', '技能加点 阿紫'], lookup: ['guide', '推荐出装', '技能加点', '出装攻略'],
  },
  {
    key: 'match-analysis', title: '比赛分析', signature: 'match-analysis 比赛ID', summary: '经济曲线与队内贡献',
    details: ['发送 比赛 加比赛 ID 查看终局装备。'], examples: ['match-analysis 158875533'],
    lookup: ['match-analysis', '比赛分析', '对局分析'],
  },
  {
    key: 'item', title: '道具详情', signature: 'item 装备名', summary: '价格、属性、效果和合成路线',
    details: ['支持查询战报、推荐出装和圣诞物品中的中文装备名。'], examples: ['item 秘术爆发'],
    lookup: ['item', '道具详情', '道具', '装备详情'],
  },
  {
    key: 'meta', title: '版本强度', signature: 'meta', summary: '胜率前十与上期相比的变化',
    details: ['按游戏公告时间估算版本区间，与此前等长时段比较。'], examples: ['meta'], lookup: ['meta', '版本强度'],
  },
  {
    key: 'compare', title: '实力对比', signature: 'compare 玩家A 玩家B', summary: '段位、胜率与 KDA',
    details: ['用空格分隔玩家。带空格的昵称请加英文双引号。'], examples: ['compare 玩家A 玩家B'], lookup: ['compare', '实力对比'],
  },
  {
    key: 'form', title: '近期状态', signature: 'form [玩家]', summary: '胜负与发挥趋势',
    details: ['省略玩家查询绑定账户。最多统计 20 场有明确胜负的对局。'], examples: ['form 76561199741257120'],
    lookup: ['form', '近期状态'],
  },
  {
    key: 'player',
    title: '玩家查询',
    signature: 'player [玩家]',
    summary: '个人战绩概览',
    details: [
      '省略玩家时查询本人绑定的 Steam 账户；未绑定时提示先使用 bind。',
      '展示昵称、SteamID3、当前段位、近 30 天场次、胜率和爆头率（按各英雄场次加权计算强击率）。',
      '支持 SteamID3、SteamID64、[U:1:账号ID]、Steam 社区个人资料链接或英文引号包裹的昵称。重名时会列出候选。',
    ],
    examples: ['player 76561199741257120', 'player', 'player "纽约的阿紫本人"'],
    lookup: ['player', '查询', '玩家查询'],
  },
  {
    key: 'rank',
    title: '段位查询',
    signature: 'rank [玩家]',
    summary: '详细段位与常用英雄',
    details: [
      '省略玩家时查询本人绑定账户。展示 Steam 链接、当前段位、胜率、爆头率、最近排位和排位变化。',
      '自动附带常用英雄统计（同 hero-stats）。',
    ],
    examples: ['rank 76561199741257120', 'rank'],
    lookup: ['rank', '段位'],
  },
  {
    key: 'ranks',
    title: '批量查询',
    signature: 'ranks [玩家1,玩家2]',
    summary: '最多 5 人的段位',
    details: ['用逗号分隔多个玩家，最多 5 个；省略参数时查询本人绑定账户；未定级、账号受保护或未找到会分别标注；图片不可用时仍输出文字摘要。'],
    examples: ['ranks 76561199741257120', 'ranks'],
    lookup: ['ranks', '批量查询'],
  },
  {
    key: 'bind',
    title: '账户绑定',
    signature: 'bind [玩家]',
    summary: '绑定或查看本人 Steam 账户',
    details: [
      '不带参数查看当前绑定和用户标识；用户标识可用于配置房间管理员白名单。',
      '带参数支持 SteamID3、SteamID64、[U:1:账号ID]、Steam 社区个人资料链接（https://steamcommunity.com/profiles/...）或昵称，重名时列出候选且不保存。',
      '绑定后 player、rank、ranks、matches、hero-stats、enemies、mates 可省略玩家参数。',
    ],
    examples: ['bind 76561199741257120', 'bind'],
    lookup: ['bind', '绑定'],
  },
  {
    key: 'unbind',
    title: '解除绑定',
    signature: 'unbind',
    summary: '解除当前 Steam 账户绑定',
    details: ['解除后，未指定玩家的查询将无法使用默认绑定账户；仍可直接填写玩家参数查询。'],
    examples: ['unbind'],
    lookup: ['unbind', '解绑'],
  },
  {
    key: 'matches',
    title: '近期比赛',
    signature: 'matches [-n 数量] [玩家]',
    summary: '最近对局和 ID',
    details: ['省略玩家时查询本人绑定账户；默认显示最近 5 场，-n 需写在玩家参数前；每场显示胜负、英雄、KDA、时长、净资产和排位变化。'],
    examples: ['matches 76561199741257120', 'matches -n 3 76561199741257120'],
    lookup: ['matches', '战绩', '近期比赛'],
  },
  {
    key: 'match',
    title: '单场详情',
    signature: 'match 对局编号',
    summary: '双方战绩与终局出装',
    details: ['按阵营显示 Steam 昵称、SteamID3、英雄、击杀/死亡/助攻、净资产与终局出装。战报右侧列出物品与技能，星形标记队内最高值。'],
    examples: ['match 12345678'],
    lookup: ['match', '比赛', '对局', '战报'],
  },
  {
    key: 'demo',
    title: '比赛回放',
    signature: 'demo 比赛ID',
    summary: '获取录像下载链接',
    details: [
      '先用战绩找到比赛 ID。默认查已收录的回放，缺少地址时可加 --steam 补查，消耗 Steam 回源额度。',
      '链接可用性取决于 Valve 的文件保留情况。下载后解压 .dem.bz2 得到 .dem 文件。',
    ],
    examples: ['demo 12345678', 'demo --steam 12345678'],
    lookup: ['demo', '回放', '比赛回放', '录像'],
  },
  {
    key: 'hero-stats',
    title: '常用英雄',
    signature: 'hero-stats [玩家]',
    summary: '前五名英雄的战绩',
    details: ['省略玩家时查询本人绑定账户；按场次列出最常用的 5 名英雄，显示胜率、场均 KDA、最近游玩和数据更新时间。'],
    examples: ['hero-stats 76561199741257120', 'hero-stats'],
    lookup: ['hero-stats', '常用英雄', '英雄统计'],
  },
  {
    key: 'leaderboard',
    title: '排行榜',
    signature: 'leaderboard [地区] [--hero 英雄名]',
    summary: '按地区查看排名，可指定英雄',
    details: [
      '地区可选 Europe、Asia、NAmerica、SAmerica、Oceania，默认 Asia。',
      '排行榜每天更新一次，并显示数据日期。',
    ],
    examples: ['leaderboard', 'leaderboard Asia --hero 亚伯拉姆斯'],
    lookup: ['leaderboard', '排行榜'],
  },
  {
    key: 'rank-distribution',
    title: '段位分布',
    signature: 'rank-distribution',
    summary: '查看各段位对局和玩家分布',
    details: ['按段位显示对局数和独立玩家数，数据每天更新一次。'],
    examples: ['rank-distribution'],
    lookup: ['rank-distribution', '段位分布'],
  },
  {
    key: 'christmas',
    title: '圣诞物品图鉴',
    signature: 'christmas [分类或关键词]',
    summary: '按类别、阶级、价格或名称查找圣诞道具',
    details: ['留空显示完整图鉴。支持武器、活力、元灵、关联、主动、被动、1阶至4阶、价格和中文名称，多个条件用空格分开。'],
    examples: ['christmas', 'christmas 武器 800', 'christmas 元灵 主动', 'christmas 雪橇'],
    lookup: ['christmas', '圣诞物品', '圣诞道具', '圣诞图鉴', '圣诞', '圣诞列表'],
  },
  {
    key: 'build-items',
    title: '构筑物品',
    signature: 'build-items [英雄名]',
    summary: '常用单件排行，整套请查推荐出装',
    details: ['可指定英雄，不指定则统计全部英雄；显示前 5 个物品及构筑出现次数。'],
    examples: ['build-items', 'build-items 亚伯拉姆斯'],
    lookup: ['build-items', '出装', '常用道具'],
  },
  {
    key: 'hero-builds',
    title: '英雄构筑',
    signature: 'hero-builds [英雄名]',
    summary: '按构筑比较使用人数、场次和胜率',
    details: ['显示场次最多的 5 套构筑，包括胜负、胜率、使用人数和数据日期。'],
    examples: ['hero-builds', 'hero-builds 亚伯拉姆斯'],
    lookup: ['hero-builds', '英雄构筑'],
  },
  {
    key: 'counters',
    title: '英雄对位',
    signature: 'counters 英雄名 [--enemy 英雄名]',
    summary: '查看英雄克制与对位数据',
    details: ['必须提供英雄名；显示对位场次、胜率和双方 KDA，最多 5 条。'],
    examples: ['counters 亚伯拉姆斯', 'counters --enemy 黑爪 亚伯拉姆斯'],
    lookup: ['counters', '英雄对位', '克制'],
  },
  {
    key: 'lane-matchups',
    title: '双人路对线',
    signature: 'lane-matchups 我方1,我方2 --enemy 敌方1,敌方2 [--lane 分路]',
    summary: '查看双人路对线组合数据',
    details: ['必须明确双方各两名英雄；显示胜率、有效样本、平均经济差和数据日期。'],
    examples: ['lane-matchups --enemy 黑爪,暗影 亚伯拉姆斯,奇点'],
    lookup: ['lane-matchups', '对线组合'],
  },
  {
    key: 'hero-rank',
    title: '英雄榜单',
    signature: 'hero-rank [指标]',
    summary: '按胜率、场次或伤害等指标比较英雄',
    details: ['指标可选胜率、场次、胜场、击杀、死亡、助攻、场均击杀、经济、段位、最高段位、玩家伤害；默认胜率。'],
    examples: ['hero-rank', 'hero-rank 胜率'],
    lookup: ['hero-rank', '英雄榜'],
  },
  {
    key: 'top-players',
    title: '玩家榜单',
    signature: 'top-players [指标] [--hero 英雄名]',
    summary: '按段位或其他指标给玩家排名，可限定英雄',
    details: ['指标范围与 hero-rank 相同，默认段位；可用 --hero 限定英雄。'],
    examples: ['top-players', 'top-players --hero 亚伯拉姆斯 胜率'],
    lookup: ['top-players', '玩家榜'],
  },
  {
    key: 'accolade',
    title: '荣誉说明',
    signature: 'accolade 名称或ID',
    summary: '查询荣誉名称和说明',
    details: ['纯数字按荣誉 ID 查询，其它文本按名称查询。'],
    examples: ['accolade kills'],
    lookup: ['accolade', '荣誉'],
  },
  {
    key: 'npc',
    title: 'NPC 资料',
    signature: 'npc [名称]',
    summary: '查看 NPC、野怪和首领资料',
    details: ['不带名称时分页列出单位；带名称查看生命、移速、赏金和类型。'],
    examples: ['npc', 'npc -p 2'],
    lookup: ['npc', '野怪', '单位'],
  },
  {
    key: 'seasons',
    title: '排位赛季',
    signature: 'seasons',
    summary: '查看排位赛季信息',
    details: ['显示赛季类型、定级要求、最低胜场、允许组队人数和时间区间。'],
    examples: ['seasons'],
    lookup: ['seasons', '赛季'],
  },
  {
    key: 'intro', title: '机器人介绍', signature: 'intro', summary: '快速了解机器人特色和常用指令',
    details: ['所有用户都可以查看介绍。管理员可使用 群发介绍 将相同介绍发送至群聊。'],
    examples: ['intro'], lookup: ['intro', '机器人介绍', '介绍机器人', '自我介绍', '介绍'],
  },
  {
    key: 'intro-broadcast', title: '群发介绍', signature: 'intro-broadcast', summary: '向所在群发送机器人介绍，仅限管理员',
    details: ['使用管理员群发的排除群列表。'], examples: ['intro-broadcast'],
    lookup: ['intro-broadcast', '群发介绍', '群发机器人介绍'],
  },
  {
    key: 'am-admin', title: '本人管理员身份', signature: 'am-admin', summary: '查询自己是否拥有机器人管理员权限',
    details: ['依据机器人管理员名单判断，不受 QQ 群管理员身份影响。'],
    examples: ['am-admin'], lookup: ['am-admin', '我是管理员吗', '查询管理员身份', '管理员身份', '我是否是管理员'],
  },
  {
    key: 'admins', title: '机器人管理员', signature: 'admins', summary: '查看机器人管理员名单',
    details: ['也可以发送“管理员”。'], examples: ['admins'], lookup: ['admins', '管理员'],
  },
  {
    key: 'broadcast', title: '管理员群发', signature: 'broadcast 公告内容', summary: '向所在群发送文字公告，仅限机器人管理员',
    details: ['也可以使用“群发 公告内容”。指令将立即发送到排除名单以外的群。'],
    examples: ['broadcast 机器人今晚维护'], lookup: ['broadcast', '群发'],
  },
  {
    key: 'api-status',
    title: 'API 状态',
    signature: 'api-status',
    summary: '查看 Deadlock API 服务状态',
    details: ['显示 ClickHouse、数据库连接池和 Redis 是否正常。'],
    examples: ['api-status'],
    lookup: ['api-status', '接口状态'],
  },
  {
    key: 'enemies',
    title: '常遇对手',
    signature: 'enemies [玩家]',
    summary: '常见对手',
    details: ['省略玩家时查询本人绑定账户；显示前 5 名对手的交手场次、胜场和胜率；数据每天更新一次。'],
    examples: ['enemies 76561199741257120', 'enemies'],
    lookup: ['enemies', '对手'],
  },
  {
    key: 'mates',
    title: '常组队队友',
    signature: 'mates [玩家] [--party]',
    summary: '常见队友',
    details: ['省略玩家时查询本人绑定账户；显示前 5 名队友的同队场次和胜率；--party 仅统计同队 Steam 好友。'],
    examples: ['mates 76561199741257120', 'mates --party'],
    lookup: ['mates', '队友', '常组队'],
  },
  {
    key: 'crosshair-image',
    title: '准星图片',
    signature: 'crosshair-image [--height 高度] [--scale 倍率] 准星码',
    summary: '将准星分享码渲染为 PNG 图片',
    details: [
      '准星码支持游戏内复制的 DL.… 分享码、准星控制台命令，或内置准星编号 1-4；需要机器人具备图片发送能力。',
      '高度可选 480-4320，默认 1080；倍率可选 1-16，默认 1；选项写在准星码前。',
      '准星转换指令普通用户每个自然周最多调用 10 次（周一 00:00 北京时间重置），管理员不受限制；结果会缓存到本地。',
    ],
    examples: ['crosshair-image DL.xxxx', 'crosshair-image 1', 'crosshair-image --height 1080 --scale 4 DL.xxxx'],
    lookup: ['crosshair-image', '准星图片'],
  },
  {
    key: 'crosshair-decode',
    title: '准星码转参数',
    signature: 'crosshair-decode 准星码',
    summary: '将准星分享码解码为设置参数',
    details: [
      '支持 DL.… 分享码、准星控制台命令或内置准星编号 1-4；输出颜色、准星点、准星臂、描边和英雄专属设置。',
      '普通用户每个自然周最多调用 10 次，管理员不受限制；首次解码后结果缓存到本地。',
    ],
    examples: ['crosshair-decode DL.xxxx', 'crosshair-decode 1'],
    lookup: ['crosshair-decode', '准星解码'],
  },
  {
    key: 'crosshair-encode',
    title: '生成准星分享码',
    signature: 'crosshair-encode [键=值 ...]',
    summary: '将准星设置编码为分享码',
    details: [
      '使用 key=value 设置项，空格、分号或逗号分隔；省略项使用游戏默认值。',
      '可用项：dot_size、dot_opacity、dot_outline_border、dot_outline_gap、dot_outline_opacity、pip_width、pip_height、pip_gap、pip_gap_static、pip_opacity、pip_outline_border、pip_outline_gap、pip_outline_opacity、color_r、color_g、color_b、outline_color_r、outline_color_g、outline_color_b、themed。',
      '颜色范围 0-255，不透明度范围 0-1，布尔值可用 true/false 或 开/关。',
      '普通用户每个自然周最多调用 10 次，管理员不受限制；生成后的分享码会缓存到本地。',
    ],
    examples: ['crosshair-encode dot_size=4 color_r=255 color_g=0 color_b=0', 'crosshair-encode'],
    lookup: ['crosshair-encode', '准星生成'],
  },
  {
    key: 'crosshair-preview',
    title: '准星预览',
    signature: 'crosshair-preview [--height 高度] [--scale 倍率] [键=值 ...]',
    summary: '将准星设置渲染为 PNG 预览图',
    details: [
      '设置写法与 crosshair-encode 相同；选项写在设置前；需要机器人具备图片发送能力。',
      '普通用户每个自然周最多调用 10 次，管理员不受限制；渲染后的图片会缓存到本地。',
    ],
    examples: ['crosshair-preview dot_size=4 pip_gap=6', 'crosshair-preview --height 1080 --scale 4 color_r=255 color_g=0 color_b=0'],
    lookup: ['crosshair-preview', '准星预览'],
  },
  {
    key: 'crosshair-presets',
    title: '内置准星',
    signature: 'crosshair-presets [编号]',
    summary: '查看内置准星列表或完整分享码',
    details: [
      '不带参数列出 4 个内置准星；带编号 1-4 查看完整分享码。',
      '内置准星可直接用编号传给 crosshair-decode 和 crosshair-image，例如 crosshair-decode 1。',
      '查看内置准星列表和分享码不消耗准星每周调用额度。',
    ],
    examples: ['crosshair-presets', 'crosshair-presets 1'],
    lookup: ['crosshair-presets', '内置准星'],
  },
  {
    key: 'room-create',
    title: '创建自定义房间',
    signature: 'room-create [--region 地区] [--mode 模式] [--min-roster 人数] [--public] [--random-lanes]',
    summary: '创建自定义比赛房间',
    details: [
      '普通用户需先绑定 Steam 账户，并受房间数量上限和创建冷却限制；管理员白名单不受限制。',
      '房间由 Deadlock API 的 Bot 账号创建，15 分钟后自动离开；房间码用于在游戏内加入。',
      '地区支持 新加坡、香港、日本、首尔、美西、美东、欧洲、澳洲、南美或 API 英文地区值；模式支持 normal（普通，默认）或 street_brawl（街头乱斗）；最低人数 1-12；可加 --public 公开房间、--random-lanes 随机分路。',
    ],
    examples: [
      'room-create',
      'room-create --region 新加坡 --mode normal --min-roster 8',
      'room-create --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes',
    ],
    lookup: ['room-create', '创建房间', '约战'],
  },
  {
    key: 'room-info',
    title: '房间信息',
    signature: 'room-info [房间码]',
    summary: '查看自己的自定义房间及地区、模式等参数',
    details: [
      '不带房间码时查看当前有效房间；管理员可同时管理多个房间，使用 room-info 房间码 选择查看。',
      '会显示地区、模式、最低人数、是否公开、是否随机分路、有效期和对局 ID；开始后可查看比赛 ID 和结束状态。',
    ],
    examples: ['room-info', 'room-info ABC123'],
    lookup: ['room-info', '房间信息'],
  },
  {
    key: 'room-ready',
    title: '房间准备',
    signature: 'room-ready [房间码]',
    summary: '让自定义房间 Bot 准备',
    details: ['默认操作当前最新有效房间；带房间码可指定自己的房间。只能操作自己创建的房间。'],
    examples: ['room-ready', 'room-ready ABC123'],
    lookup: ['room-ready', '准备'],
  },
  {
    key: 'room-unready',
    title: '取消房间准备',
    signature: 'room-unready [房间码]',
    summary: '取消自定义房间 Bot 准备',
    details: ['默认操作当前最新有效房间；带房间码可指定自己的房间。'],
    examples: ['room-unready', 'room-unready ABC123'],
    lookup: ['room-unready', '取消准备'],
  },
  {
    key: 'room-start',
    title: '开始房间比赛',
    signature: 'room-start [房间码]',
    summary: '开始自定义房间比赛',
    details: ['默认操作当前最新有效房间；开始成功后尝试获取对局 ID，稍后可用 match 对局ID 查询；比赛结束后会自动在创建房间的频道输出比赛结果并 @ 创建者。'],
    examples: ['room-start', 'room-start ABC123'],
    lookup: ['room-start', '开始比赛'],
  },
  {
    key: 'room-leave',
    title: '离开房间',
    signature: 'room-leave [房间码]',
    summary: '让房间 Bot 离开自定义房间',
    details: ['默认操作当前最新有效房间；离开后 Bot 退出房间并关闭本地房间状态。'],
    examples: ['room-leave', 'room-leave ABC123'],
    lookup: ['room-leave', '关闭房间', '离开房间'],
  },
  {
    key: 'live-url',
    title: '比赛直播地址',
    signature: 'live-url [比赛ID或房间码]',
    summary: '获取观看地址',
    details: [
      '参数可以是比赛 ID，或自己创建的自定义房间码；省略时使用自己最新开始的自定义房间。',
      '直播地址由玩家或赛事方上报，未上报或比赛尚未直播时会提示暂无可用地址。',
    ],
    examples: ['live-url 12345678', 'live-url CODE1', 'live-url'],
    lookup: ['live-url', '比赛直播', '直播地址'],
  },
  {
    key: 'live-publish',
    title: '上报直播地址',
    signature: 'live-publish 直播地址 [比赛ID或房间码]',
    summary: '为比赛上报直播地址',
    details: [
      '直播地址必须是 http:// 或 https:// 开头的链接。',
      '目标可以是比赛 ID 或自己创建的自定义房间码；省略时使用自己最新开始的自定义房间，并自动查询对局 ID。',
      '上报记录保留 1 小时，比赛仍在进行时请定期重新上报。',
    ],
    examples: ['live-publish https://example.com/live 12345678', 'live-publish https://example.com/live CODE1'],
    lookup: ['live-publish', '上报直播', '直播上报'],
  },
]

export function aliasesFor(key: string) {
  return HELP_ENTRIES.find(entry => entry.key === key)!.lookup.slice(1)
}

function chineseUsage(value: string): string {
  return value.replace(/^[a-z-]+/, key => HELP_ENTRIES.find(entry => entry.key === key)?.lookup[1] ?? key)
    .replace(/^帮助 ([a-z-]+)$/, (_, key) => '帮助 ' + chineseUsage(key))
}

// Localized signatures are assembled at runtime, so the source literal scanner cannot see them.
export const localizedSignatures = HELP_ENTRIES.map(entry => chineseUsage(entry.signature))

interface HelpSection {
  title: string
  keys: string[]
}

export interface HelpCategory {
  title: string
  summary: string
  aliases: string[]
  keys?: string[]
  sections?: HelpSection[]
  examples?: string[]
}



export const HELP_CATEGORIES: HelpCategory[] = [
  {
    title: '账户与绑定',
    summary: '绑定、查看或解除 Steam 账户',
    aliases: ['账户'],
    keys: ['bind', 'unbind'],
  },
  {
    title: '玩家段位信息和比赛查询',
    summary: '查询、实力对比、近期状态、比赛分析与回放',
    aliases: ['玩家和比赛查询'],
    sections: [
      {
        title: '玩家信息',
        keys: ['player', 'rank', 'ranks', 'compare', 'hero-stats'],
      },
      {
        title: '比赛与战绩',
        keys: ['matches', 'form', 'match', 'match-analysis', 'demo'],
      },
      {
        title: '队友与对手',
        keys: ['mates', 'enemies'],
      },
      {
        title: '比赛直播',
        keys: ['live-url', 'live-publish'],
      },
    ],
  },
  {
    title: '游戏数据查询',
    summary: '英雄分析、推荐出装、道具详情、版本强度与游戏更新',
    aliases: ['游戏数据', '数据查询'],
    sections: [
      {
        title: '物品与出装',
        keys: ['guide', 'item', 'christmas', 'build-items'],
      },
      {
        title: '榜单与分布',
        keys: ['meta', 'leaderboard', 'hero-rank', 'top-players', 'rank-distribution'],
      },
      {
        title: '英雄构筑与对位',
        keys: ['hero-analysis', 'hero-builds', 'counters', 'lane-matchups'],
      },
      {
        title: '游戏基础资料',
        keys: ['patch', 'accolade', 'npc', 'seasons'],
      },
    ],
  },
  {
    title: '自定义约战房间',
    summary: '创建房间、准备、开始比赛和查看房间',
    aliases: ['自定义房间', '房间', '房间创建', '房间管理', '约战房间'],
    keys: ['room-create', 'room-info', 'room-ready', 'room-unready', 'room-start', 'room-leave'],
    examples: [
      '默认创建：创建房间',
      '新加坡 8 人普通房：创建房间 --region 新加坡 --mode normal --min-roster 8',
      '香港 12 人街头乱斗公开房：创建房间 --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes',
      '查看房间：房间信息',
      '准备/开始/离开：准备 / 开始比赛 / 关闭房间',
    ],
  },
  {
    title: '系统与帮助',
    summary: '查询机器人更新、管理员与接口状态',
    aliases: ['系统'],
    keys: ['intro', 'help', 'bot-update', 'api-status', 'am-admin', 'admins', 'broadcast', 'intro-broadcast'],
  },
  {
    title: '准星工具',
    summary: '预览、生成、解码和查看内置准星',
    aliases: ['准星'],
    keys: ['crosshair-presets', 'crosshair-decode', 'crosshair-image', 'crosshair-encode', 'crosshair-preview'],
  },
]

const HELP_CATEGORY_MAP = new Map<string, string>()
for (const category of HELP_CATEGORIES) {
  if (category.sections) {
    for (const section of category.sections) {
      for (const key of section.keys) {
        HELP_CATEGORY_MAP.set(key, `${category.title} · ${section.title}`)
      }
    }
  } else {
    for (const key of category.keys ?? []) {
      HELP_CATEGORY_MAP.set(key, category.title)
    }
  }
}


function normalize(value: string): string {
  return value.trim().replace(/^\/+/, '').toLocaleLowerCase()
}

export function findHelpEntry(query: string): HelpEntry | undefined {
  const normalized = normalize(query)
  if (!normalized) return
  return HELP_ENTRIES.find(entry => entry.lookup.includes(normalized))
}

function normalizeCategory(value: string): string {
  return value.trim().replace(/^[【\[]+|[】\]]+$/g, '').trim().toLocaleLowerCase()
}

export function findHelpCategory(query: string | undefined): HelpCategory | undefined {
  const raw = query?.trim()
  if (!raw) return
  if (/^[1-9]\d*$/.test(raw)) return HELP_CATEGORIES[Number(raw) - 1]
  const normalized = normalizeCategory(raw)
  if (!normalized) return
  return HELP_CATEGORIES.find(category =>
    normalizeCategory(category.title) === normalized ||
    category.aliases.some(alias => normalizeCategory(alias) === normalized),
  )
}

function entryLine(key: string, imageMode: boolean): string | undefined {
  if (imageMode && key === 'rank') return
  const entry = HELP_ENTRIES.find(item => item.key === key)
  if (!entry) return
  const summary = imageMode && key === 'player' ? '玩家档案、常用英雄、最近排位荣誉和最常组队好友' : entry.summary
  const alias = imageMode && key === 'player' ? '查询 [玩家] · 段位  /  player · rank' : `${chineseUsage(entry.signature)}  /  ${entry.key}`
  return `${alias} — ${summary}`
}

export function formatHelpOverview(): string {
  return [
    '【Deadlock 帮助菜单】',
    '请回复分类序号，或用 帮助 2 直接打开分类。',
    ...HELP_CATEGORIES.map((category, index) => `${index + 1}. 【${category.title}】 — ${category.summary}`),
    '群聊请先 @机器人，私聊直接发送。',
    '帮助 查询 查看用法 · 回复 0 关闭菜单',
  ].join('\n')
}

export function formatHelpCategory(category: HelpCategory, imageMode = false): string {
  const lines = [`【${category.title}】`]
  if (category.sections) {
    for (const section of category.sections) {
      lines.push(`· ${section.title}`)
      for (const key of section.keys) {
        const line = entryLine(key, imageMode)
        if (line) lines.push(line)
      }
    }
  } else {
    for (const key of category.keys ?? []) {
      const line = entryLine(key, imageMode)
      if (line) lines.push(line)
    }
  }
  if (category.examples?.length) {
    lines.push('', '常用示例：', ...category.examples.map(example => `  ${chineseUsage(example)}`))
  }
  lines.push('输入 帮助 指令名 查看单条用法；输入 帮助 返回分类菜单。')
  return lines.join('\n')
}

export function formatHelpDetail(query?: string, imageMode = false): string {
  if (!query?.trim()) return formatHelpOverview()
  const target = findHelpEntry(query)
  const entry = imageMode && target?.key === 'rank' ? findHelpEntry('player') : target
  if (!entry) {
    const normalized = normalize(query)
    const suggestion = HELP_ENTRIES.find(item =>
      item.key !== 'help' && (item.key.includes(normalized) || normalized.includes(item.key)),
    )
    return [
      `未找到指令“${safe(query.trim())}”。`,
      ...(suggestion ? [`你是不是要找：帮助 ${suggestion.lookup[1]}`] : []),
      '输入 帮助 查看分类菜单。',
    ].join('\n')
  }
  const category = HELP_CATEGORY_MAP.get(entry.key)
  return [
    `【${entry.title}】`,
    ...(category ? [`分类：${category}`] : []),
    entry.summary,
    `用法：${chineseUsage(entry.signature)}`,
    `英文用法：${entry.signature}`,
    ...(imageMode && entry.key === 'player'
      ? ['资料卡包含 Steam 头像、段位徽章、常用英雄、最近排位及该场荣誉和最常组队好友。图片不可用时自动回复文字。']
      : []),
    ...entry.details.map(line => line.replace(/\b[a-z]+(?:-[a-z]+)*\b/g, word =>
      HELP_ENTRIES.find(item => item.key === word)?.lookup[1] ?? word)),
    '示例：',
    ...entry.examples.map(example => `  ${chineseUsage(example)}`),
    '输入 帮助 查看分类菜单。',
  ].join('\n')
}
