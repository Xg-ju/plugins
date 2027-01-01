// 香香腐宅小说 (boylove.cc) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed: novel home /home/index/novel.html (server-rendered cards);
// JSON APIs /home/api/searchk?keyword=&type=2&pageNo= (type 2 = novel),
// /home/api/rank/type/2, /home/api/chapter_list/tp/{bookId};
// detail /home/book/index/id/{id}, reader /home/book/capter/id/{chapterId}
// with body text inside .reader-cartoon-image split by <br>.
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

// Chapter ids handed to the host are encodeURIComponent(bookId) + ":" +
// encodeURIComponent(chapterId), so readChapter can recover both parts
// however the host passes them back (directory pick, prev/next, resume).
function encChapterId(bookId, chapterId) {
  if (chapterId == null || String(chapterId) === "") return "";
  return encodeURIComponent(String(bookId)) + ":" + encodeURIComponent(String(chapterId));
}
function decIdPart(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
// Accepts (bookId, "" | encodedId | bareChapterId), a single encoded id, or
// an object {book_id/bookId/id, item_id/itemId/chapter_id/episode_id/token}.
// chapterId "" means the host wants the first chapter.
function parseChapterArgs(bookId, itemId) {
  var b = "", c = "";
  function applyObj(o) {
    var ob = o.book_id != null ? o.book_id : o.bookId != null ? o.bookId : o.id;
    var oc = o.item_id != null ? o.item_id : o.itemId != null ? o.itemId :
      o.chapter_id != null ? o.chapter_id : o.episode_id != null ? o.episode_id : o.token;
    if (ob != null && String(ob) !== "") b = String(ob);
    if (oc != null && String(oc) !== "") c = String(oc);
  }
  if (bookId && typeof bookId === "object") applyObj(bookId);
  else if (bookId != null) b = String(bookId);
  if (itemId && typeof itemId === "object") applyObj(itemId);
  else if (itemId != null && String(itemId) !== "") c = String(itemId);
  if (c.indexOf(":") >= 0) {
    var p = c.split(":");
    if (!b || b.indexOf(":") >= 0) b = decIdPart(p[0]);
    c = decIdPart(p.slice(1).join(":"));
  }
  if (!c && b.indexOf(":") >= 0) {
    var q = b.split(":");
    c = decIdPart(q.slice(1).join(":"));
    b = decIdPart(q[0]);
  }
  if (b.indexOf(":") >= 0) b = decIdPart(b.split(":")[0]);
  return { bookId: b, chapterId: c };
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
function absImg(u) {
  if (!u) return "";
  u = decodeEntities(String(u)).trim();
  if (u.indexOf("//") === 0) return "https:" + u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.charAt(0) === "/") return IMG_BASE + u;
  return IMG_BASE + "/" + u;
}
// One retry: these sites occasionally reset a connection after a POST search.
async function fetchWithRetry(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) { return await fetch(url, opts); }
}
async function fetchText(url) {
  var res = await fetchWithRetry(url, { headers: { "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9" } });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  return await res.text();
}
async function fetchJson(url) {
  var res = await fetchWithRetry(url, { headers: { "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", "Accept-Language": "zh-CN,zh;q=0.9" } });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  return await res.json();
}

function cardFromApi(it) {
  if (!it || !it.id || !it.title) return null;
  var card = {
    id: String(it.id),
    title: decodeEntities(it.title).trim(),
    remarks: it.auther ? decodeEntities(it.auther).trim() : "",
    meta_items: it.auther ? [decodeEntities(it.auther).trim()] : [],
    genres: [],
    description: stripTags(it.desc || "")
  };
  var img = absImg(it.image || it.cover || "");
  if (img) card.poster_url = img;
  var status = String(it.mhstatus) === "1" ? "已完结" : String(it.mhstatus) === "0" ? "连载中" : "";
  if (status) card.meta_items.push(status);
  if (it.ticai && it.ticai !== "其他") card.genres = [decodeEntities(it.ticai).trim()];
  if (it.last_chapter_title) card.remarks = (card.remarks ? card.remarks + " · " : "") + "更新至 " + decodeEntities(it.last_chapter_title).trim();
  return card;
}

// Novel home HTML cards: <a class="reader-book ..." href="/home/book/index/id/{id}">
//   ... <span class="name">title</span> <p class="desc">...</p> 作者：x 更新至 y
function parseHomeCards(html) {
  var cards = [], seen = {};
  var re = /href="\/home\/book\/index\/id\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g, m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    if (seen[id]) continue;
    var block = m[2];
    var nameM = block.match(/<span class="name">([\s\S]*?)<\/span>/);
    var title = nameM ? stripTags(nameM[1]) : "";
    if (!title) continue;
    seen[id] = 1;
    var descM = block.match(/<p class="desc">([\s\S]*?)<\/p>/);
    var text = stripTags(block);
    var authorM = text.match(/作者[:：]\s*([^\s]+)/);
    var updM = text.match(/更新至\s*([^\n]+)/);
    var imgM = block.match(/<img[^>]+(?:data-original|src)="([^"]+)"/);
    var card = {
      id: id, title: title,
      remarks: authorM ? authorM[1] : "",
      meta_items: authorM ? [authorM[1]] : [],
      genres: [],
      description: descM ? stripTags(descM[1]) : ""
    };
    if (updM) card.remarks = (card.remarks ? card.remarks + " · " : "") + "更新至 " + updM[1].trim();
    if (imgM) card.poster_url = absImg(imgM[1]);
    cards.push(card);
  }
  return cards;
}

