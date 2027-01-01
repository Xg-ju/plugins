// GetAV (getav.co / getav.net 等镜像，Next.js 站点) — 2027-01-01 实地抓取首页/分类/搜索/详情页后重写。
// 实测: getav.co 可直连，getav.net 在部分网络下连接被重置，故镜像顺序把 .co 放前面并逐个回退。
// 卡片数据在 RSC payload 的 JSON 里: {"id":"FNS-291","title":"...","localImg":"/images/cover/FNS-291_xxx.jpg",
//   "durationFormatted":"02:03:12.000","subtitleLanguages":[...]}，封面拼 static.worldstatic.com。
// 详情页 RSC 含 videoSources: [{"type":"raw_1080p","url":"https://static.worldstatic.com/.../index.txt?t=..&e=.."}]
// index.txt 即 HLS 播放列表（伪装扩展名）。
const MIRRORS = ['https://getav.co', 'https://getav.me', 'https://getav.live', 'https://getav.ws', 'https://getav.net'];

function bases() {
  let cfg = '';
  try { cfg = (host.config().baseUrl || '').replace(/\/$/, ''); } catch (e) {}
  return cfg && !MIRRORS.includes(cfg) ? [cfg].concat(MIRRORS) : MIRRORS;
}
async function getText(path) {
  let lastErr = null;
  for (const b of bases()) {
    try {
      const r = await fetch(b + path, { headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
        'Referer': b + '/',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'same-origin',
      } });
      const text = await r.text();
      if (!r.ok || text.includes('Just a moment') || text.includes('Attention Required')) {
        lastErr = new Error('HTTP ' + r.status + '（可能被 Cloudflare 拦截）');
        continue;
      }
      return text;
    } catch (e) { lastErr = e; }
  }
  throw new Error('GetAV请求失败 ' + path + ' ' + (lastErr ? lastErr.message : ''));
}
function unescapeRsc(s) {
  return String(s || '').replace(/\\"/g, '"').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
}
function decodeEntities(s) {
  return String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); }

