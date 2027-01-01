// 香香腐宅 (boylove.cc) — MyDouyin comic plugin, rewritten from live site probing 2027-01-01.
// Site structure observed:
//   list/search/rank/chapters are JSON APIs under /home/api/*
//   detail page /home/book/index/id/{id} is server-rendered HTML
//   reader page /home/book/capter/id/{chapterId} carries page images in data-original
"use strict";

var FALLBACK_BASE = "https://boylove.cc";
var IMG_BASE = "https://img.boylove.cc";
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
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&amp;/g, "&");
}
function stripTags(s) {
  return decodeEntities(String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
function cleanDesc(s) {
  return decodeEntities(String(s || "")).replace(/"?br\s*\/?"?/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
function absImg(u) {
  if (!u) return "";
  u = decodeEntities(String(u)).trim();
  if (u.indexOf("//") === 0) return "https:" + u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.charAt(0) === "/") return IMG_BASE + u;
  return IMG_BASE + "/" + u;
}

async function fetchText(url, opts) {
  opts = opts || {};
  opts.headers = Object.assign({ "User-Agent": UA, "Referer": base() + "/", "Accept-Language": "zh-CN,zh;q=0.9" }, opts.headers || {});
  var res;
  try { res = await fetch(url, opts); }
  catch (e) { res = await fetch(url, opts); }
  if (!res.ok) throw new Error("请求失败 HTTP " + res.status + " " + url);
  return await res.text();
}
async function fetchJsonPost(url, body) {
  var text = await fetchText(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body
  });
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch (e) { throw new Error("站点返回非 JSON: " + url); }
}
function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 10000) return (Math.round(n / 1000) / 10) + "万";
  return String(n);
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

// Book object from /home/api/cate, /home/api/searchk, /home/api/rank
function toCard(b) {
  var genres = String(b.keyword || "").split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean);
  var remarks = [];
  if (b.mhstatus === 1 || b.mhstatus === "1") remarks.push("完结");
  else if (b.mhstatus === 0 || b.mhstatus === "0") remarks.push("连载");
  if (b.last_chapter_title) remarks.push("更新至" + b.last_chapter_title);
  var heat = Number(b.watchtimes) || Number(b.view) || 0;
  if (heat > 0) remarks.push("热度" + fmtNum(heat));
  if (b.vipcanread === 1 || b.vipcanread === "1") remarks.push("VIP");
  return {
    id: String(b.id),
    title: decodeEntities(b.title || ""),
    poster_url: absImg(b.image || b.cover || ""),
    remarks: remarks.join(" · "),
    genres: genres,
    description: cleanDesc(b.desc || "")
  };
}

// cate tp segments: 1-{tag}-{progress}-{order}-{page}-{is18}-1-{vip}?mt=0
// progress: 0 连载 / 1 完结 / 2 全部 ; tag: 0 or tag name (韩漫/日漫/...)
// vip: 2 全部 / 0 一般(免费) / 1 VIP
async function cateList(tag, progress, page, vip) {
  var tp = "1-" + encodeURIComponent(tag) + "-" + progress + "-1-" + page + "-0-1-" + (vip == null ? 2 : vip) + "?mt=0";
  var data = await fetchJson(base() + "/home/api/cate/tp/" + tp);
  var result = (data && data.result) || {};
  var list = Array.isArray(result.list) ? result.list : [];
  return { cards: list.map(toCard), has_more: !result.lastPage && list.length > 0 };
}

// 专题页 (无码专区 recommend / 香香汉化 siangsiang): getpage tp = 1-{w}-{page-1}
async function pageList(w, page) {
  var data = await fetchJson(base() + "/home/api/getpage/tp/1-" + w + "-" + (page - 1));
  var result = (data && data.result) || {};
  var list = Array.isArray(result.list) ? result.list : [];
  return { cards: list.map(toCard), has_more: !result.lastPage && list.length > 0 };
}

// 今日连载: POST /home/Api/getDailyUpdate.html, widx 周一=0..周日=6 (11=最新)
async function dailyUpdateCards() {
  var widx = (new Date().getDay() + 6) % 7;
  var data = await fetchJsonPost(base() + "/home/Api/getDailyUpdate.html",
    "widx=" + widx + "&limit=18&page=0&lastpage=0");
  var list = Array.isArray(data && data.result) ? data.result : [];
  return list.map(toCard);
}

