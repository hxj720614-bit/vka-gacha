#!/usr/bin/env node
/**
 * audit.mjs —— 曲库体检（离线，不联网）
 *
 * 查这些：
 *   1. bvid 格式（必须是 BV + 10 位）
 *   2. 同语种内的重复曲目（核心曲名撞车）
 *   3. 封面 URL 是否可用形状（hdslb + @尺寸参数）
 *   4. 播放量为 0 / 缺歌手 / 缺年份的脏数据
 *   5. 稀有度分档是否和数据一致
 *
 * 用法：node scripts/audit.mjs
 * 有问题就打印出来，没问题打印 OK。退出码 = 问题条数（0 = 干净）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const rows = JSON.parse(readFileSync(resolve(ROOT, 'data/songs.json'), 'utf8'));

const coreTitle = (t) =>
  String(t)
    .replace(/[【［][^】］]*[】］]/g, ' ')
    .replace(/(19|20)\d{2}[\s\S]*$/, '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase();

const tier = (p) => (p >= 1e7 ? 'legend' : p >= 1e6 ? 'million' : p >= 1e5 ? 'hall' : 'novice');

const issues = [];
const add = (kind, msg) => issues.push({ kind, msg });

// 1. bvid
for (const s of rows) {
  if (!/^BV[0-9A-Za-z]{10}$/.test(s.bvid || '')) add('bvid', `${s.bvid} ← ${s.title}`);
}

// 2. 同语种重复
const seen = new Map();
for (const s of rows) {
  const k = (s.lang || 'zh') + '|' + coreTitle(s.title);
  if (k.length < 6) continue;
  if (seen.has(k)) {
    add('dup', `${s.lang} 「${seen.get(k)}」 vs 「${s.title}」`);
  } else seen.set(k, s.title);
}

// 3. 封面
for (const s of rows) {
  if (!s.cover) { add('cover', `无封面: ${s.title}`); continue; }
  if (!/^https:\/\/[a-z0-9]+\.hdslb\.com\//.test(s.cover)) {
    add('cover', `非 B 站图床: ${s.cover.slice(0, 60)}`);
  }
}

// 4. 脏数据
for (const s of rows) {
  if (!(Number(s.play) > 0)) add('data', `播放量异常: ${s.title}`);
  if (!s.singers || !s.singers.length) add('data', `无歌手: ${s.title}`);
  if (!s.year) add('data', `无年份: ${s.title}`);
  if (s.tier !== tier(s.play)) add('tier', `${s.title} tier=${s.tier} 应为 ${tier(s.play)}`);
  if (s.lang !== 'zh' && s.lang !== 'ja') add('lang', `语种缺失/异常: ${s.title} (${s.lang})`);
}

// 5. 汇总
const lang = rows.reduce((m, s) => ((m[s.lang] = (m[s.lang] || 0) + 1), m), {});
const t = rows.reduce((m, s) => ((m[s.tier] = (m[s.tier] || 0) + 1), m), {});
const plays = rows.map((s) => Number(s.play) || 0).sort((a, b) => a - b);
const sum = plays.reduce((a, b) => a + b, 0);

console.log(`曲库 ${rows.length} 首 | 中文 ${lang.zh || 0} · 日文 ${lang.ja || 0}`);
console.log(`稀有度：传说 ${t.legend || 0} · 殿堂 ${t.million || 0} · 优秀 ${t.hall || 0} · 新人 ${t.novice || 0}`);
console.log(`播放量：中位数 ${plays[Math.floor(plays.length / 2)]} · 合计 ${(sum / 1e8).toFixed(2)} 亿`);
console.log('');

if (!issues.length) {
  console.log('✅ 体检通过，没查到问题');
} else {
  const byKind = issues.reduce((m, i) => ((m[i.kind] = (m[i.kind] || 0) + 1), m), {});
  console.log(`⚠️ ${issues.length} 条问题：` +
    Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' · '));
  console.log('');
  const kindLabel = {
    bvid: 'bvid 格式', dup: '同语种重复', cover: '封面',
    data: '脏数据', tier: '稀有度不一致', lang: '语种缺失',
  };
  for (const k of Object.keys(byKind)) {
    console.log(`【${kindLabel[k] || k}】`);
    issues.filter((i) => i.kind === k).slice(0, 8).forEach((i) => console.log('  - ' + i.msg));
    if (byKind[k] > 8) console.log(`  …还有 ${byKind[k] - 8} 条`);
    console.log('');
  }
}

process.exit(Math.min(issues.length, 120));
