// ThisAV (thisav33.net, MissAV 系镜像) — 2027-01-01 实地抓取确认页/首页/分类/搜索/详情页后重写。
// 站点根路径先下发「继续访问」确认页，带 Cookie x-index-auth=authed 后 /enter 跳转到 /dmNNN 首页；
// 内容路径 /cn/<slug>、/cn/new 等可直接访问（分类会 302 到 /dmNNN/cn/...，同域名）。
const BASE = 'https://www.thisav33.net';
const CHANNELS = { 'new': 'new', 'release': 'release', 'uncensored-leak': 'uncensored-leak', 'today-hot': 'today-hot', 'weekly-hot': 'weekly-hot' };

function base() { try { return (host.config().baseUrl || BASE).replace(/\/$/, ''); } catch (e) { return BASE; } }
async function getText(path) {
  const r = await fetch(base() + path, {
    headers: {
      'Referer': base() + '/', 'Accept-Language': 'zh-CN,zh;q=0.9',
      'Cookie': 'x-index-auth=authed',
    },
  });
  if (!r.ok) throw new Error('ThisAV请求失败 HTTP ' + r.status + ' ' + path);
  return await r.text();
}
function decodeEntities(s) {
  return String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); }

// 卡片: <div class="thumbnail group"> <a href="https://www.thisav33.net/<slug>" alt="<slug>">
//   <video data-src=".../preview.mp4"><img class="lozad" data-src="https://imgcdn10.vcwinford.cc/<slug>/cover-t.jpg" alt="标题">
//   <span ...>2:14:00</span> ... <a class="text-secondary" href=".../<slug>">番号 标题</a>
function parseCards(html) {
  const cards = []; const seen = {};
  const blocks = html.split('class="thumbnail group"');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i].slice(0, 2600);
    const slug = (b.match(/href="https?:\/\/[^"/]+\/(?:dm\d+\/)?(?:cn\/)?([a-z0-9][a-z0-9-]{2,60})" alt="/i) || [])[1];
    if (!slug || seen[slug]) continue;
    if (['new', 'release', 'uncensored-leak', 'today-hot', 'weekly-hot', 'monthly-hot', 'actresses', 'genres', 'makers', 'vip', 'saved', 'playlists', 'history'].includes(slug)) continue;
    const poster = (b.match(/<img[^>]*data-src="(https?:[^"]+)"/) || [])[1] || '';
    const titleAnchor = b.match(/<a class="text-secondary[^"]*"[^>]*>([\s\S]*?)<\/a>/);
    let title = titleAnchor ? stripTags(titleAnchor[1]) : decodeEntities((b.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || '');
    if (!title) title = slug.toUpperCase();
    const duration = (b.match(/>\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*</) || [])[1] || '';
    seen[slug] = 1;
    cards.push({
      id: slug, title, poster_url: poster, remarks: duration,
      score: '', year: 0, genres: [], actors: [], description: '', playable: true,
    });
  }
  return cards;
}

export async function homeFeed(cursor) {
  const html = await getText('/cn/new');
  // 首页 /enter 的区块标题为繁体，/cn 分类页无区块；用最近更新+新作上市拼 shelves
  const sections = [{ id: 'new', title: '最近更新', cards: parseCards(html).slice(0, 24) }];
  try {
    const rel = await getText('/cn/release');
    const cards = parseCards(rel).slice(0, 24);
    if (cards.length) sections.push({ id: 'release', title: '新作上市', cards });
  } catch (e) {}
  return { sections: sections.filter(s => s.cards.length), next_cursor: '', has_more: false };
}

export async function browseCatalog(q) {
  const page = Math.max(1, (q && q.page) || 1);
  let path;
  if (q && q.query) path = '/cn/search/' + encodeURIComponent(q.query) + '?page=' + page;
  else path = '/cn/' + (CHANNELS[q && q.kind] || 'new') + '?page=' + page;
  const html = await getText(path);
  const cards = parseCards(html);
  return { cards, page, has_more: cards.length >= 12 && html.indexOf('page=' + (page + 1)) >= 0 };
}

