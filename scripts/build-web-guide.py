#!/usr/bin/env python3
"""Build the 13-page phone note HTML (1080x1440 layout) for Xiaohongshu.

Usage: python3 scripts/build-web-guide.py
Then:  python3 scripts/render-web-guide.py
"""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build" / "web-guide-src" / "mobile.html"
TOTAL = 13

MODULES = [
    dict(
        slug="overview", no="03", kicker="02 / 功能模块 · 总览",
        title="今天精力花在哪",
        lead="4 张 KPI + Top 10 + 满精力分配，先看结论，再点进配方。",
        shot="overview.png", caption="总览 · 梦江南 · 亮色主题",
        steps=[
            ("看四张 KPI", "最高收益、盈利配方、行情校准、满精力预估。"),
            ("用 Top 10", "切制造 / 采集 / 品阶，点条形直接打开配方。"),
            ("按预算分配", "改 3,000 精力预算，按收益贪心排单。"),
        ],
        tip="预估已扣 5% 交易税，不含暴击与市场深度，是上限不是保底。",
    ),
    dict(
        slug="skills", no="04", kicker="03 / 功能模块 · 生活技艺",
        title="8 技艺成本一页看清",
        lead="采集 3 类、制造 5 类；选中技艺，成本与收益逐行摊开。",
        shot="skills.png", caption="生活技艺 · 神农 · 梦江南",
        steps=[
            ("左栏选技艺", "神农 / 采金 / 庖丁；锻造 / 缝纫 / 制药 / 烹饪 / 梓匠。"),
            ("筛出能做的", "搜索、品阶、仅看盈利，或切「可做 / 谨慎」。"),
            ("点行看详情", "核对材料与税；点「编辑配方」直接改。"),
        ],
        tip="点「收益 / 精力」表头排序；底部材料价可直接改。",
    ),
    dict(
        slug="prices", no="05", kicker="04 / 功能模块 · 行情",
        title="先分清哪个价能信",
        lead="实价、商店、示例、缺价四种状态分开看，先补常做材料。",
        shot="prices.png", caption="行情 · 物品价格库 · 梦江南",
        steps=[
            ("看四个状态", "示例价不参与可做，缺价按 0 计。"),
            ("表格里直接改", "失焦或回车保存；清空恢复示例价。"),
            ("批量录入", "粘贴「物品名 价格」，一键导入当前服。"),
        ],
        tip="跨服比价在页面底部；右上角可导出 CSV。",
    ),
    dict(
        slug="stones", no="06", kicker="05 / 功能模块 · 五行石",
        title="合到几级最赚",
        lead="快速合成 vs 最优合成；7/8 级直接看爆率盈亏线。",
        shot="stones.png", caption="五行石合成 · 1→8 级 · 梦江南",
        steps=[
            ("看四张 KPI", "6 级成本、最赚合成、7/8 级盈亏线。"),
            ("对比两条路线", "省金 / 省精力 / 高收益，成本含前序精力。"),
            ("填爆率", "7/8 级没有保底，填当前爆率算期望。"),
        ],
        tip="售价扣 5% 税；7/8 级样本少，先用本服价格校准。",
    ),
    dict(
        slug="analysis", no="07", kicker="06 / 功能模块 · 精力收益分析",
        title="先过「可做」这一关",
        lead="按本服报价判断能不能做，再看排行、分布和组合。",
        shot="analysis.png", caption="精力收益分析 · 可做 / 谨慎 · 梦江南",
        steps=[
            ("先定筛选", "默认只看可做 / 谨慎；切全部才显示不可做。"),
            ("看排行", "条形按收益排序，虚线是全站中位。"),
            ("再验证", "散点看异常，箱线看稳定，双制品对比。"),
        ],
        tip="可做组合按 3,000 精力分配；缺价 / 亏损默认不进榜。",
    ),
    dict(
        slug="breakthrough", no="08", kicker="07 / 功能模块 · 突破升级",
        title="1→50 哪条路线最省",
        lead="8 技艺逐段拆到 30/35/40/45 晋秩与 50 级。",
        shot="breakthrough.png", caption="突破升级 · 烹饪 1→50 · 梦江南",
        steps=[
            ("选技艺和口径", "金币最优 / 精力最优，两种算法。"),
            ("看总账", "收益、经验、精力、次数、突破材料。"),
            ("展开逐段", "点任一段看配方、材料与产出。"),
        ],
        tip="30–50 经验：采集 35,840 / 制造 48,580；1–30 共用实测。",
    ),
    dict(
        slug="trends", no="09", kicker="08 / 功能模块 · 物价走势",
        title="涨跌别只看今天",
        lead="按历史节点回看报价：热力图、红黑榜、单品折线。",
        shot="trends.png", caption="物价走势 · 区间热力图与红黑榜 · 梦江南",
        steps=[
            ("选区间", "今日 / 近 3 日 / 近 7 日；类型、技艺、物品可叠加。"),
            ("扫热力图和红黑榜", "每格是相对首点涨跌，一眼找异动。"),
            ("看单品", "点物品看折线；分布可切原始金币对数。"),
        ],
        tip="各图可下载 PNG，原始数据可导出 CSV；最多保留 7 天。",
    ),
    dict(
        slug="server", no="10", kicker="09 / 功能模块 · 区服趋势",
        title="17 服哪里在涨",
        lead="净广度 = 上涨占比 − 下跌占比，先看强弱，再看单件。",
        shot="server-trends.png", caption="区服趋势 · 区服视角 · 17 服",
        steps=[
            ("区服视角", "热力图 + 净广度榜 + 覆盖度。"),
            ("读覆盖", "首末都有报价才算可比；缺失留空。"),
            ("切物品视角", "看单件 17 服涨跌分布与中位。"),
        ],
        tip="关键词 chips 可一键筛「抗跌 / 承压 / 最强区服」。",
    ),
]

