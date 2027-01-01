// TIBIU漫画在线 · Venera 漫画源
// 由 HGhubX 漫画源 com.idj.tibiu 1.2.3 转换，接口与解析逻辑与原源一致。
// 全 JSON 接口（/index.php/api）：
//   列表 /data/category_api?order/finish/theme/city/quality/audience/source/tag/page
//   榜单 /rankdata/lists?type=day|week|month|top|fav|ticket|ascension&page=
//   搜索 /data/search?key=&page=
//   详情 /comic/detail?id= + 目录 /comic/chapter?mid=（章节正序）
//   阅读 /data/pic?cid=（原图 URL，图床 s3-aws.tibiu.xyz）
// 无需登录。类型与状态铺成分类，7 个排行榜走 Venera 排行榜页；
// 地区/受众/来源/品质/标签参数仍认 city:/aud:/src:/quality:/tag: 前缀，
// 但不单独铺入口（与原源一致）。

class Tibiu extends ComicSource {
    name = "TIBIU漫画在线"

    key = "tibiu"

    version = "1.0.0"

    minAppVersion = "1.0.5"

    // 更新链接（暂无托管地址，留空；手动导入新版文件即可更新）
    url = "https://raw.githubusercontent.com/Xg-ju/plugins/main/venera/tibiu.js"

    base = "https://comic.tibiu.net"

    apiBase = "https://comic.tibiu.net/index.php/api"

    ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

    clean(t) {
        return String(t == null ? "" : t)
            .replace(/<[^>]+>/g, " ")
            .replace(/&quot;?br\s*\/?&quot;?/gi, " ")
            .replace(/&quot;?/g, '"')
            .replace(/&#40;?/g, "(")
            .replace(/&#41;?/g, ")")
            .replace(/&amp;/g, "&")
            .replace(/\s+/g, " ")
            .trim()
    }

    abs(u) {
        if (!u) return ""
        const s = String(u).trim()
        if (s.indexOf("//") === 0) return "https:" + s
        if (s.charAt(0) === "/") return this.base + s
        return s.replace(/^http:\/\//, "https://")
    }

    async api(path) {
        const res = await Network.get(this.apiBase + path, {
            "Referer": this.base + "/",
            "User-Agent": this.ua,
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest",
        })
        if (res.status !== 200) throw "站点返回 HTTP " + res.status
        try {
            return JSON.parse(String(res.body || "").replace(/^﻿/, ""))
        } catch (e) {
            throw "接口返回不是 JSON"
        }
    }

    parseComics(data) {
        const list = Array.isArray(data) ? data : []
        const seen = {}
        const out = []
        list.forEach((c) => {
            if (!c || !c.id || !c.name || seen[c.id]) return
            seen[c.id] = 1
            out.push(new Comic({
                id: String(c.id),
                title: this.clean(c.name),
                subTitle: this.clean(c.author || ""),
                cover: this.abs(c.pic || c.picxa || c.picx),
                description: this.clean(c.latest_chapter_name || c.chapter_name || c.serialize || "")
                    .replace(/^[：:·\s]+/, ""),
            }))
        })
        return out
    }

    paged(res, page) {
        const comics = this.parseComics(res && res.data)
        const total = Number((res && res.total_pages) || 0)
        return {
            comics: comics,
            maxPage: total ? total : (comics.length >= 10 ? null : page),
        }
    }

    async loadCategory(param, page) {
        const id = String(param || "")
        const m = id.match(/^(sort|theme|city|aud|src|quality|tag|finish):([0-9a-z_-]*)$/)
        if (m) {
            const key = {
                sort: "order", theme: "theme", city: "city", aud: "audience",
                src: "source", quality: "quality", tag: "tag", finish: "finish",
            }[m[1]]
            const val = m[1] === "sort" ? (m[2] || "addtime") : m[2]
            return this.paged(
                await this.api("/data/category_api?" + key + "=" + encodeURIComponent(val) + "&page=" + page),
                page)
        }
        return this.paged(
            await this.api("/data/category_api?order=addtime&page=" + page), page)
    }

    explore = [
        {
            title: "TIBIU·最近更新",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadCategory("sort:addtime", page)
            },
        },
        {
            title: "TIBIU·热门",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadCategory("sort:hits", page)
            },
        },
    ]

    category = {
        title: "TIBIU漫画在线",
        parts: [
            {
                name: "全部漫画",
                type: "fixed",
                categories: ["最近更新", "热门"],
                itemType: "category",
                categoryParams: ["sort:addtime", "sort:hits"],
            },
            {
                name: "类型",
                type: "fixed",
                categories: ["条漫", "绘本", "故事漫画", "单幅"],
                itemType: "category",
                categoryParams: ["theme:37", "theme:35", "theme:32", "theme:36"],
            },
            {
                name: "状态",
                type: "fixed",
                categories: ["连载", "完结"],
                itemType: "category",
                categoryParams: ["finish:1", "finish:2"],
            },
        ],
        enableRankingPage: true,
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            return this.loadCategory(param, page)
        },
        optionList: [],
        ranking: {
            options: [
                "top-人气榜",
                "ticket-月票榜",
                "fav-收藏榜",
                "day-今日榜",
                "week-本周榜",
                "month-本月榜",
                "ascension-上升榜",
            ],
            load: async (option, page) => {
                const ranks = ["day", "week", "month", "top", "fav", "ticket", "ascension"]
                if (ranks.indexOf(option) < 0) throw "没有这个榜单：" + option
                return this.paged(
                    await this.api("/rankdata/lists?type=" + option + "&page=" + page), page)
            },
        },
    }

