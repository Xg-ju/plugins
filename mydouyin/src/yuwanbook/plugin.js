// 欲晚书屋 (www.yuwanbook.org) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed: categories /list/{1=BL耽美,2=BG言情,3=GL百合}_{page}/ with text cards
//   "{分类} {书名} {连载|全本} {作者} {日期} {字数} {最新章节}";
//   detail /yuwan/{id}.html (JSON-LD Book + og:description, tag links /tag/{name}/);
//   directory /yuwan/{id}/ chapter links /yuwan/{id}/{chapterId}.html;
//   chapter body in #rtext <p> paragraphs, 上一章/下一章 links;
//   search POST /search/ with searchkey. No covers on this site.
//   ranks /top.html （总榜） + /rank/dayvisit/ （今日热读）, 50 rows each;
//   tags /tag/{name}/ paged /tag/{name}/{page}.html (catalog cards);
//   booklists /booklists/ -> /booklists/{id}.html (books + 作者 + 标签）;
//   detail shows 阅读 N 次 / 收藏 N 次 / {score} {n} 人评分.
"use strict";

var FALLBACK_BASE = "https://www.yuwanbook.org";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
var CATS = { "1": "BL耽美", "2": "BG言情", "3": "GL百合" };
var TAG_CHANNELS = {
  "tag-tianwen": "甜文", "tag-shuangwen": "爽文",
  "tag-chuanyue": "穿越", "tag-chongsheng": "重生"
};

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
// One retry: these sites occasionally reset a connection after a POST search.
async function fetchWithRetry(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) { return await fetch(url, opts); }
}
async function fetchText(url, opts) {
  opts = opts || {};
  opts.headers = Object.assign({ "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", "Referer": base() + "/" }, opts.headers || {});
  var res = await fetchWithRetry(url, opts);
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  return await res.text();
}

// Category/search card anchor text:
//   "GL百合 假千金离开豪门七年后 连载 逢洇 2026-12-31 59万字 第163章"
//   search rows: "BL耽美小说 BL耽美 给秦始皇直播胡亥玩死大秦 分卷阅读97 白色的木 27万 2026-08-25"
// Home anchors are recommendation posts; title is the segment before the author-ish tail,
// so home parsing keeps only id + best-effort title and detail fills the rest.
function parseCards(html, strict) {
  var cards = [], seen = {};
  var re = /<a[^>]+href="(?:https:\/\/www\.yuwanbook\.org)?\/yuwan\/(\d+)\.html"[^>]*>([\s\S]*?)<\/a>/g, m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    if (seen[id]) continue;
    var text = stripTags(m[2]).replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (!text || text === "查看推文") continue;
    var title = "", author = "", status = "", genre = "";
    var catM = text.match(/^(BL耽美|BG言情|GL百合)(?:小说)?\s+(?:\1\s+)?(.+?)\s+(连载|全本|完结)\s+(\S+)\s+\d{4}-\d{2}-\d{2}/);
    if (catM) {
      genre = catM[1]; title = catM[2].trim(); status = catM[3]; author = catM[4];
    } else {
      var searchM = text.match(/^(BL耽美|BG言情|GL百合)小说\s+\1\s+(.+?)\s+分卷阅读\d+\s+(\S+)\s+\d+万/);
      if (searchM) { genre = searchM[1]; title = searchM[2].trim(); author = searchM[3]; }
    }
    if (!title) {
      var homeCatM = text.match(/^(BL耽美|BG言情|GL百合)\s+(.+?)\s+(\S+)\s+\d{2}-\d{2}$/);
      if (homeCatM) { genre = homeCatM[1]; title = homeCatM[2].trim(); author = homeCatM[3]; }
    }
    if (!title) {
      if (strict) continue;
      // home recommendation card: "... {书名} {作者} 1 位读者推荐" or plain title
      var homeM = text.match(/(.+?)\s+(\S+)\s+\d+\s*位读者推荐\s*$/);
      if (homeM) { title = homeM[1].trim(); author = homeM[2]; }
      else if (text.length <= 40) title = text;
      else continue;
      // strip leading recommender blurb when a clear title tail exists
      var parts = title.split(/\s{2,}/);
      if (parts.length > 1) title = parts[parts.length - 1];
    }
    if (!title || title.length > 80) continue;
    seen[id] = 1;
    var remarks = author;
    if (status) remarks += (remarks ? " · " : "") + status;
    cards.push({
      id: id, title: title,
      remarks: remarks,
      meta_items: author ? [author] : [],
      genres: genre ? [genre] : [],
      description: ""
    });
  }
  return cards;
}

