// 耽美小说网 (www.blxsw.cc) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed (EmpireCMS layout): categories /{slug}/ paged by /{slug}/index_{n}.html;
// book page /{slug}/{id}.html holds intro + full text split into pages
// /{slug}/{id}_{n}.html (n starting at 1 for page 2), body in <td id="text"> with <p> paragraphs;
// search POST /e/search/index.php (keyboard/show=title/tempid=1/tbname=article).
// No covers on this site.
"use strict";

var FALLBACK_BASE = "https://www.blxsw.cc";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
var CATS = {
  xiandaidushi: "现代都市", gudaijiakong: "古代架空", chuanyuechongsheng: "穿越重生",
  xuanhuanlingyi: "玄幻灵异", tuilixuanyi: "推理悬疑", wangyoujingji: "网游竞技",
  BLtongren: "BL同人", GLbaihe: "GL百合", wucpxiang: "无CP向",
  bztuijian: "本站推荐", bzremen: "总排行榜", bzremenweek: "周排行榜", bzremenmonth: "月排行榜"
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

// Book links look like <a href="/{slug}/{id}.html" title="{title} - {author}">{title}</a>
// or in category lists followed by 作者：{author} {date}.
function parseCards(html) {
  var cards = [], seen = {};
  var re = /<a[^>]+href="\/(xiandaidushi|gudaijiakong|chuanyuechongsheng|xuanhuanlingyi|tuilixuanyi|wangyoujingji|BLtongren|GLbaihe|wucpxiang)\/(\d+)\.html"([^>]*)>([\s\S]*?)<\/a>((?:(?!<a )[\s\S]){0,160})/g, m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1], bid = m[2], attrs = m[3], inner = m[4], tail = m[5] || "";
    var id = slug + "/" + bid;
    if (seen[id]) continue;
    var title = stripTags(inner).replace(/^·\s*/, "").replace(/^\[[^\]]+\]\s*/, "")
      .replace(/\s*作者[:：].*$/, "").trim();
    if (!title || title.length > 80) continue;
    var author = "";
    var tm = attrs.match(/title="([^"]+)"/);
    if (tm) {
      var t = decodeEntities(tm[1]);
      var dash = t.lastIndexOf(" - ");
      if (dash > 0) { author = t.slice(dash + 3).trim(); if (!title) title = t.slice(0, dash).trim(); }
    }
    if (!author) {
      var sm = tail.match(/<span[^>]*>([^<]+)<\/span>/);
      if (sm && stripTags(sm[1]).length <= 20) author = stripTags(sm[1]);
    }
    if (!author) {
      var am = (stripTags(inner) + " " + stripTags(tail)).match(/作者[:：]\s*([^\s]+)/);
      if (am) author = am[1];
    }
    seen[id] = 1;
    cards.push({
      id: id, title: title,
      remarks: author,
      meta_items: author ? [author] : [],
      genres: CATS[slug] ? [CATS[slug]] : [],
      description: ""
    });
  }
  return cards;
}

// 首页按站点区块拆 shelf: <table class="title">...<strong>区块名</strong> 后跟该区书目
function parseHomeSections(html) {
  var chunks = String(html).split(/<table class="title[^"]*"/);
  var sections = [], seenTitle = {};
  for (var i = 1; i < chunks.length; i++) {
    var m = chunks[i].match(/<strong>([\s\S]*?)<\/strong>/);
    var title = m ? stripTags(m[1]) : "";
    if (!title || title === "友情链接" || seenTitle[title]) continue;
    var cards = parseCards(chunks[i]).slice(0, 18);
    if (!cards.length) continue;
    seenTitle[title] = 1;
    sections.push({ id: "home_" + sections.length, title: title, cards: cards });
  }
  return sections;
}

async function homeFeed(cursor) {
  var html = await fetchText(base() + "/");
  var sections = parseHomeSections(html);
  if (sections.length < 2) {
    var cards = parseCards(html);
    sections = cards.length ? [{ id: "latest", title: "最新推荐", cards: cards.slice(0, 40) }] : [];
  }
  // 周榜/月榜进 shelf (频道不加, 搜索不动)
  var rankShelves = [["bzremenweek", "周排行榜"], ["bzremenmonth", "月排行榜"]];
  for (var r = 0; r < rankShelves.length; r++) {
    try {
      var rhtml = await fetchText(base() + "/" + rankShelves[r][0] + "/");
      var rcards = parseCards(rhtml).slice(0, 18);
      if (rcards.length) sections.push({ id: rankShelves[r][0], title: rankShelves[r][1], cards: rcards });
    } catch (e) {}
  }
  return { sections: sections, next_cursor: '', has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    var body = "keyboard=" + encodeURIComponent(q.query) + "&show=title&tempid=1&tbname=article";
    var html;
    try {
      html = await fetchText(base() + "/e/search/index.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body
      });
    } catch (e) {
      html = await fetchText(base() + "/e/search/index.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body
      });
    }
    if (/搜索被攻击|暂时关闭/.test(html)) throw new Error("站点搜索暂时关闭，请稍后再试");
    return { cards: parseCards(html), page: page, has_more: false };
  }
  var kind = CATS[q.kind] ? q.kind : "chuanyuechongsheng";
  var url = page <= 1 ? base() + "/" + kind + "/" : base() + "/" + kind + "/index_" + (page - 1) + ".html";
  var html2 = await fetchText(url);
  var cards = parseCards(html2);
  var hasMore = html2.indexOf("/" + kind + "/index_" + page + ".html") >= 0;
  return { cards: cards, page: page, has_more: hasMore };
}

