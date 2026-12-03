# BianXinBlog Cloudflare Direct Upload 部署工具

这是一个独立的 Cloudflare Pages 部署工具。它只负责部署 **BianXinBlog 博客项目**，不会把本部署工具仓库当成博客源码。

- 部署工具源码：`ziliudi/bianxindeploy`
- 博客源码：`ziliudi/bianxinblog`
- 博客发布包：由 BianXinBlog 仓库的 GitHub Actions 构建并发布。
- 博客部署方式：Cloudflare Pages Direct Upload。

## 两个仓库的职责

| 仓库 | 职责 |
| --- | --- |
| `bianxindeploy` | Cloudflare 账户连接、D1/R2 资源配置、下载博客发布包、Direct Upload 部署 |
| `bianxinblog` | 博客源码、版本检查、管理员更新提示、构建和发布预构建包 |

部署工具固定从 `https://github.com/ziliudi/bianxinblog` 的 Releases 下载 `bianxinblog-pages.zip`。不提供自定义源码仓库入口，避免把部署工具自身误当成待部署博客。

## 首次部署

1. 在 Cloudflare 创建 API Token，并授予本 README 后文列出的权限。
2. 打开在线工具：[https://bianxindeploy.pages.dev](https://bianxindeploy.pages.dev)。
3. 粘贴 Token，验证后选择 Cloudflare 账户。
4. 输入新的 Pages 项目名称，或选择已有 Pages 项目。
5. 点击「开始一键部署」。工具会复用或创建博客所需资源、配置运行时绑定，并下载 BianXinBlog 最新构建发布包。
6. 工具通过 Cloudflare Pages Direct Upload 上传静态文件和根目录 `_worker.js`，然后跟踪部署结果。

不需要将目标博客 Pages 项目连接到 GitHub，也不需要授权 Cloudflare GitHub App。BianXinBlog 的构建由博客源码仓库自己的 GitHub Actions 完成；Cloudflare 只接收构建后的发布包。

### 首次部署的资源

- D1：`DB_CONFIG`、`DB_USERS`、`DB_POSTS`
- R2：`MEDIA_BUCKET`
- Workers AI：`AI`
- 环境变量：`JWT_SECRET`

已有项目如果存在完整的博客资源绑定，工具会优先复用；若检测到部分绑定缺失，会停止部署并提示管理员处理，不会擅自创建替代数据库或存储桶。首次初始化 SQL 前请备份数据库。

## 博客版本更新

BianXinBlog 仓库的 `main` 分支有源码更新时，GitHub Actions 会构建并发布一个新的 Pages 部署包。博客后台会定期检查最新发布版本。

检测到新版本后，只向博客管理员显示提示；**不会自动部署**：

1. 管理员登录博客后台，看到新版本提示。
2. 点击「前往更新」，打开本部署工具的更新模式。
3. 粘贴 Cloudflare API Token，选择目标 Cloudflare 账户和 Pages 项目。
4. 管理员点击「确认更新博客」后，工具才下载官方发布包并开始 Direct Upload。

更新模式只替换博客静态文件和 Pages Worker：
- 不执行 D1 初始化 SQL。
- 不创建、删除或重建 D1 数据库和 R2 存储桶。
- 不修改现有 D1、R2、Workers AI 绑定或 `JWT_SECRET`。
- 保留文章、用户、站点配置和 R2 媒体文件。

### 旧版 Git 集成项目

如果目标 Pages 项目以前使用 GitHub/GitLab 集成，更新工具会保留原有来源连接信息，但关闭生产和预览自动部署，避免之后推送源码时绕过管理员确认直接上线。之后仍由本工具执行手动 Direct Upload。

**注意：** 在管理员第一次使用新版工具更新之前，旧项目原有的 Git 自动部署设置仍可能生效。建议在首次更新前使用新版工具完成一次更新；如果希望立即停止旧项目的自动部署，也可以先在 Cloudflare Dashboard 中关闭该 Pages 项目的生产/预览自动部署。

## API Token 权限

请将资源范围限定在需要部署的 Cloudflare 账户，并授予：

- Account：Pages — Read、Edit。
- Account：D1 — Read、Edit。
- Account：Workers R2 Storage — Read、Edit。
- Account：Account Settings — Read。
- User：Memberships — Read。

博客 Worker 作为 Pages 项目的一部分随 Direct Upload 发布，不会创建独立 Worker，因此不需要额外授予 Workers Scripts 权限。

Token 只暂存在部署工具页面内存中。调用 Cloudflare API 时会由同源 Pages Function 无状态代理转发；工具代码不会将 Token 写入数据库、KV 或浏览器持久存储。刷新或关闭页面后，浏览器内存中的 Token 即清除。

## 将本部署工具部署到 Cloudflare Pages

- Git repository：`ziliudi/bianxindeploy`
- Production branch：`main`
- Root directory：`/`
- Build command：`npm run build`
- Build output directory：`dist`

本仓库的 Git 集成仅用于部署工具自身。它与博客仓库 `ziliudi/bianxinblog` 的 Direct Upload 发布流程相互独立。

## 本地开发

```bash
npm install
npm run dev
npm run build
```

## 资源与数据保护

- 不会删除现有 D1 数据库、R2 存储桶或博客媒体对象。
- 更新博客时不会执行初始化 SQL；首次部署时才会按部署流程初始化数据库。
- 对已有数据库执行首次初始化 SQL 前务必备份，并确认目标 Pages 项目绑定正确。
- 工具通过 Pages API 上传已构建的发布包；发布包必须包含 `index.html` 和根目录 `_worker.js`，缺少任一文件会在上传前停止。
- Direct Upload 的资产文件由 Cloudflare Pages 管理；博客后端由 `_worker.js` 提供，不需要额外创建重复的独立 Worker。
