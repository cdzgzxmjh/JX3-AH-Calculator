#!/usr/bin/env node
/**
 * 固定价回归：
 *   node scripts/test-fixed-prices.cjs
 *
 * 覆盖：系统商店价冻结、默认写入、行情不覆盖、手动/删除/导入全部拒绝、
 * normalize 强制回写、非锁定物品仍可本地固定。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const sb = { window: {}, console };
vm.createContext(sb);
const run = (f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb);
run('assets/data.js');
run('assets/access-data.js');
run('assets/core.js');

const D = sb.window.JX3Data;
const A = sb.window.JX3Access;
const C = sb.window.JX3Core;
C.Store.init();
const SID = 's_jiutian';

// 1. 默认固定价：70 种金币商店材料，全部锁定且等于 access-data 的 p
const fixed = C.Store.state.fixedPrices;
assert.equal(Object.keys(fixed).length, 70, '默认固定价应为 70 种');
Object.keys(fixed).forEach((id) => {
  const a = A.items[id];
  assert.ok(a && a.lock === 1, id + ' 应在 access-data 中标记 lock');
  assert.equal(fixed[id].v, a.p, id + ' 固定价应等于系统商店价');
  assert.equal(fixed[id].locked, true, id + ' 应标记 locked');
  assert.equal(C.Store.isLocked(id), true, id + ' Store.isLocked 应为 true');
});
assert.equal(C.Store.fixedPrice('m_m_5_10176').v, 3, '炼火石系统价应为 3');
assert.equal(C.Store.fixedPrice('bairanxian').source, '主城针线商');
assert.equal(C.Store.fixedPrice('m_m_5_89166').v, 20, '黄蜡系统价应为 20');

// 2. 系统固定价优先于本服行情
const locked = C.Store.fixedPrice('bairanxian');
const unit = C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' });
assert.equal(unit.source, 'fixed');
assert.equal(unit.value, locked.v);
assert.equal(unit.locked, true);
assert.ok(C.Store.price(SID, 'bairanxian').v > locked.v, '测试服百染线行情应高于系统价');

// 3. 所有本地修改入口都必须拒绝
const before = C.Store.fixedPrice('bairanxian').v;
assert.equal(C.Store.setPrice(SID, 'bairanxian', 9.99), false, 'setPrice 应拒绝系统价');
assert.equal(C.Store.setFixedPrice('bairanxian', 9.99, '手动'), false, 'setFixedPrice 应拒绝');
assert.equal(C.Store.removeFixedPrice('bairanxian'), false, 'removeFixedPrice 应拒绝');
assert.equal(C.Store.clearPrice(SID, 'bairanxian'), false, 'clearPrice 应拒绝');
assert.equal(C.Store.toggleFixedPrice('bairanxian', false), false, '取消固定应拒绝');
assert.equal(C.Store.fixedPrice('bairanxian').v, before, '系统价不应改变');
assert.equal(C.Store.fixedPrice('bairanxian').locked, true);

// 4. 行情/base 更新不影响系统价
D.serverPrices[SID] = D.serverPrices[SID] || {};
D.serverPrices[SID].bairanxian = 88.88;
D.items.find((i) => i.id === 'bairanxian').base = 66.66;
assert.equal(C.Store.fixedPrice('bairanxian').v, before, '行情/base 变化不应覆盖系统价');
assert.equal(C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' }).value, before);

// 5. normalize 强制回写，并删除残留手动价
const tampered = JSON.parse(JSON.stringify(C.Store.state));
tampered.fixedPrices.bairanxian = { v: 999, source: '手动', locked: false };
tampered.prices[SID] = tampered.prices[SID] || {};
tampered.prices[SID].bairanxian = { v: 888, t: Date.now() };
const normalized = C.Store.normalize(tampered);
assert.equal(normalized.fixedPrices.bairanxian.v, 3, 'normalize 应恢复系统价');
assert.equal(normalized.fixedPrices.bairanxian.locked, true);
assert.equal(normalized.prices[SID].bairanxian, undefined, 'normalize 应删除锁定价的手动价');

// 6. 恢复默认：仍是 70 项系统价
C.Store.resetFixedPrices();
assert.equal(Object.keys(C.Store.state.fixedPrices).length, 70, '恢复默认后应回到 70 种');
assert.equal(C.Store.fixedPrice('m_m_5_10176').locked, true);
assert.equal(C.Store.fixedPrice('m_m_5_89170').v, 20, '熟矾系统价应为 20');

// 7. 非锁定物品仍可本地固定/取消
const product = D.items.find((i) => i.kind === 'product' && i.base > 0 && !C.Store.isLocked(i.id));
assert.ok(product, '应存在非锁定产物');
assert.equal(C.Store.setFixedPrice(product.id, 123.45, '手动'), true);
assert.equal(C.Store.fixedPrice(product.id).v, 123.45);
assert.equal(C.Store.fixedPrice(product.id).locked, false);
assert.equal(C.Store.removeFixedPrice(product.id), true);
assert.equal(C.Store.fixedPrice(product.id), null);

// 8. 批量导入：锁定价跳过，非锁定价正常写入
const imported = C.Store.importPrices('百染线,9.99\n地脉玄元,12.34', SID);
assert.ok(imported.locked.includes('百染线'), '锁定价应进入 locked 列表');
assert.equal(imported.applied, 1, '非锁定价应正常导入');
assert.equal(C.Store.fixedPrice('bairanxian').v, 3, '导入不能覆盖系统价');
assert.equal(C.Store.price(SID, 'dimai').v, 12.34, '非锁定价应写入本服价');

// 9. 商店价口径也是系统价
const shop = C.Calc.shopPrice('bairanxian');
assert.equal(shop.value, 3);
assert.equal(shop.locked, true);

console.log('PASS: system shop prices locked (70), all mutations rejected, normalize enforces, import skips');