var CHANNELS = {
  latest: { tag: "0", progress: 2 },
  ongoing: { tag: "0", progress: 0 },
  finished: { tag: "0", progress: 1 },
  han: { tag: "韩漫", progress: 2 },
  ri: { tag: "日漫", progress: 2 },
  guo: { tag: "国漫", progress: 2 },
  tai: { tag: "台漫", progress: 2 },
  free: { tag: "0", progress: 2, vip: 0 }
};
var PAGE_CHANNELS = { uncensored: "recommend", siangsiang: "siangsiang" };

async function homeFeed(cursor) {
  var sections = [];
  try {
    var daily = await dailyUpdateCards();
    if (daily.length) sections.push({ id: "daily", title: "今日连载", cards: daily.slice(0, 18) });
  } catch (e) {}
  var latest = await cateList("0", 2, 1);
  sections.push({ id: "latest", title: "最新更新", cards: latest.cards.slice(0, 18) });
  try {
    var rank = await fetchJson(base() + "/home/api/rank/type/1");
    var r = (rank && rank.result) || {};
    if (Array.isArray(r.most_favorites) && r.most_favorites.length)
      sections.push({ id: "rank_fav", title: "收藏排行", cards: r.most_favorites.slice(0, 18).map(toCard) });
    if (Array.isArray(r.most_clicks) && r.most_clicks.length)
      sections.push({ id: "rank_click", title: "点击排行", cards: r.most_clicks.slice(0, 18).map(toCard) });
  } catch (e) {}
  try {
    var han = await cateList("韩漫", 2, 1);
    if (han.cards.length) sections.push({ id: "han", title: "韩漫", cards: han.cards.slice(0, 18) });
  } catch (e) {}
  return { sections: sections, next_cursor: '', has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  var query = String(q.query || q.keyword || q.key || "").trim();
  var kind = String(q.kind || q.channel || q.channel_id || q.id || "latest");
  if (query) {
    var data = await fetchJson(base() + "/home/api/searchk?keyword=" + encodeURIComponent(query) + "&type=1&pageNo=" + page);
    var result = (data && data.result) || {};
    var list = Array.isArray(result.list) ? result.list : [];
    return { cards: list.map(toCard), page: page, has_more: !result.lastPage && list.length > 0 };
  }
  if (kind === "rank") {
    var rank = await fetchJson(base() + "/home/api/rank/type/1");
    var fav = ((rank && rank.result) || {}).most_favorites || [];
    return { cards: fav.map(toCard), page: 1, has_more: false };
  }
  if (PAGE_CHANNELS[kind]) {
    var pout = await pageList(PAGE_CHANNELS[kind], page);
    return { cards: pout.cards, page: page, has_more: pout.has_more };
  }
  var ch = CHANNELS[kind] || CHANNELS.latest;
  var out = await cateList(ch.tag, ch.progress, page, ch.vip);
  return { cards: out.cards, page: page, has_more: out.has_more };
}

async function chapterList(bookId) {
  var data = await fetchJson(base() + "/home/api/chapter_list/tp/" + encodeURIComponent(bookId));
  var result = (data && data.result) || {};
  return Array.isArray(result.list) ? result.list : [];
}

async function detail(id) {
  var bookId = bareBookId(id);
  var html = await fetchText(base() + "/home/book/index/id/" + encodeURIComponent(bookId));
  var title = "";
  var m = html.match(/<p class="book-title">([\s\S]*?)<\/p>/);
  if (m) title = stripTags(m[1]);
  if (!title) {
    m = html.match(/<title>\s*([\s\S]*?)\s*-\s*香香腐宅/);
    if (m) title = decodeEntities(m[1]).trim();
  }
  var cover = "";
  m = html.match(/property="og:image"\s+content='([^']+)'/) || html.match(/property="og:image"\s+content="([^"]+)"/);
  if (m) cover = absImg(m[1]);
  if (!cover) {
    m = html.match(/<div class="cover">\s*<img src="([^"]+)"/);
    if (m) cover = absImg(m[1]);
  }
  var author = "";
  m = html.match(/作者[:：]\s*(?:<\/i>)?\s*<a[^>]*>([\s\S]*?)<\/a>/);
  if (m) author = stripTags(m[1]);
  var subscribe = "", views = "", rating = "";
  m = html.match(/[訂订][閱阅][:：]\s*(?:<\/(?:i|span)>|<span>)?\s*([\d,]+)/);
  if (m) subscribe = m[1];
  m = html.match(/[觀观][看][數数][:：]\s*(?:<\/(?:i|span)>|<span>)?\s*([\d,]+)/);
  if (m) views = m[1];
  m = html.match(/class="rating"[^>]*data-avg="([\d.]+)"[^>]*data-count="(\d+)"/);
  if (m && Number(m[1]) > 0) rating = m[1] + "（" + m[2] + "人评分）";
  var desc = "";
  m = html.match(/<p class="desc">([\s\S]*?)<\/p>/);
  if (m) desc = cleanDesc(m[1]);
  if (!desc) {
    m = html.match(/name="description"\s+content='([\s\S]*?)'>/) || html.match(/name="description"\s+content="([\s\S]*?)">/);
    if (m) desc = cleanDesc(m[1]);
  }
  var status = "";
  if (html.indexOf("连载中") >= 0) status = "连载";
  else if (html.indexOf("已完结") >= 0 || html.indexOf("完结") >= 0) status = "完结";
  var latest = "";
  m = html.match(/最新话数[:：]\s*(?:<\/i>)?\s*(?:<span>)?([\s\S]*?)(?:<\/span>|<\/p>)/);
  if (m) latest = stripTags(m[1]);
  var tags = [];
  var tagRe = /class="tag badge[^"]*">\s*([^<]+?)\s*<\/span>/g;
  var tm;
  while ((tm = tagRe.exec(html)) !== null) {
    var t = decodeEntities(tm[1]).trim();
    if (t && t.indexOf("新建标签") < 0 && tags.indexOf(t) < 0) tags.push(t);
  }
  var chapters = [];
  try { chapters = await chapterList(bookId); } catch (e) {}
  var remarks = [status, latest ? "更新至" + latest : "", author ? "作者：" + author : "",
    subscribe ? "订阅" + subscribe : "", views ? "观看" + fmtNum(String(views).replace(/,/g, "")) : "",
    rating ? "评分" + rating : ""].filter(Boolean).join(" · ");
  return {
    card: { id: bookId, title: title, poster_url: cover, remarks: remarks, genres: tags, description: desc },
    description: desc,
    total_episode_count: chapters.length,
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
      var locked = String(c.isvip) === "1";
      var epId = encodeEpId(bookId, c.id);
      var ep = {
        id: epId,
        number: off + i + 1,
        title: decodeEntities(c.title || ("第" + (off + i + 1) + "话")),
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
    // 宿主首次打开传 chapterId=""，返回第一章
    if (!list.length) throw new Error("章节列表为空，无法打开第一章");
    cid = String(list[0].id);
  }
  var html = await fetchText(base() + "/home/book/capter/id/" + encodeURIComponent(cid));
  var bookTitle = "", chapterTitle = "";
  var m = html.match(/<title>\s*\[([^\]]+)\]\s*([\s\S]*?)\s*-\s*香香腐宅/);
  if (m) { chapterTitle = decodeEntities(m[1]).trim(); bookTitle = decodeEntities(m[2]).trim(); }
  var pages = [];
  var imgRe = /data-original="([^"]+)"/g;
  var im;
  while ((im = imgRe.exec(html)) !== null) {
    var url = absImg(im[1]);
    if (url.indexOf("/bookimages/") >= 0) pages.push({ index: pages.length, url: url });
  }
  var index = 0, total = list.length, prevId = "", nextId = "";
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].id) === cid) {
      index = i;
      if (!chapterTitle) chapterTitle = decodeEntities(list[i].title || "");
      prevId = i > 0 ? encodeEpId(bid, list[i - 1].id) : "";
      nextId = i + 1 < list.length ? encodeEpId(bid, list[i + 1].id) : "";
      break;
    }
  }
  return {
    book_id: bid,
    book_title: bookTitle,
    chapter_id: encodeEpId(bid, cid),
    title: chapterTitle,
    index: index,
    total: total,
    prev_id: prevId,
    next_id: nextId,
    pages: pages
  };
}

async function saveComicProgress(progress) { return null; }

export { homeFeed, browseCatalog, detail, episodes, comicChapter, saveComicProgress };
