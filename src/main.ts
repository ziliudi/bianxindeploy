import './style.css';
import { unzipSync } from 'fflate';
import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

type CFResult<T> = { success: boolean; result: T; errors?: { message: string }[] };
type Account = { id: string; name: string };
type D1Database = { uuid: string; name: string };
type PagesProject = { name: string };
type PagesRuntimeBindings = { d1_databases?: Record<string, { id?: string }>; r2_buckets?: Record<string, { name?: string }>; env_vars?: Record<string, { type?: string; value?: string } | null>; ai?: { binding?: string } };
type PagesProjectDetails = { production_branch?: string; deployment_configs?: { production?: PagesRuntimeBindings; preview?: PagesRuntimeBindings }; source?: { type?: 'github' | 'gitlab'; config?: Record<string, unknown> } };
type Deployment = { id?: string; url?: string; latest_stage?: { name?: string; status?: string } };
type DeploymentLog = { data?: { line: string; ts?: string }[]; total?: number };
type DeploymentDetails = { id: string; url?: string; latest_stage?: { name?: string; status?: string }; stages?: { name?: string; status?: string }[] };

type SourceRepo = { owner: string; repo: string; branch: string; url: string };
const DEFAULT_SOURCE: SourceRepo = { owner: 'ziliudi', repo: 'bianxinblog', branch: 'main', url: 'https://github.com/ziliudi/bianxinblog' };
let selectedSource: SourceRepo = { ...DEFAULT_SOURCE };
const pageParams = new URLSearchParams(window.location.search);
const updateMode = pageParams.get('mode') === 'update';
const requestedProject = pageParams.get('project') || '';
const requestedOwner = pageParams.get('owner') || '';
const requestedRepo = pageParams.get('repo') || '';
const requestedBranch = pageParams.get('branch') || '';
const API = '/api/cf';
const DATABASES = [
  { suffix: 'config', binding: 'DB_CONFIG', sql: 'config.sql' },
  { suffix: 'users', binding: 'DB_USERS', sql: 'users.sql' },
  { suffix: 'posts', binding: 'DB_POSTS', sql: 'posts.sql' },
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
      <span class="secure"><span></span> Token 仅临时使用 · 不会持久保存</span>
    </header>
    <section class="hero">
      <div class="eyebrow">CLOUDFLARE · AUTOMATED DEPLOYMENT</div>
      <h1>把博客部署到<br><em>属于你的云端。</em></h1>
      <p>连接 Cloudflare 账户，复用已有 Pages 资源绑定；获取所选 GitHub 博客仓库的预构建发布包，并通过 Cloudflare Pages Direct Upload 部署。</p>
      <div class="repo-pill"><span class="github-icon">GH</span><span id="source-summary">github.com/ziliudi/bianxinblog</span><b id="source-branch-summary">· main</b></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><span class="step">01</span><div><h2>连接 Cloudflare</h2><p>使用具有所需账户权限的 API Token</p></div></div><span id="connection-state" class="state">未连接</span></div>
      <label class="field-label" for="token">Cloudflare API Token</label>
      <div class="token-row"><input id="token" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴 Cloudflare API Token" /><button id="connect" class="button secondary">验证并读取账户</button></div>
      <p class="hint">Token 仅保存在当前页面内存中；调用 Cloudflare API 时会经由本工具的无状态代理转发，不写入 Cookie 或 LocalStorage，也不会被持久化。刷新或关闭页面后即清除。</p>
      <div class="permission-box">
        <strong>Token 所需权限</strong>
        <div class="permission-grid">
          <span>Pages · Read + Write</span><span>D1 · Read + Edit/Write</span><span>Workers Scripts · Read + Write</span><span>Workers R2 Storage · Read + Write</span><span>Account Settings · Read</span>
        </div>
        <p>请将账户资源范围限定为需要部署的 Cloudflare 账户。按部署工具所需权限配置 Pages、D1、Workers Scripts、R2 和账户设置权限。</p>
      </div>
      <div id="account-wrap" class="hidden"><label class="field-label" for="account">Cloudflare 账户</label><select id="account"></select></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><span class="step">02</span><div><h2>部署配置</h2><p>选择或新建 Pages 项目</p></div></div><span class="tag">预构建包 · Direct Upload</span></div>
      <div class="source-choice">
        <label class="field-label" for="source-url">博客源码 GitHub 仓库</label>
        <input id="source-url" type="url" spellcheck="false" placeholder="https://github.com/用户名/仓库名" value="https://github.com/ziliudi/bianxinblog" />
        <div class="project-row"><div><label class="field-label" for="source-branch">源码分支</label><input id="source-branch" maxlength="100" spellcheck="false" value="main" placeholder="main" /></div><button id="source-apply" class="button secondary" type="button">应用源码仓库</button></div>
        <p class="hint">默认使用官方 BianXinBlog。你也可以填写自己的 GitHub 仓库。部署工具只负责下载所选博客仓库的发布包，不会将 BianXinDeploy 自身当作博客源码。自定义仓库需发布符合下方说明的构建包。</p>
      </div>
      <label class="field-label" for="project">Pages 项目名称</label>
      <div class="project-row"><input id="project" maxlength="58" placeholder="例如 xinblog-site" /><select id="existing"><option value="">新建 Pages 项目</option></select></div>
      <div class="resource-grid">
        <div><span class="resource-icon">D1</span><strong>3 个数据库</strong><small id="resource-d1-preview">项目名config · 项目名users · 项目名posts</small></div>
        <div><span class="resource-icon">R2</span><strong>媒体存储桶</strong><small id="resource-bucket-preview">项目名media</small></div>
        <div><span class="resource-icon">AI</span><strong>Workers AI</strong><small>自动绑定为 AI</small></div>
      </div>
      <div class="notice"><strong>Direct Upload 部署说明</strong><p>无需连接 Cloudflare GitHub App，也无需授权你的 GitHub 仓库。本工具从你选择的 GitHub 仓库 Releases 下载已构建的站点文件和 Pages Worker，再上传到你选择的 Pages 项目。更新时只替换程序文件，不会重新初始化或清空 D1 数据库和 R2 媒体文件。</p></div>
      <button id="deploy" class="button primary" disabled><span>开始一键部署</span><span aria-hidden="true">↗</span></button>
      <p class="hint">首次部署会逐项检查并复用现有 D1、R2 绑定；缺少的资源会按全新部署的命名规则自动创建，并绑定到 Pages。旧版 DB_MEDIA 媒体数据库会在移除绑定后删除，媒体文件统一存储在 R2。新建资源以 Pages 项目名称作为前缀，例如 good 项目会创建 goodconfig、goodusers、goodposts 和 goodmedia。R2 存储桶内的媒体对象路径及原有分类保持不变，不额外增加项目名前缀目录。更新模式只上传博客程序文件，保留现有业务数据库、媒体文件和运行时绑定；首次部署迁移时会移除并删除已废弃的 DB_MEDIA 数据库。</p>
    </section>
    <section id="progress-panel" class="panel hidden">
      <div class="panel-head"><div><span class="step">03</span><div><h2>部署进度</h2><p>正在配置 Cloudflare 资源</p></div></div><div class="progress-actions"><button id="copy-logs" class="button secondary" type="button">复制部署日志</button><span id="progress-state" class="state">执行中</span></div></div>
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

const tokenInput = $('#token') as HTMLInputElement;
const accountSelect = $('#account') as HTMLSelectElement;
const projectInput = $('#project') as HTMLInputElement;
const existingSelect = $('#existing') as HTMLSelectElement;
const resourceD1Preview = $('#resource-d1-preview');
const resourceBucketPreview = $('#resource-bucket-preview');
function updateResourceNamesPreview() {
  const projectName = projectInput.value.trim() || '项目名';
  resourceD1Preview.textContent = [projectName + 'config', projectName + 'users', projectName + 'posts'].join(' · ');
  resourceBucketPreview.textContent = projectName + 'media';
}
updateResourceNamesPreview();
const connectButton = $('#connect') as HTMLButtonElement;
const deployButton = $('#deploy') as HTMLButtonElement;
if (updateMode) {
  $('.hero h1').innerHTML = '更新你的博客<br><em>由管理员决定何时部署。</em>';
  $('.hero > p').textContent = '即将下载 BianXinBlog 官方最新发布包，并通过 Cloudflare Pages Direct Upload 更新所选博客。数据库、媒体文件和现有资源绑定将保留。';
  $('.tag').textContent = '管理员手动更新';
  $('.resource-grid').classList.add('hidden');
  $('#project').setAttribute('placeholder', '选择需要更新的 Pages 项目');
  if (requestedProject) (document.querySelector<HTMLInputElement>('#project')!).value = requestedProject;
  deployButton.querySelector('span')!.textContent = '确认更新博客';
}
$('#copyright-years').textContent = currentYear === 2026 ? '2026' : `2026–${currentYear}`;

if (requestedOwner && requestedRepo) {
  ($('#source-url') as HTMLInputElement).value = 'https://github.com/' + requestedOwner + '/' + requestedRepo;
  ($('#source-branch') as HTMLInputElement).value = requestedBranch || 'main';
  refreshSource();
}
$('#source-apply').addEventListener('click', () => { if (refreshSource()) log('已选择源码仓库：' + selectedSource.url + '（' + selectedSource.branch + '）', 'success'); });

type LogEntry = { timestamp: string; kind: 'info' | 'success' | 'error' | 'warn'; message: string };
const deploymentLogs: LogEntry[] = [];

function log(message: string, kind: LogEntry['kind'] = 'info') {
  const timestamp = new Date().toISOString();
  deploymentLogs.push({ timestamp, kind, message });
  const row = document.createElement('div');
  row.className = `log ${kind}`;
  const time = document.createElement('time');
  time.textContent = new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false });
  time.title = timestamp;
  const content = document.createElement('span');
  content.textContent = message;
  row.append(time, content);
  $('#logs').append(row);
  row.scrollIntoView({ block: 'nearest' });
}

