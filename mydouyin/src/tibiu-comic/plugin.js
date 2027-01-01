// TIBIU漫画在线 (comic.tibiu.net) — MyDouyin comic plugin, rewritten from live site probing 2027-01-01.
// Site structure observed:
//   home / category / search / detail / chapter list are JSON APIs under /index.php/api/*
//   reader page /chapter/{mid}/{cid} embeds a comicReaderConfig JSON script with ordered pages
"use strict";

var FALLBACK_BASE = "https://comic.tibiu.net";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function base() {
  try {
    if (typeof host !== "undefined" && host && host.config) {
      var c = host.config();
      if (c && c.baseUrl) return String(c.baseUrl).replace(/\/+$/, "");
    }
  } catch (e) {}
  return FALLBACK_BASE;
}

function decodeEntities(s) {
  if (s == null) return "";
  return String(s)
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);?/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&amp;/g, "&");
}
function cleanText(s) {
  return decodeEntities(String(s || "")).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
function absUrl(u) {
  if (!u) return "";
  u = decodeEntities(String(u)).trim();
  if (u.indexOf("//") === 0) return "https:" + u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.charAt(0) === "/") return base() + u;
  return base() + "/" + u;
}

async function fetchText(url) {
  var res = await fetch(url, { headers: { "User-Agent": UA, "Referer": base() + "/", "Accept-Language": "zh-CN,zh;q=0.9" } });
  if (!res.ok) throw new Error("请求失败 HTTP " + res.status + " " + url);
  return await res.text();
}
async function fetchJson(url) {
  var text = await fetchText(url);
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch (e) { throw new Error("站点返回非 JSON: " + url); }
}

// Comic object from homepagedata / homepagefeatured / category_api / search / update_api
function toCard(c) {
  var tags = [];
  if (Array.isArray(c.tags)) {
    tags = c.tags.map(function (t) { return typeof t === "string" ? t : (t && t.name) || ""; }).filter(Boolean);
  }
  var remarks = [];
  var ser = cleanText(c.serialize || "");
  if (ser) remarks.push(ser);
  else if (c.latest_chapter_name) remarks.push("更新至" + c.latest_chapter_name);
  if (c.chapter_nums) remarks.push("共" + c.chapter_nums + "话");
  if (c.author) remarks.push(cleanText(c.author));
  if (Number(c.cion || 0) > 0) remarks.push(c.cion + "金币");
  return {
    id: String(c.id),
    title: cleanText(c.name || ""),
    poster_url: absUrl(c.pic || c.picxa || ""),
    remarks: remarks.join(" · "),
    genres: tags,
    description: cleanText(c.content || c.text || "")
  };
}

async function categoryList(param, page) {
  var data = await fetchJson(base() + "/index.php/api/data/category_api?" + param + "&page=" + page);
  var list = Array.isArray(data.data) ? data.data : [];
  var totalPages = parseInt(data.total_pages, 10) || page;
  return { cards: list.map(toCard), has_more: page < totalPages && list.length > 0 };
}

var CHANNELS = {
  quality: "quality=39",
  tiaoman: "theme=37",
  huiben: "theme=35",
  japan: "city=45",
  korea: "city=44",
  neidi: "city=42",
  bl: "Audience=5777"
};

async function homeFeed(cursor) {
  var sections = [];
  try {
    var featured = await fetchJson(base() + "/index.php/api/homepagefeatured?limit=12");
    var fl = featured && featured.data && Array.isArray(featured.data.featured) ? featured.data.featured : [];
    if (fl.length) sections.push({ id: "featured", title: "今日精选", cards: fl.map(toCard) });
  } catch (e) {}
  var home = await fetchJson(base() + "/index.php/api/homepagedata");
  var d = (home && home.data) || {};
  if (Array.isArray(d.latest) && d.latest.length)
    sections.push({ id: "latest", title: "最近更新", cards: d.latest.map(toCard) });
  if (Array.isArray(d.ascension) && d.ascension.length)
    sections.push({ id: "ascension", title: "飙升榜", cards: d.ascension.map(toCard) });
  return { sections: sections, next_cursor: null, has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  var query = String(q.query || q.keyword || q.key || "").trim();
  var kind = String(q.kind || q.channel || q.channel_id || q.id || "latest");
  if (query) {
    var data = await fetchJson(base() + "/index.php/api/data/search?key=" + encodeURIComponent(query) + "&page=" + page);
    var list = Array.isArray(data.data) ? data.data : [];
    // search API gives no total; a full page implies there may be more
    return { cards: list.map(toCard), page: page, has_more: list.length >= 10 };
  }
  if (kind === "latest" || kind === "home") {
    var upd = await fetchJson(base() + "/index.php/api/data/update_api?page=" + page);
    var ulist = Array.isArray(upd.data) ? upd.data : [];
    var totalPages = parseInt(upd.total_pages, 10) || page;
    return { cards: ulist.map(toCard), page: page, has_more: page < totalPages && ulist.length > 0 };
  }
  var param = CHANNELS[kind] || CHANNELS.tiaoman;
  var out = await categoryList(param, page);
  return { cards: out.cards, page: page, has_more: out.has_more };
}

async function chapterList(bookId) {
  var data = await fetchJson(base() + "/index.php/api/comic/chapter?mid=" + encodeURIComponent(bookId));
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.list)) return data.list;
  return [];
}

