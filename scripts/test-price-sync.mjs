#!/usr/bin/env node
/**
 * main → dev 价格层合并回归测试（不访问网络、不依赖仓库状态）。
 *   node scripts/test-price-sync.mjs
 */
import assert from 'node:assert/strict';
import { mergePriceLayer, parseDataText } from './sync-prices-to-dev.mjs';

const baseData = {
  meta: {
    catalogVersion: 'dev-v2',
    updatedAt: '2026-12-01T00:00:00+08:00',
    priceUpdatedAt: '2026-12-01T00:00:00+08:00',
    serverCoverage: { s1: { updated: 1, total: 2, filtered: 0, noQuote: 1 } },
  },
  servers: [{ id: 's1', name: '测试服', region: '电信一区' }],
  items: [
    { id: 'i1', name: '物品一', base: 1, priceSource: 'seed' },
    { id: 'i3', name: 'dev 新增物品', base: 99, gameKey: 'g3' },
  ],
  recipes: [{ id: 'r1', kind: 'craft', name: 'dev 新配方' }],
  stones: [{ level: 1, itemId: 'stone_1', name: '一级', base: 0.8 }],
  serverPrices: { s1: { i1: 1, i3: 99 } },
  stonePrices: { s1: { 1: 0.8 } },
};

const mainData = {
  meta: {
    catalogVersion: 'main-v1',
    updatedAt: '2026-11-20T00:00:00+08:00',
    priceUpdatedAt: '2026-12-05T20:07:38+08:00',
    stonePriceUpdatedAt: '2026-12-05T20:07:38+08:00',
    priceCoverage: { updated: 2, total: 2, source: 'JX3BOX', filtered: 0, noQuote: 0 },
    serverCoverage: { s1: { updated: 2, total: 2, filtered: 0, noQuote: 0 } },
    disclaimer: 'main',
  },
  servers: [{ id: 's1', name: '测试服', region: '电信一区' }],
  items: [
    { id: 'i1', name: '物品一', base: 12, priceSource: 'auction' },
    { id: 'i2', name: '物品二', base: 22 },
  ],
  recipes: [{ id: 'r0', kind: 'craft', name: 'main 旧配方' }],
  stones: [{ level: 1, itemId: 'stone_1', name: '一级', base: 0.9 }],
  serverPrices: { s1: { i1: 12, i2: 22 } },
  stonePrices: { s1: { 1: 0.9 } },
};

const dev = JSON.parse(JSON.stringify(baseData));
const stats = mergePriceLayer(dev, mainData);

// 价格层完全来自 main
assert.deepEqual(dev.serverPrices, mainData.serverPrices);
assert.deepEqual(dev.stonePrices, mainData.stonePrices);
assert.equal(dev.meta.priceUpdatedAt, '2026-12-05T20:07:38+08:00');
assert.equal(dev.meta.stonePriceUpdatedAt, '2026-12-05T20:07:38+08:00');
assert.deepEqual(dev.meta.serverCoverage, mainData.meta.serverCoverage);
assert.equal(dev.meta.priceCoverage.updated, 2);
assert.equal(dev.meta.disclaimer, 'main');

// 目录/配方仍是 dev 的
assert.equal(dev.meta.catalogVersion, 'dev-v2');
assert.equal(dev.recipes[0].name, 'dev 新配方');
assert.equal(dev.items.length, 2);

// 两边都有的物品取 main 价；dev 独有物品保留自身价格
assert.equal(dev.items.find((i) => i.id === 'i1').base, 12);
assert.equal(dev.items.find((i) => i.id === 'i1').priceSource, 'auction');
assert.equal(dev.items.find((i) => i.id === 'i3').base, 99);

assert.equal(stats.matched, 1);
assert.equal(stats.targetOnly, 1);
assert.equal(stats.sourceOnly, 1);
assert.equal(stats.priceUpdatedAt, '2026-12-05T20:07:38+08:00');

// 缺 serverPrices 的 main 数据必须拒绝，避免把 dev 价格清空
assert.throws(() => mergePriceLayer(JSON.parse(JSON.stringify(baseData)), { items: [] }), /serverPrices/);

// data.js 解析
const parsed = parseDataText('window.JX3Data = {"meta":{"v":1},"items":[]};');
assert.equal(parsed.meta.v, 1);

console.log('PASS: price sync merges main price layer, keeps dev catalog, rejects empty source.');