async function copyDeploymentLogs() {
  const header = [
    'BianXinDeploy 部署诊断日志',
    '导出时间：' + new Date().toISOString(),
    '源码仓库：' + selectedSource.owner + '/' + selectedSource.repo,
    '源码分支：' + selectedSource.branch,
    'Pages 项目：' + (projectInput.value.trim() || existingSelect.value || '未选择'),
    '模式：' + (updateMode ? '更新' : '首次部署'),
    '----------------------------------------',
  ];
  const body = deploymentLogs.map((entry) =>
    '[' + entry.timestamp + '] [' + entry.kind.toUpperCase() + '] ' + entry.message
  );
  const output = [...header, ...body].join('\\n');
  try {
    await navigator.clipboard.writeText(output);
    const button = $('#copy-logs') as HTMLButtonElement;
    const previous = button.textContent || '复制部署日志';
    button.textContent = '已复制';
    window.setTimeout(() => { button.textContent = previous; }, 1800);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = output;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    log(copied ? '部署日志已复制到剪贴板。' : '浏览器不允许自动复制，请检查剪贴板权限。', copied ? 'success' : 'error');
  }
}

function refreshSource(): boolean {
  const urlInput = $('#source-url') as HTMLInputElement;
  const branchInput = $('#source-branch') as HTMLInputElement;
  const raw = urlInput.value.trim();
  const match = raw.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\.git)?(?:\/tree\/([A-Za-z0-9_.-]+))?\/?$/i);
  if (!match) {
    alert('请输入有效的 GitHub 仓库地址，例如 https://github.com/用户名/仓库名');
    return false;
  }
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  const branch = (match[3] || branchInput.value.trim() || 'main');
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(branch)) {
    alert('分支名称格式不正确。');
    return false;
  }
  if (owner.toLowerCase() === 'ziliudi' && repo.toLowerCase() === 'bianxindeploy') {
    alert('不能将 BianXinDeploy 部署工具仓库作为博客源码。请填写 BianXinBlog 或其他博客项目仓库。');
    return false;
  }
  selectedSource = { owner, repo, branch, url: 'https://github.com/' + owner + '/' + repo };
  $('#source-summary').textContent = owner + '/' + repo;
  $('#source-branch-summary').textContent = '· ' + branch;
  return true;
}