async function detail(id) {
  var bookId = String(id);
  var data = await fetchJson(base() + "/index.php/api/comic/detail?id=" + encodeURIComponent(bookId));
  var d = (data && data.data) || {};
  var tags = [];
  if (Array.isArray(d.tags)) {
    tags = d.tags.map(function (t) { return typeof t === "string" ? t : (t && t.name) || ""; }).filter(Boolean);
  }
  var desc = cleanText(d.content || d.summary || "");
  var remarks = [];
  if (d.serialize) remarks.push(cleanText(d.serialize));
  if (d.latest_chapter && d.latest_chapter.name) remarks.push("更新至" + d.latest_chapter.name);
  if (d.author) remarks.push("作者：" + cleanText(d.author));
  var total = parseInt(d.nums, 10) || 0;
  if (!total) {
    try { total = (await chapterList(bookId)).length; } catch (e) {}
  }
  return {
    card: {
      id: bookId,
      title: cleanText(d.name || ""),
      poster_url: absUrl(d.pic || ""),
      remarks: remarks.join(" · "),
      genres: tags,
      description: desc
    },
    description: desc,
    total_episode_count: total,
    tags: tags.map(function (t) { return { label: t }; })
  };
}

async function episodes(id, offset, limit) {
  var bookId = String(id);
  var list = await chapterList(bookId);
  var off = Math.max(0, parseInt(offset, 10) || 0);
  var lim = parseInt(limit, 10) > 0 ? parseInt(limit, 10) : list.length;
  var slice = list.slice(off, off + lim);
  return {
    episodes: slice.map(function (c, i) {
      var locked = Number(c.vip || 0) > 0 || Number(c.cion || 0) > 0 || Number(c.price || 0) > 0 || Number(c.pay || 0) > 0;
      var ep = {
        id: String(c.id),
        number: off + i + 1,
        title: cleanText(c.name || ("第" + (off + i + 1) + "话")),
        token: String(c.id)
      };
      if (locked) ep.locked = true;
      return ep;
    }),
    offset: off,
    limit: lim,
    total_count: list.length,
    has_more: off + slice.length < list.length
  };
}

async function comicChapter(bookId, chapterId) {
  var bid = String(bookId);
  var cid = String(chapterId);
  var html = await fetchText(base() + "/chapter/" + encodeURIComponent(bid) + "/" + encodeURIComponent(cid));
  var cfg = null;
  var m = html.match(/<script id="comicReaderConfig" type="application\/json">([\s\S]*?)<\/script>/);
  if (m) {
    try { cfg = JSON.parse(m[1]); } catch (e) {}
  }
  var pages = [];
  if (cfg && Array.isArray(cfg.pages)) {
    pages = cfg.pages.map(function (p, i) {
      var page = { index: i, url: absUrl(p.img || p.url || "") };
      if (p.width) page.width = p.width;
      if (p.height) page.height = p.height;
      return page;
    }).filter(function (p) { return !!p.url; });
  }
  var index = 0, total = 0;
  var prevId = cfg && cfg.prevId ? String(cfg.prevId) : null;
  var nextId = cfg && cfg.nextId ? String(cfg.nextId) : null;
  try {
    var list = await chapterList(bid);
    total = list.length;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === cid) {
        index = i;
        if (!prevId) prevId = i > 0 ? String(list[i - 1].id) : null;
        if (!nextId) nextId = i + 1 < list.length ? String(list[i + 1].id) : null;
        break;
      }
    }
  } catch (e) {}
  return {
    book_id: bid,
    book_title: cfg ? cleanText(cfg.comicName || "") : "",
    chapter_id: cid,
    title: cfg ? cleanText(cfg.chapterName || "") : "",
    index: index,
    total: total,
    prev_id: prevId,
    next_id: nextId,
    pages: pages
  };
}

async function saveComicProgress(progress) { return null; }

var __plugin = {
  homeFeed: homeFeed,
  browseCatalog: browseCatalog,
  detail: detail,
  episodes: episodes,
  comicChapter: comicChapter,
  saveComicProgress: saveComicProgress
};
if (typeof module !== "undefined" && module && module.exports) module.exports = __plugin;
if (typeof globalThis !== "undefined") {
  globalThis.homeFeed = homeFeed;
  globalThis.browseCatalog = browseCatalog;
  globalThis.detail = detail;
  globalThis.episodes = episodes;
  globalThis.comicChapter = comicChapter;
  globalThis.saveComicProgress = saveComicProgress;
}
