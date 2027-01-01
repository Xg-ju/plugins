// 海棠文学 (www.haitang30.com) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed: pages are GBK-encoded with no charset header -> decode via TextDecoder("gbk").
//   home / thumbnail cards /book/{id}.html (cover img.haitang30.com/image/..)
//   categories /list/{n}.html paged /list/{n}/{page}.html (n=1..11)
//   detail /book/{id}.html: meta + chapter links /book/{id}/{chapterId}.html
//     (latest-chapters block repeats at top/bottom; dedup + sort by chapter id = reading order)
//   chapter body in #htmlContent split by <br>, prev/next chapter links beside it
//   search POST /modules/article/search.php with GBK-encoded searchkey
//     (UTF-8 keywords return an empty shell; GBK bytes are required)
"use strict";

var FALLBACK_BASE = "https://www.haitang30.com";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
var CATS = {
  "1": "玄幻奇幻", "2": "武侠仙侠", "3": "都市言情", "4": "科幻网游", "5": "惊悚悬疑",
  "6": "耽美同人", "7": "穿越架空", "8": "高辣浓情", "9": "禁忌百合", "10": "精品文学", "11": "恐怖灵异"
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
async function fetchGbk(url, opts) {
  opts = opts || {};
  opts.headers = Object.assign({ "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", "Referer": base() + "/" }, opts.headers || {});
  var res = await fetchWithRetry(url, opts);
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  var buf = await res.arrayBuffer();
  return new TextDecoder("gbk").decode(buf);
}

// Build a char -> GBK byte-pair map by decoding every valid pair once
// (TextDecoder can decode GBK but nothing here can encode it).
var gbkMap = null;
function gbkEncode(str) {
  if (!gbkMap) {
    gbkMap = {};
    var bytes = [];
    for (var hi = 0x81; hi <= 0xfe; hi++) {
      for (var lo = 0x40; lo <= 0xfe; lo++) {
        if (lo === 0x7f) continue;
        bytes.push(hi, lo);
      }
    }
    var decoded = new TextDecoder("gbk").decode(new Uint8Array(bytes));
    var idx = 0;
    for (var h = 0x81; h <= 0xfe; h++) {
      for (var l = 0x40; l <= 0xfe; l++) {
        if (l === 0x7f) continue;
        var ch = decoded.charAt(idx++);
        if (ch && ch !== "�" && !gbkMap[ch]) gbkMap[ch] = [h, l];
      }
    }
  }
  var out = "";
  for (var i = 0; i < str.length; i++) {
    var c = str.charAt(i);
    var code = str.charCodeAt(i);
    if (code < 0x80) {
      out += /[A-Za-z0-9\-_.~]/.test(c) ? c : "%" + code.toString(16).toUpperCase();
    } else if (gbkMap[c]) {
      out += "%" + gbkMap[c][0].toString(16).toUpperCase() + "%" + gbkMap[c][1].toString(16).toUpperCase();
    } else {
      out += encodeURIComponent(c);
    }
  }
  return out;
}

// Cards: thumbnail anchors (home) and list anchors with <small>/ author</small> (category/search).
function parseCards(html) {
  var cards = [], seen = {};
  var re = /<a[^>]+href="(?:https:\/\/www\.haitang30\.com)?\/book\/(\d+)\.html"([^>]*)>([\s\S]*?)<\/a>([\s\S]{0,160}?)(?=<a |<li|<\/li|$)/g, m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1], attrs = m[2], inner = m[3], tail = m[4] || "";
    if (seen[id]) continue;
    var title = "";
    var tm = attrs.match(/title="([^"]+)"/);
    if (tm) title = decodeEntities(tm[1]).trim();
    if (!title) {
      var strong = inner.match(/<strong>([\s\S]*?)<\/strong>/);
      title = stripTags(strong ? strong[1] : inner);
    }
    if (!title || title.length > 90) continue;
    var author = "";
    var am = stripTags(inner).match(/([^\s]+)\s*\/\s*著/) || stripTags(tail).match(/\/\s*([^\s]+)/) ||
             stripTags(tail).match(/作者[:：]\s*([^\s]+)/);
    if (am) author = am[1];
    var imgM = inner.match(/<img[^>]+src="([^"]+)"/);
    seen[id] = 1;
    var card = {
      id: id, title: title,
      remarks: author,
      meta_items: author ? [author] : [],
      genres: [],
      description: ""
    };
    if (imgM && imgM[1].indexOf("nocover") < 0) {
      card.poster_url = imgM[1].indexOf("http") === 0 ? imgM[1] : base() + imgM[1];
    }
    cards.push(card);
  }
  return cards;
}

async function homeFeed(cursor) {
  var html = await fetchGbk(base() + "/");
  var cards = parseCards(html);
  return {
    sections: cards.length ? [{ id: "recommend", title: "本站推荐", cards: cards.slice(0, 40) }] : [],
    next_cursor: null, has_more: false
  };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    var body = "searchkey=" + gbkEncode(q.query) + "&searchtype=articlename";
    var html = await fetchGbk(base() + "/modules/article/search.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body
    });
    return { cards: parseCards(html), page: page, has_more: false };
  }
  var kind = CATS[q.kind] ? q.kind : "6";
  var url = page <= 1 ? base() + "/list/" + kind + ".html" : base() + "/list/" + kind + "/" + page + ".html";
  var html2 = await fetchGbk(url);
  var cards = parseCards(html2);
  cards.forEach(function (c) { c.genres = [CATS[kind]]; });
  var hasMore = html2.indexOf("/list/" + kind + "/" + (page + 1) + ".html") >= 0;
  return { cards: cards, page: page, has_more: hasMore };
}