    search = {
        load: async (keyword, options, page) => {
            const kw = this.clean(keyword)
            if (!kw) return { comics: [], maxPage: 1 }
            return this.paged(
                await this.api("/data/search?key=" + encodeURIComponent(kw) + "&page=" + page),
                page)
        },
        optionList: [],
    }

    comic = {
        loadInfo: async (id) => {
            id = String(id || "").trim()
            if (!/^\d+$/.test(id)) throw "无效的漫画 id"
            const res = await this.api("/comic/detail?id=" + id)
            const d = (res && res.data) || {}
            if (!d.name) throw "漫画不存在：" + id

            const ch = await this.api("/comic/chapter?mid=" + id)
            const chapters = new Map()
            ;(Array.isArray(ch && ch.data) ? ch.data : []).forEach((c) => {
                if (!c || !c.id || chapters.has(String(c.id))) return
                chapters.set(String(c.id), this.clean(c.name) || "章节")
            })

            const serialize = this.clean(d.serialize || "")
            const status = /完结/.test(serialize) ? "完结"
                : (/连载/.test(serialize) ? "连载" : "")
            const tags = []
            ;(Array.isArray(d.tags) ? d.tags : []).forEach((t) => {
                const name = this.clean(typeof t === "string" ? t : (t && t.name))
                if (name && tags.indexOf(name) < 0) tags.push(name)
            })

            const tagMap = {}
            if (status) tagMap["状态"] = [status]
            if (tags.length) tagMap["标签"] = tags

            return new ComicDetails({
                title: this.clean(d.name),
                subTitle: this.clean(d.author ||
                    [d.txt_author, d.pic_author].filter(Boolean).join(" / ")),
                cover: this.abs(d.pic || d.picx),
                description: this.clean(d.content || d.summary || ""),
                tags: tagMap,
                chapters: chapters,
            })
        },

        loadEp: async (comicId, epId) => {
            const cid = String(epId || "").trim()
            if (!/^\d+$/.test(cid)) throw "无效的章节 id"
            const res = await this.api("/data/pic?cid=" + cid)
            const seen = {}
            const images = []
            ;(Array.isArray(res && res.data) ? res.data : []).forEach((p) => {
                const u = this.abs(p && p.img)
                if (!/^https:\/\//.test(u) || seen[u]) return
                seen[u] = 1
                images.push(u)
            })
            if (!images.length) throw "章节里没有找到图片（可能需登录/付费）：" + cid
            return { images: images }
        },

        // 图片防盗链：带站点 Referer（与原源 imageHeaders 一致）
        onImageLoad: (url, comicId, epId) => {
            return {
                headers: {
                    "Referer": "https://comic.tibiu.net/",
                    "User-Agent": this.ua,
                },
            }
        },

        onThumbnailLoad: (url) => {
            return {
                headers: {
                    "Referer": "https://comic.tibiu.net/",
                    "User-Agent": this.ua,
                },
            }
        },

        idMatch: "^\\d+$",
    }
}
