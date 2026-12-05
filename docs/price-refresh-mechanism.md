# 物价刷新机制与历史节点检查（2026-12-05）

> 数据核对时间：2026-12-05 20:20（Asia/Shanghai）
> 流程图：[`price-refresh-flow.svg`](./price-refresh-flow.svg) · [`price-refresh-flow.png`](./price-refresh-flow.png)

## 一、历史节点覆盖范围

| 项目 | 数值 |
|---|---|
| 覆盖天数 | **18 个自然日**（2026-11-18 ~ 2026-12-05） |
| 节点总数 | **393 个**（main；dev 为 392 个） |
| 时间范围 | **2026-11-18 14:45:04 → 2026-12-05 20:07:38**（+08:00） |
| 最新节点 | 20:07:38，本点变动 998 项，全服有效报价 **8,429** 条 |
| 每日节点 | 21~26 个（11-18~20 为 backfill：3 / 11 / 17） |
| 覆盖维度 | 17 个区服 × 1117 个物品 + 五行石 1–8 级 |
| 走势窗口 | 最近 7 天（11-29 ~ 12-05），Web 与小红书小工具一致 |

节点是“价格变化点”，不是“巡检点”：巡检每 30 分钟一次（48 次/天），只有价格真正变化才落一个节点，所以正常日约 24 个点。

## 二、存储格式：是 JSON

| 路径 | 内容 | 体积 |
|---|---|---|
| `data/price-history/index.json` | 日期索引、区服表、每天 points / baseAt / lastAt | ~7 KB |
| `data/price-history/days/YYYY-MM-DD.json` | 单日 `base`（全量）+ `samples[]`（增量，`null` 表示下架） | ~465 KB/天 |
| `data/price-trends/index.json` + `days/` + `servers/` | 最近 7 天预计算走势，浏览器按区服/日期增量读取 | 合计数 MB |
| `minitool/assets/price-history.js` | 同一份 JSON 内嵌进 JS，小工具离线用（完整运行或构建时重建；每小时 web-only 不更新） | ~3.6 MB |
| `assets/data.js` | 主价格数据（JS，不是 JSON）：`serverPrices` / `priceUpdatedAt` | ~1 MB |

单日 JSON 结构：

```jsonc
{
  "schemaVersion": 2,
  "date": "2026-12-05",
  "timezone": "Asia/Shanghai",
  "base": {
    "at": "2026-12-05T00:07:49+08:00",
    "requested": ["s_mengjiangnan", "..."],
    "coverage": { "s_mengjiangnan": [795, 53, 322] },
    "catalogPrices": { "fengwangjiang": 188.7 },
    "stoneCatalogPrices": { "6": 539.89 },
    "prices": { "s_mengjiangnan": { "xuan_yuan_shan": 30811.87 } },
    "stones": { "s_mengjiangnan": { "6": 539.89 } }
  },
  "samples": [
    {
      "at": "2026-12-05T20:07:38+08:00",
      "prices": { "s_mengjiangnan": { "fengwangjiang": 191.2 } },
      "stones": { "s_mengjiangnan": { "6": 541.0 } }
    }
  ]
}
```

查询时从 `base` 开始按时间顺序应用 `samples` 增量；`scripts/price-history.mjs` 已封装 `as-of` / `series` / `export`。

## 三、刷新机制（流程图）

![物价刷新机制](./price-refresh-flow.png)

```mermaid
flowchart TD
  A1[Cloudflare Worker cron<br/>每天 :06 / :36] --> B[GitHub Actions: Update JX3 prices]
  A2[GitHub schedule<br/>每 2 小时 :31 UTC 兜底] --> B
  A3[手动 workflow_dispatch<br/>或本地 update-prices.sh] --> B
  B --> C[checkout main + 校验测试]
  C --> D[抓取 17 服 JX3BOX 拍卖<br/>aggregate_type=hourly]
  D --> E[清洗: 样本<5 / >8×基准 / 无报价回退]
  E --> F{全服有效报价 = 0?}
  F -- 是 --> X[exit 1 失败告警]
  F -- 否 --> G{价格有变化?}
  G -- 否 --> H[跳过写入 / 不提交<br/>任务仍 success]
  G -- 是 --> I[写 assets/data.js + 小程序目录 + 小工具]
  I --> J[写 price-history JSON<br/>写 price-trends 7 天]
  J --> K[commit + push main<br/>rebase 冲突重试 5 次]
  K --> L[Sync prices to dev<br/>复制 main 价格层（不抓价）→ commit/push]
  L --> M[Deploy site / Deploy dev preview]
  M --> N[GitHub Pages 根站 + /dev/ + 小工具 zip]
  N --> O[Web 读 price-trends/price-history]
  N --> P[小程序读 catalog + 云开发]
  N --> Q[小工具读内置离线物价]
```

> 注：机器人用 `./scripts/update-prices.sh --web-only`，会跳过小工具包；小工具离线历史与 zip 由部署时的 `scripts/build-minitool.sh` 重建，或完整运行一次更新脚本时重建。

## 四、物价机器人的运行情况

