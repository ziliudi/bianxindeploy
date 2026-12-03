# BianXinBlog Cloudflare Direct Upload 部署工具

这是一个独立的 Cloudflare Pages 部署工具。默认部署 **BianXinBlog**，同时允许管理员指定其他 GitHub 博客源码仓库。它不会把本部署工具仓库当成博客源码。

- 部署工具源码：`ziliudi/bianxindeploy`
- 博客源码：`ziliudi/bianxinblog`
- 博客发布包：由 BianXinBlog 仓库的 GitHub Actions 构建并发布。
- 博客部署方式：Cloudflare Pages Direct Upload。

## 两个仓库的职责

| 仓库 | 职责 |
| --- | --- |
| `bianxindeploy` | Cloudflare 账户连接、D1/R2 资源配置、下载博客发布包、Direct Upload 部署 |
| `bianxinblog` | 博客源码、版本检查、管理员更新提示、构建和发布预构建包 |

默认源码仓库为 `https://github.com/ziliudi/bianxinblog`。部署配置页面保留自定义 GitHub 仓库地址和分支入口；管理员可以选择其他公开仓库。工具从所选仓库的 GitHub Releases 下载 `bianxinblog-pages.zip`。为防止项目混淆，`ziliudi/bianxindeploy` 被明确禁止作为博客源码仓库。

## 首次部署

1. 在 Cloudflare 创建 API Token，并授予本 README 后文列出的权限。
2. 打开在线工具：[https://bianxindeploy.pages.dev](https://bianxindeploy.pages.dev)。
3. 粘贴 Token，验证后选择 Cloudflare 账户。
4. 输入新的 Pages 项目名称，或选择已有 Pages 项目。
5. 在「博客源码 GitHub 仓库」中保留默认地址，或填写其他公开 GitHub 仓库及分支。点击「应用源码仓库」确认选择。
6. 点击「开始一键部署」。工具会复用或创建博客所需资源、配置运行时绑定，并下载所选仓库最新的构建发布包。
7. 工具通过 Cloudflare Pages Direct Upload 上传静态文件和根目录 `_worker.js`，然后跟踪部署结果。

不需要将目标博客 Pages 项目连接到 GitHub，也不需要授权 Cloudflare GitHub App。BianXinBlog 的构建由博客源码仓库自己的 GitHub Actions 完成；Cloudflare 只接收构建后的发布包。

### 首次部署的资源

- D1：`DB_CONFIG`、`DB_USERS`、`DB_POSTS`（不再使用 `DB_MEDIA`）
- R2：`MEDIA_BUCKET`
- Workers AI：`AI`
- 环境变量：`JWT_SECRET`

新建 D1 数据库和 R2 存储桶时，资源名称直接使用所选或新建的 Pages 项目名称作为前缀。例如 Pages 项目名为 `good`，将创建 `goodconfig.db`、`goodusers.db`、`goodposts.db` 三个 D1 数据库，以及 `goodmedia` 这个 R2 存储桶。若同名资源已被占用，工具只在冲突时追加数字后缀，不会覆盖或删除已有资源。

R2 存储桶内不创建额外的项目名前缀目录；媒体文件仍按博客原有的分类路径保存，原有分类名称和对象路径保持不变。选择已有 Pages 项目时，工具逐项复用已存在的 D1/R2 绑定；缺少的 D1 或 `MEDIA_BUCKET` 会按相同命名规则创建，并补齐 Pages 生产/预览绑定，不会因部分绑定缺失而停止。旧版 `DB_MEDIA` 会先从 Pages 绑定中移除，再删除对应 D1 数据库；媒体文件统一保存在 R2 的 `MEDIA_BUCKET` 中。

已有项目如果存在完整的博客资源绑定，工具会优先复用；若检测到部分绑定缺失，会停止部署并提示管理员处理，不会擅自创建替代数据库或存储桶。首次初始化 SQL 前请备份数据库。

## 博客版本更新

默认 BianXinBlog 仓库的 `main` 分支有源码更新时，GitHub Actions 会构建并发布一个新的 Pages 部署包。博客后台会定期检查官方仓库的最新发布版本。自定义源码仓库的版本更新由其仓库自己的发布流程负责；管理员可在部署工具中填入对应仓库与分支，再手动部署其最新发布包。

检测到新版本后，只向博客管理员显示提示；**不会自动部署**：

1. 管理员登录博客后台，看到新版本提示。
2. 点击「前往更新」，打开本部署工具的更新模式。
3. 粘贴 Cloudflare API Token，选择目标 Cloudflare 账户和 Pages 项目。
4. 管理员确认源码仓库、分支和目标 Pages 项目无误后，点击「确认更新博客」，工具才下载所选仓库发布包并开始 Direct Upload。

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

- 不会删除现有业务 D1 数据库、R2 存储桶或博客媒体对象；唯一例外是已废弃的 `DB_MEDIA` 绑定数据库，会在移除 Pages 绑定后删除。
- 更新博客时不会执行初始化 SQL；首次部署时才会按部署流程初始化数据库。
- 对已有数据库执行首次初始化 SQL 前务必备份，并确认目标 Pages 项目绑定正确。
- 工具通过 Pages API 上传已构建的发布包；发布包必须包含 `index.html` 和根目录 `_worker.js`，缺少任一文件会在上传前停止。
- Direct Upload 的资产文件由 Cloudflare Pages 管理；博客后端由 `_worker.js` 提供，不需要额外创建重复的独立 Worker。

## 自定义源码仓库发布包要求

自定义源码仓库必须是公开 GitHub 仓库，并自行构建和发布 Pages 部署包。部署工具不会在 Cloudflare Pages Function 中执行 `npm install` 或构建源码。

每个自定义仓库需要在 GitHub Releases 中发布一个名为 `bianxinblog-pages.zip` 的附件。ZIP 解压后的根目录必须直接包含：

- `index.html`
- `_worker.js`（Cloudflare Pages Advanced Mode Worker）
- 其他构建后的静态资源（例如 `assets/`）
- 可选：`_headers`、`_redirects`、`_routes.json`

如果项目需要初始化 D1 数据库，还应在仓库对应分支的 `db/config.sql`、`db/users.sql`、`db/posts.sql` 提供 SQL 文件；首次部署才会读取并执行这些文件。更新模式不会执行 SQL。

GitHub Release 描述中建议包含一行 `Commit: <40位提交SHA>`，便于 Pages 部署记录追踪源码提交。Release 的目标分支应与部署工具中选择的分支一致。

自定义仓库不需要向部署工具授予 GitHub 权限，但必须公开可读取。私有仓库目前不支持。
