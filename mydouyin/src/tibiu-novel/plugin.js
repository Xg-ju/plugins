// TIBIU小说在线 (www.tibiu.net) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed (Next.js SSR, data embedded as escaped JSON in RSC payload):
//   /novel lists works as {"semanticWork":true,"id":..,"title":..,"contentKind":"novel",
//     "audience":"bl|gl|bg|general","author":..,"tags":[..],"cover":..,"summary":..,"chapterCount":..}
//   /artwork/search?key={kw} same work objects (comic+novel mixed, filter contentKind)
//   /artwork/{id} detail: "detail":{...,"title":..,"description":..} plus chapterPage.units
//     (first 60 units only, chapterTotal gives the full count; further units are
//      reachable by following next_unit_id from /reader/{unitId} pages)
//   /reader/{unitId}: "content":{"chapter":{id,title},"paragraphs":[...]},
//     "next_unit_id"/"prev_unit_id", "paywall":{unlocked,...}, access{login_required,...}
"use strict";

var FALLBACK_BASE = "https://www.tibiu.net";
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
// RSC payload escapes quotes as \" inside script strings; unescape one level so
// plain JSON-ish regexes can run. \uXXXX sequences are handled by jsonStr below.
function unescapeRsc(html) {
  return String(html).replace(/\\"/g, '"').replace(/\\\//g, "/");
}
function jsonStr(s) {
  if (s == null) return "";
  try { return JSON.parse('"' + String(s).replace(/"/g, '\\"') + '"'); }
  catch (e) { return String(s); }
}
function fieldStr(seg, name) {
  var m = seg.match(new RegExp('"' + name + '":"((?:[^"\\\\]|\\\\.)*)"'));
  return m ? jsonStr(m[1]) : "";
}
function fieldNum(seg, name) {
  var m = seg.match(new RegExp('"' + name + '":(\\d+)'));
  return m ? parseInt(m[1], 10) : 0;
}

function parseWorks(html) {
  var t = unescapeRsc(html);
  var cards = [], seen = {};
  var re = /\{"semanticWork":true,"id":(\d+),/g, m;
  while ((m = re.exec(t)) !== null) {
    var seg = t.slice(m.index, m.index + 2600);
    if (fieldStr(seg, "contentKind") !== "novel") continue;
    var id = m[1];
    if (seen[id]) continue;
    seen[id] = 1;
    var tags = [];
    var tagM = seg.match(/"tags":\[([^\]]*)\]/);
    if (tagM) {
      var tre = /"((?:[^"\\]|\\.)*)"/g, tm;
      while ((tm = tre.exec(tagM[1])) !== null) tags.push(jsonStr(tm[1]));
    }
    var author = fieldStr(seg, "author");
    var status = fieldStr(seg, "seriesStatus");
    var chapterCount = fieldNum(seg, "chapterCount");
    var remarks = author;
    if (status) remarks += (remarks ? " · " : "") + status;
    if (chapterCount) remarks += (remarks ? " · " : "") + "共" + chapterCount + "章";
    var card = {
      id: id,
      title: fieldStr(seg, "title"),
      remarks: remarks,
      meta_items: author ? [author] : [],
      genres: tags,
      description: fieldStr(seg, "summary"),
      _audience: fieldStr(seg, "audience")
    };
    var cover = fieldStr(seg, "cover");
    if (cover) card.poster_url = cover;
    if (card.title) cards.push(card);
  }
  return cards;
}
function publicCard(c) {
  var out = {};
  for (var k in c) if (k.charAt(0) !== "_") out[k] = c[k];
  return out;
}

async function homeFeed(cursor) {
  var html = await fetchText(base() + "/novel");
  var cards = parseWorks(html).map(publicCard);
  return {
    sections: cards.length ? [{ id: "recommend", title: "编辑推荐", cards: cards }] : [],
    next_cursor: '', has_more: false
  };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    var html = await fetchText(base() + "/artwork/search?key=" + encodeURIComponent(q.query));
    return { cards: parseWorks(html).map(publicCard), page: page, has_more: false };
  }
  var kind = q.kind || "home";
  var all = parseWorks(await fetchText(base() + "/novel"));
  var filtered = kind === "home" || kind === "all"
    ? all
    : all.filter(function (c) { return c._audience === kind; });
  return { cards: filtered.map(publicCard), page: page, has_more: false };
}