function parseDetail(html, slug) {
  const title = decodeEntities((html.match(/property="og:title" content="([^"]*)"/) || [])[1] || slug.toUpperCase());
  const poster = (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
  const text = stripTags(html);
  const date = (text.match(/发行日期[:：]\s*(\d{4})-\d{2}-\d{2}/) || [])[1] || '';
  const director = (text.match(/导演[:：]\s*([^\s]{1,30})/) || [])[1] || '';
  const tagsRaw = (text.match(/标[籤签][:：]\s*([^\n]{0,120}?)(?:发行|番号|导演|$)/) || [])[1] || '';
  const actresses = [];
  const are = /href="https?:\/\/[^"]*\/actresses\/[^"]+"[^>]*>([^<]{1,30})</g;
  let m;
  while ((m = are.exec(html)) !== null) { const n = stripTags(m[1]); if (n && !actresses.includes(n)) actresses.push(n); }
  const genres = [];
  const gre = /href="https?:\/\/[^"]*\/genres\/[^"]+"[^>]*>([^<]{1,30})</g;
  while ((m = gre.exec(html)) !== null) { const n = stripTags(m[1]); if (n && n !== '类型' && !genres.includes(n)) genres.push(n); }
  return {
    id: slug, title, poster_url: poster, remarks: director ? '导演 ' + director : '',
    score: '', year: parseInt(date || '0', 10), genres: genres.slice(0, 10),
    actors: actresses.slice(0, 12), description: tagsRaw.trim(), playable: true,
  };
}

export async function detail(id) {
  const html = await getText('/cn/' + id);
  const card = parseDetail(html, id);
  return { card, description: card.description, total_episode_count: 1, tags: card.genres.map(g => ({ label: g })) };
}

export async function episodes(id, offset, limit) {
  return {
    episodes: [{ id: String(id) + '-1', number: 1, title: '正片', token: String(id) }],
    offset: 0, limit: limit || 1, total_count: 1, has_more: false,
  };
}

// 详情页播放源在 Dean Edwards packed 脚本里:
// eval(function(p,a,c,k,e,d){...}('g=\'8://c.7.6/.../f.0\';e=...;b=...;',17,17,'m3u8|...|source'.split('|'),0,{}))
// 解包后得到 source / source842(720p) / source1280(1080p) 三个 surrit m3u8；
// 站点随后把域名改写为本站 /jmpres/<host>/... 代理（实测直连 surrit 被 CF 挡，jmpres 302 到 CDN 可播）。
function unpackPacked(html) {
  const m = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\}\('((?:[^'\\]|\\.)*)',(\d+),(\d+),'((?:[^'\\]|\\.)*)'\.split\('\|'\)/);
  if (!m) return '';
  let p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  const a = parseInt(m[2], 10), c = parseInt(m[3], 10);
  const k = m[4].split('|');
  const e = (n) => n.toString(a);
  for (let i = c - 1; i >= 0; i--) {
    if (k[i]) p = p.replace(new RegExp('\\b' + e(i) + '\\b', 'g'), k[i]);
  }
  return p;
}

export async function resolvePlayable(token, preferred) {
  const slug = String(token);
  const html = await getText('/cn/' + slug);
  const unpacked = unpackPacked(html);
  const found = [];
  const grab = (name, label) => {
    const mm = unpacked.match(new RegExp(name + "\\s*=\\s*'(https?:[^']+)'"));
    if (mm) found.push({ label, url: mm[1] });
  };
  grab('source1280', '1080p');
  grab('source842', '720p');
  grab('source', '默认');
  if (!found.length) {
    const any = html.match(/https?:\/\/[^"'\\ ]+\.m3u8[^"'\\ ]*/g) || [];
    for (const u of any.slice(0, 3)) found.push({ label: '默认', url: u });
  }
  if (!found.length) throw new Error('ThisAV未解析到播放地址（可能需登录/VIP）');
  const seenUrl = {}; const lines = [];
  for (const f of found) {
    if (seenUrl[f.url]) continue;
    seenUrl[f.url] = 1;
    // 与站点一致走 jmpres 代理；标签以 URL 里的实际清晰度为准（站点 source1280 有时指向 720p 文件）
    const proxied = f.url.replace(/^https?:\/\/(([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,})\//, base() + '/jmpres/$1/');
    const q = (f.url.match(/\/(\d{3,4}p)\//) || [])[1];
    lines.push({ id: 'line' + lines.length, provider_id: 'thisav', label: q || f.label, url: proxied, url_kind: 'hls' });
  }
  const first = lines[0];
  return {
    stream_url: first.url, url_kind: 'hls', provider_id: 'thisav', label: first.label,
    headers: { Referer: base() + '/cn/' + slug, Cookie: 'x-index-auth=authed' }, lines,
  };
}