// Search results are table rows: li.sev genre / li.two title / li.four author.
function parseTableCards(html) {
  var cards = [], seen = {};
  var re = /<li class="sev">[\s\S]*?alice-sort-short">([^<]+)<[\s\S]*?<li class="two"><a href="\/yuwan\/(\d+)\.html"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<li class="four">(?:<a[^>]*>)?([^<]*)/g, m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[2]]) continue;
    seen[m[2]] = 1;
    var author = stripTags(m[4]);
    cards.push({
      id: m[2], title: stripTags(m[3]),
      remarks: author,
      meta_items: author ? [author] : [],
      genres: [stripTags(m[1])],
      description: ""
    });
  }
  return cards;
}

// Rank rows: "{分类} · {作者} <h2><a href=/yuwan/{id}.html>{书名}</a></h2>
//   最新：{章} {字数} {日期} 更新 <strong>{n}</strong><span>{总阅读|今日阅读}</span>"
function parseRankCards(html) {
  var cards = [], seen = {};
  var re = /<a href="\/list\/\d+_1\/">(BL耽美|BG言情|GL百合)<\/a>\s*<span>·<\/span><span>([^<]+)<\/span>[\s\S]*?<a href="\/yuwan\/(\d+)\.html">([^<]+)<\/a>[\s\S]*?<strong>([^<]+)<\/strong><span>([^<]+)<\/span>/g, m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[3]]) continue;
    seen[m[3]] = 1;
    var author = stripTags(m[2]);
    var heat = stripTags(m[5]) + stripTags(m[6]);
    cards.push({
      id: m[3], title: stripTags(m[4]),
      remarks: author + (heat ? " · " + heat : ""),
      meta_items: [author, heat].filter(function (x) { return x; }),
      genres: [m[1]],
      description: ""
    });
  }
  return cards;
}
async function rankCards(kind) {
  var path = kind === "dayvisit" ? "/rank/dayvisit/" : "/top.html";
  return parseRankCards(await fetchText(base() + path));
}

// 精选书单 shelf: first (newest) booklist's books.
async function booklistShelf() {
  var listHtml = await fetchText(base() + "/booklists/");
  var idM = listHtml.match(/href="\/booklists\/(\d+)\.html"/);
  if (!idM) return null;
  var html = await fetchText(base() + "/booklists/" + idM[1] + ".html");
  var titleM = html.match(/<title>([^<|]+)\|/);
  var cards = [], seen = {};
  var re = /<a href="\/yuwan\/(\d+)\.html"[^>]*>([^<]+)<\/a>[\s\S]{0,300}?作者\s*(?:<a[^>]*>)?([^<]+)/g, m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    var author = stripTags(m[3]);
    cards.push({
      id: m[1], title: stripTags(m[2]),
      remarks: author,
      meta_items: author ? [author] : [],
      genres: [],
      description: ""
    });
  }
  if (!cards.length) return null;
  return {
    id: "booklist",
    title: "精选书单" + (titleM ? " · " + decodeEntities(titleM[1]).trim().slice(0, 24) : ""),
    cards: cards.slice(0, 30)
  };
}