MAP = [
    ("01", "总览", "今天做什么最赚", "#3B82F6"),
    ("02", "生活技艺", "成本一页看清", "#2E9E78"),
    ("03", "行情", "哪个价能信", "#E88A2E"),
    ("04", "五行石", "合到几级最赚", "#A75BE0"),
    ("05", "精力收益", "能不能做", "#E04A7A"),
    ("06", "突破升级", "1→50 路线", "#6692FF"),
    ("07", "物价走势", "最近涨跌", "#22C55E"),
    ("08", "区服趋势", "17 服强弱", "#EAB308"),
]


def foot(no: str) -> str:
    return f'<footer class="foot"><b>剑网三物价助手 · 手机版</b><span class="center">苍生铸世 · 50 级</span><span>{no} / {TOTAL:02d}</span></footer>'


def brandline(no: str) -> str:
    return ('<div class="brandline"><span class="seal">账</span>'
            '<div class="brandtext"><b>剑网三物价助手</b><span>JX3 PRICE LEDGER</span></div>'
            '<span class="spacer"></span><span class="env">WEB · 50 级</span>'
            f'<span class="pageno"><b>{no}</b> / {TOTAL:02d}</span></div>')


def module_page(m: dict) -> str:
    accent = {"overview": "#3B82F6", "skills": "#2E9E78", "prices": "#E88A2E", "stones": "#A75BE0",
              "analysis": "#E04A7A", "breakthrough": "#6692FF", "trends": "#22C55E", "server": "#EAB308"}[m["slug"]]
    steps = "".join(
        f'<div class="step"><div class="n">{i:02d}</div><div><h3>{t}</h3><p>{d}</p></div></div>'
        for i, (t, d) in enumerate(m["steps"], 1)
    )
    return f'''
<section class="page" id="m{m['slug']}" style="--accent:{accent}">
  {brandline(m['no'])}
  <div class="kicker">{m['kicker']}</div>
  <h1>{m['title']}</h1>
  <p class="lead">{m['lead']}</p>
  <figure class="shot"><img src="assets/{m['shot']}" alt="{m['caption']}">
    <figcaption><span class="dot"></span>界面实拍 · {m['caption']}<span class="right">导航 · 左侧「{m['kicker'].split('· ')[-1]}」</span></figcaption>
  </figure>
  <section class="steps">{steps}</section>
  <div class="tip"><span class="tag">TIPS</span><span>{m['tip']}</span></div>
  {foot(m['no'])}
</section>'''


