#!/usr/bin/env node
/**
 * import-bili.mjs —— 从 B 站搜索接口批量导入「中 V（中文 VOCALOID / Vsinger）」PV 元数据
 *
 * 只用公开搜索接口 x/web-interface/search/type（无需登录、无需 wbi 签名）：
 *   一次返回 bvid / 标题 / UP主 / 封面 / 播放量 / 发布时间 / 标签 / 时长
 * 不下载视频、不抓播放流，只取“卡片要显示的那几个字段”。
 *
 * 用法：
 *   node scripts/import-bili.mjs                        # 默认关键词表，每词 2 页
 *   node scripts/import-bili.mjs --pages 3              # 每词抓 3 页（60 条）
 *   node scripts/import-bili.mjs --minplay 50000        # 只要 5 万播放以上
 *   node scripts/import-bili.mjs --keywords "洛天依,乐正绫"
 *   node scripts/import-bili.mjs --bvid BV1xx,BV1yy     # 只补这几个稿件
 *   node scripts/import-bili.mjs --merge                # 与已有 data/songs.js 合并（保住手改字段）
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_JS = resolve(ROOT, 'data/songs.js');
const OUT_JSON = resolve(ROOT, 'data/songs.json');

/* ────────────────────────── 参数 ────────────────────────── */
const argv = process.argv.slice(2);
const arg = (k, d = null) => {
  const i = argv.indexOf('--' + k);
  if (i < 0) return d;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
};

const PAGES = Number(arg('pages', 2));
const MINPLAY = Number(arg('minplay', 30000));
const MERGE = !!arg('merge', false);
const SOURCE = (() => {
  const v = arg('source', null);
  return (v && v !== true) ? String(v) : '';   // 来源标记，比如 bokacore
})();
const DELAY_MIN = Number(arg('delay', 1100));
const OUT_PATH = resolve(ROOT, String(arg('out', 'data/songs.js')));

const DEFAULT_KEYWORDS = [
  // ── 中 V：声库 + 原创（比直接搜声库名命中率高，直接搜会被翻唱/鬼畜/教程淹没）
  '洛天依 原创', '乐正绫 原创', '言和 原创', '乐正龙牙 原创',
  '徵羽摩柯 原创', '墨清弦 原创', '星尘 原创', '心华 原创',
  'Vsinger 原创', '中文VOCALOID 原创', 'VOCALOID CHINA 原创',
  'ilem 洛天依', '乌龟Sui', '纯白 VOCALOID', 'COP 洛天依', 'JUSF周存',
  '洛天依 传说曲', '乐正绫 传说曲',
  // ── 日 V：B 站上的搬运 / 转载稿（能内嵌播放，不用翻墙）
  '初音ミク オリジナル', 'ボカロ オリジナル', '重音テト',
  'DECO*27', 'wowaka', 'ピノキオピー', 'Orangestar', 'じん ボカロ',
  'kemu', 'Neru ボカロ', '40mP', '八王子P', 'ナユタン星人',
  'sasakure', '椎名もた', 'カンザキイオリ', 'cosMo@暴走P', 'Giga ボカロ', 'Mitchie M',
];

const KEYWORDS = (() => {
  const v = arg('keywords', null);
  if (!v || v === true) return DEFAULT_KEYWORDS;
  // 只按逗号拆：关键词本身经常带空格（「初音ミク オリジナル」），
  // 早先这里用了 [,，\s]+，结果带空格的词全被拆碎，搜出来一堆无关结果。
  return String(v).split(/[,，]+/).map((s) => s.trim()).filter(Boolean);
})();

const BVIDS = (() => {
  const v = arg('bvid', null);
  if (!v || v === true) return [];
  return String(v).split(/[,，\s]+/).filter(Boolean);
})();

/* ───────────────────── 歌手 / 声库名表 ───────────────────── */
// 只用于「相关性判定 + 归属 + 语种」，不参与别的逻辑。
// 两组分开维护：命中 CN 记中文稿，命中 JP 记日文稿，两边都中就看标题假名。
const SINGERS_CN = [
  // Vsinger 官方六人
  '洛天依', '乐正绫', '言和', '乐正龙牙', '徵羽摩柯', '墨清弦',
  // 其他中文声库 / AI 声库
  '星尘', '心华', '赤羽', '诗岸', '苍穹', '海伊', '闇音', '悦成',
  '永夜', 'Minus', '言舞', '墨辰',
];

