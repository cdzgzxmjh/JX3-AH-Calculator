#!/usr/bin/env node
/**
 * 把 main 的价格层同步到当前分支（dev），保证两个分支使用同一套物价数据。
 *
 * 背景：旧版 "Sync prices to dev" 会在 dev 重新抓一次 JX3BOX，导致同一份行情在
 * main / dev 各记一套节点（相差约 1 分钟），每次合并 100+ 个数据文件冲突。
 * 现在改为只复制 main 的价格层，不再请求接口、不再生成第二套历史。
 *
 * 用法：
 *   node scripts/sync-prices-to-dev.mjs --from origin/main
 *   node scripts/sync-prices-to-dev.mjs --from origin/main --check
 *   node scripts/sync-prices-to-dev.mjs --from origin/main --no-history
 *
 * 做的事：
 *   1. 读 main 的 assets/data.js，把价格层写进当前分支的 assets/data.js：
 *      serverPrices / stonePrices / meta.price* / items[].base、priceSource
 *      保留当前分支的目录、配方、catalogVersion（dev 可能比 main 新）。
 *   2. 重写小程序 catalog.json / market-catalog.json（小工具离线包仍由发布构建处理）。
 *   3. 用 main 的 data/price-history、data/price-trends 覆盖当前分支对应目录。
 *
 * --check 只比较不写入：价格层或历史/走势与 main 不一致时以 1 退出。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildMiniappCatalog,
  serializeMiniappCatalog,
  buildMarketCatalog,
  serializeMarketCatalog,
} = require('./lib/miniapp-catalog.cjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRICE_META_FIELDS = ['priceUpdatedAt', 'stonePriceUpdatedAt', 'priceCoverage', 'serverCoverage', 'disclaimer'];

function clone(value) {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}

export function parseDataText(text) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(text, sandbox);
  if (!sandbox.window.JX3Data) throw new Error('assets/data.js 缺少 window.JX3Data');
  return sandbox.window.JX3Data;
}

export function readDataFromRef(ref, root = ROOT) {
  const text = execFileSync('git', ['show', `${ref}:assets/data.js`], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return parseDataText(text);
}

export function readDataFromFile(root = ROOT) {
  return parseDataText(fs.readFileSync(path.join(root, 'assets/data.js'), 'utf8'));
}

/** 只合并价格层，保留目标分支的目录/配方/catalogVersion。 */
export function mergePriceLayer(target, source) {
  if (!target || !Array.isArray(target.items)) throw new Error('目标 data 缺少 items');
  if (!source || !Array.isArray(source.items)) throw new Error('来源 data 缺少 items');
  if (!source.serverPrices || !Object.keys(source.serverPrices).length) throw new Error('来源 data 缺少 serverPrices');
  const sourceItems = new Map(source.items.map((item) => [item.id, item]));
  let matched = 0;
  let targetOnly = 0;
  let priceChanged = 0;
  for (const item of target.items) {
    const src = sourceItems.get(item.id);
    if (!src) {
      targetOnly += 1;
      continue;
    }
    matched += 1;
    if (item.base !== src.base || (item.priceSource || '') !== (src.priceSource || '')) priceChanged += 1;
    if (src.base !== undefined) item.base = src.base;
    if (src.priceSource) item.priceSource = src.priceSource;
    else delete item.priceSource;
  }
  target.serverPrices = clone(source.serverPrices);
  target.stonePrices = clone(source.stonePrices || {});
  target.meta = target.meta || {};
  for (const key of PRICE_META_FIELDS) {
    if (source.meta && source.meta[key] !== undefined) target.meta[key] = clone(source.meta[key]);
  }
  return {
    matched,
    targetOnly,
    sourceOnly: source.items.length - matched,
    priceChanged,
    priceUpdatedAt: target.meta.priceUpdatedAt || '',
  };
}

