# Antunes 插件

Antunes（Anyu1014/Antunes，6.0 起有独立插件系统）的插件放在这个目录。

## 先说清：没有「仓库订阅」导入

Antunes 目前**不支持**把一个仓库/订阅链接粘进去批量导入插件（不像 Venera、MyDouyin 那样）。
它的导入方式只有两种，都是**单个插件包**：

1. **从链接导入**：设置 → 插件 → 从链接导入插件，粘单个 `.antunesplugin` 包的下载地址。
2. **从文件导入**：设置 → 插件 → 从文件导入插件，选本地 `.antunesplugin` 文件。

所以这个目录就是插件包的存放处，每个插件给一条 raw 直链，逐个粘贴导入。
`index.json` 只是本仓库的插件清单（给人看的），Antunes 本身不读取它。

注意：Antunes 的「自定义音源」是另一套东西（LX Music 2.0 脚本，在音源管理里从文件/链接导入），
和这里的插件系统互相独立，不要混。

## 现有插件

### 示例插件（占位，验证导入链路）

设置页显示一张卡片，点按钮弹提示。无网络、无账号功能。导入链接：

```
https://raw.githubusercontent.com/Xg-ju/plugins/main/antunes/hello.antunesplugin
```

## 以后新插件放哪

- 插件包文件直接放本目录：`antunes/<插件名>.antunesplugin`，导入链接就是对应的 raw 地址。
- 同时把插件登记进 `index.json` 的 `plugins` 数组（id / name / version / description / downloadUrl）。
- 插件包格式（Antunes 官方协议 v1，两种都行）：
  - 单文件 JSON 封装：`{ antunes: 1, id, name, version, author, description, main, permissions, hosts, updateURL, code }`，`code` 是入口 JS 全文（本目录示例用的就是这种）。
  - ZIP 归档：包内含 `manifest.json`（同上字段，不含 `code`）+ 入口脚本（默认 `index.js`）。
- 入口脚本用 CommonJS 导出 `activate(antunes)`，宿主 API 在 `antunes.*`（ui / net / storage / player / events / library / providers / settings / clipboard / log）。
- 权限要在 `permissions` 里声明（如 `ui.slot`、`net`），用网络还要在 `hosts` 里写域名白名单。
- 更新插件时升 `version`，`updateURL` 指向自己的 raw 直链，重新粘链接导入即可覆盖。

## 不收什么

刷签到、领会员/畅听、绕付费的插件和音源不放这个仓库。
