// 港剧网 (gangjuwang.tv) — MacCMS 站点，2027-01-01 实地抓取首页/分类/搜索/详情/播放页后重写。
const BASE = 'https://www.gangjuwang.tv';
const TYPE = { hk: 14, tv: 2, movie: 1, variety: 3, anime: 4 };

function base() { try { return (host.config().baseUrl || BASE).replace(/\/$/, ''); } catch (e) { return BASE; } }
async function getText(path) {
  const r = await fetch(base() + path, { headers: { 'Referer': base() + '/', 'Accept-Language': 'zh-CN,zh;q=0.9' } });
  if (!r.ok) throw new Error('港剧网请求失败 HTTP ' + r.status + ' ' + path);
  return await r.text();
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, ' ')
    .replace(/&#(\d+);/g, (m, n) => { const c = parseInt(n, 10); return c > 32 && c < 0x110000 ? String.fromCodePoint(c) : ' '; });
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function abs(u) { if (!u) return ''; u = decodeEntities(u).trim(); if (u.startsWith('//')) return 'https:' + u; if (u.startsWith('/')) return base() + u; return u; }

// 卡片锚点: <a class="video-pic ..." data-original="海报" href="/content/ID.html" title="片名线上看"><span class="note">更新至N集</span></a>
// 搜索页锚点属性顺序不同 (href 在前)，故逐个解析 <a ...video-pic...> 标签属性。
function parseCards(html) {
  const cards = []; const seen = {};
  const re = /<a\b([^>]*class="[^"]*video-pic[^"]*"[^>]*)>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const href = (attrs.match(/href="\/content\/(\d+)\.html"/) || [])[1];
    if (!href || seen[href]) continue;
    let poster = (attrs.match(/data-original="([^"]+)"/) || [])[1] || (attrs.match(/data-background="([^"]+)"/) || [])[1] || '';
    if (!poster) { const bg = attrs.match(/url\((?:'|")?(https?:[^'")]+)/); if (bg) poster = bg[1]; }
    let title = decodeEntities((attrs.match(/title="([^"]*)"/) || [])[1] || '').replace(/线上看$/, '').trim();
    const note = stripTags((m[2].match(/<span class="note[^"]*">([\s\S]*?)<\/span>/) || [])[1] || '');
    // 紧随其后的字幕行是主演
    const tail = html.slice(re.lastIndex, re.lastIndex + 900);
    const sub = stripTags((tail.match(/<div class="subtitle[^"]*">([\s\S]*?)<\/div>/) || [])[1] || '');
    if (!title) continue;
    seen[href] = 1;
    cards.push({
      id: href, title, poster_url: abs(poster),
      remarks: note && note !== title ? note : '',
      score: '', year: 0, genres: [],
      actors: sub ? sub.split(/[,，、]/).map(x => x.trim()).filter(Boolean).slice(0, 8) : [],
      description: '', playable: true,
    });
  }
  return cards;
}

export async function homeFeed(cursor) {
  const html = await getText('/');
  // 按 <h3> 栏目标题切分首页区块
  const parts = html.split(/<h3[^>]*>([\s\S]*?)<\/h3>/);
  const sections = [];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const title = stripTags(parts[i]);
    const cards = parseCards(parts[i + 1]).slice(0, 24);
    if (title && cards.length) sections.push({ id: 's' + i, title, cards });
  }
  if (!sections.length) sections.push({ id: 'all', title: '推荐', cards: parseCards(html).slice(0, 30) });
  return { sections, next_cursor: '', has_more: false };
}

// 排行页 /label/rank.html 是无海报文本榜, 按分类分组: <h3>分类</h3> ... <li class="list">
function parseRankCards(html) {
  const cards = []; const seen = {};
  const parts = html.split(/<h3 class="m-0">[\s\S]*?<\/i>([^<]+)<\/h3>/);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const cat = stripTags(parts[i]);
    const re = /<li class="list p-0"><a class="pull-left" href="\/content\/(\d+)\.html" title="([^"]*)"><em class="num[^"]*">(\d+)<\/em>[\s\S]*?<span class="hits[^"]*">(\d+)<\/span>/g;
    let m;
    while ((m = re.exec(parts[i + 1])) !== null) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      cards.push({
        id: m[1], title: decodeEntities(m[2]).trim(), poster_url: '',
        remarks: cat + '第' + m[3] + '名 · 热度' + m[4],
        score: '', year: 0, genres: cat ? [cat] : [], actors: [],
        description: '', playable: true,
      });
    }
  }
  return cards;
}

export async function browseCatalog(q) {
  const page = Math.max(1, (q && q.page) || 1);
  if (q && !q.query && q.kind === 'rank') {
    if (page > 1) return { cards: [], page, has_more: false };
    const cards = parseRankCards(await getText('/label/rank.html'));
    return { cards, page, has_more: false };
  }
  let path;
  if (q && q.query) {
    // /search/-<词>---------<页>---.html （实测分页段位）
    const segs = ['', encodeURIComponent(q.query), '', '', '', '', '', '', '', '', String(page), '', '', ''];
    path = '/search/' + segs.join('-') + '.html';
  } else {
    const typeId = TYPE[q && q.kind] || 2;
    // /category/<类型>--------<页>---.html （实测分页段位）
    const segs = [String(typeId), '', '', '', '', '', '', '', String(page), '', '', ''];
    path = '/category/' + segs.join('-') + '.html';
  }
  const html = await getText(path);
  const cards = parseCards(html);
  const hasMore = cards.length >= 20 && html.indexOf('下一页') >= 0 || cards.length >= 40;
  return { cards, page, has_more: !!hasMore };
}

function parseDetail(html, id) {
  const poster = abs((html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '');
  const desc = decodeEntities((html.match(/name="description" content="([^"]*)"/) || [])[1] || '').trim();
  const text = stripTags(html);
  const field = (label) => { const m = text.match(new RegExp(label + '[:：]\\s*([^\\s]{1,60}(?:\\s[^\\s]{1,30}){0,3})')); return m ? m[1].trim() : ''; };
  const h1 = stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
  const title = decodeEntities((html.match(/《([^》]+)》/) || [])[1] || '') || h1;
  const actorsRaw = (text.match(/主演[:：]\s*([\s\S]{0,300}?)\s*(?:年代|导演|地区|状态)[:：]/) || [])[1] || '';
  const year = parseInt((text.match(/年代[:：][^0-9]*((?:19|20)\d{2})/) || [])[1] || '0', 10);
  const typeName = field('类型');
  const status = (text.match(/状态[:：]\s*([^\s]{1,20})/) || [])[1] || '';
  return {
    id: String(id), title, poster_url: poster, remarks: status,
    score: '', year, genres: typeName ? [typeName.split(/\s+/)[0]] : [],
    actors: actorsRaw.split(/\s+/).filter(Boolean).slice(0, 12),
    description: desc, playable: true,
  };
}

// 播放线路: <li><a class="gico xxx">线路G</a></li><ul id="con_playlist_1"><li><a href="/play/ID-1-14.html">第14集</a></li>...
function parsePlaylists(html) {
  const lines = [];
  const re = /<a class="gico[^"]*"[^>]*>([^<]+)<\/a>[\s\S]*?<ul[^>]*id="con_playlist_(\d+)"[^>]*>([\s\S]*?)<\/ul>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const eps = [];
    const ere = /href="\/play\/(\d+)-(\d+)-(\d+)\.html"[^>]*>([^<]*)</g;
    let e;
    while ((e = ere.exec(m[3])) !== null) eps.push({ nid: parseInt(e[3], 10), label: stripTags(e[4]) });
    eps.sort((a, b) => a.nid - b.nid);
    if (eps.length) lines.push({ sid: parseInt(m[2], 10), name: stripTags(m[1]), eps });
  }
  return lines;
}

export async function detail(id) {
  const html = await getText('/content/' + id + '.html');
  const card = parseDetail(html, id);
  const lines = parsePlaylists(html);
  const total = lines.length ? Math.max.apply(null, lines.map(l => l.eps.length)) : 0;
  // 演员名与类型同为 {label} 标签, 宿主点标签即按 label 搜索
  const tags = card.genres.concat(card.actors).filter((v, i, a) => a.indexOf(v) === i).slice(0, 16).map(g => ({ label: g }));
  return { card, description: card.description, total_episode_count: total, tags };
}

export async function episodes(id, offset, limit) {
  const html = await getText('/content/' + id + '.html');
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
    // MacCMS encrypt: 1=urlencode, 2=base64+urlencode（防御性处理，实测本站为 0）
    try { url = decodeURIComponent(url); } catch (e) {}
    if (!/^https?:\/\//.test(url)) { try { url = decodeURIComponent(atob(url)); } catch (e) {} }
  }
  if (!/^https?:\/\//.test(url)) return null;
  return { url, from: data.from || '' };
}

export async function resolvePlayable(token, preferred) {
  const t = JSON.parse(token);
  const html = await getText('/content/' + t.id + '.html');
  const lines = parsePlaylists(html).filter(l => l.eps.some(e => e.nid === t.nid));
  const out = [];
  for (const line of lines) {
    try {
      const playHtml = await getText('/play/' + t.id + '-' + line.sid + '-' + t.nid + '.html');
      const s = extractStream(playHtml);
      if (s) out.push({
        id: 'line' + line.sid, provider_id: 'gangjuwang', label: line.name,
        url: s.url, url_kind: /\.mp4(\?|$)/i.test(s.url) ? 'mp4' : 'hls',
      });
    } catch (e) { /* 单线路失败不影响其他线路 */ }
  }
  if (!out.length) throw new Error('港剧网未解析到播放地址');
  const first = out[0];
  return {
    stream_url: first.url, url_kind: first.url_kind, provider_id: 'gangjuwang',
    label: first.label, headers: { Referer: base() + '/' }, lines: out,
  };
}
