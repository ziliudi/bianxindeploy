import './style.css';

type CFResult<T> = { success: boolean; result: T; errors?: { message: string }[] };
type Account = { id: string; name: string };
type D1Database = { uuid: string; name: string };
type PagesProject = { name: string };
type PagesRuntimeBindings = { d1_databases?: Record<string, { id?: string }>; r2_buckets?: Record<string, { name?: string }>; env_vars?: Record<string, { type?: string; value?: string } | null>; ai?: { binding?: string } };
type PagesProjectDetails = { deployment_configs?: { production?: PagesRuntimeBindings; preview?: PagesRuntimeBindings } };
type Deployment = { id?: string; url?: string; latest_stage?: { name?: string; status?: string } };
type DeploymentLog = { data?: { line: string; ts?: string }[]; total?: number };
type DeploymentDetails = { id: string; url?: string; latest_stage?: { name?: string; status?: string }; stages?: { name?: string; status?: string }[] };

type SourceRepo = { owner: string; repo: string; branch: string; url: string };
const DEFAULT_SOURCE: SourceRepo = { owner: 'ziliudi', repo: 'bianxinblog', branch: 'main', url: 'https://github.com/ziliudi/bianxinblog' };
let selectedSource: SourceRepo = DEFAULT_SOURCE;
const API = '/api/cf';
const BUCKET = 'xinblogmedia';
const DATABASES = [
  { name: 'myblog-config', binding: 'DB_CONFIG', sql: 'config.sql' },
  { name: 'myblog-users', binding: 'DB_USERS', sql: 'users.sql' },
  { name: 'myblog-posts', binding: 'DB_POSTS', sql: 'posts.sql' },
] as const;

