# V家传说抽卡 · 中V & 日V 曲库

![预览](preview.png)

一个纯静态的单页站：**抽一首 V 家名曲，把散落 B 站各处的神曲凑成自己的曲库。**

玩法抄自「ボカロ伝説ガチャ」，曲库换成 **中日双语**：

- **中 V**：洛天依 / 乐正绫 / 言和 / 乐正龙牙 / 徵羽摩柯 / 墨清弦 / 星尘 / 心华 …
  取 B 站**原创投稿**（P 主本人上传的那一稿）
- **日 V**：初音ミク / 鏡音リン・レン / 巡音ルカ / MEIKO / KAITO / GUMI / 重音テト / flower …
  取 B 站**搬运 / 转载稿**（原稿多在 YouTube / ニコニコ，但国内只有 B 站能直接播）

PV 全部指向 B 站，点开就地内嵌播放，不用翻墙。

零依赖、零后端，`index.html` + `data/songs.js` 两个文件就能跑，
直接扔到 Netlify / GitHub Pages / Vercel 任何一个静态托管上就是一个站。

---

## 长什么样

- **抽卡**：抽 1 张 / 抽 10 张（10 连不重复曲名），全库等概率
- **稀有度**：按 B 站播放量分档 —— 传说（≥1000 万）· 殿堂（≥100 万）· 优秀（≥10 万）· 新人
- **曲库**：收集进度、搜索（曲名 / 歌手 / P 主）、按年份筛、分页 60 张
- **播放**：点卡片站内弹浮层，可切 **B 站 / YouTube / ニコニコ / ボカコレ** 四源
  - 有原稿号（`sm…` / YouTube 11 位 ID）时直接嵌入对应播放器
  - 没有就自动退化为「按曲名搜索」，并给出「新窗口」直达
  - 站内播放的前提是作者没关外站嵌入；关了的那个源会黑屏，换源或新窗口即可
- **进度存在浏览器本地**：`localStorage`，换设备不同步（见下方「想要云同步」）
- **分享**：结果编进 URL（`?r=…`），别人打开就是你这手牌；另有微博分享、复制文本、Canvas 生成结果图
- **手机适配**：单栏、卡片两列自适应

### 中日双语怎么判定（只在数据层，UI 不区分）

不是靠曲名语言猜的，是按**命中的声库**分两套白名单：

- 只命中中 V 声库 → `zh`
- 只命中日 V 声库 → `ja`
- 两边都命中（比如「初音ミク 中文调教稿」）→ 看标题里有没有假名，有则 `ja`，没有则 `zh`

两套白名单各有一份黑名单，最关键的区别是：

| 标题里的词 | 中文稿 | 日文稿 |
|---|---|---|
| 中文字幕 / 中字 / 字幕 | ❌ 丢（这是翻译稿，不是原曲） | ✅ 留（搬运稿的标配） |
| 中译 / 翻译 / 填词 | ❌ 丢（翻调） | ❌ 丢（翻调） |

去重也按语种分开算 —— 日文原曲和它的中文填词版本来就是两首，不能互相杀。

---

## 目录

```
zh-vocaloid-gacha/
├── index.html                  # 整站（CSS/JS 全内联，除数据外无外部依赖）
├── data/
│   ├── songs.js                # 站点读的数据：window.SONGS = [...]
│   └── songs.json              # 同一份数据的 JSON，方便别的脚本吃
├── scripts/
│   ├── import-bili.mjs         # 【核心】从 B 站搜索接口批量导入 PV 元数据
│   ├── filter-existing.mjs     # 离线清洗：只留 V 家原曲、同曲去重、可选严格模式
│   ├── enrich-pv.mjs           # 从 B 站简介里挖原稿号（sm / YouTube），补多渠道播放
│   ├── audit.mjs               # 曲库体检（离线，不联网）
│   └── serve.mjs               # 零依赖本地预览服务器
└── README.md
```

---

## 跑起来

需要 Node 18+（用到全局 `fetch`）。本机实测 Node 24。

```bash
# 1. 本地预览（改完 index.html 刷新即可）
node scripts/serve.mjs 8848
# → http://127.0.0.1:8848/
```

> 直接双击 `index.html` 也能玩，只是分享链接会退化成「本地打开、没有可分享网址」。