/** 与 update-jx3-prices.mjs 的写盘格式保持一致，避免无意义 diff。 */
export function writeWebData(root, data) {
  const json = JSON.stringify(data, null, 2);
  const stamp = data.meta.priceUpdatedAt || new Date().toISOString();
  const header = `/* =========================================================================
   剑网三物价助手 · 苍生铸世 50 级生活技艺数据
   数据版本：${data.meta.catalogVersion}（${data.meta.updatedAt}）
   价格修订：${stamp} · JX3BOX 全服拍卖
   配方：${data.recipes.filter((r) => r.kind !== 'gather').length} 条制造 + ${data.recipes.filter((r) => r.kind === 'gather').length} 条采集
   行情：${data.items.length} 个物品 · 分类 ${(data.meta.categories || []).length} 个
   五行石：1-8 级拍卖价 + 快速/最优合成 + 7/8 爆率盈亏线
   ========================================================================= */
`;
  fs.writeFileSync(path.join(root, 'assets/data.js'), header + 'window.JX3Data = ' + json + ';\n');

  const miniCore = buildMiniappCatalog(data);
  fs.writeFileSync(path.join(root, 'miniapp/src/shared/catalog.json'), serializeMiniappCatalog(miniCore));

  const marketCore = buildMarketCatalog(data);
  const marketDir = path.join(root, 'miniapp/src/market/data');
  fs.mkdirSync(marketDir, { recursive: true });
  fs.writeFileSync(path.join(marketDir, 'market-catalog.json'), serializeMarketCatalog(marketCore));
  return { miniCore, marketCore };
}

export function copyHistoryFromRef(ref, root = ROOT) {
  execFileSync('git', ['checkout', ref, '--', 'data/price-history', 'data/price-trends'], { cwd: root, stdio: 'inherit' });
}

function diffHistoryFromRef(ref, root = ROOT) {
  try {
    execFileSync('git', ['diff', '--quiet', ref, '--', 'data/price-history', 'data/price-trends'], { cwd: root });
    return false;
  } catch {
    return true;
  }
}

function samePriceLayer(a, b) {
  if (JSON.stringify(a.serverPrices) !== JSON.stringify(b.serverPrices)) return false;
  if (JSON.stringify(a.stonePrices || {}) !== JSON.stringify(b.stonePrices || {})) return false;
  for (const key of ['priceUpdatedAt', 'stonePriceUpdatedAt']) {
    if ((a.meta && a.meta[key]) !== (b.meta && b.meta[key])) return false;
  }
  const bItems = new Map(b.items.map((item) => [item.id, item]));
  for (const item of a.items) {
    const src = bItems.get(item.id);
    if (!src) continue;
    if (item.base !== src.base) return false;
    if ((item.priceSource || '') !== (src.priceSource || '')) return false;
  }
  return true;
}

function main() {
  const args = process.argv.slice(2);
  function opt(name, fallback) {
    const idx = args.indexOf('--' + name);
    if (idx < 0) return fallback;
    const next = args[idx + 1];
    return next && !next.startsWith('--') ? next : true;
  }
  const from = opt('from', 'origin/main');
  const check = args.includes('--check');
  const withHistory = !args.includes('--no-history');

  const source = readDataFromRef(String(from));
  const target = readDataFromFile();
  const stats = mergePriceLayer(target, source);

  if (check) {
    const historyDiff = withHistory ? diffHistoryFromRef(String(from)) : false;
    const same = samePriceLayer(target, source);
    if (!same || historyDiff) {
      console.error(`同步检查失败：价格层一致=${same}，历史/走势差异=${historyDiff}`);
      process.exitCode = 1;
      return;
    }
    console.log('同步检查通过：dev 与 main 使用同一套物价数据');
    return;
  }

  writeWebData(ROOT, target);
  if (withHistory) copyHistoryFromRef(String(from));
  console.log(`已同步 ${from} 的价格层：匹配 ${stats.matched} 项，本分支独有 ${stats.targetOnly} 项，价格修订 ${stats.priceUpdatedAt}`);
  if (withHistory) console.log('已复制 main 的 data/price-history 与 data/price-trends');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
