// 黄果短剧 (huangguoai.com) — 2027-01-01 依 HGhubX 源广场黄果源的站点接口重写为 MyDouyin 插件。
// 站点公开 JSON API（均无需登录）: /api/home（featured/latest/cate_rec/topic_rec）、
// /api/topics（13 专题）+ /api/topics/{slug}?page=&size=（videos{items,pagination}）、
// /api/videos、/api/videos/category/{slug}、/api/ranks/{kind}、
// /api/videos/tag/{name}、/api/search、/api/videos/{id}、POST /api/videos/{id}/episodes/{ep}/playback。
// 列表项带 like_count/collect_count/comment_count+hot（≈播放量），详情带
// counts{like,collect,comment,hot}，榜单带 metrics{play,...}+metric_label/value；
// /api/home 与专题视频项无社交计数（只有 hot/badge/desc，封面为相对路径）。
// 主站 + 官方线路镜像逐个回退（403/网络错误/Cloudflare 拦截页都回退，带浏览器请求头）。
const MIRRORS = [
  'https://huangguoai.com',
  'https://d2f1636icqru0f.cloudfront.net',
  'https://d2prlw64zv3q3a.cloudfront.net',
  'https://xjtu.ywgsvvogk.cc',
  'https://fdu.ywgsvvogk.cc',
  'https://nju.ywgsvvogk.cc',
  'https://sdu.ywgsvvogk.cc',
  'https://pku.ywgsvvogk.cc',
  'https://zju.ywgsvvogk.cc',
  'https://whu.ywgsvvogk.cc',
];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const RANK_KINDS = { 'rank-hot': 'hot', 'rank-recommend': 'recommend', 'rank-potential': 'potential' };