def cover() -> str:
    bars = [
        ("36%", "#3B82F6"), ("58%", "#2E9E78"), ("44%", "#E88A2E"), ("72%", "#A75BE0"),
        ("92%", "#E04A7A"), ("64%", "#6692FF"), ("80%", "#22C55E"), ("50%", "#EAB308"),
    ]
    bars_html = "".join(
        f'<span style="--h:{h};--c:{c}"></span>' for h, c in bars
    )
    return f'''
<section class="page cover" id="mcover" style="--accent:#E10600">
  <div class="bg-grid"></div>
  <div class="orb orb-a"></div>
  <div class="orb orb-b"></div>
  <div class="orb orb-c"></div>
  <div class="watermark">账</div>
  {brandline("01")}
  <div class="kicker">8 个模块 · 苍生铸世 50 级</div>
  <h1>剑网三<br><span class="red">物价助手</span></h1>
  <p class="sub">今天做什么<em>最赚精力？</em></p>
  <div class="bars">{bars_html}</div>
  <div class="cover-url">
    <div class="url-text">
      <div class="label">网页版 · 手机 / 电脑打开</div>
      <div class="addr">https://cherishxie.github.io/<br>JX3-AH-Calculator</div>
    </div>
    <div class="open-arrow" aria-hidden="true">↗</div>
  </div>
  {foot("01")}
</section>'''


def map_page() -> str:
    cards = "".join(
        f'<div class="map-card" style="--mc:{c}"><div class="n">{n}</div><div><h3>{name}</h3><div class="q">{q}</div><div class="d">左侧导航 · P{int(n)+2:02d}</div></div></div>'
        for n, name, q, c in MAP
    )
    return f'''
<section class="page" id="mmap" style="--accent:#3B82F6">
  {brandline("02")}
  <div class="kicker">01 / 功能地图</div>
  <h1>8 个模块，回答 8 个问题</h1>
  <p class="lead">入口都在左侧导航；先选服务器，再校准价格，最后看结论。</p>
  <div class="map-grid">{cards}</div>
  <section class="map-flow">
    <div class="f" style="--accent:#3B82F6"><b>01 选服务器</b><span>右上角下拉，每个服独立价格</span></div>
    <div class="f" style="--accent:#E88A2E"><b>02 校准价格</b><span>先补常做材料，缺价会标出</span></div>
    <div class="f" style="--accent:#E04A7A"><b>03 看结论</b><span>总览定方向，精力收益看能不能做</span></div>
  </section>
  <div class="map-stats">
    <div class="s"><b>5%</b><span>默认交易税</span></div>
    <div class="s"><b>3,000</b><span>默认精力预算</span></div>
    <div class="s"><b>7 天</b><span>走势保留窗口</span></div>
  </div>
  <p class="map-note">价格不是实时行情：先用样本价跑通，再按本服交易行校准。</p>
  {foot("02")}
</section>'''


def detail_page() -> str:
    return f'''
<section class="page" id="mdetail" style="--accent:#3B82F6">
  {brandline("11")}
  <div class="kicker">10 / 通用能力 · 详情与设置</div>
  <h1>改得动，也带得走</h1>
  <p class="lead">点行看配方详情；设置里改口径，导出 JSON 备份。</p>
  <div class="duo">
    <figure class="card"><img src="assets/drawer.png" alt="配方详情"><figcaption class="cap">配方详情</figcaption></figure>
    <figure class="card"><img src="assets/settings.png" alt="设置与备份"><figcaption class="cap">设置与备份</figcaption></figure>
  </div>
  <section class="steps">
    <div class="step"><div class="n">01</div><div><h3>点行看详情</h3><p>成本、税后产值、材料与数据来源都在抽屉里。</p></div></div>
    <div class="step"><div class="n">02</div><div><h3>设置改口径</h3><p>预算、税率、主题、服务器，影响全局计算。</p></div></div>
    <div class="step"><div class="n">03</div><div><h3>导出备份</h3><p>换设备导入 JSON；清缓存前先导出。</p></div></div>
  </section>
  <div class="tip"><span class="tag">TIPS</span><span>数据存在浏览器本机；备份包含服务器、价格、配方与设置。</span></div>
  {foot("11")}
</section>'''