function parseCards(html) {
  const text = unescapeRsc(html);
  const cards = []; const seen = {};
  // RSC 物品: {"id":"FNS-291","title":"...","img":null,"localImg":"/images/cover/...",
  //   ...,"durationFormatted":"02:03:12.000",...}（搜索页 localImg/img 顺序互换，故分开提取）
  const re = /\{"id":"([A-Za-z0-9][A-Za-z0-9-]{1,40})","title":"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const slug = m[1].toLowerCase();
    if (seen[slug]) continue;
    const win = text.slice(m.index, m.index + 1100);
    if (!win.includes('"durationFormatted"') && !win.includes('"localImg"')) continue;
    seen[slug] = 1;
    let title = m[2];
    try { title = JSON.parse('"' + title.replace(/"/g, '\\"') + '"'); } catch (e) {}
    const localImg = (win.match(/"localImg":"([^"]+)"/) || [])[1] || '';
    const img = (win.match(/"img":"(https?:[^"]+)"/) || [])[1] || '';
    const poster = localImg ? 'https://static.worldstatic.com' + localImg : img;
    const duration = ((win.match(/"durationFormatted":"([0-9:.]+)"/) || [])[1] || '').replace(/\.000$/, '');
    const badges = [];
    if (/"subtitleLanguages":\[[^\]]*"zh/.test(win)) badges.push('字幕');
    cards.push({
      id: slug, title: decodeEntities(title), poster_url: poster,
      remarks: badges.concat(duration ? [duration] : []).join(' '),
      score: '', year: 0, genres: [], actors: [], description: '', playable: true,
    });
  }
  if (cards.length) return cards;
  const are = /href="\/zh\/videos\/([a-z0-9][a-z0-9-]{1,60})"[^>]*>[\s\S]{0,2000}?<h3[^>]*title="([^"]+)"/gi;
  while ((m = are.exec(html)) !== null) {
    const slug = m[1].toLowerCase();
    if (seen[slug]) continue;
    seen[slug] = 1;
    cards.push({
      id: slug, title: decodeEntities(m[2]), poster_url: '', remarks: '',
      score: '', year: 0, genres: [], actors: [], description: '', playable: true,
    });
  }
  return cards;
}

export async function homeFeed(cursor) {
  const html = await getText('/zh');
  const text = unescapeRsc(html);
  const sections = [];
  const sliceFrom = (key, nextKeys) => {
    const i = text.indexOf('"' + key + '":[');
    if (i < 0) return [];
    let end = text.length;
    for (const nk of nextKeys) {
      const j = text.indexOf('"' + nk + '":[', i + 10);
      if (j > i && j < end) end = j;
    }
    return parseCards(text.slice(i, end)).slice(0, 24);
  };
  const release = sliceFrom('newReleases', ['latestUpdates', 'movies']);
  const latest = sliceFrom('latestUpdates', ['newReleases', 'movies']);
  if (release.length) sections.push({ id: 'release', title: '新片上市', cards: release });
  if (latest.length) sections.push({ id: 'latest', title: '最近更新', cards: latest });
  if (!sections.length) sections.push({ id: 'all', title: '推荐', cards: parseCards(html).slice(0, 30) });
  return { sections, next_cursor: '', has_more: false };
}

const CHANNEL_PATHS = {
  latest: ['/zh/latest', '/zh/videos?sort=latest'],
  hot: ['/zh/hot'],
  release: ['/zh/new-releases'],
  subtitle: ['/zh/subtitle'],
  uncensored: ['/zh/uncensored'],
  '4k': ['/zh/4k'],
};
export async function browseCatalog(q) {
  const page = Math.max(1, (q && q.page) || 1);
  const candidates = [];
  if (q && q.query) {
    candidates.push('/zh/search?q=' + encodeURIComponent(q.query) + '&page=' + page);
  } else {
    for (const p of (CHANNEL_PATHS[q && q.kind] || CHANNEL_PATHS.latest)) {
      candidates.push(p + (p.includes('?') ? '&' : '?') + 'page=' + page);
    }
  }
  let lastErr = null;
  for (const path of candidates) {
    try {
      const html = await getText(path);
      const cards = parseCards(html);
      if (cards.length) return { cards, page, has_more: cards.length >= 12 };
    } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  return { cards: [], page, has_more: false };
}

function parseDetail(html, slug) {
  const text = unescapeRsc(html);
  const title = decodeEntities((html.match(/property="og:title" content="([^"]*)"/) || [])[1] || '')
    .replace(/\s*\|\s*GetAV\s*$/i, '') || slug.toUpperCase();
  const poster = (text.match(/https?:\/\/static\.worldstatic\.com\/images\/cover\/[^"'\\ ]+\.jpg/) || [])[0] || '';
  const year = parseInt((text.match(/"date":"(\d{4})-\d{2}-\d{2}/) || [])[1] || '0', 10);
  const studio = (text.match(/"producer":\{"id":"[^"]+","name":"([^"]+)"/) || [])[1] || '';
  const actors = [];
  const starsBlock = (text.match(/"stars":\[([\s\S]{0,3000}?)\],"genres"/) || [])[1] || '';
  const sre = /"name":"([^"]+)"/g;
  let m;
  while ((m = sre.exec(starsBlock)) !== null) if (!actors.includes(m[1])) actors.push(m[1]);
  const genres = [];
  const genresBlock = (text.match(/"genres":\[([\s\S]{0,2000}?)\]/) || [])[1] || '';
  while ((m = sre.exec(genresBlock)) !== null) if (!genres.includes(m[1])) genres.push(m[1]);
  const desc = decodeEntities((html.match(/name="description" content="([^"]*)"/) || [])[1] || '');
  // 详情 RSC 含 "views":N,"likes":N,"favorites":N
  const stat = (k) => parseInt((text.match(new RegExp('"' + k + '":(\\d+)')) || [])[1] || '0', 10);
  const fmt = (n) => n >= 10000 ? ((n / 10000).toFixed(1).replace(/\.0$/, '') + '万') : String(n);
  const parts = [];
  if (stat('views')) parts.push('浏览 ' + fmt(stat('views')));
  if (stat('likes')) parts.push('点赞 ' + fmt(stat('likes')));
  if (stat('favorites')) parts.push('收藏 ' + fmt(stat('favorites')));
  const stats = parts.join(' · ');
  return {
    id: slug, title, poster_url: poster,
    remarks: [studio, stats].filter(Boolean).join(' · '),
    score: '', year, genres: genres.slice(0, 10), actors: actors.slice(0, 12),
    description: stats ? (stats + (desc ? '\n' + desc : '')) : desc, playable: true,
  };
}

export async function detail(id) {
  const html = await getText('/zh/videos/' + id);
  const card = parseDetail(html, String(id));
  return { card, description: card.description, total_episode_count: 1, tags: card.genres.map(g => ({ label: g })) };
}

export async function episodes(id, offset, limit) {
  return {
    episodes: [{ id: String(id) + '-1', number: 1, title: '正片', token: String(id) }],
    offset: 0, limit: limit || 1, total_count: 1, has_more: false,
  };
}

export async function resolvePlayable(token, preferred) {
  const slug = String(token);
  const html = await getText('/zh/videos/' + slug);
  const text = unescapeRsc(html);
  const sources = [];
  const re = /"type":"([^"]+)","url":"(https?:[^"]+)"/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!sources.some(s => s.url === m[2])) sources.push({ type: m[1], url: m[2] });
  }
  if (!sources.length) {
    const any = text.match(/https?:\/\/[^"'\\ <>()]+\.(?:m3u8|mp4)(?:\?[^"'\\ <>()]*)?/gi) || [];
    for (const u of any) if (!/preview/i.test(u) && !sources.some(s => s.url === u)) sources.push({ type: 'default', url: u });
  }
  if (!sources.length) throw new Error('GetAV未解析到播放地址');
  const rank = (t) => { const n = parseInt((t.match(/(\d{3,4})p/) || [])[1] || '0', 10); return -n; };
  sources.sort((a, b) => rank(a.type) - rank(b.type));
  const lines = sources.slice(0, 8).map((s, i) => ({
    id: 'line' + i, provider_id: 'getav',
    label: (s.type.match(/(\d{3,4}p)/) || [])[1] || s.type,
    url: s.url, url_kind: /\.mp4(\?|$)/i.test(s.url) ? 'mp4' : 'hls',
  }));
  const first = lines[0];
  return {
    stream_url: first.url, url_kind: first.url_kind, provider_id: 'getav',
    label: first.label, headers: { Referer: bases()[0] + '/zh/videos/' + slug }, lines,
  };
}
