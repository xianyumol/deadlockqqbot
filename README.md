# Deadlock 数据查询机器人
https://xianyumol.github.io/deadlockqqbot/

基于 Koishi 和 Deadlock API 的 QQ 机器人插件。支持 OneBot 11，默认以图片展示查询结果。

## 功能

| 指令 | 功能 |
| --- | --- |
| `查询 玩家` | Steam 资料、段位、胜率、常用英雄、近期排位 |
| `批量查询 玩家1,玩家2` | 批量查询段位 |
| `战绩 玩家` / `近期状态 玩家` | 近期比赛、胜负与发挥趋势 |
| `比赛 比赛ID` / `比赛分析 比赛ID` | 完整战报、装备、经济曲线与个人贡献 |
| `回放 比赛ID` | Demo 下载链接 |
| `推荐出装 阿紫` | 完整出装、实战购买统计和技能加点，可切换方案 |
| `英雄分析 阿紫` / `版本强度` | 英雄胜率、出场率、对位和版本变化 |
| `道具详情 秘术爆发` / `圣诞物品` | 装备图鉴、属性和升级关系 |
| `实力对比 玩家A 玩家B` | 玩家综合数据对比 |
| `创建房间` | 自定义约战，自动推送比赛结果 |
| `准星图片 1` | 准星预览、生成和分享码 |
| `游戏更新` | 游戏补丁翻译与更新推送 |

另有 Steam 绑定、排行榜、常组队好友、管理员群发、机器人更新通知、指令冷却与数据缓存等功能。

群聊先 @机器人，私聊直接发送指令。支持中文指令连写及回复序号复制 ID。发送 `帮助` 查看全部指令。

## 功能预览

### 玩家查询

![玩家资料](docs/previews/player.jpg)

### 比赛战报与数据分析

![6v6 战报](docs/previews/match-6v6.jpg)

![比赛分析](docs/previews/analysis.jpg)

### 出装与技能加点

![完整出装方案](docs/previews/guide.jpg)

### 英雄分析与道具详情

![英雄分析](docs/previews/hero.jpg)

![道具详情](docs/previews/item.jpg)

## 构建

需要 Node.js 20 或以上、Koishi 4.18.x，以及已经配置好的 OneBot 11、HTTP 和数据库服务（SQLite 或 PostgreSQL）。

在本仓库目录执行：

```bash
npm ci
npm run build
npm pack
```

将生成的 `koishi-plugin-deadlock-0.1.0.tgz` 安装到自己的 Koishi 应用目录：

```bash
npm install /path/to/koishi-plugin-deadlock-0.1.0.tgz
```

在 Koishi 控制台启用 deadlock 插件并配置 Deadlock API Key。Steam 头像和补丁翻译使用 UApi Key。具体配置见 [koishi.example.yml](koishi.example.yml)。

开发环境也可执行 `npm run deploy:dev -- <Koishi目录>`，将插件构建并安装到指定应用中。

## 开源原因

这个插件是由 ChatGPT 编写的，所以我本来不想开源。但考虑到运行环境所使用的 [go-cqhttp](https://github.com/Mrs4s/go-cqhttp) 和 [Koishi 控制台](https://github.com/koishijs/webui) 都采用 AGPL-3.0 许可证，为遵守相关开源许可证的要求，我决定公开源码。

爱用不用。

## 相关项目

- [Koishi](https://koishi.chat/)
- [Deadlock API](https://api.deadlock-api.com/docs)
- [UApi](https://uapis.cn/docs)

本项目为社区插件。
