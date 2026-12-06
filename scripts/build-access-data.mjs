#!/usr/bin/env node
/**
 * 生成 assets/access-data.js：物品获取方式/商店/硬缺口/稀有来源。
 * 数据源：assets/data.js + scripts/item-access-source.json。
 * 该文件只做静态标签；商店价优先 item.shopPrice，缺省仍以目录 base 为准。
 * 代币商店（c=token）不参与金币固定价，避免把天工币/代币商品误当金币商店价。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcPath = path.join(ROOT, 'assets/data.js');
const src = fs.readFileSync(srcPath, 'utf8');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const DATA = sandbox.window.JX3Data;
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/item-access-source.json'), 'utf8'));
// 商店购买价：来自 JX3BOX /craft/price，冻结在 item-access-source.json 中。
// 这里生成 p（金价）与 lock=1；运行时任何手动/行情更新都不得覆盖。
const shopPrices = cfg.shopPrices || {};

const gatherOut = new Set();
for (const r of DATA.recipes || []) {
  if (r.kind !== 'gather') continue;
  for (const o of r.outputs || []) gatherOut.add(o.item);
}
const craftOut = new Set();
for (const r of DATA.recipes || []) {
  if (r.kind !== 'craft') continue;
  for (const o of r.outputs || []) craftOut.add(o.item);
}
const vendor = new Set(cfg.vendor || []);
const tokenVendors = new Set(cfg.tokenVendors || []);
const hard = cfg.hard || {};
const rare = cfg.rare || {};
const items = {};
for (const it of DATA.items || []) {
  let type = 'unknown';
  let source = '交易行/采集';
  let vendorFlag = false;
  if (hard[it.id]) { type = 'hard'; source = hard[it.id].source || '无稳定来源'; }
  else if (vendor.has(it.id)) {
    type = 'vendor';
    vendorFlag = true;
    source = tokenVendors.has(it.id) ? '天工币商店（代币）' : (cfg.vendorSources[it.id] || '主城商店');
  }
  else if (rare[it.id]) { type = 'rare'; source = rare[it.id].source || '稀有来源'; }
  else if (gatherOut.has(it.id)) { type = 'gather'; source = '采集'; }
  else if (craftOut.has(it.id) || it.kind === 'product') { type = 'craft'; source = '制造'; }
  items[it.id] = { t: type, s: source, v: vendorFlag ? 1 : 0 };
  // c=gold：金币商店常驻；c=token：代币商店，不能直接套用金币固定价。
  if (vendorFlag) items[it.id].c = tokenVendors.has(it.id) ? 'token' : 'gold';
  const shop = shopPrices[it.id];
  if (shop) {
    if (!vendorFlag || tokenVendors.has(it.id)) {
      throw new Error(`shopPrices 只能用于金币商店物品：${it.id}`);
    }
    const v = Number(shop.v);
    if (!Number.isFinite(v) || !(v > 0)) {
      throw new Error(`shopPrices 价格无效：${it.id} = ${shop.v}`);
    }
    // p = 金币商店购买价（金）；lock = 系统冻结，不允许任何本地修改。
    items[it.id].p = Math.round(v * 100) / 100;
    items[it.id].lock = 1;
    if (shop.shopName && shop.shopName !== it.name) items[it.id].pn = shop.shopName;
  }
}
const out = {
  meta: {
    verifiedAt: cfg.verifiedAt || '',
    policy: cfg.policy || 'vendor-first',
    shopPriceVerifiedAt: cfg.shopPriceVerifiedAt || '',
    shopPriceSource: cfg.shopPriceSource || ''
  },
  items
};
const missingShop = Object.keys(shopPrices).filter((id) => !items[id] || !items[id].p);
if (missingShop.length) {
  throw new Error(`shopPrices 引用了目录中不存在或无价格的物品：${missingShop.join(', ')}`);
}
const text = '/* 物品获取方式 · 由 scripts/build-access-data.mjs 生成 */\nwindow.JX3Access = ' + JSON.stringify(out, null, 1) + ';\n';
fs.writeFileSync(path.join(ROOT, 'assets/access-data.js'), text);

// 小程序不能直接读 window.JX3Access，生成同一份冻结价的 JSON 供 shared/engine 导入。
if (Object.keys(shopPrices).length) {
  const mpFile = path.join(ROOT, 'miniapp/src/shared/system-prices.json');
  const mpOut = {
    meta: {
      verifiedAt: cfg.shopPriceVerifiedAt || '',
      source: cfg.shopPriceSource || '',
      currency: 'gold'
    },
    items: shopPrices
  };
  fs.writeFileSync(mpFile, JSON.stringify(mpOut, null, 2) + '\n');
  console.log('wrote miniapp/src/shared/system-prices.json', Object.keys(shopPrices).length, 'items');
}

// 小工具使用同一份获取方式标签，但只保留它自己的目录物品。
const miniFile = path.join(ROOT, 'minitool/assets/data.js');
if (fs.existsSync(miniFile)) {
  const miniSandbox = { window: {} };
  vm.createContext(miniSandbox);
  vm.runInContext(fs.readFileSync(miniFile, 'utf8'), miniSandbox);
  const miniData = miniSandbox.window.JX3Data || {};
  const miniOutFile = path.join(ROOT, 'minitool/assets/access-data.js');
  // 保持小工具既有子集，避免把网页端 1117 项全部塞进离线包。
  let miniKeys = null;
  try {
    const prev = { window: {} };
    vm.createContext(prev);
    vm.runInContext(fs.readFileSync(miniOutFile, 'utf8'), prev);
    miniKeys = new Set(Object.keys(prev.window.JX3Access.items || {}));
  } catch (e) { /* 首次生成时没有旧文件 */ }
  const miniItems = {};
  for (const it of miniData.items || []) {
    // 新冻结的系统商店价物品即使不在旧子集里也要补进来，否则小工具漏锁。
    if (items[it.id] && (!miniKeys || miniKeys.has(it.id) || items[it.id].lock)) miniItems[it.id] = items[it.id];
  }
  const miniOut = { meta: out.meta, items: miniItems };
  fs.writeFileSync(miniOutFile,
    '/* 物品获取方式 · 由 scripts/build-access-data.mjs 生成 */\nwindow.JX3Access = ' + JSON.stringify(miniOut, null, 1) + ';\n');
  console.log('wrote minitool/assets/access-data.js', Object.keys(miniItems).length, 'items');
}
console.log('wrote assets/access-data.js', Object.keys(items).length, 'items');