let token = '';
let selectedAccount = '';
let accounts: Account[] = [];
let projects: PagesProject[] = [];
let running = false;
let sourceValid = true;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <main class="shell">
    <header class="topbar">
      <a class="brand" href="#"><span class="brand-mark">X</span><span>Bianxinblog <i>DEPLOY</i></span></a>
      <span class="secure"><span></span> 浏览器本地执行 · Token 不会保存</span>
    </header>
    <section class="hero">
      <div class="eyebrow">CLOUDFLARE · AUTOMATED DEPLOYMENT</div>
      <h1>把博客部署到<br><em>属于你的云端。</em></h1>
      <p>连接 Cloudflare 账户，复用已有 Pages 资源绑定；仅在需要时创建 D1、R2，并从 GitHub 拉取源码构建部署。</p>
      <div class="repo-pill"><span class="github-icon">GH</span><span id="source-summary">github.com/ziliudi/bianxinblog</span><b>· main</b></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><span class="step">01</span><div><h2>连接 Cloudflare</h2><p>使用具有所需账户权限的 API Token</p></div></div><span id="connection-state" class="state">未连接</span></div>
      <label class="field-label" for="token">Cloudflare API Token</label>
      <div class="token-row"><input id="token" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴 Cloudflare API Token" /><button id="connect" class="button secondary">验证并读取账户</button></div>
      <p class="hint">Token 仅保存在当前页面内存中；刷新或关闭页面即清除。不会写入 Cookie、LocalStorage 或发送到本工具服务器。</p>
      <div class="permission-box">
        <strong>Token 所需权限</strong>
        <div class="permission-grid">
          <span>Pages · Read + Write</span><span>D1 · Read + Edit/Write</span><span>Workers Scripts · Read + Write</span><span>Workers R2 Storage · Read + Write</span><span>Account Settings · Read</span><span>Memberships · Read</span>
        </div>
        <p>请将账户资源范围限定为需要部署的 Cloudflare 账户。Workers Scripts 权限按你的要求列出；当前 Bianxinblog 采用 Pages Functions，实际脚本随 Pages 一起部署，不会额外创建重复的独立 Worker。</p>
      </div>
      <div id="account-wrap" class="hidden"><label class="field-label" for="account">Cloudflare 账户</label><select id="account"></select></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><span class="step">02</span><div><h2>部署配置</h2><p>选择或新建 Pages 项目</p></div></div><span class="tag">GitHub 自动构建</span></div>
      <div class="source-choice"><span class="field-label">博客源码仓库</span><label><input type="radio" name="source-kind" value="default" checked /> 默认项目：<code>ziliudi/bianxinblog</code></label><label><input type="radio" name="source-kind" value="custom" /> 使用魔改版仓库（由你填写）</label><input id="custom-source" class="source-input hidden" type="url" placeholder="https://github.com/用户名/仓库名" autocomplete="url" spellcheck="false" /><p id="source-error" class="source-error hidden">请输入有效的 GitHub 仓库地址。</p><p class="hint">默认使用 Bianxinblog 主项目。选择魔改版时，工具会从你填写的仓库拉取源码及 db/*.sql 初始化文件。</p></div>
      <label class="field-label" for="project">Pages 项目名称</label>
      <div class="project-row"><input id="project" maxlength="58" placeholder="例如 xinblog-site" /><select id="existing"><option value="">新建 Pages 项目</option></select></div>
      <div class="resource-grid">
        <div><span class="resource-icon">D1</span><strong>3 个数据库</strong><small>自动创建并初始化 SQL</small></div>
        <div><span class="resource-icon">R2</span><strong>媒体存储桶</strong><small>${BUCKET}</small></div>
        <div><span class="resource-icon">AI</span><strong>Workers AI</strong><small>自动绑定为 AI</small></div>
      </div>
      <div class="notice"><strong>首次连接 GitHub 的前提</strong><p>Cloudflare 账户必须已通过 Cloudflare Dashboard 的 Workers & Pages → Create application → Pages → Connect to Git，将 GitHub 账号授权并允许访问所选仓库。API Token 不能代替 GitHub App 授权。完成一次授权后，本工具即可通过 API 创建 Git 集成项目并触发 Cloudflare 拉取、构建。</p></div>
      <button id="deploy" class="button primary" disabled><span>开始一键部署</span><span aria-hidden="true">↗</span></button>
      <p class="hint">选择已有 Pages 项目时，只要检测到已有 D1 或 R2 绑定，就只复用现有资源；若绑定不完整会停止部署，不会创建替代资源。仅在新建项目或已有项目完全没有资源绑定时创建资源。新资源名称冲突时会追加 -1、-2 等数字。不会删除现有资源，执行 SQL 前请备份数据库。</p>
    </section>
    <section id="progress-panel" class="panel hidden">
      <div class="panel-head"><div><span class="step">03</span><div><h2>部署进度</h2><p>正在配置 Cloudflare 资源</p></div></div><span id="progress-state" class="state">执行中</span></div>
      <div id="logs" class="logs" aria-live="polite"></div>
      <div id="result" class="result hidden"></div>
    </section>
    <footer class="site-footer">
      <div><a href="https://github.com/ziliudi/bianxinblog" target="_blank" rel="noreferrer">Bianxinblog 部署工具</a></div>
      <div>Copyright © <span id="copyright-years"></span> <a href="https://github.com/ziliudi/bianxinblog" target="_blank" rel="noreferrer">Bianxinblog</a> 版权所有</div>
      <div>技术支持：<a href="https://github.com/xiao-xin8/XinBlog" target="_blank" rel="noreferrer">xinblog</a> 和 GPT AI</div>
    </footer>
  </main>
`;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const currentYear = new Date().getFullYear();
$('#copyright-years').textContent = currentYear === 2026 ? '2026' : `2026–${currentYear}`;
const tokenInput = $('#token') as HTMLInputElement;
const accountSelect = $('#account') as HTMLSelectElement;
const projectInput = $('#project') as HTMLInputElement;
const existingSelect = $('#existing') as HTMLSelectElement;
const connectButton = $('#connect') as HTMLButtonElement;
const deployButton = $('#deploy') as HTMLButtonElement;

function log(message: string, kind: 'info' | 'success' | 'error' = 'info') {
  const row = document.createElement('div');
  row.className = `log ${kind}`;
  const time = document.createElement('time');
  time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const content = document.createElement('span');
  content.textContent = message;
  row.append(time, content);
  $('#logs').append(row);
  row.scrollIntoView({ block: 'nearest' });
}

function parseGitHubRepoUrl(value: string): SourceRepo | null {
  const match = value.trim().match(/^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  if (!match || match[2] === '.' || match[2] === '..') return null;
  return { owner: match[1], repo: match[2], branch: 'main', url: `https://github.com/${match[1]}/${match[2]}` };
}

function refreshSource(): boolean {
  const kind = document.querySelector<HTMLInputElement>('input[name="source-kind"]:checked')?.value || 'default';
  const input = $('#custom-source') as HTMLInputElement;
  const error = $('#source-error');
  if (kind === 'default') { selectedSource = DEFAULT_SOURCE; sourceValid = true; error.classList.add('hidden'); }
  else { const parsed = parseGitHubRepoUrl(input.value); sourceValid = !!parsed; if (parsed) selectedSource = parsed; error.classList.toggle('hidden', sourceValid); }
  $('#source-summary').textContent = selectedSource.url.replace('https://', '');
  deployButton.disabled = !token || !selectedAccount || running || !sourceValid;
  return sourceValid;
}

function setConnection(connected: boolean, label: string) {
  const state = $('#connection-state');
  state.textContent = label;
  state.className = `state ${connected ? 'connected' : ''}`;
  deployButton.disabled = !connected || running || !selectedAccount || !sourceValid;
}

async function cf<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const payload = (await response.json()) as CFResult<T>;
  if (!response.ok || !payload.success) {
    throw new Error(payload.errors?.map((item) => item.message).join('；') || `Cloudflare API 请求失败（HTTP ${response.status}）`);
  }
  return payload.result;
}

function accountPath() {
  if (!selectedAccount) throw new Error('请先选择 Cloudflare 账户');
  return `/accounts/${selectedAccount}`;
}

async function listPages() {
  const all: PagesProject[] = [];
  for (let page = 1; page <= 100; page++) {
    const batch = await cf<PagesProject[]>(`${accountPath()}/pages/projects?page=${page}&per_page=10`);
    all.push(...(batch || []));
    if (!batch || batch.length < 10) break;
  }
  projects = all;
  existingSelect.innerHTML = '<option value="">新建 Pages 项目</option>';
  for (const item of projects) {
    const option = document.createElement('option');
    option.value = item.name;
    option.textContent = item.name;
    existingSelect.append(option);
  }
}

async function verifyAndLoad() {
  token = tokenInput.value.trim();
  if (!token) return alert('请先输入 Cloudflare API Token');
  connectButton.disabled = true;
  connectButton.textContent = '验证中…';
  try {
    const verify = await cf<{ status: string }>('/user/tokens/verify');
    if (verify.status !== 'active') throw new Error('API Token 当前不是 active 状态');
    accounts = await cf<Account[]>('/accounts');
    if (!accounts.length) throw new Error('当前 Token 没有可访问的 Cloudflare 账户');
    accountSelect.innerHTML = '';
    for (const account of accounts) {
      const option = document.createElement('option');
      option.value = account.id;
      option.textContent = account.name;
      accountSelect.append(option);
    }
    selectedAccount = accounts[0].id;
    $('#account-wrap').classList.remove('hidden');
    await listPages();
    setConnection(true, '已连接');
    log('Token 验证成功，已读取账户与 Pages 项目。', 'success');
  } catch (error) {
    token = '';
    setConnection(false, '验证失败');
    const message = error instanceof Error ? error.message : String(error);
    log(message, 'error');
    alert(`连接失败：${message}`);
  } finally {
    connectButton.disabled = false;
    connectButton.textContent = '验证并读取账户';
  }
}

function numberedName(base: string, index: number): string {
  if (index === 0) return base;
  const slash = base.lastIndexOf('/');
  const dot = base.lastIndexOf('.');
  const hasExtension = dot > slash + 0;
  return hasExtension
    ? `${base.slice(0, dot)}-${index}${base.slice(dot)}`
    : `${base}-${index}`;
}

async function listAllD1(): Promise<D1Database[]> {
  const all: D1Database[] = [];
  for (let page = 1; page <= 100; page++) {
    const batch = await cf<D1Database[]>(`${accountPath()}/d1/database?page=${page}&per_page=100`);
    all.push(...(batch || []));
    if (!batch || batch.length < 100) break;
  }
  return all;
}

async function ensureD1(baseName: string, existingId?: string): Promise<D1Database> {
  const databases = await listAllD1();
  if (existingId) {
    const bound = databases.find((db) => db.uuid === existingId);
    if (!bound) {
      throw new Error(`Pages 项目绑定的 D1 数据库 ID ${existingId} 在当前账户中不存在；为避免创建替代数据库，本次停止部署。`);
    }
    log(`沿用当前 Pages 项目的 D1：${bound.name}`, 'success');
    return bound;
  }

  const occupied = new Set(databases.map((db) => db.name));
  for (let index = 0; index < 1000; index++) {
    const candidate = numberedName(baseName, index);
    if (occupied.has(candidate)) continue;
    try {
      const created = await cf<D1Database>(`${accountPath()}/d1/database`, {
        method: 'POST',
        body: JSON.stringify({ name: candidate, primary_location_hint: 'wnam' }),
      });
      log(`已创建 D1：${created.name}`, 'success');
      return created;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already exists|already been taken|duplicate|conflict|存在|占用/i.test(message)) {
        occupied.add(candidate);
        continue;
      }
      throw error;
    }
  }
  throw new Error(`无法为 D1 ${baseName} 找到可用名称（已尝试 1000 个编号）。`);
}

async function initializeD1(database: D1Database, sqlFile: string) {
  const response = await fetch(`https://raw.githubusercontent.com/${selectedSource.owner}/${selectedSource.repo}/${selectedSource.branch}/db/${encodeURIComponent(sqlFile)}`);
  if (!response.ok) throw new Error(`读取 db/${sqlFile} 失败：HTTP ${response.status}`);
  const sql = await response.text();
  await cf(`${accountPath()}/d1/database/${database.uuid}/query`, {
    method: 'POST',
    body: JSON.stringify({ sql }),
  });
  log(`${database.name} 初始化 SQL 已执行`, 'success');
}

async function ensureBucket(existingBucketName?: string): Promise<string> {
  const result = await cf<{ buckets: { name: string }[] }>(`${accountPath()}/r2/buckets`);
  const buckets = result.buckets || [];
  if (existingBucketName && buckets.some((bucket) => bucket.name === existingBucketName)) {
    log(`沿用当前 Pages 项目的 R2 存储桶：${existingBucketName}`, 'success');
    return existingBucketName;
  }

  const occupied = new Set(buckets.map((bucket) => bucket.name));
  for (let index = 0; index < 1000; index++) {
    const candidate = numberedName(BUCKET, index);
    if (occupied.has(candidate)) continue;
    try {
      await cf(`${accountPath()}/r2/buckets`, {
        method: 'POST',
        body: JSON.stringify({ name: candidate, location: 'WNAM' }),
      });
      log(`已创建 R2 存储桶：${candidate}`, 'success');
      return candidate;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already exists|already been taken|duplicate|conflict|存在|占用/i.test(message)) {
        occupied.add(candidate);
        continue;
      }
      throw error;
    }
  }
  throw new Error(`无法为 R2 存储桶 ${BUCKET} 找到可用名称（已尝试 1000 个编号）。`);
}

function deploymentConfig(ids: Record<string, string>, bucketName: string, jwtSecret?: string) {
  return {
    compatibility_date: '2025-03-01',
    compatibility_flags: ['nodejs_compat'],
    ai: { binding: 'AI' },
    d1_databases: {
      DB_CONFIG: { id: ids.DB_CONFIG },
      DB_USERS: { id: ids.DB_USERS },
      DB_POSTS: { id: ids.DB_POSTS },
    },
    r2_buckets: { MEDIA_BUCKET: { name: bucketName } },
    ...(jwtSecret ? { env_vars: { JWT_SECRET: { type: 'secret_text', value: jwtSecret } } } : {}),
  };
}

function wait(ms: number) { return new Promise((resolve) => window.setTimeout(resolve, ms)); }

function analyzeBuildLogs(lines: string[]): string {
  const patterns: [RegExp, string][] = [
    [/npm error|ERR!|package\.json|command not found|missing script/i, '依赖安装或构建命令失败。请检查 package.json、构建脚本及依赖安装日志。'],
    [/TS\d{4}|typescript|type error/i, 'TypeScript 类型检查失败。请根据日志中的文件路径和错误行修复源码。'],
    [/cannot find module|module not found|failed to resolve|could not resolve/i, '构建时找不到模块或依赖。请检查 import 路径、文件大小写及依赖声明。'],
    [/out of memory|heap out of memory|exceeded.*memory/i, '构建过程内存不足。请检查构建资源占用或优化构建过程。'],
    [/permission denied|unauthorized|forbidden|authentication failed|not authorized/i, '仓库访问或 Cloudflare 授权失败。请检查 GitHub 仓库授权及 API Token 权限。'],
    [/failed to fetch|could not resolve host|network|timeout/i, '构建期间网络请求失败或超时。请检查外部依赖源及网络请求。'],
    [/wrangler.*error|binding.*not found|missing.*binding|环境变量.*缺失/i, 'Pages Functions 配置或资源绑定缺失。请核对环境变量、D1、R2 和 AI 绑定名称。'],
  ];
  for (const [pattern, explanation] of patterns) if (lines.some((line) => pattern.test(line))) return explanation;
  const useful = lines.filter((line) => /error|failed|failure|exception|fatal/i.test(line)).slice(-4);
  return useful.length ? `日志中发现以下错误线索：${useful.join('；')}` : 'Cloudflare 标记部署失败，但日志未返回可识别的错误详情。请打开 Cloudflare Pages 的该次部署日志查看完整上下文。';
}

async function waitForDeployment(name: string, deploymentId: string): Promise<DeploymentDetails> {
  const path = `${accountPath()}/pages/projects/${encodeURIComponent(name)}/deployments/${encodeURIComponent(deploymentId)}`;
  for (let attempt = 0; attempt < 120; attempt++) {
    const details = await cf<DeploymentDetails>(path);
    const stage = details.latest_stage;
    log(`构建状态：${stage?.name || '等待中'} / ${stage?.status || '未知'}`);
    if (stage?.status === 'failure' || stage?.status === 'canceled') return details;
    if (stage?.status === 'success' && stage.name === 'deploy') return details;
    await wait(5000);
  }
  throw new Error('等待部署结果超时（10 分钟）。请到 Cloudflare Pages → Deployments 查看该次构建是否仍在进行。');
}

async function showDeploymentFailure(name: string, deploymentId: string, details: DeploymentDetails) {
  let lines: string[] = [];
  try {
    const logs = await cf<DeploymentLog>(`${accountPath()}/pages/projects/${encodeURIComponent(name)}/deployments/${encodeURIComponent(deploymentId)}/history/logs`);
    lines = (logs.data || []).map((item) => item.line).filter(Boolean);
    for (const line of lines.slice(-30)) log(line, /error|failed|failure|fatal/i.test(line) ? 'error' : 'info');
  } catch (error) {
    log(`无法读取构建日志：${error instanceof Error ? error.message : String(error)}`, 'info');
  }
  const diagnosis = analyzeBuildLogs(lines);
  const stage = details.latest_stage?.name || '未知阶段';
  const result = $('#result');
  result.classList.remove('hidden');
  const title = document.createElement('h3');
  title.textContent = '部署失败';
  const stageText = document.createElement('p');
  stageText.textContent = `失败阶段：${stage}`;
  const cause = document.createElement('p');
  cause.textContent = `日志分析：${diagnosis}`;
  result.append(title, stageText, cause);
  $('#progress-state').textContent = '部署失败';
  log(`部署失败原因分析：${diagnosis}`, 'error');
}

function appendSecretPanel(result: HTMLElement, secret: string | undefined) {
  if (secret) {
    const secretBox = document.createElement('section');
    secretBox.className = 'secret-reveal';
    const heading = document.createElement('h4');
    heading.textContent = 'JWT_SECRET 已生成并配置';
    const warning = document.createElement('p');
    warning.textContent = '请立即复制并妥善保管此密钥。关闭或刷新页面后无法再次从 Cloudflare 读取机密值；请勿公开分享或提交到代码仓库。';
    const row = document.createElement('div');
    row.className = 'secret-copy-row';
    const value = document.createElement('code');
    value.textContent = secret;
    const copy = document.createElement('button');
    copy.className = 'button secondary';
    copy.textContent = '复制密钥';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(secret); copy.textContent = '已复制'; }
      catch { copy.textContent = '复制失败，请手动复制'; }
    });
    row.append(value, copy);
    secretBox.append(heading, warning, row);
    result.append(secretBox);
  } else {
    const preserved = document.createElement('p');
    preserved.className = 'muted';
    preserved.textContent = '检测到已有 JWT_SECRET，已保留原密钥。出于安全原因，Cloudflare 不会再次显示其内容。';
    result.append(preserved);
  }
}

function generateSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function ensurePages(name: string, ids: Record<string, string>, bucketName: string, productionSecret?: string, previewSecret?: string) {
  const productionConfig = deploymentConfig(ids, bucketName, productionSecret);
  const previewConfig = deploymentConfig(ids, bucketName, previewSecret);
  const gitSource = {
    type: 'github',
    config: {
      owner: selectedSource.owner,
      repo_name: selectedSource.repo,
      production_branch: selectedSource.branch,
      deployments_enabled: true,
      production_deployments_enabled: true,
      preview_deployment_setting: 'all',
    },
  };
  const buildConfig = {
    build_command: 'npm run build:pages',
    destination_dir: 'dist',
    root_dir: '/',
    build_caching: true,
  };
  const current = projects.find((project) => project.name === name);
  if (current) {
    await cf(`${accountPath()}/pages/projects/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        source: gitSource,
        build_config: buildConfig,
        deployment_configs: { production: productionConfig, preview: previewConfig },
      }),
    });
    log(`已更新 Pages 项目源码、构建配置与绑定：${name}`, 'success');
  } else {
    await cf(`${accountPath()}/pages/projects`, {
      method: 'POST',
      body: JSON.stringify({
        name,
        production_branch: selectedSource.branch,
        source: gitSource,
        build_config: buildConfig,
        deployment_configs: { production: productionConfig, preview: previewConfig },
      }),
    });
    log(`已创建 Git 集成 Pages 项目：${name}`, 'success');
  }
}

async function runDeployment() {
  const name = projectInput.value.trim() || existingSelect.value;
  if (!name) return alert('请填写 Pages 项目名称');
  if (!/^[a-z0-9][a-z0-9-]{0,57}[a-z0-9]$|^[a-z0-9]$/.test(name)) return alert('Pages 项目名称仅允许小写字母、数字和连字符，且不能以连字符开头或结尾。');
  if (!selectedAccount || !token) return alert('请先连接 Cloudflare');
  if (!refreshSource()) return alert('请填写有效的 GitHub 仓库地址（https://github.com/用户名/仓库名）。');
  if (!confirm(`即将检查并复用 Pages 项目的 D1、R2 绑定；仅在没有现有绑定时创建资源，并配置 Pages 项目「${name}」。已有数据库会执行幂等初始化 SQL，继续吗？`)) return;

  running = true;
  deployButton.disabled = true;
  document.querySelectorAll<HTMLInputElement>('input[name="source-kind"], #custom-source').forEach((input) => { input.disabled = true; });
  $('#progress-panel').classList.remove('hidden');
  $('#logs').innerHTML = '';
  $('#result').classList.add('hidden');
  $('#progress-state').textContent = '执行中';
  try {
    const currentProject = projects.find((project) => project.name === name);
    let previousBindings: PagesRuntimeBindings = {};
    let previousPreviewBindings: PagesRuntimeBindings = {};
    if (currentProject) {
      const details = await cf<PagesProjectDetails>(`${accountPath()}/pages/projects/${encodeURIComponent(name)}`);
      previousBindings = details.deployment_configs?.production || {};
      previousPreviewBindings = details.deployment_configs?.preview || {};
    }

    const ids: Record<string, string> = {};
    let bucketName: string;
    const existingD1Bindings = previousBindings.d1_databases || {};
    const existingR2Bindings = previousBindings.r2_buckets || {};
    const hasExistingResourceBindings =
      Object.keys(existingD1Bindings).length > 0 || Object.keys(existingR2Bindings).length > 0;

    if (currentProject && hasExistingResourceBindings) {
      log('检测到所选 Pages 项目已有资源绑定：优先复用现有资源，不创建新的 D1 或 R2。', 'success');

      const missingD1 = DATABASES.filter((definition) => !existingD1Bindings[definition.binding]?.id);
      const existingBucket = existingR2Bindings.MEDIA_BUCKET?.name;
      if (missingD1.length || !existingBucket) {
        const missing = [
          ...missingD1.map((item) => item.binding),
          ...(!existingBucket ? ['MEDIA_BUCKET'] : []),
        ];
        throw new Error(`该 Pages 项目已有部分资源绑定，但缺少博客所需绑定：${missing.join('、')}。为避免擅自创建新资源，本次已停止部署；请先在 Cloudflare Pages 项目设置中补齐绑定。`);
      }

      for (const definition of DATABASES) {
        const database = await ensureD1(definition.name, existingD1Bindings[definition.binding].id);
        ids[definition.binding] = database.uuid;
        await initializeD1(database, definition.sql);
      }
      log(`沿用已有 R2 存储桶：${existingBucket}`, 'success');
      bucketName = existingBucket;
    } else {
      for (const definition of DATABASES) {
        log(`检查数据库名称：${definition.name}`);
        const database = await ensureD1(definition.name);
        ids[definition.binding] = database.uuid;
        await initializeD1(database, definition.sql);
      }
      log('检查 R2 媒体存储桶名称…');
      bucketName = await ensureBucket();
    }
    const productionHasJwtSecret = Boolean(previousBindings.env_vars?.JWT_SECRET);
    const previewHasJwtSecret = Boolean(previousPreviewBindings.env_vars?.JWT_SECRET);
    const productionSecret = productionHasJwtSecret ? undefined : generateSecret();
    const previewSecret = previewHasJwtSecret ? undefined : (productionSecret || generateSecret());
    const secretToShow = productionSecret || previewSecret;
    if (productionSecret || previewSecret) {
      log('自动生成并配置缺失的 JWT_SECRET 机密变量（生产/预览环境）；不会要求手动输入。', 'success');
    } else {
      log('检测到生产与预览环境均已有 JWT_SECRET，保持原密钥不变。', 'success');
    }
    log('配置 Pages Git 仓库、构建命令和运行时绑定…');
    await ensurePages(name, ids, bucketName, productionSecret, previewSecret);
    const deployment = await cf<Deployment>(`${accountPath()}/pages/projects/${encodeURIComponent(name)}/deployments`, {
      method: 'POST',
      body: JSON.stringify({ branch: selectedSource.branch }),
    });
    if (!deployment.id) throw new Error('Cloudflare 已接收部署请求，但没有返回 Deployment ID，无法自动跟踪构建结果。请到 Pages → Deployments 查看状态。');
    log(`已触发 GitHub ${selectedSource.owner}/${selectedSource.repo} 的 ${selectedSource.branch} 分支构建，开始跟踪构建日志。`, 'success');
    $('#progress-state').textContent = '构建中';
    const details = await waitForDeployment(name, deployment.id);
    if (details.latest_stage?.status !== 'success' || details.latest_stage?.name !== 'deploy') {
      await showDeploymentFailure(name, deployment.id, details);
      appendSecretPanel($('#result'), secretToShow);
      return;
    }
    const result = $('#result');
    result.classList.remove('hidden');
    const siteUrl = `https://${name}.pages.dev`;
    const heading = document.createElement('h3');
    heading.textContent = '部署成功';
    const link = document.createElement('a');
    link.href = siteUrl;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = siteUrl;
    const adminNote = document.createElement('p');
    adminNote.textContent = '站点管理员说明：注册的第一个用户将自动成为站点超级管理员，请妥善保管首次注册账号。';
    result.append(heading, link, adminNote);
    $('#progress-state').textContent = '部署成功';
    log(`部署成功，站点地址：${siteUrl}`, 'success');
    appendSecretPanel(result, secretToShow);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(message, 'error');
    $('#progress-state').textContent = '部署失败';
    const result = $('#result');
    result.classList.remove('hidden');
    const heading = document.createElement('h3');
    heading.textContent = '部署失败';
    const cause = document.createElement('p');
    cause.textContent = '失败原因：' + message;
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = '本次未能取得完整的 Pages 构建日志（可能在资源配置或触发构建前失败）。请根据上方错误信息检查配置；如果已有 Deployment ID，Cloudflare Pages 部署详情中可查看完整构建日志。';
    result.append(heading, cause, note);
  } finally {
    running = false;
    document.querySelectorAll<HTMLInputElement>('input[name="source-kind"], #custom-source').forEach((input) => { input.disabled = false; });
    deployButton.disabled = !token || !selectedAccount || !sourceValid;
  }
}

document.querySelectorAll<HTMLInputElement>('input[name="source-kind"]').forEach((radio) => radio.addEventListener('change', () => {
  $('#custom-source').classList.toggle('hidden', radio.value !== 'custom' || !radio.checked);
  refreshSource();
}));
$('#custom-source').addEventListener('input', refreshSource);
connectButton.addEventListener('click', verifyAndLoad);
accountSelect.addEventListener('change', async () => {
  selectedAccount = accountSelect.value;
  deployButton.disabled = true;
  try {
    await listPages();
    setConnection(true, '已连接');
  } catch (error) {
    log(error instanceof Error ? error.message : String(error), 'error');
    setConnection(false, '读取失败');
  }
});
existingSelect.addEventListener('change', () => {
  if (existingSelect.value) projectInput.value = existingSelect.value;
});
projectInput.addEventListener('input', () => {
  if (existingSelect.value && projectInput.value !== existingSelect.value) existingSelect.value = '';
  deployButton.disabled = !token || !selectedAccount || running || !sourceValid;
});
deployButton.addEventListener('click', runDeployment);
window.addEventListener('beforeunload', () => { token = ''; });
refreshSource();