// Detail page: first 60 chapter units + chapterTotal.
function parseDetailUnits(html) {
  var t = unescapeRsc(html);
  var units = [], seen = {};
  var re = /\{"id":(\d+),"key":"chapter-unit-\d+","orderKey":\[(\d+),\d+\],"chapterSetId":\d+,"title":"((?:[^"\\]|\\.)*)","subtitle":"(?:[^"\\]|\\.)*","href":"\/reader\/\d+","access":\{"kind":"([^"]+)"/g, m;
  while ((m = re.exec(t)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    units.push({ id: m[1], number: parseInt(m[2], 10), title: jsonStr(m[3]), accessKind: m[4] });
  }
  units.sort(function (a, b) { return a.number - b.number; });
  var totalM = t.match(/"chapterTotal":(\d+)/) || t.match(/"totalItems":(\d+)/);
  return { units: units, total: totalM ? parseInt(totalM[1], 10) : units.length };
}

async function detail(id) {
  id = parseChapterArgs(id).bookId;
  var html = await fetchText(base() + "/artwork/" + encodeURIComponent(id));
  var t = unescapeRsc(html);
  var seg = "";
  var di = t.indexOf('"detail":{');
  if (di >= 0) seg = t.slice(di, di + 6000);
  var title = fieldStr(seg, "title");
  var desc = fieldStr(seg, "description");
  if (!title) {
    var tm = html.match(/<title>([^<|]+)\|/);
    title = tm ? tm[1].trim() : "";
  }
  // author/tags/cover come from the work object for this id when present
  var works = parseWorks(html);
  var mine = null;
  for (var i = 0; i < works.length; i++) if (works[i].id === String(id)) mine = works[i];
  var du = parseDetailUnits(html);
  var card = mine ? publicCard(mine) : {
    id: String(id), title: title, remarks: "", meta_items: [], genres: [], description: desc
  };
  if (!card.description && desc) card.description = desc;
  if (!card.title && title) card.title = title;
  if (!card.remarks) {
    var creatorM = t.match(/artwork-summary__creator-name[^}]*"children":"((?:[^"\\]|\\.)*)"/);
    if (creatorM) {
      card.remarks = jsonStr(creatorM[1]);
      card.meta_items = [card.remarks];
    }
  }
  if (!card.genres || !card.genres.length) {
    var tagSeg = t.match(/"tags":\[([^\]]*)\]/);
    if (tagSeg) {
      var genres = [], tre2 = /"label":"((?:[^"\\]|\\.)*)"/g, tm2;
      while ((tm2 = tre2.exec(tagSeg[1])) !== null) genres.push(jsonStr(tm2[1]));
      if (!genres.length) {
        var tre3 = /"((?:[^"\\]|\\.)*)"/g;
        while ((tm2 = tre3.exec(tagSeg[1])) !== null) genres.push(jsonStr(tm2[1]));
      }
      card.genres = genres;
    }
  }
  var tags = (card.genres || []).map(function (g) { return { label: g }; });
  return { card: card, description: card.description || desc, total_episode_count: du.total, tags: tags };
}

function kvGet(key) {
  try {
    if (typeof host !== "undefined" && host && host.kvGet) return host.kvGet(key);
  } catch (e) {}
  return null;
}
function kvSet(key, val) {
  try {
    if (typeof host !== "undefined" && host && host.kvSet) host.kvSet(key, val);
  } catch (e) {}
}

// Units beyond the first 60: follow next_unit_id through reader pages,
// caching the grown list in kv. Capped per call to bound requests.
async function extendUnits(bookId, units, total, wantCount) {
  var cacheKey = "tibiu-units-" + bookId;
  var cached = kvGet(cacheKey);
  if (cached) {
    try {
      var parsed = JSON.parse(cached);
      if (parsed && parsed.length > units.length) units = parsed;
    } catch (e) {}
  }
  var guard = 0;
  while (units.length < Math.min(wantCount, total) && guard < 60) {
    guard++;
    var last = units[units.length - 1];
    var html = await fetchText(base() + "/reader/" + last.id);
    var t = unescapeRsc(html);
    var nextM = t.match(/"next_unit_id":(\d+)/);
    if (!nextM || nextM[1] === "0") break;
    // title of the next unit is not on this page; fetch happens next loop or
    // when read, so store a placeholder number title and refine on read.
    units.push({ id: nextM[1], number: last.number + 1, title: "第" + (last.number + 1) + "章", accessKind: "" });
  }
  kvSet(cacheKey, JSON.stringify(units));
  return units;
}

