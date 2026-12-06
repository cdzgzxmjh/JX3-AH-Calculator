#!/usr/bin/env node
/**
 * 商店价/系统固定价回归：
 *   node scripts/test-vendor-pricing.cjs
 *
 * 覆盖：
 * 1. 配方中的商店可购材料清单（金币 40 / 代币 12）；
 * 2. 金币商店材料使用冻结的系统价，代币商店不套用金币价；
 * 3. 系统价拒绝手动修改；非锁定材料仍可手动校准；
 * 4. 落地校验（profit.js）采购链把系统价标记为「固定」。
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
run('assets/profit.js');

const D = sb.window.JX3Data;
const A = sb.window.JX3Access;
const C = sb.window.JX3Core;
const P = sb.window.JX3Profit;
const itemById = Object.fromEntries(D.items.map((i) => [i.id, i]));
const isVendor = (id) => {
  const a = A.items && A.items[id];
  return !!(a && (a.t === 'vendor' || a.v));
};

// ---- 1. 配方中的商店可购材料清单 ----
const vendorMaterials = new Map();
for (const recipe of D.recipes || []) {
  if (recipe.kind !== 'craft') continue;
  for (const mat of recipe.materials || []) {
    if (!isVendor(mat.item)) continue;
    const row = vendorMaterials.get(mat.item) || { id: mat.item, name: itemById[mat.item].name, recipes: new Set(), qty: 0 };
    row.recipes.add(recipe.id);
    row.qty += Number(mat.qty) || 0;
    vendorMaterials.set(mat.item, row);
  }
}
const vendorList = [...vendorMaterials.values()].sort((a, b) => b.recipes.size - a.recipes.size);
const goldVendor = vendorList.filter((v) => (A.items[v.id].c || 'gold') !== 'token');
const tokenVendor = vendorList.filter((v) => A.items[v.id].c === 'token');
assert.equal(vendorList.length, 52, '配方中应有 52 个商店可购材料，实际 ' + vendorList.length);
assert.equal(goldVendor.length, 40, '其中金币商店材料应为 40 个，实际 ' + goldVendor.length);
assert.equal(tokenVendor.length, 12, '其中代币商店材料应为 12 个，实际 ' + tokenVendor.length);
assert.ok(vendorList.some((v) => v.name === '百染线' && v.recipes.size === 34), '百染线应出现在 34 条配方中');
assert.ok(vendorList.some((v) => v.name === '炼火石'), '炼火石应为商店可购');
assert.ok(vendorList.some((v) => v.name === '藤椒'), '藤椒应为商店可购');
assert.ok(!vendorList.some((v) => v.name === '地脉玄元'), '地脉玄元不是商店可购');
assert.ok(tokenVendor.some((v) => v.name === '五味子'), '五味子应为代币商店');
assert.equal(C.Calc.shopPrice('m_m_5_30835'), null, '代币商店不应套用金币固定价');

// ---- 2. 金币商店材料使用冻结系统价 ----
C.Store.init();
const SID = 's_jiutian'; // 百染线本服报价 5.3 > 系统价 3
const locked = C.Store.fixedPrice('bairanxian');
assert.ok(locked && locked.locked, '百染线应是锁定系统价');
assert.equal(locked.v, 3, '百染线系统价应为 3');
assert.equal(A.items.bairanxian.p, 3, 'access-data 应写入 p=3');

const shop = C.Calc.shopPrice('bairanxian');
assert.ok(shop && shop.value > 0, '百染线应有商店价');
assert.equal(shop.value, 3, '商店价应使用系统价');
assert.equal(shop.locked, true);
assert.equal(C.Calc.shopPrice('m_m_5_31995').value, 0.6, '药罐系统价应为 0.6');

const marketBasis = C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'market' });
assert.equal(marketBasis.source, 'fixed', '市场价口径下应优先系统固定价');
assert.equal(marketBasis.value, 3, '应使用 3 金系统价');
assert.equal(marketBasis.locked, true);

const minBasis = C.Calc.unitCost('bairanxian', { serverId: SID, basis: 'min' });
assert.equal(minBasis.value, 3, '取最低口径下系统价仍是下限，不应被自制成本顶掉');

// 非商店物品仍走行情
const dimai = C.Calc.unitCost('dimai', { serverId: SID, basis: 'market' });
assert.equal(dimai.source, 'market', '非商店物品应继续使用行情价');

// 代币商店材料在配方行里单独标记，且不套用金币商店价
const basan = D.recipes.find((r) => r.name === '巴山凝神丹');
const basanCalc = C.Calc.recipe(basan, { serverId: 's_mengjiangnan', basis: 'market' });
const wuwei = basanCalc.materials.find((m) => m.itemId === 'm_m_5_30835');
assert.equal(wuwei.vendor, false, '五味子不应按金币商店价');
assert.equal(wuwei.token, true, '五味子应标记为代币商店');
assert.equal(wuwei.source, 'market', '代币商店材料按行情价估算');
const yaoguan = basanCalc.materials.find((m) => m.itemId === 'm_m_5_31995');
assert.equal(yaoguan.vendor, false, '药罐走系统固定价，不再是普通商店价');
assert.equal(yaoguan.fixed, true, '药罐应标记为系统固定价');
assert.equal(yaoguan.unit, 0.6, '药罐系统价应为 0.6');

// ---- 3. 系统价拒绝手动修改；非锁定材料仍可手动校准 ----
assert.equal(C.Store.setPrice(SID, 'bairanxian', 9.99), false, '系统价应拒绝手动修改');
assert.equal(C.Store.price(SID, 'bairanxian').v > 3, true, '本服行情本身仍高于系统价');
assert.equal(C.Store.fixedPrice('bairanxian').v, 3, '系统价不变');

C.Store.state.prices[SID] = C.Store.state.prices[SID] || {};
C.Store.state.prices[SID].dimai = { v: 9.99, t: Date.now() };
const manual = C.Calc.unitCost('dimai', { serverId: SID, basis: 'market' });
assert.equal(manual.value, 9.99, '非锁定材料的手动价应生效');
assert.equal(manual.manual, true);
delete C.Store.state.prices[SID].dimai;

// ---- 4. profit：系统价采购链标记「固定」 ----
const point = {
  quotes: D.serverPrices.s_mengjiangnan || {},
  catalog: Object.fromEntries(D.items.map((i) => [i.id, i.base]))
};
const ev = P.evaluate('m_m_5_89328', point, 0.05); // 巴山凝神丹
assert.equal(ev.ok, true, '巴山凝神丹应可完整核算');
assert.ok(ev.chain.some((row) => row.path === '固定'), '采购链应包含系统固定价材料');
const fixedChain = ev.chain.filter((row) => row.path === '固定');
assert.ok(fixedChain.some((row) => row.itemId === 'm_m_5_31995'), '药罐应按系统固定价');
assert.ok(!fixedChain.some((row) => row.itemId === 'm_m_5_30835'), '五味子为代币商店，不应标成固定价');
assert.equal(ev.path, '购买可落地', '全部材料固定/行情可买时应为购买可落地');

console.log('PASS: vendor materials', vendorList.length, '| system fixed 40 | token 12 | profit chain');