function setConnection(connected: boolean, label: string) {
  const state = $('#connection-state');
  state.textContent = label;
  state.className = `state ${connected ? 'connected' : ''}`;
  deployButton.disabled = !connected || running || !selectedAccount;
}

async function cfWithBearer<T>(path: string, bearer: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer ' + bearer);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const method = init.method || 'GET';
  log('Cloudflare API 请求：' + method + ' ' + path);
  const response = await fetch(API + path, { ...init, headers });
  const responseText = await response.text();
  let payload: CFResult<T> | undefined;
  try { payload = JSON.parse(responseText) as CFResult<T>; }
  catch {
    const preview = responseText.slice(0, 500).replace(/\\s+/g, ' ');
    throw new Error('Cloudflare API 返回非 JSON 响应：' + method + ' ' + path + '；HTTP ' + response.status +
      ' ' + response.statusText + '；Content-Type=' + (response.headers.get('content-type') || '未知') +
      '；响应内容=' + (preview || '空响应'));
  }
  if (!response.ok || !payload?.success) {
    const detail = payload?.errors?.map((item) => item.message).join('；') || response.statusText || '无错误详情';
    log('Cloudflare API 请求失败：' + method + ' ' + path + '；HTTP ' + response.status + '；' + detail, 'error');
    throw new Error('Cloudflare API 请求失败：' + method + ' ' + path + '；HTTP ' + response.status + '；' + detail);
  }
  log('Cloudflare API 请求成功：' + method + ' ' + path + '；HTTP ' + response.status, 'success');
  return payload.result;
}

