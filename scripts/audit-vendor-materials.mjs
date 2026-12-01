#!/usr/bin/env node
/**
 * 配方中的商店可购材料审计：
 *   node scripts/audit-vendor-materials.mjs
 *   node scripts/audit-vendor-materials.mjs --json
 *
 * 商店价口径：物品 access 标记为 vendor 时，优先 item.shopPrice，缺省回退 item.base。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function load(file) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox);
  return sandbox.window;
}
const W = load('assets/data.js');
W.JX3Access = load('assets/access-data.js').JX3Access;
const DATA = W.JX3Data;
const ACCESS = W.JX3Access;
const itemById = Object.fromEntries((DATA.items || []).map((i) => [i.id, i]));
const isVendor = (id) => {
  const a = ACCESS.items && ACCESS.items[id];
  return !!(a && (a.t === 'vendor' || a.v));
};

const rows = new Map();
for (const recipe of DATA.recipes || []) {
  if (recipe.kind !== 'craft') continue;
  for (const mat of recipe.materials || []) {
    if (!isVendor(mat.item)) continue;
    const item = itemById[mat.item];
    const access = ACCESS.items[mat.item];
    const currency = access.c === 'token' ? 'token' : 'gold';
    const row = rows.get(mat.item) || {
      id: mat.item,
      name: item ? item.name : mat.item,
      source: access.s || '主城商店',
      currency,
      shopPrice: currency === 'token' ? 0 : (Number(item && (item.shopPrice != null ? item.shopPrice : item.base)) || 0),
      recipes: [],
      totalQty: 0
    };
    row.recipes.push(recipe.name);
    row.totalQty += Number(mat.qty) || 0;
    rows.set(mat.item, row);
  }
}

const out = [...rows.values()].sort((a, b) => b.recipes.length - a.recipes.length || a.name.localeCompare(b.name, 'zh-CN'));
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ count: out.length, items: out }, null, 2));
} else {
  const gold = out.filter((r) => r.currency !== 'token');
  console.log('配方中的商店可购材料：' + out.length + ' 种（金币商店 ' + gold.length + ' · 代币商店 ' + (out.length - gold.length) + '）\n');
  console.log('| 物品 | 类型 | 商店来源 | 商店价(金) | 涉及配方 | 总需求量 | 代表配方 |');
  console.log('| --- | --- | --- | ---: | ---: | ---: | --- |');
  for (const r of out) {
    console.log('| ' + r.name + ' | ' + (r.currency === 'token' ? '代币' : '金币') + ' | ' + r.source + ' | ' + (r.shopPrice > 0 ? r.shopPrice.toFixed(2) : '—') + ' | ' + r.recipes.length + ' | ' + r.totalQty + ' | ' + r.recipes.slice(0, 3).join('、') + ' |');
  }
}