### 重新导入 / 扩充曲库

```bash
# 默认关键词表，每词抓 2 页
node scripts/import-bili.mjs

# 抓更狠：每词 3 页、只要 1.2 万播放以上、最多留 2000 首
node scripts/import-bili.mjs --pages 3 --minplay 12000 --limit 2000

# 只补几个指定稿件（按 bvid 反查元数据）
node scripts/import-bili.mjs --bvid BV1xxxxxxxxx,BV1yyyyyyyyy

# 在已有库上合并（保住你手改过的字段，比如自己重写的中文名/封面）
node scripts/import-bili.mjs --pages 2 --merge

# 导入完再清洗一遍（去掉翻唱、教程、伴奏、同曲多稿）
# 默认不按内容分级过滤 —— 私人库，R18 / 擦边 / 露骨歌词都留着
node scripts/filter-existing.mjs

# 想切成「干净模式」时加 --strict（剔除 18+ / R18 / 无码 / 里番 这类明示分级）
node scripts/filter-existing.mjs --strict

# 体检：bvid 格式、同语种重复、封面域名、脏数据、稀有度是否对得上
node scripts/audit.mjs

# 补原稿号（YouTube / ニコニコ）：从 B 站稿件简介里挖 sm 号和 YouTube ID
# 默认只补日文搬运稿；走 view 接口，一首一次请求
node scripts/enrich-pv.mjs                 # 断点续跑，中断后重跑会跳过已处理的
node scripts/enrich-pv.mjs --all           # 中日都补
node scripts/enrich-pv.mjs --limit 100     # 只跑 100 首试水
node scripts/enrich-pv.mjs --delay 1500    # 被 412 风控时放宽间隔

# 按来源导入（比如 ボカコレ 参赛稿），会给这批打上 source 标记
node scripts/import-bili.mjs --pages 2 --minplay 5000 --merge --source bokacore \
  --keywords 'ボカコレ2024,ボカコレ2025,ボカコレ2023'
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `--pages N` | 2 | 每个关键词抓几页（每页 20 条） |
| `--minplay N` | 30000 | 播放量下限 |
| `--limit N` | 320 | 最终最多保留多少首 |
| `--keywords "a,b,c"` | 内置 18 个 | 自定义搜索词 |
| `--bvid BV1x,BV1y` | — | 补录模式 |
| `--merge` | 关 | 与现有 `data/songs.js` 合并 |
| `--delay ms` | 1100 | 请求间隔，别调太小，会被 412 |

---

## 数据字段

```jsonc
{
  "bvid": "BV1GJ411x7h7",      // B 站稿件号，播放/分享全靠它
  "aid": 9122025,
  "title": "【洛天依原创】你呀【小旭Pro/原创PV付】",
  "artist": "某某P",            // UP 主 = P 主
  "singers": ["洛天依"],        // 命中的中文声库，可多个
  "year": 2017,
  "play": 47409,
  "duration": "4:00",
  "cover": "https://i0.hdslb.com/bfs/archive/xxx.jpg@480w_270h_1c.webp",
  "tags": ["VOCALOID CHINA", "原创音乐"],
  "desc": "简介截断 160 字",
  "lang": "zh",                 // zh = 中文原创稿，ja = 日文搬运稿
  "tier": "novice"              // legend / million / hall / novice
}
```

手改完全没问题 —— 站点只读这几个字段。改完 `songs.js` 后，下次跑导入器记得加 `--merge`，
否则会被覆盖。

---

## 部署

### Netlify（最省事）

拖拽就行：打开 <https://app.netlify.com/drop>，把整个 `zh-vocaloid-gacha/` 文件夹拖进去。
或者连着 Git 仓库，`netlify.toml` 已经写好了（publish = 根目录，无需构建）。

### GitHub Pages

```bash
git init && git add . && git commit -m "init"
git remote add origin git@github.com:YOU/zh-vocaloid-gacha.git
git push -u origin main
```

仓库 Settings → Pages → Source 选 `main / (root)`。

> 分享链接用的是 `location.origin + pathname`，子目录部署（`/repo/`）也能正常工作。

### 自有 VPS（1 核 512M 就够）

`deploy/` 里有两个脚本，从零到上线大概三分钟：

```bash
# 1. 传到 VPS 上（或用 git clone）
scp -r deploy root@你的IP:/root/

