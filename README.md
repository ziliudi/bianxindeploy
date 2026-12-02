# XinBlog Cloudflare 一键部署工具

这是一个独立的 Cloudflare Pages 部署工具。输入 Cloudflare API Token 后，可验证账户、创建或复用 D1 / R2 资源、执行数据库初始化 SQL，并创建或更新 GitHub 集成的 Cloudflare Pages 项目。

## 源码仓库选择

- **默认项目**：`https://github.com/ziliudi/bianxinblog`，开箱即用，无需填写仓库地址。
- **魔改版项目**：选择“使用魔改版仓库”，由工具使用者自行填写自己的 GitHub 仓库 URL，例如 `https://github.com/your-name/your-xinblog`。工具不会预设或强制指定任何魔改版仓库。

选择的仓库会同时用于 Cloudflare Pages Git Integration 源码配置，以及下载该仓库 `db/config.sql`、`db/users.sql`、`db/posts.sql` 初始化 D1。当前默认分支按 `main` 处理。自定义仓库需要包含 XinBlog 所需的项目构建脚本、`db/` 初始化 SQL 和兼容的 Pages Worker 代码。

## 本地开发

```bash
npm install
npm run dev
npm run build
```

## 将本部署工具部署到 Cloudflare Pages

- Git repository: `ziliudi/bianxindeploy`
- Production branch: `main`
- Root directory: `/`
- Build command: `npm run build`
- Build output directory: `dist`

## API Token 权限

请在目标账户范围授予：

- Pages: Read + Write
- D1: Read + Edit / Write
- Workers Scripts: Read + Write
- Workers R2 Storage: Read + Write
- Account Settings: Read
- Memberships: Read

Token 只保存在当前页面 JavaScript 内存变量中，不写入浏览器持久存储。页面通过同源 Pages Function 短暂转发 Cloudflare API 请求；Function 不将 Token 写入数据库、KV 或其他持久存储。刷新或关闭页面后，浏览器内存中的 Token 即清除。

## GitHub 连接前提

Cloudflare Pages Git Integration 使用 Cloudflare 的 GitHub App。部署前必须在 Cloudflare Dashboard 连接 GitHub，并允许该 App 访问所选的源码仓库。使用默认项目时授权 `ziliudi/bianxinblog`；使用魔改版时，授权你填写的自定义仓库。Cloudflare API Token 不能替代 GitHub App 授权。

## 资源与数据保护

- 已存在同名 D1 / R2 资源会复用，不删除资源。
- 初始化 SQL 采用项目提供的初始化脚本；不要将此工具当作生产数据库迁移工具。
- 对已有数据库执行 SQL 前务必备份。
- XinBlog 后端由 Pages Worker 提供，随 Pages 项目部署，不需要额外创建重复的独立 Worker。
- 同名数据库和 R2 bucket 是固定资源名；部署到同一账户的多个博客实例会复用这些资源，请留意数据隔离需求。
