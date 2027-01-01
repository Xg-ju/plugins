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
  var opts = { headers: { "User-Agent": UA, "Referer": base() + "/", "Accept-Language": "zh-CN,zh;q=0.9" } };
  var res;
  try { res = await fetch(url, opts); }
  catch (e) { res = await fetch(url, opts); }
  if (!res.ok) throw new Error("请求失败 HTTP " + res.status + " " + url);
  return await res.text();
}
async function fetchJson(url) {
  var text = await fetchText(url);
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch (e) { throw new Error("站点返回非 JSON: " + url); }
}

// episode.id / token / chapter_id / prev_id / next_id 统一编码为
// encodeURIComponent(bookId) + ":" + encodeURIComponent(chapterId)，空为 ""。
// 宿主 comicChapter(bookId, chapterId) 双参：首次打开传 chapterId=""（取第一章），
// 目录点选传 episode.id，上下话传 prev_id/next_id；同时兼容裸 chapterId、
// 单参编码 id、对象参、bookId 本身带编码等传法。
function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
function splitEpId(v) {
  var s = v == null ? "" : String(v);
  var i = s.indexOf(":");
  if (i < 0) return null;
  return { bookId: safeDecode(s.slice(0, i)), chapterId: safeDecode(s.slice(i + 1)) };
}
function encodeEpId(bookId, chapterId) {
  if (chapterId == null || String(chapterId) === "") return "";
  var sp = splitEpId(chapterId);
  if (sp) { if (!bookId) bookId = sp.bookId; chapterId = sp.chapterId; }
  if (String(chapterId) === "") return "";
  return encodeURIComponent(bookId == null ? "" : String(bookId)) + ":" + encodeURIComponent(String(chapterId));
}
function bareBookId(v) {
  if (v && typeof v === "object")
    v = v.book_id != null ? v.book_id : (v.bookId != null ? v.bookId : v.id);
  var sp = splitEpId(v);
  return sp ? sp.bookId : (v == null ? "" : String(v));
}
function firstNonEmpty() {
  for (var i = 0; i < arguments.length; i++)
    if (arguments[i] != null && String(arguments[i]) !== "") return arguments[i];
  return "";
}
function resolveChapterArgs(a, b) {
  var bookId = "", chapterId = "";
  function applyBook(v) {
    var sp = splitEpId(v);
    if (sp) { if (sp.bookId) bookId = sp.bookId; if (sp.chapterId && !chapterId) chapterId = sp.chapterId; }
    else if (v != null && String(v) !== "") bookId = String(v);
  }
  function applyChapter(v) {
    var sp = splitEpId(v);
    if (sp) { if (sp.bookId && !bookId) bookId = sp.bookId; if (sp.chapterId) chapterId = sp.chapterId; }
    else if (v != null && String(v) !== "") chapterId = String(v);
  }
  function applyObject(o) {
    applyBook(firstNonEmpty(o.book_id, o.bookId));
    if (o.id != null && String(o.id) !== "") {
      if (splitEpId(o.id)) applyChapter(o.id);
      else if (!bookId) applyBook(o.id);
    }
    applyChapter(firstNonEmpty(o.chapter_id, o.chapterId, o.episode_id, o.token));
  }
  if (a && typeof a === "object") applyObject(a); else applyBook(a);
  if (b && typeof b === "object") applyObject(b);
  else if (b != null && String(b) !== "") applyChapter(b);
  return { bookId: bookId, chapterId: chapterId };
}

function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 10000) return (Math.round(n / 1000) / 10) + "万";
  return String(n);
}