# 2. 在 VPS 上跑（Debian / Ubuntu / CentOS / Alma 都认）
ssh root@你的IP 'bash /root/deploy/deploy.sh'
#   有域名就带上，会顺带签 HTTPS：
ssh root@你的IP 'bash /root/deploy/deploy.sh ka.example.com'

# 3. 回 Windows，把站点推上去
powershell -ExecutionPolicy Bypass -File deploy\upload.ps1 -Host 你的IP
```

`deploy.sh` 干了这些：装 nginx → 建 `/var/www/vka` → 写配置（gzip + 缓存头 + 安全头）→ 放行防火墙 → 可选签证书。
`upload.ps1` **只传 `index.html` + `data/songs.js`**（732KB），`songs.json` 和 `preview.png` 不用上服务器。

**国内机器 / 没备案 / 没公网 IP？走隧道。**

```bash
bash deploy/tunnel.sh ka.example.com
```

装 `cloudflared`、建隧道、绑域名、装成系统服务，然后让 nginx 只监听 `127.0.0.1:8080`。
结果是：**不开任何入站端口、不用备案、证书 Cloudflare 自动签、还白送 CDN**。
前提是域名 NS already 托管在 Cloudflare。

> 国内云主机的 80/443 未备案会被拦，这不是配置问题，是链路层的事——隧道是绕过去最省事的办法，不用换机器。

---

## 每天自动更新曲库

`.github/workflows/update.yml` 已经写好，推到 GitHub 之后什么都不用管：

```
每天 UTC 03:17（北京时间 11:17）
  ├─ import-bili.mjs   抓新曲，合并进现有曲库
  ├─ filter-existing   清洗（翻唱/教程/伴奏/同曲去重）
  ├─ enrich-pv.mjs     给新歌补 YouTube / ニコニコ 原稿号
  ├─ audit.mjs         体检
  └─ 有变化就 commit + push（Netlify / Pages 自动重新部署）
