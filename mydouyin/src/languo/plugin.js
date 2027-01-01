// 蓝果短剧 (languodrama.com) — 2027-01-01 依 HGhubX 源广场蓝果源的站点接口重写为 MyDouyin 插件。
// 站点公开 JSON API: /api/videos、/api/videos?is_original=1、/api/videos/tag/{slug}、
// /api/search?q=&type=video|gv、/api/videos/{id}、/api/videos/{id}/play?ep=N（均无需登录）。
// 男同GV 全部列表走 SSR /gv/{page}/。主站 + 官方线路镜像逐个回退（403/网络错误都回退）。
const MIRRORS = [
  'https://languodrama.com',
  'https://uuy0.glwpuomx.cc',
  'https://rdxzyp.glwpuomx.cc',
  'https://olfon.glwpuomx.cc',
  'https://srei.glwpuomx.cc',
  'https://ufml.glwpuomx.cc',
  'https://tk37pp.glwpuomx.cc',
];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TAG_KINDS = {
  'ai-drama': 1, urban: 1, xiaoyuan: 1, qihuan: 1, zhichang: 1, sm: 1,
  gufeng: 1, xianxia: 1, rural: 1, youth: 1, mystery: 1, dananzhu: 1,
};

function bases() {
  let cfg = '';
  try { cfg = (host.config().baseUrl || '').replace(/\/$/, ''); } catch (e) {}
  return cfg && MIRRORS.indexOf(cfg) < 0 ? [cfg].concat(MIRRORS) : MIRRORS;
}
function headers(base, accept) {
  return {
    'User-Agent': UA,
    'Accept': accept,
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Referer': base + '/',
  };
}
async function getRaw(path, accept) {
  let lastErr = null;
  for (const b of bases()) {
    try {
      const r = await fetch(b + path, { headers: headers(b, accept) });
      const text = await r.text();
      if (!r.ok || text.indexOf('Just a moment') >= 0 || text.indexOf('Attention Required') >= 0) {
        lastErr = new Error('HTTP ' + r.status);
        continue;
      }
      return text;
    } catch (e) { lastErr = e; }
  }
  throw new Error('蓝果短剧请求失败 ' + path + ' ' + (lastErr ? lastErr.message : ''));
}
async function getJson(path) {
  const text = await getRaw(path, 'application/json');
  let data = null;
  try { data = JSON.parse(text); } catch (e) {}
  if (!data || typeof data !== 'object') throw new Error('蓝果短剧响应格式无效 ' + path);
  if (data.status !== 1) throw new Error('蓝果短剧请求失败：' + String(data.msg || path));
  return data.data;
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (m, n) => { const c = parseInt(n, 16); return c > 32 && c < 0x110000 ? String.fromCodePoint(c) : ' '; })
    .replace(/&#(\d+);/g, (m, n) => { const c = parseInt(n, 10); return c > 32 && c < 0x110000 ? String.fromCodePoint(c) : ' '; });
}
function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
// 站点封面是 AES-128-CBC(NoPadding) 加密字节（前端 crypto-worker 解密后喂 <img>），
// 直链取回 200 也是密文。MyDouyin 宿主支持 poster_transform 声明，由宿主图片代理解密。
const POSTER_TRANSFORM = { type: 'aes-cbc', key: 'f5d965df75336270', iv: '97b60394abc2fbe1', padding: 'nopadding' };
function posterTransform(cover) {
  return cover && /(^|\.)efzstic\.cn\//.test(cover.replace(/^https?:\/\//, '')) ? POSTER_TRANSFORM : undefined;
}
function cleanCover(u) {
  u = decodeEntities(String(u || '')).trim();
  const i = u.indexOf('#fb=');
  if (i >= 0) {
    // #fb= 后是 JPEG 回退图，优先用它，免宿主再解 WebP
    let fb = '';
    try { fb = decodeURIComponent(u.slice(i + 4)); } catch (e) {}
    u = fb || u.slice(0, i);
  }
  if (/cover-placeholder/i.test(u)) return '';
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.charAt(0) === '/') return MIRRORS[0] + u;
  return u;
}
function fmtCount(n) {
  n = Math.floor(Number(n) || 0);
  if (n <= 0) return '';
  if (n < 10000) return String(n);
  const v = Math.round(n / 1000) / 10;
  return (v % 1 === 0 ? String(Math.floor(v)) : String(v)) + '万';
}
function mapCard(v) {
  if (!v || typeof v !== 'object') return null;
  const id = Math.floor(Number(v.id) || 0);
  if (!id) return null;
  const isGv = Number(v.content_type) === 2;
  const cover = cleanCover(isGv ? (v.wide_cover || v.cover || v.cover_full) : (v.cover || v.cover_full || v.wide_cover));
  const eps = Math.max(1, Math.floor(Number(v.episode_count) || 1));
  const tags = Array.isArray(v.tags) ? v.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
  const remarks = [];
  if (!isGv) remarks.push((v.is_finished ? '全' : '更新至') + eps + '集');
  if (v.is_original) remarks.push('蓝果原创');
  const hot = fmtCount(v.hot);
  if (hot) remarks.push(hot + '热度');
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
    description: String(v.description || '').trim(),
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
  return count >= 20;
}