const SINGERS_JP = [
  // Crypton
  '初音ミク', '初音未来', '鏡音リン', '鏡音レン', '镜音铃', '镜音连',
  '巡音ルカ', '巡音流歌', 'MEIKO', 'KAITO',
  // 其他主流日 V 声库
  'GUMI', 'Lily', '重音テト', 'ずんだもん', 'flower', 'v.flower',
  '結月ゆかり', '結月缘', 'VY1', 'VY2', '音街ウナ', '鳴花ヒメ',
  '神威がくぽ', 'がくっぽいど', 'SF-A2', 'miki', 'LOLA', 'Sachiko',
  '氷山キヨテル', '猫村いろは', 'ONE', '可不', '星界',
];

const SINGERS = [...SINGERS_CN, ...SINGERS_JP];
const SET_CN = new Set(SINGERS_CN);
const SET_JP = new Set(SINGERS_JP);
const KANA = /[\u3040-\u30ff]/;   // 平假名 + 片假名

/** 判定语种：只命中中 V → zh；只命中日 V → ja；都命中看标题有没有假名。 */
function langOf(singers, title) {
  const jp = singers.some((n) => SET_JP.has(n));
  const cn = singers.some((n) => SET_CN.has(n));
  if (jp && !cn) return 'ja';
  if (cn && !jp) return 'zh';
  return KANA.test(title) ? 'ja' : 'zh';
}

// 标题里出现这些词就不是「原曲 PV」，直接丢掉
// 注意：不要加「搬运」「合集」「剪辑」——中 V 原曲有相当比例是搬运/合集标题，
// 一刀切会把正片杀掉，宁可留一点噪音。
const REJECT = /翻唱|翻调|鬼畜|音MAD|音mad|教程|教学|扒谱|简谱|五线谱|伴奏|纯音乐|钢琴曲|重编曲|混剪|盘点|排行|榜单|reaction|听后感|测评|开箱|直播回放|如何|怎么制|教你|科普|访谈|解说|介绍|对比|比较|周榜|周报|数据分|BML|演唱会|录播|MMD/i;

// 标签里必须有音乐/V 家信号，否则一律不当成曲目（这一条挡掉了教程、周榜、直播切片、
// 声库对比、真人翻唱等一大票搜索结果噪音）
const MUSIC_TAG =
  /VOCALOID|VSINGER|SYNTHESIZER\s*V|虚拟歌手|原创音乐|原创歌曲|中文VOCALOID|VOCALOID\s*CHINA|V家|术力口|ACE\s*Studio|POYOROID|UTAU|虚拟歌姬|ボカロ|ボーカロイド|初音ミク/i;

// 娱乐/生活/知识分区基本不可能是原曲
const REJECT_TYPENAME = /生活|科学科普|野生技术协会|资讯|影视|动画|游戏|舞蹈|时尚|美食|动物|搞笑/i;

// 标题里出现这些词说明大概率是原曲投稿，加分
const BOOST = /原创|Original|原曲|官方|首播|投稿|新曲/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/* ────────────────────────── HTTP ────────────────────────── */
/**
 * B 站对「无 cookie 的搜索接口」限流很紧，裸调用十几次就 412。
 * 先访问一次首页拿游客 cookie（buvid3 / buvid4 / b_nut），之后所有请求带上，
 * 412 出现率会从「几乎必中」降到「偶发」。
 */
let COOKIE = '';
async function ensureCookie() {
  if (COOKIE) return COOKIE;
  try {
    const r = await fetch('https://www.bilibili.com/', {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
    });
    const jar = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).filter(Boolean);
    COOKIE = jar.join('; ');
    if (!COOKIE) process.stderr.write('  (未拿到游客 cookie，将以裸请求继续，412 概率较高)\n');
  } catch (e) {
    process.stderr.write(`  (取 cookie 失败: ${e.message})\n`);
  }
  return COOKIE;
}

async function api(pathQuery, tries = 4) {
  await ensureCookie();
  const url = 'https://api.bilibili.com/x/web-interface/search/type?' + pathQuery;
  let waitBase = 2500;
  for (let t = 1; t <= tries; t++) {
    try {
      const r = await fetch(url, {
        headers: {
          'User-Agent': UA,
          Referer: 'https://search.bilibili.com/',
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          ...(COOKIE ? { Cookie: COOKIE } : {}),
        },
      });
      if (r.status === 412) throw new Error('HTTP 412 风控');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.code !== 0) throw new Error(`code=${j.code} ${j.message || ''}`);
      return j.data;
    } catch (e) {
      if (t === tries) throw e;
      const wait = waitBase * t;
      process.stderr.write(`  ! ${e.message}，${wait}ms 后重试 (${t}/${tries - 1})\n`);
      await sleep(wait);
    }
  }
}