async function rankCards(key) {
  var data = await fetchJson(base() + "/home/api/rank/type/2");
  var list = (data && data.result && data.result[key]) || [];
  var cards = [];
  for (var i = 0; i < list.length; i++) { var c = cardFromApi(list[i]); if (c) cards.push(c); }
  return cards;
}

var CATE_CHANNELS = {
  latest: { tag: "0", done: 2, order: 1 },
  ongoing: { tag: "0", done: 0, order: 1 },
  finished: { tag: "0", done: 1, order: 1 },
  totalclicks: { tag: "0", done: 2, order: 2 },
  "tag-tianwen": { tag: "甜文", done: 2, order: 1 },
  "tag-chuanyue": { tag: "穿越｜快穿", done: 2, order: 1 },
  "tag-yulequan": { tag: "娱乐圈", done: 2, order: 1 }
};
async function cateCards(kind, page) {
  var c = CATE_CHANNELS[kind];
  var tp = "1-" + encodeURIComponent(c.tag) + "-" + c.done + "-" + c.order + "-" + page + "-0-2-0";
  var data = await fetchJson(base() + "/home/api/cate/tp/" + tp);
  var res = (data && data.result) || {};
  var list = res.list || [];
  var cards = [];
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].type) !== "2") continue;
    var card = cardFromApi(list[i]); if (card) cards.push(card);
  }
  return { cards: cards, has_more: res.lastPage === false && cards.length > 0 };
}

async function homeFeed(cursor) {
  var sections = [];
  try {
    var html = await fetchText(base() + "/home/index/novel.html");
    var cards = parseHomeCards(html);
    if (cards.length) sections.push({ id: "latest", title: "每日最新", cards: cards.slice(0, 30) });
  } catch (e) {}
  try {
    var latest = await cateCards("latest", 1);
    if (latest.cards.length) sections.push({ id: "latest-updates", title: "最新更新", cards: latest.cards.slice(0, 30) });
  } catch (e) {}
  try {
    var fav = await rankCards("most_favorites");
    if (fav.length) sections.push({ id: "favorites", title: "收藏排行", cards: fav.slice(0, 30) });
  } catch (e) {}
  return { sections: sections, next_cursor: '', has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    var url = base() + "/home/api/searchk?keyword=" + encodeURIComponent(q.query) + "&type=2&pageNo=" + page;
    var data = await fetchJson(url);
    var list = (data && data.result && data.result.list) || [];
    var cards = [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].type) !== "2") continue;
      var c = cardFromApi(list[i]); if (c) cards.push(c);
    }
    return { cards: cards, page: page, has_more: !!(data.result && data.result.lastPage === false && cards.length) };
  }
  var kind = q.kind || "home";
  if (CATE_CHANNELS[kind]) {
    var cate = await cateCards(kind, page);
    return { cards: cate.cards, page: page, has_more: cate.has_more };
  }
  if (kind === "clicks" || kind === "favorites" || kind === "searchrank") {
    var key = kind === "clicks" ? "most_clicks" : kind === "favorites" ? "most_favorites" : "most_search";
    var all = await rankCards(key);
    var per = 30, start = (page - 1) * per;
    return { cards: all.slice(start, start + per), page: page, has_more: start + per < all.length };
  }
  var html = await fetchText(base() + "/home/index/novel.html");
  return { cards: parseHomeCards(html), page: page, has_more: false };
}

async function chapterList(bookId) {
  var data = await fetchJson(base() + "/home/api/chapter_list/tp/" + encodeURIComponent(bookId));
  var list = (data && data.result && data.result.list) || [];
  return list;
}