async function cf<T>(path: string, init: RequestInit = {}): Promise<T> {
  return cfWithBearer<T>(path, token, init);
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
  if (requestedProject && projects.some((item) => item.name === requestedProject)) {
    existingSelect.value = requestedProject;
    projectInput.value = requestedProject;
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
    log('部署流程发生未捕获异常：' + message, 'error');
    if (error instanceof Error && error.stack) log('异常堆栈：' + error.stack.split('\\n').slice(0, 6).join(' | '), 'error');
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

async function deleteObsoleteMediaDatabase(id: string) {
  // 旧版 DB_MEDIA 绑定可能残留已被用户手动删除的 D1 UUID。
  // 这类陈旧绑定不应阻断首次部署：新配置已不再包含 DB_MEDIA，
  // 因此数据库不存在时只记录提示；存在时才执行清理。
  const databases = await listAllD1();
  const database = databases.find((item) => item.uuid === id);
  if (!database) {
    log('旧版 DB_MEDIA 绑定引用的 D1 数据库已不在当前账户中（ID：' + id + '）；跳过删除，不影响部署。', 'warn');
    return;
  }
  await cf(`${accountPath()}/d1/database/${encodeURIComponent(id)}`, { method: 'DELETE' });
  log('已删除旧版媒体 D1 数据库 DB_MEDIA：' + database.name + '；媒体存储现由 R2 MEDIA_BUCKET 承担。', 'success');
}

async function ensureBucket(baseName: string): Promise<string> {
  const result = await cf<{ buckets: { name: string }[] }>(`${accountPath()}/r2/buckets`);
  const buckets = result.buckets || [];
  const occupied = new Set(buckets.map((bucket) => bucket.name));
  for (let index = 0; index < 1000; index++) {
    const candidate = numberedName(baseName, index);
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
  throw new Error(`无法为 R2 存储桶 ${baseName} 找到可用名称（已尝试 1000 个编号）。`);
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
      // Explicit null removes the obsolete binding from existing Pages projects.
      DB_MEDIA: null,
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
    log('部署状态轮询 ' + (attempt + 1) + '/120：阶段=' + (stage?.name || '等待中') + '；状态=' + (stage?.status || '未知') +
      '；Deployment ID=' + deploymentId);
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


function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function fileExtension(path: string): string {
  const fileName = path.split('/').pop() || '';
  const dot = fileName.lastIndexOf('.');
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1) : '';
}

function mimeType(path: string): string {
  const extension = fileExtension(path).toLowerCase();
  const types: Record<string, string> = {
    html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
    json: 'application/json; charset=utf-8', svg: 'image/svg+xml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    gif: 'image/gif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2',
    ttf: 'font/ttf', txt: 'text/plain; charset=utf-8', xml: 'application/xml',
    wasm: 'application/wasm', mp3: 'audio/mpeg', mp4: 'video/mp4',
  };
  return types[extension] || 'application/octet-stream';
}

async function directUploadLatest(name: string): Promise<{ deployment: Deployment; tag: string; commit: string }> {
  log('正在从 ' + selectedSource.owner + '/' + selectedSource.repo + ' 获取预构建文件…');
  const sourceParams = new URLSearchParams({ owner: selectedSource.owner, repo: selectedSource.repo, branch: selectedSource.branch });
  log('请求发布包接口：GET /api/source/latest?' + sourceParams.toString());
  const archiveResponse = await fetch('/api/source/latest?' + sourceParams.toString(), { cache: 'no-store' });
  log('发布包接口响应：HTTP ' + archiveResponse.status + ' ' + archiveResponse.statusText +
    '；Content-Type=' + (archiveResponse.headers.get('content-type') || '未知') +
    '；GitHub 状态=' + (archiveResponse.headers.get('X-BianXinBlog-Source-Status') || '未提供'));
  if (!archiveResponse.ok) {
    const detail = await archiveResponse.text().catch(() => '');
    let diagnostic = detail;
    try {
      const parsed = JSON.parse(detail) as { error?: string; githubStatus?: string; githubRequestId?: string; downloadStatus?: string };
      diagnostic = parsed.error || detail;
      if (parsed.githubStatus) diagnostic += '；GitHub HTTP=' + parsed.githubStatus;
      if (parsed.githubRequestId) diagnostic += '；GitHub Request ID=' + parsed.githubRequestId;
      if (parsed.downloadStatus) diagnostic += '；附件下载 HTTP=' + parsed.downloadStatus;
    } catch { /* Keep raw response body for diagnostics. */ }
    log('发布包获取失败，接口返回：' + (diagnostic || '无错误详情'), 'error');
    throw new Error('获取 ' + selectedSource.owner + '/' + selectedSource.repo + ' 发布包失败：HTTP ' + archiveResponse.status + '；' + (diagnostic || '无错误详情'));
  }
  const tag = archiveResponse.headers.get('X-BianXinBlog-Release') || 'latest';
  const commit = archiveResponse.headers.get('X-BianXinBlog-Commit') || '';
  const zip = new Uint8Array(await archiveResponse.arrayBuffer());
  log('发布包下载完成：版本=' + tag + '；大小=' + zip.byteLength + ' bytes；Commit=' + (commit || 'Release 未提供') +
    '；缓存=' + (archiveResponse.headers.get('X-BianXinBlog-Release-Cache') || '未知'));
  if (!zip.length) throw new Error('所选仓库发布包为空，请稍后重试。');

  log('开始解压 ZIP，检查文件结构与 Pages Worker…');
  const unpacked = unzipSync(zip);
  log('ZIP 解压成功，压缩包内共读取 ' + Object.keys(unpacked).length + ' 个条目。');
  const assets: { path: string; hash: string; base64: string; contentType: string }[] = [];
  let worker: Uint8Array | undefined;
  const special: Record<string, Uint8Array> = {};
  for (const [rawPath, bytes] of Object.entries(unpacked)) {
    const path = rawPath.replace(/^\.\//, '').replace(/\\/g, '/');
    if (!path || path.endsWith('/') || path.split('/').includes('..')) continue;
    if (path === '_worker.js') { worker = bytes; continue; }
    if (path === '_headers' || path === '_redirects' || path === '_routes.json') { special[path] = bytes; continue; }
    if (path.split('/').some((part) => part === '.git' || part === 'node_modules' || part === '.wrangler') || path.endsWith('.DS_Store')) continue;
    if (bytes.byteLength > 25 * 1024 * 1024) throw new Error('文件超过 Cloudflare Pages 单文件 25 MiB 限制：' + path);
    const extension = fileExtension(path);
    const base64 = bytesToBase64(bytes);
    const hash = bytesToHex(blake3(utf8ToBytes(base64 + extension), { dkLen: 16 }));
    assets.push({ path: '/' + path, hash, base64, contentType: mimeType(path) });
  }
  if (!worker?.byteLength) throw new Error('发布包缺少根目录 _worker.js，已停止部署以免发布一个没有后端的博客。');
  if (worker.byteLength > 25 * 1024 * 1024) throw new Error('Pages Worker 文件超过 Cloudflare 25 MiB 限制，已停止部署。');
  if (!assets.some((asset) => asset.path === '/index.html')) throw new Error('发布包缺少 index.html，已停止部署。');
  if (assets.length > 20000) throw new Error('发布包文件数量超过 Cloudflare Pages 的 20,000 个文件限制。');

  log('文件结构检查通过：静态文件=' + assets.length + '；Worker=' + worker.byteLength + ' bytes；特殊配置文件=' + Object.keys(special).join(', '));
  log('正在请求 Cloudflare Pages Direct Upload 上传授权：项目=' + name + '。');
  const uploadInfo = await cf<{ jwt: string }>(accountPath() + '/pages/projects/' + encodeURIComponent(name) + '/upload-token');
  if (!uploadInfo.jwt) throw new Error('Cloudflare 未返回 Direct Upload 上传授权。');
  const jwt = uploadInfo.jwt;
  const hashes = assets.map((asset) => asset.hash);
  log('正在向 Cloudflare 查询文件哈希：总文件数=' + hashes.length + '。');
  const missing = new Set(await cfWithBearer<string[]>('/pages/assets/check-missing', jwt, {
    method: 'POST', body: JSON.stringify({ hashes }),
  }));
  log('Cloudflare 哈希检查完成：需要上传=' + missing.size + '；可复用=' + (assets.length - missing.size) + '。开始分批上传…');

  const uploadQueue = assets.filter((asset) => missing.has(asset.hash));
  let batch: typeof uploadQueue = [];
  let batchCharacters = 2;
  let uploadedCount = 0;
  const flushBatch = async () => {
    if (!batch.length) return;
    const payload = batch.map((asset) => ({
      base64: true,
      key: asset.hash,
      metadata: { contentType: asset.contentType },
      value: asset.base64,
    }));
    log('正在上传批次：文件数=' + batch.length + '；请求体约=' + Math.round(batchCharacters / 1024) + ' KiB。');
    await cfWithBearer('/pages/assets/upload', jwt, { method: 'POST', body: JSON.stringify(payload) });
    uploadedCount += batch.length;
    log('静态文件上传批次成功：' + uploadedCount + '/' + uploadQueue.length);
    batch = [];
    batchCharacters = 2;
  };
  for (const asset of uploadQueue) {
    if (batch.length && (batch.length >= 500 || batchCharacters + asset.base64.length > 28 * 1024 * 1024)) {
      await flushBatch();
    }
    batch.push(asset);
    batchCharacters += asset.base64.length + 200;
  }
  await flushBatch();

  log('静态文件上传阶段完成，正在登记 ' + hashes.length + ' 个文件哈希。');
  await cfWithBearer('/pages/assets/upsert-hashes', jwt, {
    method: 'POST', body: JSON.stringify({ hashes }),
  });
  log('文件哈希登记成功。', 'success');

  const manifest: Record<string, string> = {};
  for (const asset of assets) manifest[asset.path] = asset.hash;
  const form = new FormData();
  form.set('manifest', JSON.stringify(manifest));
  const projectDetails = await cf<PagesProjectDetails>(accountPath() + '/pages/projects/' + encodeURIComponent(name));
  form.set('branch', projectDetails.production_branch || 'main');
  form.set('commit_dirty', 'false');
  if (commit) form.set('commit_hash', commit);
  form.set('commit_message', 'Deploy ' + selectedSource.owner + '/' + selectedSource.repo + ' release ' + tag);
  form.set('pages_build_output_dir', 'dist');
  form.set('_worker.js', new Blob([toArrayBuffer(worker)], { type: 'application/javascript' }), '_worker.js');
  for (const key of ['_headers', '_redirects', '_routes.json']) {
    if (special[key]) form.set(key, new Blob([toArrayBuffer(special[key])], { type: 'text/plain' }), key);
  }

  log('正在读取 Pages 项目生产分支与运行时配置。');
  log('静态文件与 Worker 已准备完成，正在创建 Cloudflare Pages Direct Upload 部署…');
  const deployment = await cf<Deployment>(accountPath() + '/pages/projects/' + encodeURIComponent(name) + '/deployments', {
    method: 'POST', body: form,
  });
  log('Cloudflare 已接受 Direct Upload 请求：Deployment ID=' + (deployment.id || '未返回') +
    '；URL=' + (deployment.url || '尚未提供') + '；阶段=' + (deployment.latest_stage?.name || '待查询') + '/' + (deployment.latest_stage?.status || '未知'), 'success');
  if (!deployment.id) throw new Error('Cloudflare 未返回 Deployment ID，无法跟踪部署状态。');
  return { deployment, tag, commit };
}

async function verifyBlogProjectBindings(name: string) {
  const details = await cf<PagesProjectDetails>(accountPath() + '/pages/projects/' + encodeURIComponent(name));
  const production = details.deployment_configs?.production || {};
  const missing: string[] = DATABASES
    .filter((definition) => !production.d1_databases?.[definition.binding]?.id)
    .map((definition) => definition.binding);
  if (!production.r2_buckets?.MEDIA_BUCKET?.name) missing.push('MEDIA_BUCKET');
  if (!production.env_vars?.JWT_SECRET) missing.push('JWT_SECRET');
  if (missing.length) {
    throw new Error('所选 Pages 项目缺少 BianXinBlog 必需的生产绑定：' + missing.join('、') + '。为避免覆盖其他网站或发布后导致博客故障，已停止更新。请确认选择的是已部署的 BianXinBlog 项目。');
  }
  log('已确认目标 Pages 项目具备 BianXinBlog 所需的 D1、R2 和 JWT_SECRET 绑定。', 'success');
}

async function disableAutomaticGitDeployments(name: string) {
  const details = await cf<PagesProjectDetails>(accountPath() + '/pages/projects/' + encodeURIComponent(name));
  const source = details.source;
  if (!source?.type || !source.config) {
    log('该 Pages 项目没有 Git 自动部署来源，保持 Direct Upload 模式。', 'success');
    return;
  }
  const config = source.config;
  if (config.deployments_enabled === false &&
      config.production_deployments_enabled === false &&
      config.preview_deployment_setting === 'none') {
    log('已确认 Git 自动部署关闭，后续更新仅由管理员手动触发。', 'success');
    return;
  }
  await cf(accountPath() + '/pages/projects/' + encodeURIComponent(name), {
    method: 'PATCH',
    body: JSON.stringify({
      source: {
        type: source.type,
        config: {
          ...config,
          deployments_enabled: false,
          production_deployments_enabled: false,
          preview_deployment_setting: 'none',
        },
      },
    }),
  });
  log('已关闭该项目的 Git 自动部署；源码更新只会提示管理员，不会自动上线。', 'success');
}

async function ensurePages(name: string, ids: Record<string, string>, bucketName: string, productionSecret?: string, previewSecret?: string) {
  const productionConfig = deploymentConfig(ids, bucketName, productionSecret);
  const previewConfig = deploymentConfig(ids, bucketName, previewSecret);
  const current = projects.find((project) => project.name === name);
  if (current) {
    await disableAutomaticGitDeployments(name);
    await cf(accountPath() + '/pages/projects/' + encodeURIComponent(name), {
      method: 'PATCH',
      body: JSON.stringify({ deployment_configs: { production: productionConfig, preview: previewConfig } }),
    });
    log('已保留原 Git 来源连接信息并关闭自动部署，仅更新运行时资源绑定：' + name, 'success');
  } else {
    await cf(accountPath() + '/pages/projects', {
      method: 'POST',
      body: JSON.stringify({
        name,
        production_branch: 'main',
        deployment_configs: { production: productionConfig, preview: previewConfig },
      }),
    });
    log('已创建 Cloudflare Pages Direct Upload 项目：' + name, 'success');
  }
}


async function runDeployment() {
  const name = projectInput.value.trim() || existingSelect.value;
  if (!name) return alert('请填写或选择 Pages 项目名称');
  if (!/^[a-z0-9][a-z0-9-]{0,57}[a-z0-9]$|^[a-z0-9]$/.test(name)) return alert('Pages 项目名称仅允许小写字母、数字和连字符，且不能以连字符开头或结尾。');
  if (!selectedAccount || !token) return alert('请先连接 Cloudflare');
  if (!refreshSource()) return;
  const currentProject = projects.find((project) => project.name === name);
  if (updateMode && !currentProject) return alert('更新模式必须选择当前 Cloudflare 账户中已经存在的博客 Pages 项目。');
  const prompt = updateMode
    ? '即将从 ' + selectedSource.owner + '/' + selectedSource.repo + '（' + selectedSource.branch + ' 分支）发布包更新「' + name + '」。本次只替换站点文件和 Worker，不执行 SQL，不修改或删除 D1、R2 数据及现有绑定。确认继续吗？'
    : '即将从 ' + selectedSource.owner + '/' + selectedSource.repo + '（' + selectedSource.branch + ' 分支）发布包部署「' + name + '」。工具将复用或创建博客所需 D1、R2 资源，并保留已有资源。首次初始化数据库前请确保数据已备份。继续吗？';
  if (!confirm(prompt)) return;

  running = true;
  deployButton.disabled = true;
  $('#progress-panel').classList.remove('hidden');
  $('#logs').innerHTML = '';
  deploymentLogs.length = 0;
  log('部署任务开始。目标=' + name + '；账户 ID=' + selectedAccount + '；源码=' + selectedSource.owner + '/' + selectedSource.repo + '@' + selectedSource.branch + '；模式=' + (updateMode ? '更新' : '首次部署'));
  $('#result').classList.add('hidden');
  $('#progress-state').textContent = '执行中';
  try {
    let secretToShow: string | undefined;
    if (!updateMode) {
      let previousBindings: PagesRuntimeBindings = {};
      let previousPreviewBindings: PagesRuntimeBindings = {};
      if (currentProject) {
        log('目标 Pages 项目已存在，正在读取生产/预览环境资源绑定。');
        const details = await cf<PagesProjectDetails>(accountPath() + '/pages/projects/' + encodeURIComponent(name));
        previousBindings = details.deployment_configs?.production || {};
        previousPreviewBindings = details.deployment_configs?.preview || {};
        log('现有资源绑定读取完成：生产 D1=' + Object.keys(previousBindings.d1_databases || {}).join(',') +
          '；生产 R2=' + Object.keys(previousBindings.r2_buckets || {}).join(',') +
          '；生产 JWT_SECRET=' + Boolean(previousBindings.env_vars?.JWT_SECRET) +
          '；预览 JWT_SECRET=' + Boolean(previousPreviewBindings.env_vars?.JWT_SECRET));
      }

      const ids: Record<string, string> = {};
      const databaseDefinitions = DATABASES.map((definition) => ({ ...definition, name: name + definition.suffix }));
      const bucketBaseName = name + 'media';
      let bucketName: string;
      const existingD1Bindings = previousBindings.d1_databases || {};
      const existingR2Bindings = previousBindings.r2_buckets || {};
      const hasExistingResourceBindings =
        Object.keys(existingD1Bindings).length > 0 || Object.keys(existingR2Bindings).length > 0;

      const obsoleteMediaDatabaseIds = new Set<string>();
      for (const definition of databaseDefinitions) {
        const boundId = existingD1Bindings[definition.binding]?.id;
        let database: D1Database;
        if (boundId) {
          database = await ensureD1(definition.name, boundId);
          ids[definition.binding] = database.uuid;
          log('复用已绑定数据库 ' + definition.binding + '：' + database.name, 'success');
        } else {
          log('Pages 缺少 ' + definition.binding + ' 绑定，按全新部署命名规则创建：' + definition.name);
          database = await ensureD1(definition.name);
          ids[definition.binding] = database.uuid;
          log('新建数据库 ' + definition.binding + '：' + database.name, 'success');
        }
        await initializeD1(database, definition.sql);
      }

      const existingBucket = existingR2Bindings.MEDIA_BUCKET?.name;
      if (existingBucket) {
        bucketName = existingBucket;
        log('沿用已有 R2 存储桶：' + existingBucket, 'success');
      } else {
        log('Pages 缺少 MEDIA_BUCKET 绑定，按全新部署命名规则创建：' + bucketBaseName);
        bucketName = await ensureBucket(bucketBaseName);
      }

      // DB_MEDIA is obsolete: media files are stored in R2 (MEDIA_BUCKET), not D1.
      const obsoleteMediaDatabaseId = existingD1Bindings.DB_MEDIA?.id;
      if (obsoleteMediaDatabaseId) obsoleteMediaDatabaseIds.add(obsoleteMediaDatabaseId);
      const previewMediaDatabaseId = previousPreviewBindings.d1_databases?.DB_MEDIA?.id;
      if (previewMediaDatabaseId) obsoleteMediaDatabaseIds.add(previewMediaDatabaseId);

      if (hasExistingResourceBindings) {
        log('已逐项检查现有绑定：存在的资源继续复用，缺失的资源自动创建；不会因部分绑定缺失而中止。', 'success');
      }

      const productionHasJwtSecret = Boolean(previousBindings.env_vars?.JWT_SECRET);
      const previewHasJwtSecret = Boolean(previousPreviewBindings.env_vars?.JWT_SECRET);
      const productionSecret = productionHasJwtSecret ? undefined : generateSecret();
      const previewSecret = previewHasJwtSecret ? undefined : (productionSecret || generateSecret());
      secretToShow = productionSecret || previewSecret;
      if (secretToShow) log('自动生成并配置缺失的 JWT_SECRET 机密变量。', 'success');
      else log('检测到生产与预览环境均已有 JWT_SECRET，保持原密钥不变。', 'success');

      log('配置 Pages 运行时绑定并创建 Direct Upload 项目…');
      await ensurePages(name, ids, bucketName, productionSecret, previewSecret);
      for (const obsoleteId of obsoleteMediaDatabaseIds) {
        await deleteObsoleteMediaDatabase(obsoleteId);
      }
    } else {
      log('更新模式已启用：跳过 D1/R2 创建、SQL 初始化和环境变量修改。', 'success');
      await verifyBlogProjectBindings(name);
      await disableAutomaticGitDeployments(name);
    }

    log('资源准备阶段完成，开始获取发布包并上传站点文件。');
    const uploaded = await directUploadLatest(name);
    log('已创建部署 ' + uploaded.deployment.id + '（' + uploaded.tag + '），正在检查上线状态…', 'success');
    $('#progress-state').textContent = '部署中';
    const details = await waitForDeployment(name, uploaded.deployment.id!);
    if (details.latest_stage?.status !== 'success' || details.latest_stage?.name !== 'deploy') {
      await showDeploymentFailure(name, uploaded.deployment.id!, details);
      appendSecretPanel($('#result'), secretToShow);
      return;
    }

    const siteUrl = 'https://' + name + '.pages.dev';
    const result = $('#result');
    result.classList.remove('hidden');
    const heading = document.createElement('h3');
    heading.textContent = updateMode ? '博客更新成功' : '博客部署成功';
    const link = document.createElement('a');
    link.href = siteUrl;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = siteUrl;
    const versionText = document.createElement('p');
    versionText.textContent = '已部署版本：' + uploaded.tag;
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = '数据库、媒体存储和现有资源绑定均已保留。';
    result.append(heading, link, versionText, note);
    $('#progress-state').textContent = '部署成功';
    log('部署成功，站点地址：' + siteUrl, 'success');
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
    note.textContent = '本次部署未完成。请根据上方错误信息检查配置。';
    result.append(heading, cause, note);
  } finally {
    running = false;
    deployButton.disabled = !token || !selectedAccount;
  }
}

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
  updateResourceNamesPreview();
});
projectInput.addEventListener('input', () => {
  if (existingSelect.value && projectInput.value !== existingSelect.value) existingSelect.value = '';
  updateResourceNamesPreview();
  deployButton.disabled = !token || !selectedAccount || running;
});
deployButton.addEventListener('click', runDeployment);
$('#copy-logs').addEventListener('click', copyDeploymentLogs);
window.addEventListener('beforeunload', () => { token = ''; });
refreshSource();