/* ─────────────────────── 字段清洗 ─────────────────────── */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function clean(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, '')                       // 剥 <em class="keyword">
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, k) => {
      if (k[0] === '#') {
        const cp = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
      }
      return ENT[k.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const fullUrl = (u) => {
  if (!u) return '';
  const s = String(u).trim();
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('http://')) return 'https://' + s.slice(7);
  return s;
};

// B 站图床支持 @ 尺寸参数：@宽w_高h_1c(居中裁剪).webp
const coverOf = (pic, w = 480, h = 270) => {
  const u = fullUrl(pic);
  if (!u) return '';
  if (!/hdslb\.com/.test(u)) return u;
  return `${u}@${w}w_${h}h_1c.webp`;
};

function durSec(d) {
  const p = String(d || '').split(':').map(Number);
  if (p.some((n) => !Number.isFinite(n))) return 0;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}

/* ─────────────────────── 打分与过滤 ─────────────────────── */
function buildRecord(it, kw) {
  const title = clean(it.title);
  const desc = clean(it.description);
  const tagStr = clean(it.tag);
  const hay = `${title} ${tagStr} ${desc}`.toLowerCase();

  if (REJECT.test(title)) return null;
  if (!MUSIC_TAG.test(tagStr)) return null;            // 没有音乐/V 家标签 → 不是曲目
  if (REJECT_TYPENAME.test(it.typename || '')) return null;

  const singers = SINGERS.filter((n) => hay.includes(n.toLowerCase()));
  if (!singers.length) return null;                 // 连一个 V 家歌手都没提到 → 不是我们要的

  const lang = langOf(singers, title);
  // 中文稿里「中译版 / 中字」等于翻调，不是原曲，丢；
  // 日文稿里「中文字幕」是正常搬运标识，必须留（不然日 V 基本全军覆没）
  if (lang === 'zh' && /中译|中字|中文字幕|中文版|填词/i.test(title)) return null;

  const sec = durSec(it.duration);
  if (sec < 60 || sec > 9 * 60) return null;        // 1 分钟以下的切片、9 分钟以上的合集/直播都不要

  const play = Number(it.play) || 0;
  if (play < MINPLAY) return null;

  let score = 0;
  score += Math.min(singers.length, 3) * 12;        // 命中歌手
  if (BOOST.test(title)) score += 14;               // 原创信号
  score += Math.log10(Math.max(1, play)) * 9;       // 播放量（对数压缩，避免霸榜）
  if (kw && title.includes(kw)) score += 8;         // 关键词就在标题里
  if (/音乐|MV|vocaloid/i.test(it.typename || '')) score += 5;
  if (Number(it.is_pay)) score -= 30;               // 付费课程类降权

  const year = it.pubdate ? new Date(Number(it.pubdate) * 1000).getFullYear() : 0;

  return {
    bvid: it.bvid,
    aid: Number(it.aid) || 0,
    title,
    // artist 用 UP 主：V 圈的 P 主就是投稿 UP，比解析简介靠谱
    artist: clean(it.author),
    singers,
    lang,                       // zh = 中文稿，ja = 日文稿（B 站搬运/转载）
    ...(SOURCE ? { source: SOURCE } : {}),   // 来源标记，比如 bokacore
    year,
    play,
    duration: String(it.duration || ''),
    cover: coverOf(it.pic, 480, 270),
    tags: tagStr.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8),
    desc: desc.slice(0, 160),
    _score: score,
    _kw: kw,
  };
}

