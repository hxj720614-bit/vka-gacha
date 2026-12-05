#!/usr/bin/env node
/**
 * enrich-pv.mjs —— 从 B 站稿件简介里挖原稿号（ニコニコ sm / YouTube）
 *
 * 走 x/web-interface/view 接口（不是搜索接口）：
 *   · 一首一次请求，比拿 bvid 当关键词去搜干净得多，不容易被 412
 *   · 顺带把最新播放量、发布时间校正一遍
 *
 * 用法：
 *   node scripts/enrich-pv.mjs                # 只补日文稿（默认）
 *   node scripts/enrich-pv.mjs --all          # 中日都补
 *   node scripts/enrich-pv.mjs --limit 100    # 只跑前 100 首
 *   node scripts/enrich-pv.mjs --refresh      # 忽略状态文件重跑
 *   node scripts/enrich-pv.mjs --delay 1200   # 放慢（被风控时用）
 *
 * 断点续跑：进度在 .enrich-state.json，中断后重跑会跳过已处理的。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const JSON_PATH = resolve(ROOT, 'data/songs.json');
const JS_PATH = resolve(ROOT, 'data/songs.js');
const STATE_PATH = resolve(ROOT, '.enrich-state.json');

const argv = process.argv.slice(2);
const has = (k) => argv.includes('--' + k);
const val = (k, d) => {
  const i = argv.indexOf('--' + k);
  if (i < 0) return d;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
};

const ALL = has('all');
const REFRESH = has('refresh');
const LIMIT = Number(val('limit', 0)) || 0;
const DELAY = Number(val('delay', 900));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 游客 cookie ── */
let COOKIE = '';
async function ensureCookie() {
  if (COOKIE) return COOKIE;
  try {
    const r = await fetch('https://www.bilibili.com/', {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
    });
    COOKIE = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  } catch { /* 拿不到就裸奔 */ }
  return COOKIE;
}

async function view(bvid, tries = 3) {
  await ensureCookie();
  const url = 'https://api.bilibili.com/x/web-interface/view?bvid=' + bvid;
  let base = 3000;
  for (let t = 1; t <= tries; t++) {
    try {
      const r = await fetch(url, {
        headers: {
          'User-Agent': UA,
          Referer: 'https://www.bilibili.com/video/' + bvid,
          Accept: 'application/json',
          ...(COOKIE ? { Cookie: COOKIE } : {}),
        },
      });
      if (r.status === 412) throw new Error('412 风控');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const txt = await r.text();
      if (!txt.startsWith('{')) throw new Error('返回非 JSON（被拦）');
      const j = JSON.parse(txt);
      if (j.code !== 0) throw new Error('code=' + j.code + ' ' + (j.message || ''));
      return j.data;
    } catch (e) {
      if (t === tries) throw e;
      await sleep(base * t);
    }
  }
}

/* ── 从简介里抠原稿号 ── */
const RE_SM = /\bsm\d{5,}\b/g;
const RE_YT = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/g;

function extract(desc, title) {
  const text = (desc || '') + '\n' + (title || '');
  const sm = [...new Set(text.match(RE_SM) || [])].sort((a, b) => a.length - b.length)[0] || '';
  const yt = [...new Set([...text.matchAll(RE_YT)].map((m) => m[1]))][0] || '';
  return { sm, yt };
}

/* ── 主流程 ── */
const songs = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
let state = { done: {}, updatedAt: 0 };
if (!REFRESH && existsSync(STATE_PATH)) {
  try { state = JSON.parse(readFileSync(STATE_PATH, 'utf8')); } catch { /* 坏就重来 */ }
}

const todo = songs.filter((s) => {
  if (!ALL && s.lang !== 'ja') return false;
  if (s.yt && s.nico) return false;
  if (!REFRESH && state.done[s.bvid] === 'ok') return false;   // 只跳过已成功的，失败的下次重试
  return true;
});

const list = LIMIT ? todo.slice(0, LIMIT) : todo;
console.log(`待处理 ${list.length} 首（全库 ${songs.length}，已成功 ${Object.values(state.done).filter(v => v === 'ok').length}）`);
if (!list.length) { console.log('没有要补的，收工。'); process.exit(0); }

let ok = 0, gotSm = 0, gotYt = 0, fail = 0, consec = 0;

for (let i = 0; i < list.length; i++) {
  const s = list[i];
  const tag = `[${i + 1}/${list.length}]`;
  try {
    const d = await view(s.bvid);
    const { sm, yt } = extract(d.desc, d.title);

    let changed = false;
    if (sm && !s.nico) { s.nico = sm; gotSm++; changed = true; }
    if (yt && !s.yt) { s.yt = yt; gotYt++; changed = true; }
    // 顺带校正播放量和年份（B 站数据会涨）
    if (Number(d.stat?.view) > 0) s.play = Number(d.stat.view);
    if (Number(d.pubdate) > 0) s.year = new Date(Number(d.pubdate) * 1000).getFullYear();

    if (changed) ok++;
    state.done[s.bvid] = (sm || yt) ? 'ok' : 'none';
    consec = 0;
    console.log(`${tag} ${sm ? 'sm ' + sm : '        '} ${yt ? 'yt ' + yt : ''} | ${String(s.title).slice(0, 26)}`);
  } catch (e) {
    fail++;
    consec++;
    console.log(`${tag} 失败 ${s.bvid}: ${e.message}`);
    if (consec >= 8) {
      console.log('\n连续 8 次失败，判断是风控。把 --delay 调大再跑，或过半小时再来。');
      break;
    }
  }
  if (i % 25 === 0) {
    state.updatedAt = Date.now();
    writeFileSync(STATE_PATH, JSON.stringify(state, null, 1), 'utf8');
  }
  await sleep(DELAY + Math.random() * 400);
}

/* ── 写回 ── */
state.updatedAt = Date.now();
writeFileSync(STATE_PATH, JSON.stringify(state, null, 1), 'utf8');
writeFileSync(JSON_PATH, JSON.stringify(songs, null, 1), 'utf8');
writeFileSync(
  JS_PATH,
  '/* import-bili.mjs 抓取 → filter-existing.mjs 清洗 → enrich-pv.mjs 补原稿号 */\n' +
    'window.SONGS = ' + JSON.stringify(songs, null, 1) + ';\n',
  'utf8'
);

const stat = songs.reduce((m, s) => {
  if (s.nico) m.nico++;
  if (s.yt) m.yt++;
  if (s.nico || s.yt) m.any++;
  return m;
}, { nico: 0, yt: 0, any: 0 });

console.log(`\n✅ 本次补到 ${ok} 首（sm ${gotSm} · YouTube ${gotYt}）· 失败 ${fail}`);
console.log(`   全库：有 sm ${stat.nico} · 有 YouTube ${stat.yt} · 至少一个 ${stat.any}/${songs.length}`);
