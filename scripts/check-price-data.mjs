#!/usr/bin/env node
/**
 * 校验已提交的物价历史：index.json 必须与 days/*.json 完全一致。
 * 用在价格更新流程的 reindex 之后，防止合并/手工编辑再次留下
 * points / lastAt / bytes 漂移。
 *
 *   node scripts/check-price-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(ROOT, 'data', 'price-history');
const indexPath = path.join(dir, 'index.json');
const daysDir = path.join(dir, 'days');

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const files = fs.readdirSync(daysDir).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();
const entries = new Map((index.days || []).map((entry) => [entry.date, entry]));
const problems = [];

const dates = files.map((name) => name.replace(/\.json$/, ''));
for (const date of dates) {
  const entry = entries.get(date);
  if (!entry) {
    problems.push(`${date}: 日文件存在但索引缺失`);
    continue;
  }
  const day = JSON.parse(fs.readFileSync(path.join(daysDir, `${date}.json`), 'utf8'));
  const points = 1 + (Array.isArray(day.samples) ? day.samples.length : 0);
  const lastAt = day.samples && day.samples.length ? day.samples[day.samples.length - 1].at : day.base && day.base.at;
  const bytes = fs.statSync(path.join(daysDir, `${date}.json`)).size;
  if (entry.points !== points) problems.push(`${date}: points ${entry.points} != ${points}`);
  if (entry.lastAt !== lastAt) problems.push(`${date}: lastAt ${entry.lastAt} != ${lastAt}`);
  if (entry.baseAt !== (day.base && day.base.at)) problems.push(`${date}: baseAt 不一致`);
  if (entry.bytes !== bytes) problems.push(`${date}: bytes ${entry.bytes} != ${bytes}`);
}
for (const date of entries.keys()) {
  if (!dates.includes(date)) problems.push(`${date}: 索引存在但日文件缺失`);
}

if (problems.length) {
  console.error('物价历史索引与日文件不一致：');
  for (const problem of problems.slice(0, 20)) console.error('  - ' + problem);
  if (problems.length > 20) console.error(`  ... 共 ${problems.length} 处`);
  process.exitCode = 1;
} else {
  console.log(`物价历史索引一致：${dates.length} 天 / ${index.days.reduce((sum, entry) => sum + entry.points, 0)} 个节点`);
}
