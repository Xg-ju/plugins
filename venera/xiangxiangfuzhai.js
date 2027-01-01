// 香香腐宅 BoyLove · Venera 漫画源
// 由 HGhubX 漫画源 com.idj.boylove 1.0.7 转换，接口与解析逻辑与原源一致：
//   分类 GET /home/api/cate/tp/{地区}-{题材tag}-{进度}-{排序}-{页}-{类型}-1-{付费}?mt=0
//   目录 GET /home/api/chapter_list/tp/{漫画id}
//   搜索 GET /home/api/searchk?keyword=&type=1&pageNo=
//   详情 GET /home/book/index/id/{漫画id}（HTML）
//   阅读 GET /home/book/capter/id/{章节id}（图片在 HTML 里，img[data-original]）
// 域名常换：boylove.cc 为现主域，fuloveboy6.com / takufu.net / l04lov.com
// 目前 301 到 boylove.cc，仍按 主域 → 备用域 顺序自动回退。无需登录。

class XiangXiangFuZhai extends ComicSource {
    name = "香香腐宅"

    key = "xiangxiangfuzhai"

    version = "1.0.0"

    minAppVersion = "1.0.5"

    // 更新链接（暂无托管地址，留空；手动导入新版文件即可更新）
    url = "https://raw.githubusercontent.com/Xg-ju/plugins/main/venera/xiangxiangfuzhai.js"

    hosts = [
        "https://boylove.cc",
        "https://fuloveboy6.com",
        "https://takufu.net",
        "https://l04lov.com",
    ]

    imgHost = "https://img.boylove.cc"

    ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

    // 上次连通的域名下标，下次优先用它
    hostIndex = 0

    // 接口原文缓存 2 分钟：切分类/返回详情不重复请求
    cache = new Map()