```

几个设计点：

- **`.enrich-state.json` 一定要提交**。它记录哪些歌已经补过号，不然每天都会从第一首重跑一遍 600 次请求。
- **`continue-on-error`**：import 和 enrich 都加了。GitHub 的机房 IP 更容易被 B 站 412，抓不到就跳过，不能让整条流水线红掉——曲库还是上次那份，网站照常跑。
- **`git diff --cached --quiet`**：没变化就不提交，不制造空 commit。
- **首次跑会久一点**（要补 600 首的原稿号，约 15 分钟），之后每天只处理新增的几十首，两三分钟结束。
- 额度：GitHub Actions 免费 2000 分钟/月，每天 20 分钟也就 600 分钟，够用。

手动触发：Actions 页面选「每日更新曲库」→ Run workflow。

想改频率就改 cron。注意 GitHub 的 cron 是 **UTC**，`17 3 * * *` = 北京时间 11:17。

---


---

## 踩过的坑（改代码前先看这段）

**1. B 站 API 的跨域**
`api.bilibili.com` 不返回 `Access-Control-Allow-Origin`，浏览器里前端 `fetch` 一定失败。
所以元数据一律在**构建期**由 `scripts/import-bili.mjs` 抓好、落成静态 JSON，
运行时不发任何 API 请求。这也是整站能纯静态的原因。

**2. 搜索接口的风控（HTTP 412）**
裸请求十几次就被拦。导入器会先访问一次 `bilibili.com` 首页拿游客 cookie
（`buvid3` / `buvid4`），之后每个请求都带上，命中率从「几乎必中」降到「偶发」；
再叠加重试（2.5s / 5s / 7.5s 退避）和 1.1s 的请求间隔。
仍然被拦就把 `--delay` 调大、`--pages` 调小，分几次跑。

**3. 封面图**
B 站图床 `i0.hdslb.com` 允许外链，但部分图有 referer 校验 ——
`<img>` 一律加 `referrerpolicy="no-referrer"`。
图床支持 `@480w_270h_1c.webp` 这类尺寸参数，能省一大半流量。
加载失败会自动退回渐变占位（显示 ♫），不会出现破图。

**4. 播放器外嵌**
`player.bilibili.com/player.html?bvid=…` 没有 `X-Frame-Options`，可以正常 iframe
（已实测响应头）。但 **UP 主可以单独关掉某个稿件的外站嵌入**，那种情况播放器里会提示
「该视频无法播放」。所以站点始终保留「去 B 站 ↗」，不赌 iframe 一定成功。

**5. 搜索结果里全是噪音**
直接搜「洛天依」，第一页一半是翻唱、鬼畜、教程、周榜、声库对比。
导入器的三道过滤：
1. 标题黑名单（翻唱 / 教程 / 周榜 / BML / MMD …）
2. **标签必须有音乐/V 家信号**（`VOCALOID` `VSINGER` `虚拟歌手` `原创音乐` `术力口` …）
   —— 这一条挡掉了绝大部分噪音
3. 分区黑名单（生活 / 科普 / 资讯 …）+ 时长 60s–9min

即便如此，人工过一眼仍然值得。库里留少量噪音不影响玩，介意就手动删 `songs.js` 里那几条。

**6. 结果图不用封面**
封面是跨域图，画进 canvas 会污染画布导致 `toBlob` 抛安全错误。
所以结果图只排文字 + 稀有度色条，不贴封面。想要带封面的图，得给一个图片代理。

**7. 日 V 的「中文字幕」不能当翻唱杀掉**
第一版清洗里我把「中字 / 中文字幕 / 中译」一股脑拉黑，结果日 V 直接砍掉七成 ——
B 站上的日 V 稿几乎全是搬运 + 字幕。所以按语种分流：日文稿只挡「中译 / 填词」，
中文字幕放过；中文稿反过来，「中字」就意味着是翻调，必须挡。

**8. 内容分级不过滤**
这是个私人曲库，所以 `filter-existing.mjs` 只管「这是不是原曲 PV」，不管「内容多露骨」——
R18 标签、擦边封面、露骨歌词统统放行。要切干净模式就加 `--strict`，
只多挡 `18+ / R18 / 无码 / 里番 / hentai` 这几个明示分级词。

真要说的话，混进来的更多是「不是曲目」的东西（同人动画搬运、直播切片），
而这种靠**形态**过滤就够了（MUSIC_TAG 要求 tags 里有音乐信号）。
真想彻底干净，手动删 `data/songs.js` 里那几行最省事。

**9. 同曲多稿**
一首曲子常有原版、重置版、官方转载等好几个稿。`filter-existing.mjs` 会按「核心曲名」
（去掉【】里的制作标注、截掉年份之后的版本说明）去重，只留播放量最高的那条。

---

## 想继续加东西

| 需求 | 改哪 |
|---|---|
| 加人（P 主 / 声库） | `scripts/import-bili.mjs` 的 `SINGERS_CN` / `SINGERS_JP` + `DEFAULT_KEYWORDS` |
| 改稀有度门槛 | `index.html` 里的 `tierOf()` 和 `TIERS` |
| 换配色 | `index.html` 顶部 CSS 的 `.hero` 渐变 + `.t--*::before` 色带 |
| 只留中 V | 删掉 `SINGERS_JP` 后重跑导入与清洗 |
| 云同步进度 | 接 Supabase / Firebase 存 `state.counts`，替掉 `save()` / 启动读 `localStorage` 那段 |
| 曲库上 1000+ | `index.html` 的 `PAGE`（每页张数）调小些，或给集合区加虚拟滚动 |

### 分享编码格式（想改的话）

`?r=` 后面是每首歌在 `SONGS` 数组里的下标，每个下标编成 2 个 base64url 字符
（`A64 = A-Za-z0-9-_`，`i >> 6` 和 `i & 63`）。所以：

- 曲库上限 4096 首（`i < 4096`）
- 分享串长度 = 抽数 × 2
- **`SONGS` 数组的顺序一旦变了（比如删歌、重排），旧分享链接就会指错歌。**
  要长期兼容就把新歌往后追加，别动已有顺序。

---

## 版权与免责

非官方同人企划，与 B 站、Vsinger、各声库厂商均无关联。
曲目元数据来自 B 站公开搜索接口；封面、PV、音乐版权归各 P 主与版权方所有。
本站不托管任何音频或视频，播放全部走 B 站官方播放器。
觉得某条不该出现，删掉 `data/songs.js` 里对应的一行即可。