export async function homeFeed(cursor) {
  const [hot, original, latest] = await Promise.all([
    getJson('/api/videos?page=1&size=24&sort=hot'),
    getJson('/api/videos?is_original=1&page=1&size=24&sort=new'),
    getJson('/api/videos?page=1&size=24&sort=new'),
  ]);
  const sections = [];
  const hotCards = mapList(hot && hot.items);
  const origCards = mapList(original && original.items);
  const newCards = mapList(latest && latest.items);
  if (hotCards.length) sections.push({ id: 'hot', title: '全站热播', cards: hotCards });
  if (origCards.length) sections.push({ id: 'original', title: '蓝果原创', cards: origCards });
  if (newCards.length) sections.push({ id: 'latest', title: '最新更新', cards: newCards });
  if (!sections.length) throw new Error('蓝果短剧首页暂无内容');
  return { sections, next_cursor: '', has_more: false };
}

function parseGvCards(html) {
  const cards = []; const seen = {};
  const re = /<article class="ll-card[^"]*">([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const body = m[1];
    const id = (body.match(/href="\/video\/(\d+)\/"/) || [])[1];
    if (!id || seen[id]) continue;
    const img = body.match(/<img[^>]*data-src="([^"]+)"/) || body.match(/<img[^>]*src="([^"]+)"/);
    const title = stripTags((body.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || '')
      || decodeEntities((body.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || '').trim();
    if (!title) continue;
    const tags = [];
    const tagBlock = (body.match(/<div class="ll-card__tags">([\s\S]*?)<\/div>/) || [])[1] || '';
    const tre = /<span[^>]*>([\s\S]*?)<\/span>/g;
    let t;
    while ((t = tre.exec(tagBlock)) !== null) {
      const name = stripTags(t[1]);
      if (name) tags.push(name);
    }
    seen[id] = 1;
    const cover = cleanCover(img ? img[1] : '');
    cards.push({
      id, title, poster_url: cover, poster_transform: posterTransform(cover),
      remarks: '男同GV', score: '', year: 0, genres: tags,
      actors: [], description: '', playable: true,
    });
  }
  return cards;
}

export async function browseCatalog(q) {
  const page = Math.max(1, Math.floor(Number(q && q.page) || 1));
  const size = 24;
  if (q && q.query) {
    const kw = encodeURIComponent(String(q.query).trim());
    const [video, gv] = await Promise.all([
      getJson('/api/search?q=' + kw + '&type=video&page=' + page + '&size=' + size),
      getJson('/api/search?q=' + kw + '&type=gv&page=' + page + '&size=' + size),
    ]);
    const cards = mapList([].concat((video && video.items) || [], (gv && gv.items) || []));
    const total = Math.max(0, Math.floor(Number(video && video.counts && video.counts.video) || 0))
      + Math.max(0, Math.floor(Number(gv && gv.counts && gv.counts.gv) || 0));
    return { cards, page, has_more: total > 0 ? page * size < total : cards.length >= size };
  }
  const kind = String((q && q.kind) || 'duanju');
  if (kind === 'gv') {
    const html = await getRaw('/gv/' + (page > 1 ? page + '/' : ''), 'text/html,application/xhtml+xml');
    const cards = parseGvCards(html);
    const pages = Math.max(0, parseInt((html.match(/data-pages="(\d+)"/) || [])[1] || '0', 10));
    return { cards, page, has_more: pages > 0 ? page < pages : cards.length >= 17 };
  }
  let path;
  if (kind === 'original') path = '/api/videos?is_original=1&page=' + page + '&size=' + size + '&sort=new';
  else if (TAG_KINDS[kind]) path = '/api/videos/tag/' + encodeURIComponent(kind) + '?page=' + page + '&size=' + size + '&sort=latest';
  else path = '/api/videos?page=' + page + '&size=' + size + '&sort=hot';
  const data = await getJson(path);
  const cards = mapList(data && data.items);
  return { cards, page, has_more: hasMore(data, page, cards.length) };
}

async function fetchDetail(id) {
  const n = Math.floor(Number(id) || 0);
  if (!n) throw new Error('蓝果短剧无效的影片 ID');
  const data = await getJson('/api/videos/' + n);
  if (!data || typeof data !== 'object' || !Math.floor(Number(data.id) || 0)) throw new Error('蓝果短剧未找到影片详情');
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
  return {
    card,
    description: card.description,
    total_episode_count: Math.max(eps.length, Math.floor(Number(data.episode_count) || 0)),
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
  if (!t || !Math.floor(Number(t.id) || 0)) throw new Error('蓝果短剧播放参数无效');
  const ep = Math.max(1, Math.floor(Number(t.ep) || 1));
  const data = await getJson('/api/videos/' + Math.floor(Number(t.id)) + '/play?ep=' + ep + '&page_texts=0');
  const main = typeof (data && data.video_url) === 'string' && /^https:\/\//i.test(data.video_url.trim()) ? data.video_url.trim() : '';
  const hevc = typeof (data && data.video_url_hevc) === 'string' && /^https:\/\//i.test(data.video_url_hevc.trim()) ? data.video_url_hevc.trim() : '';
  if (!main && !hevc) throw new Error('蓝果短剧当前剧集暂无可用播放流');
  const lines = [];
  if (main) lines.push({ id: 'main', provider_id: 'languo', label: '高清', url: main, url_kind: 'hls' });
  if (hevc) lines.push({ id: 'hevc', provider_id: 'languo', label: 'H.265高清', url: hevc, url_kind: 'hls' });
  const first = lines[0];
  return {
    stream_url: first.url,
    url_kind: first.url_kind,
    provider_id: 'languo',
    label: first.label,
    headers: { Referer: MIRRORS[0] + '/', 'User-Agent': UA },
    lines,
  };
}
