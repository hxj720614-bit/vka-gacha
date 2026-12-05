#!/usr/bin/env node
/**
 * filter-existing.mjs —— 对已导入的 data/songs.json 做一次离线清洗（不联网）
 *
 * 用途：导入器先跑过一轮，再按「只要 V 家原曲」的标准重筛，
 * 不用重新请求 B 站接口。规则与 scripts/import-bili.mjs 保持一致。
 *
 * 中 / 日两套判定分开：
 *   - 中文稿：「中译版 / 中字 / 填词」= 翻调，丢
 *   - 日文稿：「中文字幕 / 中字」= 正常搬运标识，留
 *
 * 用法：node scripts/filter-existing.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const JSON_PATH = resolve(ROOT, 'data/songs.json');
const JS_PATH = resolve(ROOT, 'data/songs.js');

const CN_SINGERS = new Set([
  '洛天依', '乐正绫', '言和', '乐正龙牙', '徵羽摩柯', '墨清弦',
  '星尘', '心华', '赤羽', '诗岸', '苍穹', '海伊', '闇音', '悦成',
  '永夜', 'Minus', '言舞', '墨辰',
]);

const JP_SINGERS = new Set([
  '初音ミク', '初音未来', '鏡音リン', '鏡音レン', '镜音铃', '镜音连',
  '巡音ルカ', '巡音流歌', 'MEIKO', 'KAITO',
  'GUMI', 'Lily', '重音テト', 'ずんだもん', 'flower', 'v.flower',
  '結月ゆかり', '結月缘', 'VY1', 'VY2', '音街ウナ', '鳴花ヒメ',
  '神威がくぽ', 'がくっぽいど', 'SF-A2', 'miki', 'LOLA', 'Sachiko',
  '氷山キヨテル', '猫村いろは', 'ONE', '可不', '星界',
]);

const KANA = /[\u3040-\u30ff]/;

function langOf(singers, title) {
  const jp = singers.some((n) => JP_SINGERS.has(n));
  const cn = singers.some((n) => CN_SINGERS.has(n));
  if (jp && !cn) return 'ja';
  if (cn && !jp) return 'zh';
  return KANA.test(title) ? 'ja' : 'zh';
}

// 两种语种共用的黑名单。「中译 / 填词」两个语种都要挡 —— 那是翻调不是原曲。
// 前半段是「形态」过滤：伴奏 / ニコカラ / off vocal / 教程 / 周榜 / 演唱会录像 ……
// 这些不是原曲 PV，收进图鉴没有意义。
//
// 内容分级不做过滤：R18 / 擦边 / 露骨歌词一律放行（私人库，自己用）。
// 想切回干净模式跑 `node scripts/filter-existing.mjs --strict`。
const REJECT = /翻唱|翻调|中译|填词|翻填|鬼畜|音MAD|音mad|教程|教学|扒谱|简谱|五线谱|伴奏|ニコカラ|カラオケ|オフボーカル|off\s*vocal|inst\s*ver|纯音乐|钢琴曲|重编曲|混剪|盘点|排行|榜单|reaction|听后感|测评|开箱|直播回放|如何|教你|科普|访谈|解说|介绍|对比|比较|周榜|周报|数据分|BML|演唱会|录播|手书|MMD|Live/i;

// --strict 才追加的：明示 18+ 分级标识
const REJECT_STRICT = /18\+|R18|r-18|无码|里番|rape|hentai/i;

// 只有中文稿才额外挡的（日文搬运稿的「中文字幕」是正常标识，不能一刀切）
const REJECT_ZH_EXTRA = /中字|中文字幕|字幕|中文版/i;

// 「核心曲名」：去掉【】里的制作标注、截掉年份及之后的版本说明，
// 这样「霜雪千年」和「霜雪千年 2024官方重置版」会被认成同一首。
// 注意只去【】和［］，保留《》—— 不少曲名就写在书名号里。
const coreTitle = (t) =>
  String(t)
    .replace(/[【［][^】］]*[】］]/g, ' ')
    .replace(/(19|20)\d{2}[\s\S]*$/, '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase();

const STRICT = process.argv.includes('--strict');

const rows = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
const kept = [];

for (const s of rows) {
  if (REJECT.test(s.title)) continue;
  if (STRICT && REJECT_STRICT.test(s.title)) continue;

  const singers = (s.singers || []).filter((n) => CN_SINGERS.has(n) || JP_SINGERS.has(n));
  if (!singers.length) continue;

  const lang = s.lang === 'ja' || s.lang === 'zh' ? s.lang : langOf(singers, s.title);
  if (lang === 'zh' && REJECT_ZH_EXTRA.test(s.title)) continue;

  kept.push({ ...s, singers, lang });
}

// 同一首曲子多稿只留播放量最高的那条：同语种内比较，跨语种不互相杀
// （日文原曲和它的中文填词版本来就是两首）
const byTitle = new Map();
for (const s of kept) {
  const core = coreTitle(s.title);
  const key = core.length >= 3
    ? s.lang + '|c:' + core
    : s.lang + '|t:' + s.title.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '').slice(0, 40);
  const prev = byTitle.get(key);
  if (!prev || s.play > prev.play) byTitle.set(key, s);
}
const final = [...byTitle.values()].sort((a, b) => b.play - a.play);

const tier = (p) => (p >= 1e7 ? 'legend' : p >= 1e6 ? 'million' : p >= 1e5 ? 'hall' : 'novice');
final.forEach((s) => { s.tier = tier(s.play); });

// 瘦身：desc 前端不显示，截到 60 字就够；空字段直接删掉。
// 962 首时这一段能省掉约 200KB（约 25%），首屏解析快一截。
const slim = (s) => {
  const o = { ...s };
  if (o.desc) o.desc = String(o.desc).slice(0, 60);
  else delete o.desc;
  if (!o.tags || !o.tags.length) delete o.tags;
  if (!o.aid) delete o.aid;
  return o;
};
const out = final.map(slim);

writeFileSync(JSON_PATH, JSON.stringify(out, null, 1), 'utf8');
writeFileSync(
  JS_PATH,
  '/* 由 scripts/import-bili.mjs 生成、scripts/filter-existing.mjs 清洗 —— 想改就改 */\n' +
    'window.SONGS = ' + JSON.stringify(out, null, 1) + ';\n',
  'utf8'
);

const stat = final.reduce((m, s) => ((m[s.tier] = (m[s.tier] || 0) + 1), m), {});
const langs = final.reduce((m, s) => ((m[s.lang] = (m[s.lang] || 0) + 1), m), {});
console.log(`✅ ${rows.length} → ${final.length} 首`);
console.log(`   中文 ${langs.zh || 0} · 日文 ${langs.ja || 0}`);
console.log(`   传说 ${stat.legend || 0} · 殿堂 ${stat.million || 0} · 优秀 ${stat.hall || 0} · 新人 ${stat.novice || 0}`);

const bySinger = {};
for (const s of final) for (const n of s.singers) bySinger[n] = (bySinger[n] || 0) + 1;
const top = Object.entries(bySinger).sort((a, b) => b[1] - a[1]);
console.log('   声库：' + top.slice(0, 12).map(([k, v]) => `${k} ${v}`).join(' · '));
