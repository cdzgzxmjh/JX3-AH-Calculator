# 剑网三物价助手 · 腾讯云迁移方案

> 目标：把现在跑在 GitHub Pages + GitHub Actions 上的静态站，迁到腾讯云 COS + CDN + 自定义域名（境内加速）。
> 结论先行：**这个项目是纯静态站，不需要买云服务器跑业务**；但**备案需要一台境内云服务器/轻量应用服务器（包年包月 ≥3 个月）**，这台机器只用来拿备案资格，不承载流量。

---

## 0. 一句话结论

| 项目 | 建议 |
| --- | --- |
| 托管 | 腾讯云 COS（对象存储，开启静态网站）+ CDN（境内加速） |
| 备案资格 | 买一台最便宜的境内轻量应用服务器，包年包月 ≥3 个月，仅用于备案 |
| 域名 | 在腾讯云注册（或转入），完成实名认证，等 3 天同步工信部 |
| HTTPS | CDN 部署免费证书（90 天），或用 acme.sh 自动续期 |
| 发布 | GitHub Actions 继续构建，新增一步 `coscli sync` 上传 + `tccli` 刷新 CDN |
| 时间 | 域名实名 1–3 天 + 备案 2–4 周（管局是瓶颈） |
| 年成本 | 约 **150–300 元/年**（域名 + 轻量 + CDN 流量），流量大另算 |

**注意顺序**：首次备案通过之前，域名**不能解析**到境内服务器，所以备案期间站点继续留在 `cherishxie.github.io`，备案通过后再切 DNS。

---

## 1. 现状盘点（为什么能纯静态迁）

从仓库看，当前架构是：

- **产物**：`./scripts/build-site.sh` 生成 `_site/`，约 22 MB；其中 `downloads/` 6.5 MB（小工具 zip + 3 个 Excel）、`price-trends/` 5.6 MB、`assets/` 3.9 MB、`price-history/` 1.8 MB。
- **部署**：`.github/workflows/deploy.yml` 用 `actions/deploy-pages` 发到 GitHub Pages；`deploy-dev.yml` 把 `main`（根）和 `dev`（`/dev/`）打进同一个 artifact。
- **无后端**：价格由 `update-jx3-prices.yml` 每 30 分钟抓取后提交 `assets/data.js`，再由 Pages 部署触发。没有数据库、没有服务端接口。
- **PWA**：`site/sw.js` 预缓存应用壳，`data.js` 单独缓存；`manifest.webmanifest` 的 `start_url`/`scope` 都是 `./`（相对路径）。
- **CDN 兜底**：`index.html` 里有一段 jsDelivr 回退加载逻辑（`cdn.jsdelivr.net/gh/cherishXie/...`），构建时替换 `__CDN_REF__` / `__CDN_VERSION__`。
- **路径**：当前站点在 `/JX3-AH-Calculator/` 子路径下，**换到根域名后旧链接会 404**（见第 9 节）。

判断：除了“路径从子目录变根目录”和“PWA origin 变了”，**代码本身几乎不用改**，主要工作量在云资源、备案和 CI。

---

## 2. 方案对比

| 方案 | 备案 | 国内速度 | 年成本 | 运维 | 适合 |
| --- | --- | --- | --- | --- | --- |
| **A. COS + CDN + 境内备案**（推荐） | 必须 | ★★★★★ | ~150–300 元 | 低 | 国内用户为主，想稳定、可控 |
| B. 轻量服务器 + Nginx + 备案 | 必须 | ★★★☆（受 3–5 Mbps 带宽限制） | ~100–200 元 | 中（要管系统/证书/安全） | 以后要加动态接口时 |
| C. COS 香港/境外 + CDN 境外 | 免备案 | ★★☆（跨境延迟） | ~150–300 元 | 低 | 不想等备案，能接受速度 |
| D. 继续 GitHub Pages + 自定义域名 | 免备案 | ★★☆（Fastly，国内不稳） | 0 元 + 域名 | 极低 | 先试水，或海外用户为主 |

