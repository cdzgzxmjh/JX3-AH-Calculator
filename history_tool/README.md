# history_tool · 剑网3物价历史采集与查询服务

独立 Java 服务，替代主项目的 `data/price-history` / `data/price-trends` 采集功能。

- 每 30 分钟从 JX3BOX 拍卖接口采集 17 个区服的报价
- 本地磁盘保存原始历史（base + 增量）和预计算走势
- 保留 31 天，自动清理更早的数据
- 暴露 HTTP API，最多查询最近 30 天
- 无外部数据库；一个 fat jar + 一个数据目录即可运行

## 环境

- JDK 17+
- Maven 3.8+（仅构建需要）

## 构建

```bash
cd history_tool
./build.sh
# 产物：dist/history-tool.jar（已提交一份可直接运行的 fat jar；重新构建会覆盖）
```

Linux 服务器只需要 JDK 17+，不需要 Maven：

```bash
scp history_tool/dist/history-tool.jar history_tool/config.json user@server:/opt/jx3-history/
```

## 配置

`config.json` 由主项目生成：

```bash
# 在主项目根目录执行
node scripts/export-history-tool-config.mjs --port 18080
```

生成内容包括：

- `servers`：17 个区服
- `items`：当前目录中带 `gameKey` 的物品及初始基准价
- `stones`：五行石等级/物品键/初始价
- `auctionUrl`、批量大小、最低样本、价格过滤阈值
- `port`、`bind`、`dataDir`、`retentionDays`（31）、`queryDays`（30）
- `collectIntervalMinutes`（30）

修改目录/配方后重新生成即可。服务本身不读取主项目文件。

## 启动

```bash
./run.sh
# 或
java -jar target/history-tool.jar --config config.json
```

启动后：

- 立即执行一次采集
- 之后每 `collectIntervalMinutes` 分钟采集一次
- HTTP 监听 `bind:port`（默认 `0.0.0.0:18080`）

只采集一次并退出（适合测试/ cron）：

```bash
java -jar target/history-tool.jar --config config.json --collect-once
```

手动触发一次采集：

```bash
curl -X POST http://127.0.0.1:18080/api/collect
# 若配置了 adminToken：
curl -X POST -H 'X-Admin-Token: <token>' http://127.0.0.1:18080/api/collect
```

## 数据目录

默认 `data/`：

```text
data/
  catalog.json                         当前物品/五行石基准价
  snapshots/YYYY-MM-DD/*.json          每次采集的完整快照
  price-history/index.json             日期索引
  price-history/days/YYYY-MM-DD.json   原始历史（首快照全量 + 后续增量）
  price-trends/index.json              最近 30 天走势 manifest
  price-trends/days/YYYY-MM-DD.json    区服趋势
  price-trends/servers/<id>/*.json     单区服走势
  price-trends/meta/*.json             每日文件元数据/哈希
```

- `retentionDays=31`：超过 31 天的快照、历史、走势文件自动删除
- `queryDays=30`：`price-trends/index.json` 只列最近 30 天
- 原始历史格式与主项目一致，便于直接替换

## HTTP API

所有响应带 `Access-Control-Allow-Origin: *`，浏览器可直接跨域读取。

| 路径 | 说明 |
|---|---|
| `GET /api/health` | 运行状态、最近采集时间、错误 |
| `GET /api/config` | 当前配置摘要 |
| `POST /api/collect` | 手动触发采集 |
| `GET /price-history/index.json` | 历史索引 |
| `GET /price-history/days/YYYY-MM-DD.json` | 原始历史 |
| `GET /price-trends/index.json` | 走势 manifest（最多 30 天） |
| `GET /price-trends/days/YYYY-MM-DD.json` | 区服趋势 |
| `GET /price-trends/servers/<serverId>/YYYY-MM-DD.json` | 单区服走势 |
| `GET /api/history/...` | `/price-history/...` 的别名 |
| `GET /api/trends/...` | `/price-trends/...` 的别名 |

示例：

```bash
curl http://127.0.0.1:18080/api/health
curl http://127.0.0.1:18080/price-trends/index.json
curl http://127.0.0.1:18080/price-trends/servers/s_mengjiangnan/2026-12-06.json
curl http://127.0.0.1:18080/price-history/days/2026-12-06.json
```

> 如果主站是 HTTPS（GitHub Pages），浏览器会拦截页面到 `http://IP:PORT` 的混合内容请求。此时请用 Nginx/Caddy 为 history_tool 配置 HTTPS 反向代理，并在主项目中填写 `https://` 地址；仅本地 `http://localhost` 或内网 HTTP 主站可直接用 HTTP。

服务端没有鉴权（除可选的 `/api/collect` token）。公网部署时建议：

- 只开放 API 端口给主项目所在网络，或在前面加 Nginx/防火墙白名单
- 设置 `adminToken`，避免任意人触发采集

## Linux 常驻

```ini
# /etc/systemd/system/jx3-history.service
[Unit]
Description=JX3 History Tool
After=network-online.target

[Service]
WorkingDirectory=/opt/jx3-history
ExecStart=/usr/bin/java -jar /opt/jx3-history/history-tool.jar --config /opt/jx3-history/config.json
Restart=always
RestartSec=10
User=jx3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now jx3-history
sudo journalctl -u jx3-history -f
```

## 主项目对接

在主项目 `assets/history-config.js` 中填写：

```js
window.JX3_HISTORY_BASE = 'http://<服务器IP>:18080/';
```

或临时用查询参数：

```text
http://<主项目地址>/?history=http://<服务器IP>:18080/
```

参数会写入浏览器 localStorage，后续访问自动使用该地址。留空时回退到同源 `price-history/` / `price-trends/`。