function bases() {
  let cfg = '';
  try { cfg = (host.config().baseUrl || '').replace(/\/$/, ''); } catch (e) {}
  return cfg && MIRRORS.indexOf(cfg) < 0 ? [cfg].concat(MIRRORS) : MIRRORS;
}
function headers(base, hasBody) {
  const h = {
    'User-Agent': UA,
    'Accept': 'application/json',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Referer': base + '/',
  };
  if (hasBody) h['Content-Type'] = 'application/json';
  return h;
}
async function getJson(path, method, body) {
  let lastErr = null;
  for (const b of bases()) {
    try {
      const opts = { method: method || 'GET', headers: headers(b, body !== undefined) };
      if (body !== undefined) opts.body = JSON.stringify(body);
      const r = await fetch(b + path, opts);
      const text = await r.text();
      if (!r.ok || text.indexOf('Just a moment') >= 0 || text.indexOf('Attention Required') >= 0) {
        lastErr = new Error('HTTP ' + r.status);
        continue;
      }
      let data = null;
      try { data = JSON.parse(text); } catch (e) {}
      if (!data || typeof data !== 'object') { lastErr = new Error('响应格式无效'); continue; }
      if (data.status !== 1) throw new Error('黄果短剧请求失败：' + String(data.msg || path));
      return data.data;
    } catch (e) {
      if (e && /黄果短剧请求失败/.test(e.message || '')) throw e;
      lastErr = e;
    }
  }
  throw new Error('黄果短剧请求失败 ' + path + ' ' + (lastErr ? lastErr.message : ''));
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (m, n) => { const c = parseInt(n, 16); return c > 32 && c < 0x110000 ? String.fromCodePoint(c) : ' '; })
    .replace(/&#(\d+);/g, (m, n) => { const c = parseInt(n, 10); return c > 32 && c < 0x110000 ? String.fromCodePoint(c) : ' '; });
}
// 站点封面是 AES-128-CBC(PKCS7) 加密字节（前端解密后喂 <img>），直链取回 200 也是密文。
// MyDouyin 宿主支持 poster_transform 声明，由宿主图片代理解密。key/iv 为站点前端公开常量。
const POSTER_TRANSFORM = { type: 'aes-cbc', key: 'f5d965df75336270', iv: '97b60394abc2fbe1', padding: 'pkcs7' };
function posterTransform(cover) {
  return cover && /(^|\.)(efzstic\.cn|elcvgx\.com|qnlycc\.cn)\//.test(cover.replace(/^https?:\/\//, '')) ? POSTER_TRANSFORM : undefined;
}
function cleanCover(u) {
  u = decodeEntities(String(u || '')).trim();
  const i = u.indexOf('#fb=');
  if (i >= 0) {
    let fb = '';
    try { fb = decodeURIComponent(u.slice(i + 4)); } catch (e) {}
    u = fb || u.slice(0, i);
  }
  if (/cover-placeholder|placeholder|no[-_]?cover/i.test(u)) return '';
  if (u.indexOf('//') === 0) return 'https:' + u;
  // /api/home 的封面是 /upload_01/... 相对路径：主站直取 404，须改写到图片 CDN
  // pic.efzstic.cn（无 auth_key 也可取，仍是 AES 密文，靠 poster_transform 解密）。
  if (u.indexOf('/upload') === 0) return 'https://pic.efzstic.cn' + u;
  if (u.charAt(0) === '/') return MIRRORS[0] + u;
  return u.replace(/^http:\/\//i, 'https://');
}
function fmtCount(n) {
  n = Math.floor(Number(n) || 0);
  if (n <= 0) return '';
  if (n < 10000) return String(n);
  const v = Math.round(n / 1000) / 10;
  return (v % 1 === 0 ? String(Math.floor(v)) : String(v)) + '万';
}
// 社交计数：列表/搜索项是 like_count/collect_count/comment_count，详情是
// counts{like,collect,comment,hot}，hot≈播放量写作「浏览」；榜单 metrics.like/collect
// 是约 1/10 的缩放值不可当真计数，只取 metrics.play 作浏览、metric_label/value 作指数。
// /api/home 与专题视频项无社交计数则自然省略（只剩集数/原创/浏览）。
function socialParts(v) {
  const c = (v && v.counts && typeof v.counts === 'object') ? v.counts : {};
  const m = (v && v.metrics && typeof v.metrics === 'object') ? v.metrics : {};
  const pairs = [
    ['点赞', Math.max(Number(v.like_count) || 0, Number(c.like) || 0)],
    ['收藏', Math.max(Number(v.collect_count) || 0, Number(c.collect) || 0)],
    ['评论', Math.max(Number(v.comment_count) || 0, Number(c.comment) || 0)],
    ['浏览', Math.max(Number(v.hot) || 0, Number(c.hot) || 0, Number(m.play) || 0)],
  ];
  const out = [];
  for (const [label, n] of pairs) {
    const s = fmtCount(n);
    if (s) out.push(label + s);
  }
  return out;
}
function mapCard(v) {
  if (!v || typeof v !== 'object') return null;
  const id = Math.floor(Number(v.id || v.video_id) || 0);
  if (!id) return null;
  const cover = cleanCover(v.cover || v.cover_full || v.wide_cover || v.poster || '');
  const eps = Math.max(0, Math.floor(Number(v.episode_count || v.total_episodes) || 0));
  const tags = Array.isArray(v.tags) ? v.tags.map(t => String((t && t.name) || t || '').trim()).filter(Boolean) : [];
  const remarks = [];
  // 专题视频项无 is_finished：total_episodes>0 且等于 episode_count 即已完结（列表项实测完全对应）
  const finished = !!v.is_finished
    || (Number(v.total_episodes) > 0 && Number(v.total_episodes) === Number(v.episode_count));
  if (eps > 0) remarks.push((finished ? '全' : '更新至') + eps + '集');
  const badge = String(v.badge || '').trim();
  if (v.is_original || badge.indexOf('原创') >= 0) remarks.push('黄果原创');
  else if (badge && badge.length <= 8) remarks.push(badge);
  for (const s of socialParts(v)) remarks.push(s);
  if (v.metric_label && Number(v.metric_value) > 0) {
    remarks.push(String(v.metric_label).trim() + Math.floor(Number(v.metric_value)));
  }
  const year = parseInt(String(v.created_at || '').slice(0, 4), 10);
  return {
    id: String(id),
    title: String(v.title || '').trim() || ('作品 ' + id),
    poster_url: cover,
    poster_transform: posterTransform(cover),
    remarks: remarks.join(' · '),
    score: Number(v.score) > 0 ? String(v.score) : '',
    year: year >= 1900 && year <= 2100 ? year : 0,
    genres: tags,
    actors: Array.isArray(v.actors) ? v.actors.map(a => String((a && a.name) || a || '').trim()).filter(Boolean).slice(0, 8) : [],
    description: String(v.description || v.desc || '').trim(),
    playable: true,
  };
}
function mapList(items) {
  const out = []; const seen = {};
  for (const v of (Array.isArray(items) ? items : [])) {
    const c = mapCard(v);
    if (c && !seen[c.id]) { seen[c.id] = 1; out.push(c); }
  }
  return out;
}
function hasMore(data, page, count) {
  const p = (data && data.pagination) || {};
  if (Number(p.pages) > 0) return page < Number(p.pages);
  if (Number(p.total) > 0) return page * 24 < Number(p.total);
  return count >= 20;
}

// 专题 shelf：13 个专题里挑精品两架（精品高分 + 原创爆款），展开为视频卡片架；
// 专题本身不成卡（卡片点击进的是视频详情）。channels 不增不换。
const TOPIC_SHELVES = ['hot-aiduanju', 'huangguoduanjuyuanchuang'];
async function topicShelf(slug) {
  try {
    const data = await getJson('/api/topics/' + encodeURIComponent(slug) + '?page=1&size=24');
    const cards = mapList(data && data.videos && data.videos.items).slice(0, 24);
    if (!cards.length) return null;
    const title = String((data.topic && data.topic.title) || '').trim() || '专题精选';
    return { id: 'topic-' + slug, title, cards };
  } catch (e) {
    return null; // 专题架失败不拖垮首页
  }
}

export async function homeFeed(cursor) {
  // 对齐站点首页分区：/api/home 的 featured/latest/cate_rec。
  // banners 标题为空不成卡；cate_rec「短剧」与 featured 同批同序不重复成架，
  // 只保留 cate_rec「漫剧」；topic_rec 只作专题挑选依据，展开 TOPIC_SHELVES 两架。
  const [data, topicShelves] = await Promise.all([
    getJson('/api/home'),
    Promise.all(TOPIC_SHELVES.map(topicShelf)),
  ]);
  const sections = [];
  const featuredCards = mapList(data && data.featured);
  if (featuredCards.length) sections.push({ id: 'featured', title: '热门精选', cards: featuredCards.slice(0, 24) });
  const latestCards = mapList(data && data.latest);
  if (latestCards.length) sections.push({ id: 'latest', title: '最新更新', cards: latestCards.slice(0, 24) });
  for (const c of (Array.isArray(data && data.cate_rec) ? data.cate_rec : [])) {
    const name = String((c && c.cate_name) || '').trim();
    if (!name || name === '短剧') continue;
    const cards = mapList(c && c.videos).slice(0, 24);
    if (cards.length) sections.push({ id: 'cate-' + name, title: name + '精选', cards });
  }
  for (const s of topicShelves) if (s) sections.push(s);
  if (!sections.length) throw new Error('黄果短剧首页暂无内容');
  return { sections, next_cursor: '', has_more: false };
}

export async function browseCatalog(q) {
  const page = Math.max(1, Math.floor(Number(q && q.page) || 1));
  const size = 24;
  if (q && q.query) {
    const data = await getJson('/api/search?q=' + encodeURIComponent(String(q.query).trim()) + '&page=' + page + '&size=' + size);
    const cards = mapList(data && data.items);
    return { cards, page, has_more: hasMore(data, page, cards.length) };
  }
  const kind = String((q && q.kind) || 'ai-duanju');
  if (RANK_KINDS[kind]) {
    const data = await getJson('/api/ranks/' + RANK_KINDS[kind]);
    const all = mapList(data && data.items);
    const slice = all.slice((page - 1) * size, page * size);
    return { cards: slice, page, has_more: page * size < all.length };
  }
  let path;
  if (kind === 'original') path = '/api/videos?is_original=1&page=' + page + '&size=' + size + '&sort=new';
  else if (kind.indexOf('tag-') === 0) path = '/api/videos/tag/' + encodeURIComponent(kind.slice(4)) + '?page=' + page + '&size=' + size;
  else if (kind === 'ai-duanju' || kind === 'ai-manju') path = '/api/videos/category/' + kind + '?page=' + page + '&size=' + size;
  else path = '/api/videos?page=' + page + '&size=' + size + '&sort=hot';
  const data = await getJson(path);
  const cards = mapList(data && data.items);
  return { cards, page, has_more: hasMore(data, page, cards.length) };
}

async function fetchDetail(id) {
  const n = Math.floor(Number(id) || 0);
  if (!n) throw new Error('黄果短剧无效的影片 ID');
  const data = await getJson('/api/videos/' + n);
  if (!data || typeof data !== 'object' || !Math.floor(Number(data.id) || 0)) throw new Error('黄果短剧未找到影片详情');
  return data;
}
function detailEpisodes(data) {
  const list = Array.isArray(data.episodes) ? data.episodes : [];
  const out = []; const seen = {};
  for (const e of list) {
    const num = Math.floor(Number(e && e.ep_num) || 0);
    if (!num || seen[num]) continue;
    seen[num] = 1;
    out.push({
      num,
      title: String((e && e.title) || '').trim() || ('第' + num + '集'),
      duration: Math.max(0, Math.floor(Number(e && e.duration) || 0)),
    });
  }
  out.sort((a, b) => a.num - b.num);
  if (!out.length) out.push({ num: 1, title: '第1集', duration: Math.max(0, Math.floor(Number(data.duration) || 0)) });
  return out;
}

export async function detail(id) {
  const data = await fetchDetail(id);
  const card = mapCard(data);
  const eps = detailEpisodes(data);
  const social = socialParts(data).join(' · ');
  return {
    card,
    description: [social, card.description].filter(Boolean).join('\n\n'),
    total_episode_count: Math.max(eps.length, Math.floor(Number(data.episode_count || data.total_episodes) || 0)),
    tags: card.genres.map(g => ({ label: g })),
  };
}

export async function episodes(id, offset, limit) {
  const data = await fetchDetail(id);
  const all = detailEpisodes(data);
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const lim = Math.floor(Number(limit) || 0) > 0 ? Math.floor(Number(limit)) : all.length;
  const slice = all.slice(off, off + lim);
  return {
    episodes: slice.map(e => ({
      id: String(data.id) + '-' + e.num,
      number: e.num,
      title: e.title,
      token: JSON.stringify({ id: Math.floor(Number(data.id)), ep: e.num }),
    })),
    offset: off,
    limit: lim,
    total_count: all.length,
    has_more: off + slice.length < all.length,
  };
}

export async function resolvePlayable(token, preferred) {
  let t = null;
  try { t = JSON.parse(token); } catch (e) {}
  if (!t || !Math.floor(Number(t.id) || 0)) throw new Error('黄果短剧播放参数无效');
  const id = Math.floor(Number(t.id));
  const ep = Math.max(1, Math.floor(Number(t.ep) || 1));
  let data = null;
  try {
    data = await getJson('/api/videos/' + id + '/episodes/' + ep + '/playback', 'POST', {});
  } catch (e) {
    data = await getJson('/api/videos/' + id + '/play?ep=' + ep + '&page_texts=0');
  }
  const streams = (data && data.streams && typeof data.streams === 'object') ? data.streams : {};
  const main = String((data && data.video_url) || streams.main || '').trim();
  const hevc = String((data && data.video_url_hevc) || streams.hevc || '').trim();
  const lines = [];
  if (/^https:\/\//i.test(main)) lines.push({ id: 'main', provider_id: 'huangguo', label: '高清', url: main, url_kind: 'hls' });
  if (/^https:\/\//i.test(hevc) && hevc !== main) lines.push({ id: 'hevc', provider_id: 'huangguo', label: 'H.265高清', url: hevc, url_kind: 'hls' });
  if (!lines.length) throw new Error('黄果短剧当前剧集暂无可用播放流');
  const first = lines[0];
  return {
    stream_url: first.url,
    url_kind: first.url_kind,
    provider_id: 'huangguo',
    label: first.label,
    headers: { Referer: MIRRORS[0] + '/', 'User-Agent': UA },
    lines,
  };
}