def mobile_page() -> str:
    return f'''
<section class="page" id="mmobile" style="--accent:#2E9E78">
  {brandline("12")}
  <div class="kicker">11 / 使用场景 · 手机端</div>
  <h1>手机打开，像 App 一样用</h1>
  <p class="lead">同一套数据；竖屏变单列，加到主屏幕后从桌面直接进。</p>
  <div class="phone-wrap">
    <div class="phone"><div class="imgwrap"><img src="assets/mobile.png" alt="手机总览"></div><div class="cap">iPhone · 总览</div></div>
    <div class="phone"><div class="imgwrap"><img src="assets/mobile-prices.png" alt="手机行情"></div><div class="cap">iPhone · 行情</div></div>
  </div>
  <section class="steps mobile-steps">
    <div class="step"><div class="n">01</div><div><h3>用对浏览器</h3><p>iPhone 用 Safari，Android 用 Chrome。</p></div></div>
    <div class="step"><div class="n">02</div><div><h3>加到主屏幕</h3><p>分享 → 添加到主屏幕；Chrome 选安装。</p></div></div>
    <div class="step"><div class="n">03</div><div><h3>数据一致</h3><p>同浏览器共享；换设备用 JSON 备份。</p></div></div>
  </section>
  <div class="tip"><span class="tag">TIPS</span><span>安装需要 HTTPS；私密浏览可能不显示「添加到主屏幕」。</span></div>
  {foot("12")}
</section>'''


def start_page() -> str:
    starts = [
        ("01", "选服务器", "右上角下拉，每个服独立价格空间。"),
        ("02", "只校常用材料", "先补 20–30 个，缺价的再补。"),
        ("03", "看可做判断", "先看可做 / 谨慎 / 卡点，别只盯第一名。"),
        ("04", "做一轮再复盘", "记录成交价，用走势回看涨跌。"),
    ]
    start_html = "".join(
        f'<div class="start-item"><div class="n">{n}</div><div><h3>{t}</h3><p>{d}</p></div></div>' for n, t, d in starts
    )
    donts = [
        ("不要一次校准全部", "1,117 项补不完，先做常用的。"),
        ("不要只看第一名", "可能缺价或样本少，先看可做。"),
        ("不要用示例价决策", "示例价只做兼容视图。"),
    ]
    dont_html = "".join(f'<div class="d"><b>{t}</b><span>{d}</span></div>' for t, d in donts)
    faqs = [
        ("价格是实时的吗？", "不是，来自样本价，需按本服校准。"),
        ("缺价为什么按 0 算？", "避免虚高收益，补价后自动重算。"),
        ("换设备怎么迁移？", "设置导出 JSON，新设备导入。"),
        ("和游戏里不一样？", "暴击、署名、市场深度未计入。"),
    ]
    faq_html = "".join(f'<div class="row"><div class="q">{q}</div><div class="a">{a}</div></div>' for q, a in faqs)
    return f'''
<section class="page" id="mstart" style="--accent:#E04A7A">
  {brandline("13")}
  <div class="kicker">12 / 上手路线 · 常见问题</div>
  <h1>先跑通一轮</h1>
  <p class="lead">不用一次校准全部；先做 20–30 个常做材料，跑一轮再复盘。</p>
  <div class="start-grid">{start_html}</div>
  <div class="donts">{dont_html}</div>
  <div class="review"><h2>每周复盘 3 件事</h2><div class="grid">
    <div class="r"><b>看异动</b><span>近 7 日红黑榜找涨跌最猛的物品。</span></div>
    <div class="r"><b>对成交</b><span>记录实际成交价，对比工具预估。</span></div>
    <div class="r"><b>调配方</b><span>长期缺价 / 亏损的配方降权。</span></div>
  </div></div>
  <div class="faq">{faq_html}</div>
  <div class="formulas">
    <div class="f"><span>总成本</span><b>材料 + 手续费</b></div>
    <div class="f"><span>利润</span><b>税后产值 − 成本</b></div>
    <div class="f"><span>精力收益</span><b>利润 ÷ 精力</b></div>
  </div>
  <div class="cta"><div><b>收藏这份手册</b><span>系列 01 · 下一篇：20 个材料跑通第一轮</span></div><div class="mark">账</div></div>
  {foot("13")}
</section>'''


def main() -> None:
    body = "\n".join([cover(), map_page()] + [module_page(m) for m in MODULES] + [detail_page(), mobile_page(), start_page()])
    html = f'''<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=1080, initial-scale=1">
<title>剑网三物价助手 · 手机版功能手册</title><link rel="stylesheet" href="mobile.css"></head>
<body>
{body}
</body></html>'''
    OUT.write_text(html, encoding="utf-8")
    print("wrote", OUT.relative_to(ROOT), f"{len(html)/1024:.0f} KB, {TOTAL} pages")


if __name__ == "__main__":
    main()