async function homeFeed(cursor) {
  var sections = [];
  try {
    var html = await fetchText(base() + "/");
    var cards = parseCards(html, false);
    if (cards.length) sections.push({ id: "recommend", title: "读者推荐", cards: cards.slice(0, 30) });
  } catch (e) {}
  try {
    var day = await rankCards("dayvisit");
    if (day.length) sections.push({ id: "dayvisit", title: "今日热读", cards: day.slice(0, 15) });
  } catch (e) {}
  try {
    var shelf = await booklistShelf();
    if (shelf) sections.push(shelf);
  } catch (e) {}
  try {
    var bl = await browseCatalog({ kind: "1", page: 1 });
    if (bl.cards.length) sections.push({ id: "bl", title: "BL耽美 · 最新", cards: bl.cards.slice(0, 30) });
  } catch (e) {}
  return { sections: sections, next_cursor: '', has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    var html;
    try {
      html = await fetchText(base() + "/search/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "searchkey=" + encodeURIComponent(q.query)
      });
    } catch (e) {
      html = await fetchText(base() + "/search/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "searchkey=" + encodeURIComponent(q.query)
      });
    }
    var cards = parseTableCards(html);
    if (!cards.length) cards = parseCards(html, true);
    return { cards: cards, page: page, has_more: false };
  }
  if (q.kind === "top" || q.kind === "dayvisit") {
    return { cards: await rankCards(q.kind), page: page, has_more: false };
  }
  if (TAG_CHANNELS[q.kind]) {
    var tag = TAG_CHANNELS[q.kind];
    var tagPath = page <= 1
      ? "/tag/" + encodeURIComponent(tag) + "/"
      : "/tag/" + encodeURIComponent(tag) + "/" + page + ".html";
    var tagHtml = await fetchText(base() + tagPath);
    var tagCards = parseCards(tagHtml, true);
    tagCards.forEach(function (c) { if (c.genres.indexOf(tag) < 0) c.genres.push(tag); });
    var tagMore = tagHtml.indexOf("/tag/" + encodeURIComponent(tag) + "/" + (page + 1) + ".html") >= 0;
    return { cards: tagCards, page: page, has_more: tagMore };
  }
  var kind = CATS[q.kind] ? q.kind : "1";
  var html2 = await fetchText(base() + "/list/" + kind + "_" + page + "/");
  var cards = parseCards(html2, true);
  var hasMore = html2.indexOf("/list/" + kind + "_" + (page + 1) + "/") >= 0;
  return { cards: cards, page: page, has_more: hasMore };
}

function parseChapters(html, bookId) {
  var seen = {}, list = [];
  var re = new RegExp('<a[^>]+href="(?:https://www\\.yuwanbook\\.org)?/yuwan/' + bookId + '/(\\d+)\\.html"[^>]*>([\\s\\S]*?)</a>', "g"), m;
  while ((m = re.exec(html)) !== null) {
    var cid = m[1];
    var title = stripTags(m[2]).replace(/\s+\d{2}-\d{2}\s+\d{2}:\d{2}\s*$/, "").trim();
    if (!title || title === "开始阅读") continue;
    if (seen[cid]) continue;
    seen[cid] = 1;
    list.push({ id: cid, title: title });
  }
  list.sort(function (a, b) { return parseInt(a.id, 10) - parseInt(b.id, 10); });
  return list;
}

async function detail(id) {
  id = parseChapterArgs(id).bookId;
  var html = await fetchText(base() + "/yuwan/" + encodeURIComponent(id) + ".html");
  var titleM = html.match(/<title>《([^》]+)》\s*-\s*([^|<]+)\|/);
  var ogM = html.match(/<meta property="og:description" content="([^"]*)"/);
  var desc = ogM ? decodeEntities(ogM[1]).trim() : "";
  var genre = "", status = "";
  var gm = desc.match(/作者[^，]+，(BL耽美|BG言情|GL百合)，(连载|全本|完结)/);
  if (gm) { genre = gm[1]; status = gm[2]; }
  // strip the "《x》，作者y，分类，状态。" prefix from the description
  desc = desc.replace(/^《[^》]+》，作者[^。]+。/, "").trim();
  var tags = [], seenTag = {};
  var tagRe = /href="\/tag\/([^"/]+)\/"/g, tm;
  while ((tm = tagRe.exec(html)) !== null) {
    var label = "";
    try { label = decodeURIComponent(tm[1]); } catch (e) { label = tm[1]; }
    if (label && !seenTag[label]) { seenTag[label] = 1; tags.push({ label: label }); }
  }
  var total = 0;
  try {
    var dirHtml = await fetchText(base() + "/yuwan/" + encodeURIComponent(id) + "/");
    total = parseChapters(dirHtml, id).length;
  } catch (e) {}
  var author = titleM ? decodeEntities(titleM[2]).trim() : "";
  var card = {
    id: String(id),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    remarks: author + (status ? " · " + status : ""),
    meta_items: author ? [author] : [],
    genres: genre ? [genre] : [],
    description: desc
  };
  if (genre) tags.unshift({ label: genre });
  if (status) tags.push({ label: status });
  var plain = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, " "));
  var readM = plain.match(/阅读\s*([\d,]+)\s*次/);
  var favM = plain.match(/收藏\s*([\d,]+)\s*次/);
  var rateM = plain.match(/([\d.]+)\s+(\d+)\s*人评分/);
  if (readM) card.meta_items.push("阅读 " + readM[1]);
  if (favM) card.meta_items.push("收藏 " + favM[1]);
  if (rateM && parseFloat(rateM[1]) > 0) {
    card.meta_items.push("评分 " + rateM[1] + "（" + rateM[2] + "人）");
    tags.push({ label: "评分 " + rateM[1] });
  }
  var extra = [];
  if (readM) extra.push("阅读 " + readM[1]);
  if (favM) extra.push("收藏 " + favM[1]);
  if (extra.length) card.remarks += (card.remarks ? " · " : "") + extra.join(" · ");
  return { card: card, description: desc, total_episode_count: total, tags: tags };
}