    clean(s) {
        return String(s == null ? "" : s)
            .replace(/<[^>]*>/g, " ")
            .replace(/&nbsp;/gi, " ")
            .replace(/&quot;/gi, '"')
            .replace(/&#39;|&apos;/g, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&amp;/gi, "&")
            .replace(/[\s　]+/g, " ")
            .trim()
    }

    imgUrl(u) {
        const s = String(u || "").trim()
        if (!s) return ""
        if (/^\/\//.test(s)) return "https:" + s
        if (/^https?:\/\//i.test(s)) return s.replace(/^http:\/\//i, "https://")
        // 站点有把图片写成「img.boylove.cc/...」不带协议的情况
        if (/^(img\.|[a-z0-9-]+\.(boylove\.cc|fuloveboy6\.com))/i.test(s)) return "https://" + s
        if (s.charAt(0) === "/") return this.imgHost + s
        return this.imgHost + "/" + s
    }

    async request(path) {
        const hit = this.cache.get(path)
        if (hit && Date.now() - hit.t < 120000) return hit.txt

        let lastErr = null
        let all404 = true
        for (let i = 0; i < this.hosts.length; i++) {
            const idx = (this.hostIndex + i) % this.hosts.length
            const base = this.hosts[idx]
            try {
                const res = await Network.get(base + path, {
                    "User-Agent": this.ua,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "zh-CN,zh;q=0.9",
                    "Referer": base + "/",
                })
                if (res.status !== 200) {
                    if (res.status !== 404) all404 = false
                    throw "HTTP " + res.status
                }
                all404 = false
                const txt = String(res.body || "").replace(/^﻿/, "").trim()
                if (!txt) throw "空响应"
                this.hostIndex = idx
                this.cache.set(path, { t: Date.now(), txt: txt })
                if (this.cache.size > 24) {
                    this.cache.delete(this.cache.keys().next().value)
                }
                return txt
            } catch (e) {
                lastErr = e
            }
        }
        if (all404) throw "页面不存在，链接可能失效或已下架"
        throw "站点连不上（主域和备用域都失败）：" + (lastErr || "")
    }

    async getJson(path) {
        const txt = await this.request(path)
        try {
            return JSON.parse(txt)
        } catch (e) {
            throw "站点接口返回的不是 JSON，可能改版或正在维护"
        }
    }

    parseComic(x) {
        if (!x || x.id == null) return null
        const title = this.clean(x.title || x.name)
        if (!title) return null
        const last = this.clean(x.last_chapter_title || "")
        let remarks = ""
        if (String(x.mhstatus) === "1") remarks = "完结"
        else if (last) remarks = last.indexOf("更新") >= 0 ? last : "更新至" + last
        else remarks = "连载中"
        return new Comic({
            id: String(x.id),
            title: title,
            subTitle: this.clean(x.auther || x.author || ""),
            cover: this.imgUrl(x.image || x.cover),
            description: remarks,
        })
    }

    parseComics(list) {
        const out = []
        const seen = {}
        ;(Array.isArray(list) ? list : []).forEach((x) => {
            const it = this.parseComic(x)
            if (!it || seen[it.id]) return
            seen[it.id] = 1
            out.push(it)
        })
        return out
    }

    // tp 串：地区 cate(0全部 1韩 2日 3国 4台) - 题材 tag(0全部 或 中文标签) -
    //        进度 done(0连载 1完结 2全部) - 排序 order(1最新 2人气) - 页 -
    //        类型 type(0全部 1清水 2有肉) - 固定1 - 付费 vip(0一般 1VIP 2全部)
    // 分类页只铺排序与进度（与原源一致）；地区/类型/付费/题材参数仍认
    // c:/k:/v:/g: 前缀，但不单独铺入口（部分取值服务端忽略、题材项太多）。
    tpOf(id, page) {
        let cate = 0, tag = "0", done = 2, order = 1, type = 0, vip = 2
        const s = String(id || "all")
        if (s.indexOf("s:") === 0) done = Number(s.slice(2))
        else if (s.indexOf("c:") === 0) cate = Number(s.slice(2)) || 0
        else if (s.indexOf("k:") === 0) type = Number(s.slice(2))
        else if (s.indexOf("o:") === 0) order = Number(s.slice(2)) || 1
        else if (s.indexOf("v:") === 0) vip = Number(s.slice(2))
        else if (s.indexOf("g:") === 0) tag = s.slice(2)
        return cate + "-" + tag + "-" + done + "-" + order + "-" +
            Math.max(1, Number(page) || 1) + "-" + type + "-1-" + vip + "?mt=0"
    }

    async loadList(id, page) {
        const j = await this.getJson("/home/api/cate/tp/" + this.tpOf(id, page))
        const r = (j && j.result) || {}
        const comics = this.parseComics(r.list)
        return {
            comics: comics,
            // 接口只给 lastPage 标记、没有总页数：还有下一页时 maxPage 给 null
            maxPage: (r.lastPage || comics.length === 0) ? page : null,
        }
    }

    explore = [
        {
            title: "香香腐宅·最近更新",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadList("o:1", page)
            },
        },
        {
            title: "香香腐宅·人气",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadList("o:2", page)
            },
        },
    ]

    category = {
        title: "香香腐宅",
        parts: [
            {
                name: "全部漫画",
                type: "fixed",
                categories: ["最近更新", "人气"],
                itemType: "category",
                categoryParams: ["o:1", "o:2"],
            },
            {
                name: "分类",
                type: "fixed",
                categories: ["连载中", "已完结"],
                itemType: "category",
                categoryParams: ["s:0", "s:1"],
            },
        ],
        enableRankingPage: false,
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            return this.loadList(param || "all", page)
        },
        optionList: [],
    }

    search = {
        load: async (keyword, options, page) => {
            const kw = this.clean(keyword)
            if (!kw) return { comics: [], maxPage: 1 }
            const j = await this.getJson(
                "/home/api/searchk?keyword=" + encodeURIComponent(kw) +
                "&type=1&pageNo=" + Math.max(1, Number(page) || 1))
            const r = (j && j.result) || {}
            const comics = this.parseComics(r.list)
            return {
                comics: comics,
                maxPage: (r.lastPage || comics.length === 0) ? page : null,
            }
        },
        optionList: [],
    }