/* ─────────────────────── 主流程 ─────────────────────── */
async function main() {
  const found = new Map(); // bvid -> record
  const seenTitles = new Map(); // 归一化标题 -> bvid，防同一曲多稿

  const normTitle = (t) =>
    t.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '').slice(0, 40);

  const absorb = (it, kw) => {
    const rec = buildRecord(it, kw);
    if (!rec) return 0;
    if (found.has(rec.bvid)) return 0;
    const nt = normTitle(rec.title);
    if (nt && seenTitles.has(nt)) return 0;
    seenTitles.set(nt, rec.bvid);
    found.set(rec.bvid, rec);
    return 1;
  };

  if (BVIDS.length) {
    // 补录模式：按 bvid 反查所属标题
    for (const bv of BVIDS) {
      process.stdout.write(`· 反查 ${bv} … `);
      try {
        const d = await api(
          new URLSearchParams({ search_type: 'video', keyword: bv, page: '1' }).toString()
        );
        const hit = (d.result || []).find((x) => x.bvid === bv);
        if (hit) {
          const rec = buildRecord(hit, '');
          if (rec) { found.set(rec.bvid, rec); console.log('OK ' + rec.title); }
          else {
            // 不满足过滤条件也照样收，因为是点名要的
            const r2 = buildRecord({ ...hit, play: Math.max(hit.play, 1) }, '');
            console.log(r2 ? 'OK(降级) ' + r2.title : '被过滤');
            if (r2) found.set(r2.bvid, r2);
          }
        } else console.log('未命中');
      } catch (e) {
        console.log('失败 ' + e.message);
      }
      await sleep(rand(DELAY_MIN, DELAY_MIN + 500));
    }
  } else {
    for (const kw of KEYWORDS) {
      let added = 0;
      for (let p = 1; p <= PAGES; p++) {
        process.stdout.write(`· 搜索「${kw}」第 ${p} 页 … `);
        try {
          const d = await api(
            new URLSearchParams({
              search_type: 'video',
              keyword: kw,
              page: String(p),
              page_size: '20',
              order: 'totalrank',
            }).toString()
          );
          const rows = d.result || [];
          for (const it of rows) added += absorb(it, kw);
          console.log(`${rows.length} 条 → 收 ${added} 条累计`);
        } catch (e) {
          console.log('失败 ' + e.message);
        }
        if (p < PAGES) await sleep(rand(DELAY_MIN, DELAY_MIN + 550));
      }
      await sleep(rand(DELAY_MIN, DELAY_MIN + 550));
    }
  }

  // 合并旧数据：保住手工加的字段（比如自己写的中文名、手动指定的封面）
  let merged = [...found.values()];
  if (MERGE && existsSync(OUT_JS)) {
    const old = loadOld();
    const oldMap = new Map(old.map((s) => [s.bvid, s]));
    merged = merged.map((n) => ({ ...n, ...(oldMap.get(n.bvid) || {}), _score: n._score }));
    for (const [bv, o] of oldMap) if (!found.has(bv)) merged.push(o);
    console.log(`\n合并旧库：旧 ${old.length} 条 → 合计 ${merged.length} 条`);
  }

  merged.sort((a, b) => (b._score || 0) - (a._score || 0));
  // 保留 320 条，避免首屏太重
  const final = merged.slice(0, Number(arg('limit', 320))).map((s) => {
    const { _score, _kw, ...rest } = s;
    return rest;
  });

  const tier = (p) => (p >= 1e7 ? 'legend' : p >= 1e6 ? 'million' : p >= 1e5 ? 'hall' : 'novice');
  final.forEach((s) => { s.tier = tier(s.play); });

  mkdirSync(dirname(OUT_JSON), { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(final, null, 1), 'utf8');
  writeFileSync(
    OUT_PATH,
    '/* 由 scripts/import-bili.mjs 生成 —— 想改就改，合并时加 --merge 可保住手改 */\n' +
      'window.SONGS = ' + JSON.stringify(final, null, 1) + ';\n',
    'utf8'
  );

  const stat = final.reduce((m, s) => ((m[s.tier] = (m[s.tier] || 0) + 1), m), {});
  const langs = final.reduce((m, s) => ((m[s.lang] = (m[s.lang] || 0) + 1), m), {});
  console.log(`\n✅ 写入 ${OUT_PATH}`);
  console.log(`   共 ${final.length} 首 | 中文 ${langs.zh || 0} · 日文 ${langs.ja || 0}`);
  console.log(`   稀有度：传说 ${stat.legend || 0} · 殿堂 ${stat.million || 0} · 优秀 ${stat.hall || 0} · 新人 ${stat.novice || 0}`);
  const singers = new Set(final.flatMap((s) => s.singers));
  console.log(`   覆盖声库 ${singers.size} 个：${[...singers].slice(0, 14).join(' / ')}`);
}

function loadOld() {
  try {
    const txt = readFileSync(OUT_JS, 'utf8');
    const m = txt.match(/window\.SONGS\s*=\s*(\[[\s\S]*?\]);/);
    if (m) return JSON.parse(m[1]);
  } catch {}
  return [];
}

main().catch((e) => {
  console.error('❌ 失败：', e);
  process.exit(1);
});
