// AniCh — 官方开源客户端 (Sle2p/AniCh) 的后端接口，2027-01-01 实地调用验证后重写。
// 接口域名: anich.sends.eu.org 可直连（ani/api.emmmm.eu.org 在机房 IP 被 Cloudflare 挡，作备用）。
// 列表/搜索/最新/剧集返回 protobuf 二进制，详情返回 JSON，/vod 返回 JSON 字节数组（内含 protobuf）。
const BASES = ['https://anich.sends.eu.org', 'https://ani.emmmm.eu.org', 'https://api.emmmm.eu.org'];
const UA = 'app.anich IOS 1.5.27';

function bases() {
  let cfg = '';
  try { cfg = (host.config().baseUrl || '').replace(/\/$/, ''); } catch (e) {}
  return cfg && !BASES.includes(cfg) ? [cfg].concat(BASES) : BASES;
}
async function getBytes(path) {
  let lastErr = null;
  for (const b of bases()) {
    try {
      const r = await fetch(b + path, { headers: { 'User-Agent': UA } });
      if (!r.ok) { lastErr = new Error('HTTP ' + r.status); continue; }
      const buf = await r.arrayBuffer();
      const bytes = new Uint8Array(buf);
      // Cloudflare 拦截页是 HTML，protobuf 不会以 '<' 开头
      if (bytes.length && bytes[0] === 0x3c) { lastErr = new Error('被 Cloudflare 拦截'); continue; }
      return bytes;
    } catch (e) { lastErr = e; }
  }
  throw new Error('AniCh接口请求失败 ' + path + ' ' + (lastErr ? lastErr.message : ''));
}
async function getJson(path) {
  const bytes = await getBytes(path);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---- 通用 protobuf 解码（只处理 varint / 64位 / 长度分隔 / 32位）----
function readVarint(b, i) {
  let result = 0, shift = 0;
  while (i < b.length) {
    const x = b[i++];
    result += (x & 0x7f) * Math.pow(2, shift);
    if (!(x & 0x80)) break;
    shift += 7;
  }
  return [result, i];
}
function parseProto(b) {
  const out = {};
  let i = 0;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (i < b.length) {
    let tag; [tag, i] = readVarint(b, i);
    const field = Math.floor(tag / 8), wire = tag % 8;
    let v;
    if (wire === 0) { [v, i] = readVarint(b, i); }
    else if (wire === 1) { v = view.getFloat64(i, true); i += 8; }
    else if (wire === 5) { v = view.getFloat32(i, true); i += 4; }
    else if (wire === 2) {
      let n; [n, i] = readVarint(b, i);
      v = b.slice(i, i + n); i += n;
    } else break;
    if (!out[field]) out[field] = [];
    out[field].push(v);
  }
  return out;
}
const dec = new TextDecoder();
function str(v) { return v instanceof Uint8Array ? dec.decode(v) : ''; }
function num(v) { return typeof v === 'number' ? v : 0; }

// _bangumi_list_item: 1 id,2 title,3 episode,4 episodes_total,5 status,6 date(double ms),7 image,8 tagline
function listCard(itemBytes) {
  const d = parseProto(itemBytes);
  const id = num((d[1] || [])[0]);
  const ep = num((d[3] || [])[0]), total = num((d[4] || [])[0]);
  const status = str((d[5] || [])[0]);
  const date = num((d[6] || [])[0]);
  const tagline = str((d[8] || [])[0]);
  const year = date ? new Date(date).getFullYear() : parseInt((tagline.match(/^((?:19|20)\d{2})\//) || [])[1] || '0', 10);
  const genres = tagline.includes('/') ? tagline.split('/').slice(1).filter(Boolean).slice(0, 6) : [];
  return {
    id: String(id), title: str((d[2] || [])[0]), poster_url: str((d[7] || [])[0]),
    remarks: status === 'finale' ? ('全' + (total || ep) + '集') : (ep ? '更新至第' + ep + '集' : ''),
    score: '', year, genres, actors: [],
    description: tagline.includes('/') ? '' : tagline, playable: true,
  };
}
// _bangumi_latest_item: 1 status(bool),2 id,3 ep,4 airdate(double),5 duration,6 image,7 title,8 name(集名)
function latestCard(itemBytes) {
  const d = parseProto(itemBytes);
  const ep = num((d[3] || [])[0]);
  return {
    id: String(num((d[2] || [])[0])), title: str((d[7] || [])[0]),
    poster_url: str((d[6] || [])[0]),
    remarks: str((d[8] || [])[0]) || (ep ? '第' + ep + '集' : ''),
    score: '', year: 0, genres: [], actors: [], description: '', playable: true,
  };
}
function dedupe(cards) {
  const seen = {}; const out = [];
  for (const c of cards) { if (c.id && c.id !== '0' && c.title && !seen[c.id]) { seen[c.id] = 1; out.push(c); } }
  return out;
}
async function fetchList(path) {
  const top = parseProto(await getBytes(path));
  return dedupe((top[1] || []).map(listCard));
}
async function fetchLatestRaw() {
  const top = parseProto(await getBytes('/bangumi/latest'));
  return (top[1] || []).map(b => ({ card: latestCard(b), air: num((parseProto(b)[4] || [])[0]) }));
}
async function fetchLatest() {
  return dedupe((await fetchLatestRaw()).map(x => x.card));
}

export async function homeFeed(cursor) {
  const sections = [];
  // 更新时间表: /bangumi/latest 带每集播出时间(airdate), 按本地星期分组, 今天在前
  const raw = await fetchLatestRaw();
  const byDay = {};
  for (const x of raw) {
    if (!x.air || !x.card.id || x.card.id === '0' || !x.card.title) continue;
    const d = new Date(x.air);
    const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (!byDay[key]) byDay[key] = { date: d, cards: [], seen: {} };
    if (!byDay[key].seen[x.card.id]) { byDay[key].seen[x.card.id] = 1; byDay[key].cards.push(x.card); }
  }
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Object.values(byDay).sort((a, b) => b.date - a.date).slice(0, 7);
  for (const g of days) {
    const gd = new Date(g.date); gd.setHours(0, 0, 0, 0);
    const diff = Math.round((today - gd) / 86400000);
    const suffix = diff === 0 ? ' · 今天' : (diff === 1 ? ' · 昨天' : '');
    sections.push({ id: 'day-' + g.date.getDay(), title: week[g.date.getDay()] + '更新' + suffix, cards: g.cards.slice(0, 30) });
  }
  if (!sections.length) {
    const latest = dedupe(raw.map(x => x.card));
    if (latest.length) sections.push({ id: 'latest', title: '最新更新', cards: latest.slice(0, 30) });
  }
  try {
    const list = await fetchList('/bangumi/list?skip=0');
    if (list.length) sections.push({ id: 'all', title: '番剧索引', cards: list.slice(0, 30) });
  } catch (e) {}
  return { sections, next_cursor: '', has_more: false };
}

export async function browseCatalog(q) {
  const page = Math.max(1, (q && q.page) || 1);
  const skip = (page - 1) * 50;
  let cards;
  if (q && q.query) {
    cards = await fetchList('/bangumi/search?keyword=' + encodeURIComponent(q.query) + '&skip=' + skip);
  } else if (q && q.kind === 'latest') {
    const all = await fetchLatest();
    cards = all.slice((page - 1) * 50, page * 50);
    return { cards, page, has_more: all.length > page * 50 };
  } else if (q && typeof q.kind === 'string' && q.kind.startsWith('genre:')) {
    cards = await fetchList('/bangumi/list?skip=' + skip + '&genre=' + encodeURIComponent(q.kind.slice(6)));
  } else {
    cards = await fetchList('/bangumi/list?skip=' + skip);
  }
  return { cards, page, has_more: cards.length >= 50 };
}

// 详情标签: marks + 地区 + 语言 (marks 元素可能是字符串或 {name})
function tagLabels(d) {
  const out = []; const seen = {};
  const push = (v) => { const s = String(v || '').trim(); if (s && !seen[s]) { seen[s] = 1; out.push({ label: s }); } };
  for (const r of (d.region || [])) push(r);
  push(d.lang);
  for (const m of (d.marks || [])) push(typeof m === 'string' ? m : (m && m.name));
  return out.slice(0, 14);
}
export async function detail(id) {
  const d = await getJson('/bangumi/detail/' + id);
  const rating = (d.rating || []).find(r => r.site === 'bangumi') || (d.rating || [])[0] || {};
  const card = {
    id: String(d.id || id), title: d.title || '', poster_url: d.image || '',
    remarks: d.status === 'finale' ? ('全' + (d.episodes_total || d.episode || '') + '集') : (d.episode ? '更新至第' + d.episode + '集' : ''),
    score: rating.score ? String(rating.score) : '',
    year: d.airdate ? new Date(d.airdate).getFullYear() : 0,
    genres: d.genres || [], actors: [], description: d.overview || '', playable: true,
  };
  return {
    card, description: card.description,
    total_episode_count: d.episodes_total || d.episode || 0,
    tags: tagLabels(d),
  };
}

// _bangumi_episodes_data: 1 status,2 sort,3 airdate,4 duration,5 sites,6 rating,7 image,8 title,9 overview
export async function episodes(id, offset, limit) {
  const top = parseProto(await getBytes('/bangumi/episodes/' + id));
  const all = (top[1] || []).map(b => {
    const d = parseProto(b);
    const sort = num((d[2] || [])[0]);
    const title = str((d[8] || [])[0]);
    return { sort, title };
  }).filter(e => e.sort > 0).sort((a, b) => a.sort - b.sort);
  const off = offset || 0, lim = limit || all.length || 100;
  const slice = all.slice(off, off + lim);
  return {
    episodes: slice.map((e, idx) => ({
      id: String(id) + '-' + e.sort, number: off + idx + 1,
      title: e.title ? ('第' + e.sort + '集 ' + e.title) : ('第' + e.sort + '集'),
      token: JSON.stringify({ id: String(id), ep: e.sort }),
    })),
    offset: off, limit: lim, total_count: all.length,
    has_more: off + slice.length < all.length,
  };
}

// /vod/<id>/<ep> 返回 JSON 字节数组，内含 protobuf _vod: data[] 为 _vod_item
// _vod_item 实测字段: 1 url(变体base64),2 sort,4 caption,5 源代码,6 描述
// url 编码: 标准 base64 在第 4 个字符处多插入一个字符，去掉后解码得到 https 链接。
function decodeVodUrl(u) {
  if (/^https?:\/\//.test(u)) return u;
  const candidates = [u.slice(0, 3) + u.slice(4), u];
  for (const c of candidates) {
    try {
      const padded = c + '='.repeat((4 - c.length % 4) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const s = dec.decode(bytes);
      if (/^https?:\/\//.test(s)) return s;
    } catch (e) {}
  }
  return '';
}
const AD_MARKERS = ['adVideoLp', 'ad-i18n-dsp', 'ad_dsp', '/ads/', 'byteimg.com', 'ibyteimg.com'];
export async function resolvePlayable(token, preferred) {
  const t = JSON.parse(token);
  const arr = await getJson('/vod/' + t.id + '/' + t.ep);
  const bytes = new Uint8Array(arr);
  const top = parseProto(bytes);
  const items = [];
  for (const b of (top[1] || [])) {
    const d = parseProto(b);
    const url = decodeVodUrl(str((d[1] || [])[0]));
    if (!url) continue;
    if (AD_MARKERS.some(m => url.includes(m))) continue;
    if (/\.(png|jpe?g|gif|txt|image)(\?|$)/i.test(url) && !url.includes('v-cdn.emmmm.eu.org')) continue;
    const caption = str((d[4] || [])[0]);
    const code = str((d[5] || [])[0]);
    let rank = 3, kind = 'mp4';
    if (/\.m3u8(\?|$)/i.test(url)) { rank = 0; kind = 'hls'; }
    else if (/\.mp4(\?|$)/i.test(url)) { rank = 1; kind = 'mp4'; }
    else if (url.includes('v-cdn.emmmm.eu.org/video/')) { rank = 2; kind = 'mp4'; }
    items.push({ url, kind, rank, label: (caption || '正片') + (code ? ' · ' + code : ''), code });
  }
  items.sort((a, b) => a.rank - b.rank);
  const seen = {}; const lines = [];
  for (const it of items) {
    const key = it.code + '|' + it.label;
    if (seen[key]) continue;
    seen[key] = 1;
    lines.push({ id: 'line' + lines.length, provider_id: 'anich', label: it.label, url: it.url, url_kind: it.kind });
    if (lines.length >= 12) break;
  }
  if (!lines.length) throw new Error('AniCh未解析到播放地址');
  const first = lines[0];
  return {
    stream_url: first.url, url_kind: first.url_kind, provider_id: 'anich',
    label: first.label, headers: { 'User-Agent': UA }, lines,
  };
}
