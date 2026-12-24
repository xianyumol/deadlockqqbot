import { Schema } from 'koishi'

export interface Config {
  apiKey?: string
  outputMode?: 'image' | 'text'
  uapiKey?: string
  autoAcceptFriends?: boolean
  autoAcceptGroupInvites?: boolean
  patchPollMinutes?: number
  patchPushTargets?: string[]
  patchPushEnabled?: boolean
  patchExcludedGroups?: string[]
  botUpdateEnabled?: boolean
  botUpdateExcludedGroups?: string[]
  broadcastExcludedGroups?: string[]
  baseUrl: string
  language: string
  timeout: number
  defaultMatchCount: number
  maxMatchCount: number
  assetCacheTtl: number
  maxMessageLength: number
  roomAdmins?: string[]
  commandCooldownSeconds?: number
  commandLimitWindowMinutes?: number
  commandLimitCount?: number
  roomCreateCooldown?: number
  roomMaxActive?: number
  crosshairWeeklyLimit?: number
  roomResultPollInterval?: number
  outputCensorEnabled?: boolean
  outputCensorWordFile?: string
  outputCensorShowMatches?: boolean
  outputCensorAutoWhitelist?: boolean
  outputCensorWhitelist?: string[]
  outputCensorWhitelistPatterns?: string[]
}

export const Config: Schema<Config> = Schema.object({
  outputMode: Schema.union([
    Schema.const('image').description('图片优先，失败时自动回复文字'),
    Schema.const('text').description('文字模式'),
  ]).role('radio').description('查询结果显示方式').default('image'),
  uapiKey: Schema.string().role('secret').description('UApi 平台 API Key，用于 Steam 头像和补丁翻译。填写密钥本身，无需 Bearer 前缀。').default(''),
  autoAcceptFriends: Schema.boolean().description('自动同意所有收到的好友申请，需要适配器支持。').default(false),
  autoAcceptGroupInvites: Schema.boolean().description('自动接受所有邀请机器人加入群组的请求，需要适配器支持。').default(false),
  patchPollMinutes: Schema.natural().min(1).max(1440).description('后台检查 Deadlock 更新的间隔，单位分钟。').default(10),
  patchPushEnabled: Schema.boolean().description('自动向所在的 OneBot 群推送 Deadlock 更新。').default(true),
  patchExcludedGroups: Schema.array(Schema.string()).description('不接收游戏更新的群号，每项一个。').default([]),
  patchPushTargets: Schema.array(Schema.string()).description('兼容旧版的额外游戏更新目标，格式 平台:机器人ID:频道ID，可附加 :群组ID。OneBot 自动获取群列表。').default([]),
  botUpdateEnabled: Schema.boolean().description('部署新 Git 版本后向所在群推送提交标题。').default(true),
  botUpdateExcludedGroups: Schema.array(Schema.string()).description('不接收机器人更新的群号，每项一个。').default([]),
  broadcastExcludedGroups: Schema.array(Schema.string()).description('不接收管理员群发的群号，每项一个。').default([]),
  apiKey: Schema.string().role('secret').description('Deadlock API Key，建议使用环境变量 DEADLOCK_API_KEY。').default(''),
  baseUrl: Schema.string().role('link').description('Deadlock API 服务地址。').default('https://api.deadlock-api.com'),
  language: Schema.string().description('英雄和段位资产的语言。').default('schinese'),
  timeout: Schema.number().role('ms').min(1000).description('单次 API 请求超时时间。').default(10000),
  defaultMatchCount: Schema.natural().min(1).max(20).description('近期比赛默认返回条数。').default(5),
  maxMatchCount: Schema.natural().min(1).max(20).description('近期比赛允许返回的最大条数。').default(10),
  assetCacheTtl: Schema.number().role('ms').min(60000).description('数据库中英雄、段位资产的有效期。').default(86400000),
  maxMessageLength: Schema.natural().min(100).max(2000).description('单条回复的最大字符数，超出时自动分段；QQ 群聊建议保持较小值。').default(400),
  roomAdmins: Schema.array(Schema.string()).description('管理员标识列表，匹配 platform:userId 或 userId。豁免指令限流、准星每周次数及自定义房间绑定、数量和冷却限制。可在 bind 输出中查看标识。').default([]),
  commandCooldownSeconds: Schema.natural().min(0).max(3600).description('同一用户重复使用同一指令和参数的冷却秒数，0 关闭。').default(15),
  commandLimitWindowMinutes: Schema.number().min(0.1).max(60).description('每位用户的指令限流窗口，单位分钟。').default(1),
  commandLimitCount: Schema.natural().min(0).max(1000).description('每个窗口内每位用户最多执行的指令次数，0 关闭。').default(10),
  roomCreateCooldown: Schema.number().role('ms').min(0).description('普通用户创建自定义房间的冷却时间，毫秒；管理员不受限制。').default(300000),
  roomMaxActive: Schema.natural().min(1).max(50).description('普通用户同时可保留的有效自定义房间数量上限；管理员不受限制。').default(1),
  crosshairWeeklyLimit: Schema.natural().min(0).max(1000).description('普通用户每个自然周（周一 00:00 按北京时间重置）可调用准星转换指令的次数；管理员不受限制。').default(10),
  roomResultPollInterval: Schema.number().role('ms').min(100).max(600000).description('自定义比赛开始后轮询对局 ID 和比赛结果的时间间隔，毫秒。').default(15000),
  outputCensorEnabled: Schema.boolean().description('是否启用出站违禁词检测；设为 false 时不加载词库，也不注册 before-send 过滤器。').default(true),
  outputCensorWordFile: Schema.string().description('出站违禁词词库 JSON 文件路径，相对 Koishi 应用目录；设为空字符串可禁用。').default('data/sensitive-words.json'),
  outputCensorShowMatches: Schema.boolean().description('是否在控制台记录命中词条（去重）和原始消息。设为 false 时只记录通用提示。').default(true),
  outputCensorAutoWhitelist: Schema.boolean().description('是否自动扫描插件自身编译代码，把代码中编写的静态文案字面量加入可信片段白名单；仅当命中的违禁词完整落在可信静态片段内时豁免，其余动态和用户输入内容仍会过滤。').default(true),
  outputCensorWhitelist: Schema.array(Schema.string()).description('出站违禁词精确白名单：整条纯文本消息与列表项完全相等时无条件放行，不区分内容来源。默认空；不要填写可能被用户原样复述的内容。').default([]),
  outputCensorWhitelistPatterns: Schema.array(Schema.string()).description('出站违禁词正则白名单：对整条纯文本消息做完整匹配（自动锚定 ^(?:...)$ 并启用 s 标志），命中时无条件放行；非法表达式启动时警告并忽略。').default([]),
})