async function detail(id) {
  id = parseChapterArgs(id).bookId;
  var html = await fetchText(base() + "/home/book/index/id/" + encodeURIComponent(id));
  var titleM = html.match(/<title>([\s\S]*?)\s*-\s*香香腐宅/);
  var text = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " "));
  var authorM = text.match(/作者[:：]\s*([^\s]+)/);
  var statusM = text.match(/狀態[:：]\s*([^\s]+)/) || text.match(/状态[:：]\s*([^\s]+)/);
  var imgM = html.match(/<img[^>]+src="(https:\/\/img\.boylove\.cc\/bookimages\/[^"]+)"/);
  // description: longest paragraph-ish chunk after 类別/标签 area; fall back to meta
  var desc = "";
  var metaM = html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
  if (metaM) desc = decodeEntities(metaM[1]).trim();
  if (!desc || desc.length < 30) {
    var chunks = text.split("\n").filter(function (s) { return s.length > 60; });
    if (chunks.length) desc = chunks[0];
  }
  var total = 0;
  try { total = (await chapterList(id)).length; } catch (e) {}
  var card = {
    id: String(id),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    remarks: authorM ? authorM[1] : "",
    meta_items: authorM ? [authorM[1]] : [],
    genres: [],
    description: desc
  };
  if (imgM) card.poster_url = imgM[1];
  var tags = [];
  if (statusM) tags.push({ label: statusM[1] });
  // 类別 tag list sits between "类別" and "+ 新建标签"
  var catM = text.match(/类[別别]\s+([\s\S]*?)\+\s*新建标签/);
  if (catM) {
    var seenTag = {};
    catM[1].split(/\s+/).forEach(function (t) {
      t = t.trim();
      if (t && t.length <= 12 && !seenTag[t]) { seenTag[t] = 1; tags.push({ label: t }); }
    });
    card.genres = tags.slice(statusM ? 1 : 0).map(function (t) { return t.label; }).slice(0, 10);
  }
  var subM = text.match(/订阅[:：]\s*([\d,]+)/);
  if (subM) card.meta_items.push("订阅 " + subM[1]);
  var rateM = text.match(/([\d.]+)\s*\(\s*(\d+)\s*\)\s*评分/);
  if (rateM && parseFloat(rateM[1]) > 0) {
    card.meta_items.push("评分 " + rateM[1] + "（" + rateM[2] + "人）");
    tags.push({ label: "评分 " + rateM[1] });
  }
  if (subM) card.remarks = (card.remarks ? card.remarks + " · " : "") + "订阅 " + subM[1];
  return { card: card, description: desc, total_episode_count: total, tags: tags };
}

async function episodes(id, offset, limit) {
  id = parseChapterArgs(id).bookId;
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var list = await chapterList(id);
  var eps = list.slice(offset, offset + limit).map(function (ch, i) {
    return {
      id: encChapterId(id, ch.id),
      number: offset + i + 1,
      title: decodeEntities(ch.title || ("第" + (offset + i + 1) + "章")).trim() + (String(ch.isvip) === "1" ? "（VIP）" : ""),
      token: encChapterId(id, ch.id)
    };
  });
  return { episodes: eps, offset: offset, limit: limit, total_count: list.length, has_more: offset + limit < list.length };
}

async function readChapter(bookId, itemId) {
  var args = parseChapterArgs(bookId, itemId);
  bookId = args.bookId;
  var cid = args.chapterId;
  var list = [];
  try { list = await chapterList(bookId); } catch (e) {}
  if (!cid) {
    if (!list.length) throw new Error("暂无章节");
    cid = String(list[0].id);
  }
  var html = await fetchText(base() + "/home/book/capter/id/" + encodeURIComponent(cid));
  var titleM = html.match(/<title>\[([^\]]+)\]/);
  var chapterTitle = titleM ? decodeEntities(titleM[1]).trim() : "";
  var paragraphs = [];
  var bodyStart = html.indexOf("reader-cartoon-image");
  if (bodyStart >= 0) {
    var seg = html.slice(bodyStart);
    var gt = seg.indexOf(">");
    seg = seg.slice(gt + 1);
    var end = seg.indexOf("</section>");
    if (end > 0) seg = seg.slice(0, end);
    seg = seg.replace(/<script[\s\S]*?<\/script>/gi, " ");
    // newer chapters split on <br>, older ones on full-width-space indents
    paragraphs = seg.split(/<br\s*\/?>|\u3000{2,}|\n{2,}/i)
      .map(function (p) { return stripTags(p).replace(/\u3000/g, " ").trim(); })
      .filter(function (p) { return p.length > 0; });
  }
  var index = 0, total = list.length, prevId = "", nextId = "", vip = false;
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].id) === cid) {
      index = i;
      vip = String(list[i].isvip) === "1";
      if (!chapterTitle) chapterTitle = decodeEntities(list[i].title || "").trim();
      prevId = i > 0 ? encChapterId(bookId, list[i - 1].id) : "";
      nextId = i + 1 < list.length ? encChapterId(bookId, list[i + 1].id) : "";
      break;
    }
  }
  var locked = paragraphs.length === 0 || (vip && paragraphs.join("").length < 200);
  var out = {
    book_id: String(bookId), item_id: encChapterId(bookId, cid), title: chapterTitle,
    paragraphs: locked ? [] : paragraphs,
    index: index, total: total, prev_id: prevId, next_id: nextId
  };
  if (locked) {
    out.locked = true;
    out.notice = "该章节为 VIP/付费章节或需登录后阅读，请在香香腐宅原站登录并解锁后查看。";
  }
  return out;
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

export { homeFeed, browseCatalog, detail, episodes, readChapter, saveChapterProgress };