    comic = {
        loadInfo: async (id) => {
            id = String(id || "").trim()
            if (!/^\d+$/.test(id)) throw "漫画 id 不合法：" + id

            const html = await this.request("/home/book/index/id/" + id)
            const document = new HtmlDocument(html)
            try {
                const firstText = (selector) => {
                    const el = document.querySelector(selector)
                    return el ? this.clean(el.text) : ""
                }

                let title = firstText(".book-title")
                if (!title) {
                    const og = document.querySelector('meta[property="og:title"]')
                    const ogt = this.clean(og ? og.attributes["content"] : "")
                    if (ogt && ogt.indexOf("香香腐宅") < 0 && ogt.indexOf(" - ") > 0) {
                        title = ogt.split(" - ")[0]
                    }
                }
                if (!title) throw "漫画不存在或已下架：" + id

                const intro = firstText(".book-intro")
                const am = /作者[:：]\s*(.+?)\s+(?:完結|完结|連載|连载|订阅|訂閱|觀看|观看|最后|最後|最新|评分|評分)/.exec(intro)
                    || /作者[:：]\s*(\S+)/.exec(intro)
                const author = am ? this.clean(am[1]) : ""

                let status = ""
                const st = document.querySelector(".status")
                if (st) {
                    const ds = String(st.attributes["data-status"] || "")
                    if (ds === "finish") status = "已完结"
                    else if (ds === "serialized") status = "连载中"
                }
                if (!status && /(完結|完结)/.test(intro)) status = "已完结"
                if (!status && /(連載|连载)/.test(intro)) status = "连载中"

                const descEl = document.querySelector(".book-desc")
                let desc = descEl ? String(descEl.innerHTML || "") : ""
                desc = desc.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n")
                let descText = this.clean(desc.replace(/<[^>]+>/g, " "))
                if (!descText && descEl) descText = this.clean(descEl.text)
                if (descText.length > 1500) descText = descText.slice(0, 1500) + "…"

                let cover = ""
                let imgs = document.querySelectorAll(".reader-book-cover img")
                if (!imgs.length) imgs = document.querySelectorAll("img")
                for (let i = 0; i < imgs.length; i++) {
                    const c = imgs[i].attributes["src"] || imgs[i].attributes["data-original"] || ""
                    if (!c || c.indexOf("/static") >= 0) continue
                    if (c.indexOf("/bookimages/") >= 0) { cover = this.imgUrl(c); break }
                }

                const tags = []
                const BRAND = /^(香香腐宅|fuhouse|fu宅|香香汉化)$/i
                document.querySelectorAll(".tag.blueTag").forEach((n) => {
                    const t = this.clean(n.text)
                    if (t && t.length <= 16 && !BRAND.test(t) && tags.indexOf(t) < 0) tags.push(t)
                })

                const cj = await this.getJson("/home/api/chapter_list/tp/" + id)
                const cl = (cj && cj.result && cj.result.list) || []
                const chapters = new Map()
                cl.forEach((c) => {
                    if (!c || c.id == null) return
                    chapters.set(String(c.id), this.clean(c.title).slice(0, 120))
                })
                if (!chapters.size) throw "这本漫画还没有章节，站点可能改版"

                const tagMap = {}
                if (status) tagMap["状态"] = [status]
                if (tags.length) tagMap["标签"] = tags.slice(0, 8)

                return new ComicDetails({
                    title: title,
                    subTitle: author,
                    cover: cover,
                    description: descText,
                    tags: tagMap,
                    chapters: chapters,
                    url: this.hosts[this.hostIndex] + "/home/book/index/id/" + id,
                })
            } finally {
                document.dispose()
            }
        },

        loadEp: async (comicId, epId) => {
            const cid = String(epId || "").trim()
            if (!cid) throw "缺少章节 id"
            if (!/^\d+$/.test(cid)) throw "章节 id 不合法：" + cid

            const html = await this.request("/home/book/capter/id/" + cid)
            if (html.length < 800 && /VIP/.test(html)) {
                throw "本话仅限 VIP 会员观看，站点没有放出图片"
            }

            const document = new HtmlDocument(html)
            try {
                const images = []
                const seen = {}
                document.querySelectorAll(".reader-cartoon-image img").forEach((n) => {
                    const u = n.attributes["data-original"] || n.attributes["src"] || ""
                    if (!u || u.indexOf("/static/") >= 0 || u.indexOf("load.png") >= 0) return
                    const full = this.imgUrl(u)
                    if (!/^https:\/\//i.test(full) || seen[full]) return
                    seen[full] = 1
                    images.push(full)
                })
                if (!images.length) {
                    if (/VIP|購買|付费|付費/.test(html)) throw "本话需要 VIP 会员，站点没有放出图片"
                    throw "这一话没有解析到图片，站点可能改版"
                }
                return { images: images.slice(0, 2000) }
            } finally {
                document.dispose()
            }
        },

        // 图片防盗链：带站点 Referer（与原源 imageHeaders 一致）
        onImageLoad: (url, comicId, epId) => {
            return {
                headers: {
                    "Referer": "https://boylove.cc/",
                    "User-Agent": this.ua,
                },
            }
        },

        onThumbnailLoad: (url) => {
            return {
                headers: {
                    "Referer": "https://boylove.cc/",
                    "User-Agent": this.ua,
                },
            }
        },

        idMatch: "^\\d+$",

        link: {
            domains: ["boylove.cc", "fuloveboy6.com", "takufu.net", "l04lov.com"],
            linkToId: (url) => {
                const m = /\/home\/book\/index\/id\/(\d+)/.exec(String(url || ""))
                return m ? m[1] : null
            },
        },
    }
}