function bookUrl(id, pageIdx) {
  var parts = String(id).split("/");
  var slug = parts[0], bid = parts[1];
  if (!pageIdx) return base() + "/" + slug + "/" + bid + ".html";
  return base() + "/" + slug + "/" + bid + "_" + pageIdx + ".html";
}
function parseBodyParagraphs(html) {
  var m = html.match(/<td id="text">([\s\S]*?)<\/td>/);
  var seg = m ? m[1] : html;
  seg = seg.replace(/<script[\s\S]*?<\/script>/gi, " ");
  var paras = [];
  var re = /<p[^>]*>([\s\S]*?)<\/p>/gi, pm;
  while ((pm = re.exec(seg)) !== null) {
    var t = stripTags(pm[1]);
    if (t && t.length > 1 && !/本站推荐[\s\S]*总排行榜/.test(t) && !/^(本站推荐|总排行榜|周排行榜|月排行榜|热门小说)$/.test(t)) paras.push(t);
  }
  if (!paras.length) {
    paras = stripTags(seg).split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
  }
  return paras;
}
function totalPages(html, id) {
  var bid = String(id).split("/")[1];
  var re = new RegExp("/" + bid + "_(\\d+)\\.html", "g"), m, max = 0;
  while ((m = re.exec(html)) !== null) max = Math.max(max, parseInt(m[1], 10));
  return max + 1; // base page + _1.._max
}

async function detail(id) {
  id = parseChapterArgs(id).bookId;
  var html = await fetchText(bookUrl(id, 0));
  var titleM = html.match(/<title>([^(<]+)\(([^)]+)\)全文免费阅读/);
  var slug = String(id).split("/")[0];
  var statusM = html.match(/状态[:：]\s*([^<\s&]+)/);
  var paras = parseBodyParagraphs(html);
  var startAt = 0;
  for (var pi = 0; pi < Math.min(paras.length, 6); pi++) {
    if (/^简介[:：]?$/.test(paras[pi]) || /^《[^》]+》作者/.test(paras[pi])) { startAt = pi; break; }
  }
  var descParas = paras.slice(startAt, startAt + 10).join("\n");
  if (descParas.length > 800) descParas = descParas.slice(0, 800);
  var card = {
    id: String(id),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    remarks: titleM ? decodeEntities(titleM[2]).trim() : "",
    meta_items: titleM ? [decodeEntities(titleM[2]).trim()] : [],
    genres: CATS[slug] ? [CATS[slug]] : [],
    description: descParas
  };
  // 内容标签 + 当前被收藏数 (详情页正文/信息区)
  var flat = paras.join("\n") + "\n" + stripTags(html);
  var contentTags = [];
  var tagM = flat.match(/内容标签[:：]\s*([^\n]+)/);
  if (tagM) {
    var tagStr = tagM[1].split(/搜索关键字|主角视角|一句话简介|其它[:：]|立意[:：]/)[0];
    contentTags = tagStr.split(/[\s、,，/]+/).map(function (t) { return t.trim(); })
      .filter(function (t) { return t && t.length <= 12; }).slice(0, 8);
  }
  var favM = flat.match(/当前被收藏数[:：]\s*([\d,]+)/);
  var fav = favM ? favM[1] : "";
  var status = statusM ? stripTags(statusM[1]) : "";
  if (contentTags.length) card.genres = card.genres.concat(contentTags);
  var meta = card.meta_items.slice();
  if (status) meta.push(status);
  if (fav) meta.push("收藏" + fav);
  card.meta_items = meta;
  card.remarks = meta.join(" · ");
  var tags = [];
  if (CATS[slug]) tags.push({ label: CATS[slug] });
  if (status) tags.push({ label: status });
  contentTags.forEach(function (t) { tags.push({ label: t }); });
  if (fav) tags.push({ label: "收藏" + fav });
  return { card: card, description: descParas, total_episode_count: totalPages(html, id), tags: tags };
}

async function episodes(id, offset, limit) {
  id = parseChapterArgs(id).bookId;
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var html = await fetchText(bookUrl(id, 0));
  var total = totalPages(html, id);
  var eps = [];
  for (var i = offset; i < Math.min(total, offset + limit); i++) {
    eps.push({
      id: encChapterId(id, i), number: i + 1,
      title: i === 0 ? "简介与正文（一）" : "正文（" + (i + 1) + "）",
      token: encChapterId(id, i)
    });
  }
  return { episodes: eps, offset: offset, limit: limit, total_count: total, has_more: offset + limit < total };
}

async function readChapter(bookId, itemId) {
  var args = parseChapterArgs(bookId, itemId);
  bookId = args.bookId;
  var idx = args.chapterId === "" ? 0 : parseInt(args.chapterId, 10);
  if (!(idx >= 0)) idx = 0;
  idx = Math.floor(idx);
  var html = await fetchText(bookUrl(bookId, idx));
  var paras = parseBodyParagraphs(html);
  var total = totalPages(html, bookId);
  if (total <= idx) total = idx + 1;
  var titleM = html.match(/<title>([^(<]+)\(/);
  return {
    book_id: String(bookId), item_id: encChapterId(bookId, idx),
    title: (titleM ? decodeEntities(titleM[1]).trim() : "") + " · 第" + (idx + 1) + "部分",
    paragraphs: paras,
    index: idx, total: total,
    prev_id: idx > 0 ? encChapterId(bookId, idx - 1) : "",
    next_id: idx + 1 < total ? encChapterId(bookId, idx + 1) : ""
  };
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

export { homeFeed, browseCatalog, detail, episodes, readChapter, saveChapterProgress };
