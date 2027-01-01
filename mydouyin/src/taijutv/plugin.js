// 泰剧TV (tjtvw.com) — MacCMS 站点，2027-01-01 实地抓取首页/分类/搜索/详情/播放页后重写。
const BASE = 'https://www.tjtvw.com';
const TYPE = { thai: 21, korean: 20, japanese: 19, movie: 2 };

function base() { try { return (host.config().baseUrl || BASE).replace(/\/$/, ''); } catch (e) { return BASE; } }
async function getText(path) {
  const r = await fetch(base() + path, { headers: { 'Referer': base() + '/', 'Accept-Language': 'zh-CN,zh;q=0.9' } });
  if (!r.ok) throw new Error('泰剧TV请求失败 HTTP ' + r.status + ' ' + path);
  return await r.text();
}
function decodeEntities(s) {
  return String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function abs(u) { if (!u) return ''; u = decodeEntities(u).trim(); if (u.startsWith('//')) return 'https:' + u; if (u.startsWith('/')) return base() + u; return u; }

// 卡片: <li class="item"><a href="/detail/ID.html" class="thumb" title="片名">
//   <img class="lazyload" data-original="/vod/xxx.jpg"><span class="state">已完结</span></a>
//   <h5 class="subject"><a href="/detail/ID.html">片名</a></h5><p class="tags">2026 / 爱情,剧情</p></li>
function parseCards(html) {
  const cards = []; const seen = {};
  const re = /<a href="\/detail\/(\d+)\.html" class="thumb" title="([^"]*)">([\s\S]*?)<\/a>\s*<h5 class="subject">[\s\S]*?<p class="tags">([^<]*)<\/p>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    const poster = (m[3].match(/data-original="([^"]+)"/) || [])[1] || '';
    const state = stripTags((m[3].match(/<span class="state">([\s\S]*?)<\/span>/) || [])[1] || '');
    const tags = stripTags(m[4]);
    const year = parseInt((tags.match(/((?:19|20)\d{2})/) || [])[1] || '0', 10);
    const genres = tags.replace(/^[^/]*\//, '').split(/[,，、]/).map(x => x.trim()).filter(Boolean);
    cards.push({
      id: m[1], title: decodeEntities(m[2]).trim(), poster_url: abs(poster),
      remarks: state, score: '', year, genres, actors: [], description: '', playable: true,
    });
  }
  return cards;
}

export async function homeFeed(cursor) {
  const html = await getText('/');
  const parts = html.split(/<h2 class="theme">([^<]+)<\/h2>/);
  const sections = [];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const cards = parseCards(parts[i + 1]).slice(0, 24);
    if (cards.length) sections.push({ id: 's' + i, title: stripTags(parts[i]), cards });
  }
  if (!sections.length) sections.push({ id: 'all', title: '推荐', cards: parseCards(html).slice(0, 30) });
  return { sections, next_cursor: '', has_more: false };
}

export async function browseCatalog(q) {
  const page = Math.max(1, (q && q.page) || 1);
  let path;
  if (q && q.query) {
    // /vodsearch/<词>----------<页>---.html （实测分页段位；第1页也可用 ?wd=）
    const segs = [encodeURIComponent(q.query), '', '', '', '', '', '', '', '', '', String(page), '', '', ''];
    path = '/vodsearch/' + segs.join('-') + '.html';
  } else if (q && q.kind === 'thai-score') {
    // 泰剧评分榜: /vodshow/21--score------<页>---.html （站点「按评分」链接实测段位）
    const segs = ['21', '', 'score', '', '', '', '', '', String(page), '', '', ''];
    path = '/vodshow/' + segs.join('-') + '.html';
  } else {
    const typeId = TYPE[q && q.kind] || 21;
    // /vodshow/<类型>--------<页>---.html （实测分页段位）
    const segs = [String(typeId), '', '', '', '', '', '', '', String(page), '', '', ''];
    path = '/vodshow/' + segs.join('-') + '.html';
  }
  const html = await getText(path);
  const cards = parseCards(html);
  return { cards, page, has_more: cards.length >= 24 };
}

