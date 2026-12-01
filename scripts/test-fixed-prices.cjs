#!/usr/bin/env node
/**
 * 固定价回归：
 *   node scripts/test-fixed-prices.cjs
 *
 * 覆盖默认写入、固定价优先、手动校正写回、开关增删、行情不覆盖、恢复默认。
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
const C = sb.window.JX3Core;
C.Store.init();
const SID = 's_jiutian';

// 1. 默认固定价：40 种金币商店材料
assert.equal(Object.keys(C.Store.state.fixedPrices).length, 40, '默认固定价应为 40 种');
assert.ok(C.Store.fixedPrice('bairanxian'), '百染线应默认固定');
assert.ok(C.Store.fixedPrice('m_m_5_10176'), '炼火石应默认固定');
assert.equal(C.Store.fixedPrice('m_m_5_32014'), null, '今朝醉不在默认固定列表');
assert.equal(C.Store.fixedPrice('m_m_5_30835'), null, '代币商店物品不默认固定');

// 2. 固定价优先于本服行情
const bairan = C.Store.fixedPrice('bairanxian');
const unit = C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' });
assert.equal(unit.source, 'fixed');
assert.equal(unit.value, bairan.v);
assert.ok(C.Store.price(SID, 'bairanxian').v > bairan.v, '测试服百染线行情应高于固定价');

// 3. 手动校正固定物品会写回固定价，不写本服行情
const marketBefore = C.Store.price(SID, 'bairanxian').v;
C.Store.setPrice(SID, 'bairanxian', 9.99);
assert.equal(C.Store.fixedPrice('bairanxian').v, 9.99, '手动校正应更新固定价');
assert.equal(C.Store.price(SID, 'bairanxian').v, marketBefore, '不应改动本服行情价');

// 4. 行情更新不影响固定价
const before = C.Store.fixedPrice('bairanxian').v;
D.serverPrices[SID].bairanxian = 88.88;
D.items.find((i) => i.id === 'bairanxian').base = 66.66;
assert.equal(C.Store.fixedPrice('bairanxian').v, before, '行情/base 变化不应覆盖固定价');
assert.equal(C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' }).value, before);

// 5. 开关：取消后按商店/行情；重新加入
assert.equal(C.Store.toggleFixedPrice('bairanxian', false), true);
assert.equal(C.Store.fixedPrice('bairanxian'), null);
assert.equal(C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' }).source, 'vendor');
assert.equal(C.Store.toggleFixedPrice('bairanxian', true), true);
assert.ok(C.Store.fixedPrice('bairanxian'), '重新加入后应有固定价');

// 6. 删除后不会被 normalize 重新写回
C.Store.removeFixedPrice('m_m_5_10176');
assert.equal(C.Store.fixedPrice('m_m_5_10176'), null);
const normalized = C.Store.normalize(JSON.parse(JSON.stringify(C.Store.state)));
assert.equal(normalized.fixedPrices.m_m_5_10176, undefined, '用户删除的默认项不应被重新写回');

// 7. 恢复默认
C.Store.resetFixedPrices();
assert.equal(Object.keys(C.Store.state.fixedPrices).length, 40, '恢复默认后应回到 40 种');
assert.ok(C.Store.fixedPrice('m_m_5_10176'), '恢复默认后炼火石应回来');

// 8. 产物也可固定
const product = D.items.find((i) => i.kind === 'product' && i.base > 0);
C.Store.setFixedPrice(product.id, 123.45, '手动');
const recipe = D.recipes.find((r) => r.kind === 'craft' && r.outputs.some((o) => o.item === product.id));
if (recipe) {
  const calc = C.Calc.recipe(recipe, { serverId: SID, basis: 'market' });
  const out = calc.outputs.find((o) => o.itemId === product.id);
  assert.equal(out.fixed, true);
  assert.equal(out.unit, 123.45);
}

console.log('PASS: fixed prices default 40, priority, manual writeback, toggle, reset, output');