**推荐 A**：静态站放 COS 最省钱、最省运维；CDN 负责境内加速和 HTTPS；备案是唯一的一次性门槛。
**B 不推荐**：轻量服务器带宽通常 3–5 Mbps，首屏 22 MB 的站会明显慢，还要自己维护 Nginx 和证书。
**C 是备选**：如果不想等 2–4 周备案，可以先上香港节点，之后再迁回境内（重新备案/接入备案）。

---

## 3. 需要准备什么（清单）

### 3.1 账号与资质

- [ ] 腾讯云账号，完成**实名认证**（个人或企业，决定备案主体）。
- [ ] 一个**境内注册商**的域名（腾讯云/阿里云均可），域名所有者 = 备案主体。
- [ ] 个人备案：身份证、本人实名手机号、邮箱、应急联系人。
- [ ] 企业备案：营业执照、法人身份证、网站负责人身份证、授权书（部分省份）。
- [ ] 非本省户籍在部分省份备案需要**居住证/社保**，先查目标省份管局要求。

### 3.2 云资源

- [ ] **备案资格**：境内轻量应用服务器或 CVM，**包年包月 ≥3 个月**，有公网 IP，带宽 >0。
  - 个人账号**不能**生成“备案授权码”，只能用自己名下的服务器备案。
  - 如果你已有腾讯云**云开发（TCB）**环境且剩余有效期 >6 个月，开启“固定公网 IP”后也可用于备案（可省一台轻量，需在控制台确认资格）。
- [ ] **COS 存储桶**：地域建议广州/上海（离用户近），访问权限“私有读写”（走 CDN 回源），开启静态网站。
- [ ] **CDN**：开通 + 添加加速域名（域名必须已备案）。
- [ ] **SSL 证书**：免费证书（90 天）或付费证书；也可用 acme.sh + DNSPod API 自动续期。

### 3.3 资金

- [ ] 域名：`.com` 首年约 60–90 元，续费约 80–90 元；`.cn` 更便宜。
- [ ] 轻量：活动价约 99 元/年，非活动按 3 个月买约 30–60 元。
- [ ] CDN：按量 0.21 元/GB（境内 0–2TB 档），或买流量包。
- [ ] 备案本身**免费**。

---

## 4. 时间线

| 阶段 | 事项 | 耗时 |
| --- | --- | --- |
| D0 | 注册/实名腾讯云；买域名并实名 | 0.5 天 |
| D0+1–3 | 等域名实名信息同步工信部（官方建议 ≥3 天） | 3 天 |
| D0 | 买轻量（3 个月+），确认有公网 IP | 当天 |
| D1 | 腾讯云备案小程序提交首次备案 | 1 天 |
| D1–D2 | 腾讯云初审（会打电话核对） | 1–2 工作日 |
| D2–D16 | 管局审核（广东约 8–15 工作日，全国上限 20） | 2–3 周 |
| 通过后 | 配置 CDN + 证书 + 缓存，切 DNS | 半天 |
| 上线后 30 日内 | 公安联网备案 | 1 天 |

**并行策略**：备案提交后，就可以在 COS 里传文件、在 CDN 控制台把配置先建好（域名未备案时加不了境内加速，可以先建桶、设缓存规则、传证书）。真正切换只差 DNS。

---

## 5. CDN 怎么买、怎么配

### 5.1 计费方式怎么选

腾讯云 CDN 两种基础计费（二选一）：

- **按流量**（推荐）：按节点流出的实际流量计费，支持流量包抵扣，适合流量波动大的站。
  - 境内 0–2 TB 档：**0.21 元/GB**；2–10 TB 档：0.20 元/GB（月度阶梯累进）。
- **按带宽**：按峰值带宽计费，不支持流量包，适合带宽平稳的业务。

增值费用：

- **HTTPS 请求数**：每月前 **300 万次免费**，超出 **0.05 元/万次**。
- **回源流量**：CDN **不收取**回源流量费（COS 侧同地域回源走内网，也不产生外网下行）。
- QUIC、实时日志等默认不开，不产生费用。

> 结论：这个站开 HTTPS 后，正常量级（每月几十万请求）HTTPS 费用为 0；主要成本就是 CDN 流量。

### 5.2 购买步骤（控制台）