function parseDetail(html, id) {
  const text = stripTags(html);
  const title = decodeEntities((html.match(/《([^》]+)》/) || [])[1] || '');
  const poster = abs((html.match(/data-original="(\/vod\/[^"]+)"/) || [])[1] || '');
  const field = (label, end) => {
    const m = text.match(new RegExp(label + '[:：]\\s*([\\s\\S]{0,120}?)(?:' + end + ')'));
    return m ? m[1].trim() : '';
  };
  const typeRaw = field('类型', '导演[:：]');
  const actorsRaw = field('主演', '年份[:：]');
  const year = parseInt((text.match(/年份[:：]\s*((?:19|20)\d{2})/) || [])[1] || '0', 10);
  const score = (text.match(/豆瓣[:：]\s*([0-9.]+)/) || [])[1] || '';
  const status = field('资源', '更新[:：]');
  let desc = '';
  const di = text.indexOf('详情介绍');
  if (di >= 0) desc = text.slice(di + 4, di + 900).replace(/「同名[\s\S]*$/, '').trim();
  return {
    id: String(id), title, poster_url: poster, remarks: status,
    score, year,
    genres: typeRaw.split(/[,，、]/).map(x => x.trim()).filter(Boolean),
    actors: actorsRaw.split(/[,，、]/).map(x => x.trim()).filter(Boolean).slice(0, 12),
    description: desc, playable: true,
  };
}

// 线路名在集数列表前的 tab 区（如「速播 优播」），与 sid 顺序对应；取不到时用「线路N」。
function parsePlaylists(html) {
  const bySid = {};
  const re = /href="\/play\/(\d+)-(\d+)-(\d+)\.html"[^>]*>([^<]*)</g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const sid = parseInt(m[2], 10);
    if (!bySid[sid]) bySid[sid] = [];
    const nid = parseInt(m[3], 10);
    if (!bySid[sid].some(e => e.nid === nid)) bySid[sid].push({ nid, label: stripTags(m[4]) });
  }
  const names = [];
  const tabZone = html.slice(0, html.indexOf('/play/'));
  const tabText = stripTags(tabZone);
  const known = tabText.match(/(速播|优播|高清|蓝光|线路[一二三四五六七八九十0-9A-Za-z]*)/g);
  if (known) for (const k of known) if (!names.includes(k)) names.push(k);
  return Object.keys(bySid).map(k => {
    const sid = parseInt(k, 10);
    const eps = bySid[sid].sort((a, b) => a.nid - b.nid);
    return { sid, name: names[sid - 1] || ('线路' + sid), eps };
  }).sort((a, b) => a.sid - b.sid);
}

export async function detail(id) {
  const html = await getText('/detail/' + id + '.html');
  const card = parseDetail(html, id);
  const lines = parsePlaylists(html);
  const total = lines.length ? Math.max.apply(null, lines.map(l => l.eps.length)) : 0;
  return { card, description: card.description, total_episode_count: total, tags: card.genres.map(g => ({ label: g })) };
}

export async function episodes(id, offset, limit) {
  const html = await getText('/detail/' + id + '.html');
  const lines = parsePlaylists(html);
  const main = lines.slice().sort((a, b) => b.eps.length - a.eps.length)[0];
  const all = main ? main.eps : [];
  const off = offset || 0, lim = limit || all.length || 100;
  const slice = all.slice(off, off + lim);
  return {
    episodes: slice.map(e => ({
      id: String(id) + '-' + e.nid, number: e.nid,
      title: e.label || ('第' + e.nid + '集'),
      token: JSON.stringify({ id: String(id), nid: e.nid }),
    })),
    offset: off, limit: lim, total_count: all.length,
    has_more: off + slice.length < all.length,
  };
}

function extractStream(html) {
  const m = html.match(/player_aaaa\s*=\s*(\{[\s\S]*?\})<\/script>/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]); } catch (e) { return null; }
  let url = data.url || '';
  if (url && !/^https?:\/\//.test(url)) {
    try { url = decodeURIComponent(url); } catch (e) {}
    if (!/^https?:\/\//.test(url)) { try { url = decodeURIComponent(atob(url)); } catch (e) {} }
  }
  if (!/^https?:\/\//.test(url)) return null;
  return { url, from: data.from || '' };
}

export async function resolvePlayable(token, preferred) {
  const t = JSON.parse(token);
  const html = await getText('/detail/' + t.id + '.html');
  const lines = parsePlaylists(html).filter(l => l.eps.some(e => e.nid === t.nid));
  const out = [];
  for (const line of lines) {
    try {
      const playHtml = await getText('/play/' + t.id + '-' + line.sid + '-' + t.nid + '.html');
      const s = extractStream(playHtml);
      // 实测有线路 url 为空（死源），直接跳过
      if (s) out.push({
        id: 'line' + line.sid, provider_id: 'taijutv', label: line.name,
        url: s.url, url_kind: /\.mp4(\?|$)/i.test(s.url) ? 'mp4' : 'hls',
      });
    } catch (e) {}
  }
  if (!out.length) throw new Error('泰剧TV未解析到播放地址');
  const first = out[0];
  return {
    stream_url: first.url, url_kind: first.url_kind, provider_id: 'taijutv',
    label: first.label, headers: { Referer: base() + '/' }, lines: out,
  };
}