function parseChapters(html, bookId) {
  var seen = {}, list = [];
  var re = new RegExp('<a[^>]+href="(?:https://www\\.haitang30\\.com)?/book/' + bookId + '/(\\d+)\\.html"[^>]*>([\\s\\S]*?)</a>', "g"), m;
  while ((m = re.exec(html)) !== null) {
    var cid = m[1];
    if (seen[cid]) continue;
    var title = stripTags(m[2]);
    if (!title) continue;
    seen[cid] = 1;
    list.push({ id: cid, title: title });
  }
  list.sort(function (a, b) { return parseInt(a.id, 10) - parseInt(b.id, 10); });
  return list;
}

async function detail(id) {
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(id) + ".html");
  var titleM = html.match(/<title>([^(<]+)\(([^)]+)\)最新章节/);
  var text = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, " "));
  var catM = text.match(new RegExp((titleM ? titleM[2] : "") + "\\s+(\\S+)\\s+字数"));
  var statusM = text.match(/(连载中|已完结|完结)/);
  var chapters = parseChapters(html, id);
  // description: the intro paragraph sits before the chapter list; take the
  // longest early chunk that is not navigation.
  var desc = "";
  var metaM = html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
  if (metaM) desc = decodeEntities(metaM[1]).trim();
  if (!desc || desc.length < 30) {
    var chunks = text.split("\n").filter(function (s) { return s.length > 50; });
    if (chunks.length) desc = chunks[0];
  }
  var imgM = html.match(/<img[^>]+src="(https:\/\/img\.haitang30\.com\/[^"]+)"/);
  var card = {
    id: String(id),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    remarks: titleM ? decodeEntities(titleM[2]).trim() : "",
    meta_items: titleM ? [decodeEntities(titleM[2]).trim()] : [],
    genres: catM ? [catM[1]] : [],
    description: desc
  };
  if (imgM) card.poster_url = imgM[1];
  var tags = [];
  if (catM) tags.push({ label: catM[1] });
  if (statusM) tags.push({ label: statusM[1] });
  return { card: card, description: desc, total_episode_count: chapters.length, tags: tags };
}

async function episodes(id, offset, limit) {
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(id) + ".html");
  var chapters = parseChapters(html, id);
  var eps = chapters.slice(offset, offset + limit).map(function (ch, i) {
    return { id: ch.id, number: offset + i + 1, title: ch.title, token: ch.id };
  });
  return { episodes: eps, offset: offset, limit: limit, total_count: chapters.length, has_more: offset + limit < chapters.length };
}

async function readChapter(bookId, itemId) {
  var cid = String(itemId);
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(bookId) + "/" + encodeURIComponent(cid) + ".html");
  var titleM = html.match(/<h1 class="readTitle">([\s\S]*?)<\/h1>/);
  var bodyM = html.match(/<div class="panel-body" id="htmlContent">([\s\S]*?)<\/div>/);
  var paragraphs = [];
  if (bodyM) {
    paragraphs = bodyM[1].replace(/<script[\s\S]*?<\/script>/gi, " ")
      .split(/<br\s*\/?>/i)
      .map(function (p) { return stripTags(p); })
      .filter(function (p) { return p.length > 0; });
  }
  var prevM = html.match(/href="(\d+)\.html"[^>]*>\s*上一章/);
  var nextM = html.match(/href="(\d+)\.html"[^>]*>\s*下一章/);
  var index = 0, total = 0;
  try {
    var listHtml = await fetchGbk(base() + "/book/" + encodeURIComponent(bookId) + ".html");
    var chapters = parseChapters(listHtml, bookId);
    total = chapters.length;
    for (var i = 0; i < chapters.length; i++) {
      if (chapters[i].id === cid) { index = i; break; }
    }
  } catch (e) {}
  var locked = paragraphs.length === 0;
  var out = {
    book_id: String(bookId), item_id: cid,
    title: titleM ? stripTags(titleM[1]) : "",
    paragraphs: locked ? [] : paragraphs,
    index: index, total: total,
    prev_id: prevM && prevM[1] !== "0" ? prevM[1] : null,
    next_id: nextM && nextM[1] !== "0" ? nextM[1] : null
  };
  if (locked) {
    out.locked = true;
    out.notice = "该章节暂无正文或需登录海棠文学后阅读，请在原站查看。";
  }
  return out;
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

var __plugin = {
  homeFeed: homeFeed, browseCatalog: browseCatalog, detail: detail,
  episodes: episodes, readChapter: readChapter, saveChapterProgress: saveChapterProgress
};
if (typeof module !== "undefined" && module && module.exports) module.exports = __plugin;
if (typeof globalThis !== "undefined") {
  globalThis.homeFeed = homeFeed;
  globalThis.browseCatalog = browseCatalog;
  globalThis.detail = detail;
  globalThis.episodes = episodes;
  globalThis.readChapter = readChapter;
  globalThis.saveChapterProgress = saveChapterProgress;
}
