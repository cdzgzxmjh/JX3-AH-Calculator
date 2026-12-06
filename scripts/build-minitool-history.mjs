#!/usr/bin/env node
/**
 * 生成小红书离线小工具内置的最近 7 天物价历史。
 *
 * 输入（优先）：history_tool 的 /price-history/ 接口
 *   JX3_HISTORY_BASE=http://IP:PORT node scripts/build-minitool-history.mjs
 * 回退：data/price-history/index.json + days/YYYY-MM-DD.json
 *
 * 输出：minitool/assets/price-history.js
 *       window.JX3PriceHistory = { index, days }
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPriceHistoryDays, loadPriceHistoryDay, readPriceHistoryIndex } from './lib/price-history.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_DAYS = 7;
const OUT = path.join(ROOT, 'minitool', 'assets', 'price-history.js');
const TOOL_BASE = String(process.env.JX3_HISTORY_BASE || process.env.HISTORY_TOOL_BASE || '')
  .replace(/\/+$/, '');

function addDays(date, delta) {
  const ms = Date.parse(date + 'T00:00:00+08:00');
  if (!Number.isFinite(ms)) return date;
  return new Date(ms + delta * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
}

function pickDays(dates, latest) {
  const earliest = addDays(latest, -(MAX_DAYS - 1));
  return dates.filter((date) => date >= earliest).slice(-MAX_DAYS);
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'jx3-minitool-builder/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return res.json();
}

async function fromTool() {
  const index = await fetchJson(TOOL_BASE + '/price-history/index.json');
  const entries = Array.isArray(index.days) ? index.days : [];
  const dates = entries.map((e) => e.date).filter(Boolean).sort();
  if (!dates.length) throw new Error('history_tool 没有历史数据');
  const picked = pickDays(dates, dates[dates.length - 1]);
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const days = {};
  const outEntries = [];
  for (const date of picked) {
    const day = await fetchJson(TOOL_BASE + '/price-history/days/' + date + '.json');
    days[date] = day;
    outEntries.push(byDate.get(date) || { date, file: `days/${date}.json` });
  }
  return { index, days, outEntries, picked };
}

function fromLocal() {
  const index = readPriceHistoryIndex(ROOT);
  if (!index) throw new Error('缺少 data/price-history/index.json');
  const entries = listPriceHistoryDays(ROOT);
  const dates = entries.map((entry) => entry.date).filter(Boolean).sort();
  if (!dates.length) throw new Error('物价历史为空，先运行一次价格更新或 seed');
  const picked = pickDays(dates, dates[dates.length - 1]);
  const byDate = new Map(entries.map((entry) => [entry.date, entry]));
  const days = {};
  const outEntries = [];
  for (const date of picked) {
    const day = loadPriceHistoryDay(ROOT, date);
    if (!day) continue;
    days[date] = day;
    outEntries.push(byDate.get(date) || { date, file: `days/${date}.json` });
  }
  return { index, days, outEntries, picked };
}

async function main() {
  let data = null;
  if (TOOL_BASE) {
    try {
      data = await fromTool();
      console.log('minitool price-history source: ' + TOOL_BASE);
    } catch (err) {
      console.warn('history_tool 读取失败，回退本地历史：' + err.message);
    }
  }
  if (!data) data = fromLocal();
  const { index, days, outEntries, picked } = data;
  const payload = {
    index: Object.assign({}, index, { maxDays: MAX_DAYS, days: outEntries }),
    days
  };
  const text = 'window.JX3PriceHistory = ' + JSON.stringify(payload) + ';\n';
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  const bytes = Buffer.byteLength(text);
  const points = picked.reduce((sum, date) => sum + 1 + ((days[date] && days[date].samples ? days[date].samples.length : 0)), 0);
  console.log(`minitool price-history: ${picked.length} 天 / ${points} 个节点 / ${(bytes / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error('[error]', err.stack || err.message);
  process.exitCode = 1;
});
