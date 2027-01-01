# 全部插件汇总

Venera / HGhubX / i短剧 / MyDouyin 的插件都放在这一个仓库里，按文件夹分开。

## Venera（`venera/`）

香香腐宅、TIBIU漫画在线两个漫画源。Venera 里添加漫画源仓库时粘这个链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/venera/index.json
```

也可以单个导入：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/venera/xiangxiangfuzhai.js
https://raw.githubusercontent.com/Xg-ju/plugins/main/venera/tibiu.js
```

## HGhubX 视频源（`hghubx/video/`）

懂片帝。视频源管理里粘这个链接，一次导入全部视频源（多源包格式，视频侧不支持漫画/小说那种链接清单订阅）：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/hghubx/video/subscription.json
```

也可以单个导入（更新走源内自带的更新地址，导入后在视频源管理里点更新订阅即可）：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/hghubx/video/dongpiandi.json
```

## HGhubX 漫画源（`hghubx/manga/`）

香香腐宅、TIBIU。漫画源管理里粘订阅链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/hghubx/manga/subscription.json
```

## HGhubX 小说源（`hghubx/novel/`）

海棠、欲晚书屋。小说源管理里粘订阅链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/hghubx/novel/subscription.json
```

## i短剧插件（`iduanju/`）

共 14 个插件（视频 / 漫画 / 小说）。聚合订阅链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/iduanju/AidenK/subscription.json
```

索引：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/iduanju/AidenK/index.json
```

## MyDouyin 插件（`mydouyin/`）

共 13 个（视频港剧网、泰剧TV、GetAV、ThisAV、蓝果短剧、黄果短剧；漫画香香腐宅、TIBIU漫画在线；小说香香腐宅小说、福书网、TIBIU小说在线、海棠文学、欲晚书屋），按站点重新编写。MyDouyin「设置 → 插件市场 → 插件订阅」里添加这个链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/mydouyin/subscription.json
```

源码在 `mydouyin/src/<插件id>/`（manifest.json + plugin.js），订阅通过 manifest 直链安装。