1. 登录 [CDN 控制台](https://console.cloud.tencent.com/cdn)，首次进入点“开通服务”。
2. **计费方式**选“按流量计费”（默认小时结）。
3. 到 [CDN 流量包购买页](https://buy.cloud.tencent.com/cdn_package) 选规格（如 100 GB / 500 GB / 1 TB）。流量包比按量便宜，一般 1 年有效，用完自动转按量。
   - 估算：月 50 GB ≈ 10.5 元；100 GB ≈ 21 元；300 GB ≈ 63 元。先买 100 GB 试跑，月底看账单再调。
4. **添加加速域名**：
   - 域名：`jx3.example.com`（或根域名，需已备案）
   - 加速区域：**中国境内**
   - 业务类型：**静态加速**
   - 源站类型：**对象存储 COS** → 选你的 bucket（或“自有源”填 COS 自定义源站域名）
   - 回源协议：HTTPS；回源 Host：自定义源站域名
5. **配置 CNAME**：把 CDN 给的 `xxx.cdn.dnsv1.com` 加到 DNSPod 的 CNAME 记录，等生效（几分钟）。
6. **HTTPS**：SSL 控制台申请免费证书（单域名，90 天）→ CDN 域名管理里“配置证书” → 开启“强制 HTTPS 跳转”。
7. **缓存规则**（按路径，优先级从上到下）：

   | 路径 | 缓存时间 | 原因 |
   | --- | --- | --- |
   | `/index.html`、`/sw.js`、`/version.json`、`/updates.json`、`/manifest.webmanifest` | **不缓存**（no-cache） | 发布要立刻生效 |
   | `/assets/data.js` | 不缓存或 5 分钟 | 价格每 30 分钟更新 |
   | `/assets/*.js`、`/assets/*.css` | 10 分钟 | 文件名没有 hash，不能长缓存 |
   | `/icons/*`、`/brand/*` | 7 天 | 基本不变 |
   | `/downloads/*` | 1 天 | 大文件、更新少 |
   | `/price-history/*`、`/price-trends/*` | 1 小时 | 数据类 |
   | 其他 | 1 小时 | 兜底 |

   - 保留“忽略参数”**关闭**（不要忽略 query string）。
   - 开启“智能压缩”（Gzip/Brotli），可把 JS/CSS/JSON 压掉 60–80%。
   - 开启 HTTP/2。
8. **防刷与封顶**（重要）：
   - CDN 控制台 → 用量封顶：按流量设置日封顶（如 50 GB/天），超出返回 404 或停用，避免被刷出高额账单。
   - 配置告警：流量/带宽/HTTPS 请求数达到 80% 时短信/邮件。
   - 防盗链：Referer 白名单（允许空 Referer，否则微信/小红书内置浏览器可能被拦）。
9. **刷新**：发布后调 `PurgePathCache` 刷目录，`PurgeUrlsCache` 刷关键文件（见第 7 节）。

### 5.3 COS 侧配置

1. 创建存储桶：地域广州，访问权限**私有读写**，开启“静态网站”。
2. 静态网站设置：索引文档 `index.html`；错误文档可设 `index.html` 或留默认。
3. 绑定**自定义源站域名**（`jx3.example.com`），用于 CDN 回源。
4. 注意：**2024-01-01 之后创建的桶，默认域名不再支持直接访问对象**，必须走自定义域名 + CDN。所以别指望先用 `cos-website.ap-guangzhou.myqcloud.com` 上线测试。
5. 上传：`coscli sync _site/ cos://<bucket>/ --delete`。
6. MIME：`manifest.webmanifest` 建议元数据设为 `application/manifest+json`；`.iqy`/`.pq`/`.zip`/`.xlsx` 保持默认下载类型即可。

---

## 6. 备案怎么走（ICP + 公安）

### 6.1 备案类型

- **首次备案**：主体 + 域名第一次备案，本次适用。
- 后续换接入商（如从腾讯云换阿里云）要办**接入备案**；换服务器但仍在腾讯云，一般不用重备。
- 一个腾讯云主账号只能给**一个主体**备案；一个主体也只能在一个主账号备案。
- 个人备案一个订单只能备 **1 个网站**（1 个域名）。

### 6.2 域名要求（最容易卡住）

- 域名在有效期内。
- 已完成**实名认证**，且**信息同步工信部约需 3 天**，建议实名后至少等 3 天再提交备案。
- 备案主体 = 域名所有者（个人：姓名/证件号一致）。
- 必须是**工信部批复的后缀**（`.com/.cn/.net` 等；`.org` 等特殊后缀新增备案受限）。
- 境外注册商的域名不能直接备案，需转入境内服务商。

### 6.3 需要准备的材料

个人：

- 身份证正反面照片
- 本人手机号（部分省份要求本省号）、邮箱
- 应急联系人姓名 + 手机号
- 人脸核验（腾讯云备案小程序）
- 网站名称（3 个字以上）、网站服务内容描述
- 域名证书（控制台可下载）
- 部分省份：居住证/社保/暂住证明

企业：

- 营业执照
- 法定代表人身份证
- 网站负责人身份证 + 授权书（非法人时）
- 公章（部分材料需盖章）
- 网站名称、服务内容

### 6.4 流程

1. 腾讯云控制台 → ICP 备案 → 首次备案（或用“腾讯云备案”小程序）。
2. 填写主体信息 → 网站信息（名称、域名、服务内容）→ 上传证件 → 人脸核验。
3. 提交 → 腾讯云初审（**1–2 个工作日**，会打 010-5610-xxxx 电话核对，注意接听）。
4. 初审通过 → 提交管局 → 手机会收到**工信部短信核验**，**24 小时内**完成，否则订单失效。
5. 管局审核：广东约 **8–15 个工作日**，全国上限 20 个工作日（不含节假日）。
6. 通过 → 收到备案号（如 `粤ICP备2026xxxxxx号`）→ 在网站底部展示并链接到 `https://beian.miit.gov.cn/`。
7. **网站开通后 30 日内**做**公安联网备案**：`https://beian.mps.gov.cn/`，个人选个人用户，填主体/网站信息，审核通过后把“公安备案号”和图标也放到页脚。

### 6.5 网站名称怎么起（决定退回率）

规则要点：

- 3 个字以上，不能纯数字/纯英文，不能含“中国/中华/国家/人名/地名”等。
- 个人网站不能含公司、组织、地名、成语；不能以域名或姓名命名。
- 个人网站**不能涉及经营性内容**：不能出现“购买、买卖、交易、优惠券、电子商务”等字眼。
- 名称要能体现网站内容。

建议名称（三选一，提交前再对照省份要求）：

- `剑三物价查询工具`
- `剑三生活技艺计算器`
- `剑三物价数据站`

避免：`剑网3交易助手`、`剑三物价买卖`、`XX公司剑三工具`。

### 6.6 常见退回原因

- 域名实名信息未同步（等 3 天再提交）。
- 网站名称含禁用词/经营性词汇。
- 手机号非本人或非本省（按省份要求）。
- 应急联系人信息不真实/打不通。
- 主体在别处有未完成的备案订单（一个主体同时只能有一个流程中订单）。
- 网站内容与备案描述不符（管局抽查时网站打不开或内容不符）。
- 云服务器剩余有效期不足 1 个月。

### 6.7 备案期间能不能访问？

**首次备案通过前，域名不能解析**（腾讯云文档明确要求）。所以：

- 备案期间继续用 `https://cherishxie.github.io/JX3-AH-Calculator/`。
- 不要把域名解析到境内服务器，否则会被拦截，还可能影响审核。
- 备案通过后再加 DNS 解析 / CNAME。

---

## 7. 代码与 CI 改造

### 7.1 GitHub Actions 增加腾讯云发布 job

在 `deploy.yml` 的 `pages` job 之后加一个 job（与 `pages` 并行也可以）：

```yaml
  deploy-tencent:
    needs: pages
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ needs.changelog.outputs.revision }}
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - name: Build site
        run: |
          ./scripts/build-minitool.sh
          ./scripts/build-site.sh
      - name: Install coscli / tccli
        run: |
          curl -fsSL https://github.com/tencentyun/coscli/releases/latest/download/coscli-linux-amd64 \
            -o /usr/local/bin/coscli && chmod +x /usr/local/bin/coscli
          python3 -m pip install --quiet tccli
      - name: Sync to COS
        env:
          TENCENTCLOUD_SECRET_ID: ${{ secrets.TENCENTCLOUD_SECRET_ID }}
          TENCENTCLOUD_SECRET_KEY: ${{ secrets.TENCENTCLOUD_SECRET_KEY }}
          BUCKET: ${{ vars.COS_BUCKET }}
        run: |
          coscli config add -b "$BUCKET" -r ap-guangzhou \
            -i "$TENCENTCLOUD_SECRET_ID" -k "$TENCENTCLOUD_SECRET_KEY"
          coscli sync _site/ "cos://$BUCKET/" --delete --force
      - name: Purge CDN
        env:
          TENCENTCLOUD_SECRET_ID: ${{ secrets.TENCENTCLOUD_SECRET_ID }}
          TENCENTCLOUD_SECRET_KEY: ${{ secrets.TENCENTCLOUD_SECRET_KEY }}
        run: |
          tccli cdn PurgePathCache --cli-region ap-guangzhou \
            --Paths.0 "https://${{ vars.SITE_DOMAIN }}/" --FlushType flush
          tccli cdn PurgeUrlsCache --cli-region ap-guangzhou \
            --Urls.0 "https://${{ vars.SITE_DOMAIN }}/index.html" \
            --Urls.1 "https://${{ vars.SITE_DOMAIN }}/sw.js" \
            --Urls.2 "https://${{ vars.SITE_DOMAIN }}/version.json" \
            --Urls.3 "https://${{ vars.SITE_DOMAIN }}/updates.json"
```

- `coscli config add` 的参数以实际版本为准（`coscli --help`）。
- 需要配置的 GitHub Secrets/Variables：
  - `TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`
  - `vars.COS_BUCKET`（如 `jx3-site-1250000000`）
  - `vars.SITE_DOMAIN`（如 `jx3.example.com`）
- 权限最小化：给子账号一条自定义策略，只允许该 bucket 的 COS 读写 + `cdn:PurgePathCache` / `cdn:PurgeUrlsCache`，不要用主账号密钥。
- 密钥不要写进仓库；定期轮换。

### 7.2 需要改的代码/构建

1. **备案号注入**：`index.html` 页脚加占位符（如 `__ICP_BEIAN__`），`build-site.sh` 里用环境变量替换；公安备案号同理。上线前必须显示，否则管局复查会被要求整改。
2. **jsDelivr 兜底**：上线后主力是腾讯云 CDN，`cdn.jsdelivr.net` 在国内不稳定，建议保留但降级为纯兜底，或改成备用域名。
3. **缓存头**：优先用 CDN 缓存规则（零代码）；如果要从源站控制，可在上传时给对象打 `Cache-Control` 元数据。
4. **PWA 换 origin**：`start_url`/`scope` 是相对路径，换根域名没问题；但**已安装的 PWA 属于旧 origin**，用户需要重新“添加到主屏幕”，无法自动迁移——这是隐藏成本，提前在更新说明里告知。
5. **旧路径**：如果新站部署在根域名，旧的 `/JX3-AH-Calculator/...` 链接会 404。可选：
   - 在 GitHub Pages 保留一个跳转页（但 Pages 会被下一次部署覆盖）；
   - 或在 CDN 上配置“前缀匹配重定向”（把 `/JX3-AH-Calculator/` 301 到 `/`）；
   - 或直接接受旧链接失效（分享出去的链接主要是首页，影响有限）。

### 7.3 迁移后验收清单

- [ ] `https://域名/` 200，HTTPS 证书有效，HTTP 自动跳 HTTPS
- [ ] `version.json` 的 `commit` 是本次发布提交
- [ ] `updates.json` 正常，PWA 能弹更新
- [ ] `assets/data.js` 是最近一次抓价（对比 `priceUpdatedAt`）
- [ ] `downloads/jx3-minitool.zip`、`downloads/jx3-excel.xlsx` 可下载，大小正确
- [ ] `sw.js` 响应头 `Cache-Control: no-cache`
- [ ] 手机 4G 访问首屏 < 3 秒
- [ ] 页脚能看到 ICP 备案号（+ 公安备案号）并可点击
- [ ] CDN 用量封顶/告警已生效
- [ ] 回滚预案：DNS 改回 GitHub Pages（TTL 建议 600 秒）

---

## 8. 成本估算

假设：月 CDN 流量 100 GB、HTTPS 请求 < 300 万次。

| 项目 | 费用 | 说明 |
| --- | --- | --- |
| 域名 `.com` | 60–90 元/年 | 首年优惠，续费约 80–90 |
| 轻量应用服务器 | 30–99 元/年 | 仅为备案资格；活动价 99 元/年 |
| COS 存储 | < 0.1 元/月 | 22 MB × 0.118 元/GB/月 |
| COS 请求 | < 1 元/月 | 发布时才批量写 |
| CDN 流量 100 GB | ~21 元/月 | 0.21 元/GB；买流量包更便宜 |
| HTTPS 请求 | 0 元 | 300 万次/月免费 |
| SSL 证书 | 0 元 | 免费 90 天，需续期 |
| 备案 | 0 元 | 免费 |
| **合计** | **约 150–300 元/年 + 流量** | 流量越大越接近按量价 |

对比 GitHub Pages：0 元。迁到腾讯云买的是**国内访问速度和稳定性**，以及**可控的发布链路**。

---

## 9. 风险与坑

1. **备案是唯一硬门槛**：管局 2–4 周，且可能退回。预留缓冲，别卡在活动/推广前上线。
2. **备案期间不能解析**：站点继续留在 github.io，用户无感，但别提前把域名指到境内。
3. **新桶默认域名不可直接访问**：2024 年后创建的 COS 桶必须走自定义域名，所以“先上线再备案”走不通。
4. **CDN 盗刷**：静态站也会被刷流量。务必开用量封顶 + 告警 + Referer 防盗链。
5. **免费证书 90 天**：忘了续期会全站打不开。用 acme.sh + DNSPod API 自动续，或日历提醒。
6. **双层缓存**：CDN 缓存 + Service Worker 缓存，更新不生效时两边都要清。
7. **data.js 缓存**：价格每 30 分钟更新，`assets/data.js` 千万别设长缓存，否则用户看到旧价。
8. **游戏内容合规**：站名/文案避免“交易/买卖/代练/私服”；加“非官方、数据仅供参考”免责声明；数据来源要合规，别直接爬未授权平台。
9. **经营性认定**：个人备案不能做经营性内容；以后接广告/会员/收费，需企业主体 + ICP 许可证（增值电信业务经营许可证）。
10. **主体/域名变更**：域名过户、主体变更会导致备案注销，需重新备案。
11. **PWA 换 origin**：老用户需重新安装；旧链接 404。
12. **小程序不受影响**：`miniapp/` 的微信小程序备案是另一套流程，和网站备案独立。

---

## 10. 需要你确认的 3 件事

1. **备案主体**：用个人还是企业？个人更简单，但不能做经营性内容；企业可商业化，材料更多。
2. **域名**：已有域名还是新买？想用哪个（后缀/名称）？必须是境内注册商 + 实名 + 工信部批复后缀。
3. **是否接受 2–4 周备案 + 约 200 元/年**：如果不接受，可以先走方案 C（香港免备案）或方案 D（GitHub Pages + 自定义域名）。

---

## 参考

- [腾讯云 COS 设置静态网站](https://cloud.tencent.com/document/product/436/32670)
- [腾讯云 CDN 计费概述](https://cloud.tencent.com/document/product/228/2949)
- [腾讯云 CDN 增值服务计费（HTTPS 请求数）](https://cloud.tencent.com/document/product/228/75563)
- [腾讯云 备案云资源（CVM/轻量/Serverless/云开发）](https://cloud.tencent.com/document/product/243/18908)
- [腾讯云 备案授权码（个人账号不可生成）](https://cloud.tencent.com/document/product/243/19621)
- [腾讯云 准备 ICP 备案域名](https://cloud.tencent.com/document/product/243/18905)
- [腾讯云 备案限制说明](https://cloud.tencent.com/document/product/243/18911)
- [腾讯云 备案审核时长](https://cloud.tencent.com/document/product/243/19650)
- [腾讯云 网站命名建议](https://cloud.tencent.com/document/product/243/11740)
- [腾讯云 公安联网备案流程指引](https://cloud.tencent.com/document/product/243/19142)
- [腾讯云 免费 SSL 证书概述](https://cloud.tencent.com/document/product/400/89868)
