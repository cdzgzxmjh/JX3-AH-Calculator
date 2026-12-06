#!/usr/bin/env node
/**
 * 从当前 assets/data.js 生成 history_tool/config.json。
 *
 *   node scripts/export-history-tool-config.mjs
 *   node scripts/export-history-tool-config.mjs --port 18080 --data-dir data
 *
 * 目录/配方/物价变化后重新生成；history_tool 本身不会读取本项目文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function opt(name, fallback) {
  const i = args.indexOf('--' + name);
  if (i < 0) return fallback;
  const next = args[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/data.js'), 'utf8'), sandbox);
const DATA = sandbox.window.JX3Data;

const config = {
  port: Number(opt('port', 18080)),
  bind: String(opt('bind', '0.0.0.0')),
  dataDir: String(opt('data-dir', 'data')),
  retentionDays: 31,
  queryDays: 30,
  collectIntervalMinutes: Number(opt('interval', 30)),
  collectTimeoutSeconds: 30,
  auctionUrl: 'https://next2.jx3box.com/api/auction/',
  userAgent: 'jx3-history-tool/1.0',
  batchSize: 263,
  minSample: 5,
  maxRatio: 8,
  maxItemGold: 100000,
  maxStoneGold: 10000000,
  primaryServerId: (DATA.servers && DATA.servers[0] && DATA.servers[0].id) || 's_mengjiangnan',
  catalogVersion: (DATA.meta && DATA.meta.catalogVersion) || '',
  itemCount: (DATA.items || []).length,
  timezone: 'Asia/Shanghai',
  adminToken: '',
  servers: (DATA.servers || []).map((s) => ({ id: s.id, name: s.name, region: s.region || '' })),
  items: (DATA.items || [])
    .filter((i) => i && i.id && i.gameKey)
    .map((i) => ({ id: i.id, gameKey: i.gameKey, name: i.name, base: Number(i.base) || 0 })),
  stones: (DATA.stones || [])
    .filter((s) => s && s.level != null && s.itemId)
    .map((s) => ({ level: Number(s.level), itemId: s.itemId, name: s.name || '', base: Number(s.base) || 0 }))
};

const out = path.join(ROOT, 'history_tool/config.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(config, null, 2) + '\n');
console.log(`wrote ${path.relative(ROOT, out)}: ${config.servers.length} servers, ${config.items.length} items, ${config.stones.length} stones, port ${config.port}`);