// Comic object from homepagedata / homepagefeatured / category_api / search / update_api / rankdata
function toCard(c) {
  var tags = [];
  if (Array.isArray(c.tags)) {
    tags = c.tags.map(function (t) { return typeof t === "string" ? t : (t && t.name) || ""; }).filter(Boolean);
  }
  var remarks = [];
  var ser = cleanText(c.serialize_text || c.serialize || "");
  if (ser) remarks.push(ser);
  else if (c.latest_chapter_name) remarks.push("更新至" + c.latest_chapter_name);
  var nums = c.chapter_nums || c.nums;
  if (nums) remarks.push("共" + nums + "话");
  if (c.metric_text) remarks.push(cleanText(c.metric_text));
  else {
    if (c.author) remarks.push(cleanText(c.author));
    if (Number(c.score) > 0) remarks.push("评分" + c.score);
  }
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
  finished: "finish=2",
  wuma: "tags=1961",
  tiaoman: "theme=37",
  huiben: "theme=35",
  japan: "city=45",
  korea: "city=44",
  neidi: "city=42",
  bl: "Audience=5777"
};
// rankdata/lists?type=... (top 人气榜 / day 今日榜), 10 per page, max_items=500
var RANK_CHANNELS = { rank_top: "top", rank_day: "day" };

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
  return { sections: sections, next_cursor: '', has_more: false };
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
  if (RANK_CHANNELS[kind]) {
    var rank = await fetchJson(base() + "/index.php/api/rankdata/lists?type=" + RANK_CHANNELS[kind] + "&max_items=500&page=" + page);
    var rlist = Array.isArray(rank.data) ? rank.data : [];
    var rtotal = parseInt(rank.total_pages, 10) || page;
    return { cards: rlist.map(toCard), page: page, has_more: page < rtotal && rlist.length > 0 };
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
  var bookId = bareBookId(id);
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
  if (Number(d.hits) > 0) remarks.push("人气" + fmtNum(d.hits));
  if (Number(d.score) > 0) remarks.push("评分" + d.score);
  // 收藏数在 shits (fav 恒为 0, 与收藏榜 metric 一致)
  var favCount = Number(d.shits) || Number(d.fav) || 0;
  if (favCount > 0) remarks.push("收藏" + fmtNum(favCount));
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
  var bookId = bareBookId(id);
  var list = await chapterList(bookId);
  var off = Math.max(0, parseInt(offset, 10) || 0);
  var lim = parseInt(limit, 10) > 0 ? parseInt(limit, 10) : list.length;
  var slice = list.slice(off, off + lim);
  return {
    episodes: slice.map(function (c, i) {
      var locked = Number(c.vip || 0) > 0 || Number(c.cion || 0) > 0 || Number(c.price || 0) > 0 || Number(c.pay || 0) > 0;
      var epId = encodeEpId(bookId, c.id);
      var ep = {
        id: epId,
        number: off + i + 1,
        title: cleanText(c.name || ("第" + (off + i + 1) + "话")),
        token: epId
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
  var args = resolveChapterArgs(bookId, chapterId);
  var bid = args.bookId, cid = args.chapterId;
  var list = [];
  try { list = await chapterList(bid); }
  catch (e) { if (!cid) throw e; }
  if (!cid) {
    // 宿主首次打开传 chapterId=""，返回第一章（不能拼 /chapter/{bid}/ 空段）
    if (!list.length) throw new Error("章节列表为空，无法打开第一章");
    cid = String(list[0].id);
  }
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
  var index = 0, total = list.length;
  var prevRaw = cfg && cfg.prevId ? String(cfg.prevId) : "";
  var nextRaw = cfg && cfg.nextId ? String(cfg.nextId) : "";
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].id) === cid) {
      index = i;
      if (!prevRaw) prevRaw = i > 0 ? String(list[i - 1].id) : "";
      if (!nextRaw) nextRaw = i + 1 < list.length ? String(list[i + 1].id) : "";
      break;
    }
  }
  return {
    book_id: bid,
    book_title: cfg ? cleanText(cfg.comicName || "") : "",
    chapter_id: encodeEpId(bid, cid),
    title: cfg ? cleanText(cfg.chapterName || "") : "",
    index: index,
    total: total,
    prev_id: encodeEpId(bid, prevRaw),
    next_id: encodeEpId(bid, nextRaw),
    pages: pages
  };
}

async function saveComicProgress(progress) { return null; }

export { homeFeed, browseCatalog, detail, episodes, comicChapter, saveComicProgress };
