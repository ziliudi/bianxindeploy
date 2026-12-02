# XinBlog Cloudflare 一键部署工具

这是一个独立的 Cloudflare Pages 部署工具。输入 Cloudflare API Token 后，可验证账户、检查并复用所选 Pages 项目已绑定的 D1 / R2 资源；仅在新建项目或项目完全没有资源绑定时创建资源，并执行数据库初始化 SQL，并创建或更新 GitHub 集成的 Cloudflare Pages 项目。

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

- 创建 D1 数据库或 R2 存储桶时，如果基础名称已被占用，工具会依次尝试追加数字后缀，例如 `myblog-posts`、`myblog-posts-1`、`myblog-posts-2`；带扩展名的文件名采用在扩展名前追加数字的规则，例如 `myblog-posts.db`、`myblog-posts-1.db`。
- 选择已有 Pages 项目时，工具先读取该项目的生产环境绑定。只要检测到已有 D1 或 R2 绑定，就进入“只复用、不新建”模式：复用博客所需的 `DB_CONFIG`、`DB_USERS`、`DB_POSTS` 和 `MEDIA_BUCKET`。若绑定不完整，或绑定的 D1 ID 在当前账户中不存在，会停止部署并提示补齐/修复绑定，不会擅自创建替代资源。
- 只有新建 Pages 项目，或所选已有项目完全没有 D1、R2 绑定时，工具才会创建所需资源。不同 Pages 项目仍按名称冲突规则追加编号。
- 工具目前创建的是 Cloudflare D1 数据库和 R2 存储桶，不会在 R2 中创建目录或文件；R2 对象键/目录结构由博客运行期间的媒体上传功能管理。
- 部署时自动使用浏览器安全随机数生成缺失的 `JWT_SECRET`，通过 Cloudflare Pages API 以 `secret_text` 机密变量写入生产与预览环境；已有环境中的密钥保持不变。首次生成后会在部署结果中显示一次，并提供复制按钮；用户应立即复制并妥善保管，刷新页面后无法再次读取。该密钥用于博客登录态 JWT 的签名与验证。
- Pages Functions 自动配置 Workers AI 绑定，变量名为 `AI`，供 Worker 通过 `env.AI.run()` 调用 Cloudflare Workers AI。该绑定是 Cloudflare 提供的内置服务，不需要另建独立 Worker 或额外 AI 服务资源。
- 初始化 SQL 采用所选源码仓库提供的脚本；不要将此工具当作生产数据库迁移工具。
- 对已有数据库执行 SQL 前务必备份。
- XinBlog 后端由 Pages Functions 提供，随 Pages 项目部署，不需要额外创建重复的独立 Worker。
- 部署触发后，工具会轮询 Cloudflare Pages Deployment 状态，并读取该次部署的构建日志；成功时显示 `https://项目名.pages.dev`，失败时显示失败阶段并分析日志中的常见错误线索。若失败发生在构建触发之前，则显示 Cloudflare API/资源配置返回的具体错误。
- 部署成功结果会提示：注册的第一个用户自动成为站点超级管理员。请妥善保管首次注册账号。