- 触发：Cloudflare Worker 每天 :06 / :36 调 `workflow_dispatch`；GitHub 自身 schedule 每 2 小时 :31 UTC 兜底；也支持手动/本地脚本。
- 最近 100 次 `Update JX3 prices`：**100 次全部 success**，时间覆盖 12-03 20:36 → 12-05 20:06，无失败、无超过 1 小时的漏触发。
- 提交节奏：main 通常每小时 :07 提交一次，dev 在 :09 再提交一次；数据在半点也更新时会出现 :37 的额外提交。
- 失败处理：单批接口失败会重试 3 次；全部服务器 0 条有效报价才 `exit 1`；push 被拒会 rebase 重试，冲突则回到最新 main 重新抓价（最多 5 次）。
- 结果：最新生产节点 20:07:38、dev 20:09:04，线上站点数据与仓库一致。
- 小工具：线上 zip 由部署构建产出，离线历史窗口同样为最近 7 天（11-29 ~ 12-05）。

## 五、为什么有的定时任务反馈“物价未刷新”

这是**设计内的正常现象**，不是故障。主要有四种来源：

1. **巡检频率高于数据更新频率**：巡检 48 次/天，JX3BOX 的 `aggregate_type=hourly` 数据通常每小时才滚一次，所以约一半运行（尤其是 :36）本来就没有变化。
2. **无变化时主动跳过**：脚本在 `scripts/update-jx3-prices.mjs:266` 打印「价格无变化，跳过写入与重打 zip。」；workflow 在 `.github/workflows/update-jx3-prices.yml:65` 打印「No price changes」。任务仍是 success，也不会产生提交。
3. **维护/停服期间行情冻结**：11-26（周四 07–12）、11-21、11-30 等窗口连续数小时 0 变化，巡检全部成功但无节点；开服后一次性补涨（例如 11-26 12:08 单点 +511 项、11-21 17:05 +1,871 项）。这些断档是行情冻结，不是漏跑。
4. **客户端提示语义**：Web 的「检查物价」只比较 `priceUpdatedAt`，没变就提示「行情已是最新」；小红书小工具是离线包，会提示「暂不支持联网刷新」。两者都不代表后端没有刷新。

真正失败只有一种：全服 0 条有效报价（接口异常）会 `exit 1`，或 push 重试 5 次仍失败。最近 100 次运行中没有出现。

## 六、本次修复（2026-12-05）

### 1. main / dev 单一数据源

- 旧逻辑：workflow 的 `Sync prices to dev` 会在 dev 再跑一次 `update-prices.sh`，同一份行情在两个分支各记一套节点（相差约 1 分钟），每次 main→dev 合并 100+ 个数据文件冲突。
- 新逻辑：`node scripts/sync-prices-to-dev.mjs --from origin/main` 只做三件事：
  1. 把 main 的**价格层**（`serverPrices` / `stonePrices` / `meta.price*` / `items[].base`）合并进 dev，保留 dev 更新的目录与配方；
  2. 重写 dev 的小程序 `catalog.json` / `market-catalog.json`；
  3. 用 main 的 `data/price-history`、`data/price-trends` **原样覆盖** dev。
- 结果：两边 `priceUpdatedAt`、每日本服报价、节点时间戳完全一致；后续只有 main 真有价格变化时 dev 才产生一次同步提交。

### 2. 索引元数据自愈

- `updatePriceHistoryIndex` 原来会沿用索引里的旧条目，导致 11-27（25 vs 26）、11-30（22 vs 21）这类漂移永远不会修。
- 现在每次写入都按 `days/*.json` 重算全部条目；价格更新流程还会在抓价后执行一次 `node scripts/price-history.mjs reindex`，即使本次没有价格变化也会修复索引。
- 新增 `node scripts/check-price-data.mjs`：校验 `index.json` 与日文件的 `points / baseAt / lastAt / bytes`，不一致直接失败。

### 3. 行情/脚本更新不再触发前端更新提示

- PWA 的应用壳版本 `SHELL_VERSION` 只哈希壳文件（`index.html`、`assets/*.js`、样式、图标、`site/sw.js` 等），本来就不含 `assets/data.js`、`data/`、`scripts/`。
- 但 `BUILD_DATE` 原来取 **HEAD 提交时间**，每次价格提交都会变，dev 预览的 `buildChanged` 就把它误判成“新构建”。
- 现在 `BUILD_DATE` 改为取**最近一次改动应用壳文件的提交时间**：价格、`data/`、`scripts/` 提交都不改变它，`updates.json` 的 `date` 与页面的 `app-build` 保持不变，SW 也不会升级。
- 验证：模拟价格提交、脚本提交后重新构建，`version.json` 的 `version` 与 `builtAt` 均不变；只有修改 `assets/app.js` 等壳文件时版本才变。

## 七、仍需注意

1. **维护窗口没有标注**：连续数小时无变化仍可能被误判为漏跑，建议在节点/走势里标注 `maintenance`。
2. **失败告警**：监控不要以“今天没有新提交”作为失败判据，应看 `exit code` / run conclusion / 最新 `priceUpdatedAt` 是否长期停滞。
3. **生效时机**：机器人跑在 `main` 上，以上 workflow 与脚本修复需要合并到 `main` 后才生效；合并后第一轮巡检会自动 `reindex` 修好 11-27/11-30，并把同一套数据复制到 dev。

## 附：常用命令

```bash
node scripts/price-history.mjs list
node scripts/price-history.mjs as-of 2026-12-05T18:00 --server 梦江南
node scripts/price-history.mjs series --server 梦江南 --item 蜂王浆 --from 2026-12-05
node scripts/price-history.mjs reindex
node scripts/build-price-trends.mjs
node scripts/build-minitool-history.mjs
```