async function episodes(id, offset, limit) {
  id = parseChapterArgs(id).bookId;
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var html = await fetchText(base() + "/yuwan/" + encodeURIComponent(id) + "/");
  var chapters = parseChapters(html, id);
  var eps = chapters.slice(offset, offset + limit).map(function (ch, i) {
    return { id: encChapterId(id, ch.id), number: offset + i + 1, title: ch.title, token: encChapterId(id, ch.id) };
  });
  return { episodes: eps, offset: offset, limit: limit, total_count: chapters.length, has_more: offset + limit < chapters.length };
}

async function readChapter(bookId, itemId) {
  var args = parseChapterArgs(bookId, itemId);
  bookId = args.bookId;
  var cid = args.chapterId;
  var chapters = [];
  try {
    chapters = parseChapters(await fetchText(base() + "/yuwan/" + encodeURIComponent(bookId) + "/"), bookId);
  } catch (e) {}
  if (!cid) {
    if (!chapters.length) throw new Error("暂无章节");
    cid = chapters[0].id;
  }
  var html = await fetchText(base() + "/yuwan/" + encodeURIComponent(bookId) + "/" + encodeURIComponent(cid) + ".html");
  var titleM = html.match(/<title>([^<|]+?)\s*-\s*《/);
  var bodyM = html.match(/<div class="readcontent[^"]*" id="rtext">([\s\S]*?)<\/div>/);
  var paragraphs = [];
  if (bodyM) {
    var re = /<p[^>]*>([\s\S]*?)<\/p>/gi, pm;
    while ((pm = re.exec(bodyM[1])) !== null) {
      var t = stripTags(pm[1]);
      if (t) paragraphs.push(t);
    }
  }
  var prevM = html.match(new RegExp('href="(?:https://www\\.yuwanbook\\.org)?/yuwan/' + bookId + '/(\\d+)\\.html"[^>]*>(?:<[^>]+>)*\\s*上一章'));
  var nextM = html.match(new RegExp('href="(?:https://www\\.yuwanbook\\.org)?/yuwan/' + bookId + '/(\\d+)\\.html"[^>]*>(?:<[^>]+>)*\\s*下一章'));
  var index = 0, total = chapters.length;
  for (var i = 0; i < chapters.length; i++) {
    if (chapters[i].id === cid) { index = i; break; }
  }
  if (!prevM && index > 0 && chapters[index] && chapters[index].id === cid) prevM = [null, chapters[index - 1].id];
  if (!nextM && chapters[index] && chapters[index].id === cid && index + 1 < chapters.length) nextM = [null, chapters[index + 1].id];
  var needLogin = /登录后(才可|可以|才能)?(阅读|查看)/.test(stripTags(html));
  var locked = paragraphs.length === 0;
  var out = {
    book_id: String(bookId), item_id: encChapterId(bookId, cid),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    paragraphs: locked ? [] : paragraphs,
    index: index, total: total,
    prev_id: prevM ? encChapterId(bookId, prevM[1]) : "",
    next_id: nextM ? encChapterId(bookId, nextM[1]) : ""
  };
  if (locked) {
    out.locked = true;
    out.notice = needLogin
      ? "该章节需登录欲晚书屋后阅读，请在原站登录后查看。"
      : "该章节暂无正文，请在欲晚书屋原站查看。";
  }
  return out;
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

export { homeFeed, browseCatalog, detail, episodes, readChapter, saveChapterProgress };