async function episodes(id, offset, limit) {
  id = parseChapterArgs(id).bookId;
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var html = await fetchText(base() + "/artwork/" + encodeURIComponent(id));
  var du = parseDetailUnits(html);
  var units = du.units;
  if (offset + limit > units.length && units.length < du.total) {
    units = await extendUnits(id, units, du.total, offset + limit);
  }
  var eps = units.slice(offset, offset + limit).map(function (u) {
    return {
      id: encChapterId(id, u.id), number: u.number,
      title: u.title + (u.accessKind && u.accessKind !== "free" ? "（" + u.accessKind + "）" : ""),
      token: encChapterId(id, u.id)
    };
  });
  return {
    episodes: eps, offset: offset, limit: limit,
    total_count: du.total,
    has_more: offset + eps.length < du.total
  };
}

function parseParagraphs(t) {
  var i = t.indexOf('"paragraphs":[');
  if (i < 0) return [];
  var j = i + '"paragraphs":['.length;
  var paras = [], cur = "", inStr = false, esc = false;
  for (var k = j; k < t.length; k++) {
    var ch = t.charAt(k);
    if (inStr) {
      if (esc) { cur += "\\" + ch; esc = false; }
      else if (ch === "\\") esc = true;
      else if (ch === '"') { paras.push(jsonStr(cur)); cur = ""; inStr = false; }
      else cur += ch;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === "]") break;
    }
  }
  return paras.filter(function (p) { return p && p.trim(); });
}

async function readChapter(bookId, itemId) {
  var args = parseChapterArgs(bookId, itemId);
  bookId = args.bookId;
  var unitId = args.chapterId;
  var total = 0;
  if (!unitId) {
    var du = parseDetailUnits(await fetchText(base() + "/artwork/" + encodeURIComponent(bookId)));
    if (!du.units.length) throw new Error("暂无章节");
    unitId = du.units[0].id;
    total = du.total;
  }
  var html = await fetchText(base() + "/reader/" + encodeURIComponent(unitId));
  var t = unescapeRsc(html);
  var chapterM = t.match(/"content":\{"chapter":\{"id":\d+,"title":"((?:[^"\\]|\\.)*)"\}/);
  var title = chapterM ? jsonStr(chapterM[1]) : "";
  var paras = parseParagraphs(t);
  var nextM = t.match(/"next_unit_id":(\d+)/);
  var prevM = t.match(/"prev_unit_id":(\d+)/);
  var paywallM = t.match(/"paywall":\{([^}]*)\}/);
  var loginRequired = /"login_required":true/.test(t);
  var unlocked = paywallM ? /"unlocked":true/.test(paywallM[1]) : paras.length > 0;
  var locked = paras.length === 0 || !unlocked || loginRequired;
  var numM = title.match(/第\s*(\d+)\s*章/);
  var out = {
    book_id: String(bookId), item_id: encChapterId(bookId, unitId), title: title,
    paragraphs: locked ? [] : paras,
    index: numM ? parseInt(numM[1], 10) - 1 : 0,
    total: total,
    prev_id: prevM && prevM[1] !== "0" ? encChapterId(bookId, prevM[1]) : "",
    next_id: nextM && nextM[1] !== "0" ? encChapterId(bookId, nextM[1]) : ""
  };
  if (locked) {
    out.locked = true;
    out.notice = loginRequired
      ? "该章节需登录 TIBIU 后阅读，请在原站登录后查看。"
      : "该章节为付费章节，请在 TIBIU 原站解锁后阅读。";
  }
  return out;
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

export { homeFeed, browseCatalog, detail, episodes, readChapter, saveChapterProgress };
