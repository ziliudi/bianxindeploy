type PagesContext = { request: Request };

const ASSET_NAME = 'bianxinblog-pages.zip';
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;
const RELEASE_CACHE_TTL_SECONDS = 180;
const releaseCache = new Map<string, { expiresAt: number; releases: GitHubRelease[] }>();

type GitHubAsset = { name: string; browser_download_url: string; size?: number; state?: string };
type GitHubRelease = {
  tag_name?: string;
  name?: string;
  body?: string;
  target_commitish?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
};

function jsonError(message: string, status: number, details: Record<string, string> = {}) {
  return Response.json({ error: message, ...details }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-BianXinBlog-Source-Status': String(status) },
  });
}

function githubErrorMessage(response: Response, body: string): string {
  let message = body.slice(0, 1200);
  try {
    const parsed = JSON.parse(body) as { message?: string; documentation_url?: string };
    if (parsed.message) message = parsed.message;
  } catch { /* GitHub may return a non-JSON error page. */ }

  const remaining = response.headers.get('x-ratelimit-remaining');
  const reset = response.headers.get('x-ratelimit-reset');
  if (response.status === 403 && remaining === '0') {
    const resetText = reset ? new Date(Number(reset) * 1000).toISOString() : '未知';
    return 'GitHub API 请求次数已达到限额（HTTP 403，rate limit remaining=0），预计重置时间：' + resetText + '。';
  }
  if (response.status === 429) return 'GitHub API 返回请求过于频繁（HTTP 429）。请稍后重试。' + (message ? ' 上游信息：' + message : '');
  return 'GitHub Releases API 请求失败（HTTP ' + response.status + '）：' + (message || response.statusText || '无错误详情') +
    (remaining !== null ? '；剩余请求次数：' + remaining : '') +
    (reset ? '；限额重置时间：' + new Date(Number(reset) * 1000).toISOString() : '') +
    (response.headers.get('x-github-request-id') ? '；GitHub Request ID：' + response.headers.get('x-github-request-id') : '');
}

export async function onRequest({ request }: PagesContext): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  }

  const url = new URL(request.url);
  const owner = url.searchParams.get('owner') || 'ziliudi';
  const repo = url.searchParams.get('repo') || 'bianxinblog';
  const branch = url.searchParams.get('branch') || 'main';

  if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo) || !SAFE_SEGMENT.test(branch) ||
      owner === '.' || owner === '..' || repo === '.' || repo === '..' ||
      (owner.toLowerCase() === 'ziliudi' && repo.toLowerCase() === 'bianxindeploy')) {
    return jsonError('源码仓库参数无效。BianXinDeploy 不能被用作博客源码仓库。', 400);
  }

  const cacheKey = owner.toLowerCase() + '/' + repo.toLowerCase();
  try {
    let releases: GitHubRelease[];
    const cached = releaseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      releases = cached.releases;
    } else {
      const apiUrl = 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) + '/releases?per_page=10';
      const releaseResponse = await fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'BianXinDeploy/1.0',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      if (!releaseResponse.ok) {
        const body = await releaseResponse.text().catch(() => '');
        const message = githubErrorMessage(releaseResponse, body);
        return jsonError(message, releaseResponse.status === 404 ? 404 : releaseResponse.status === 403 || releaseResponse.status === 429 ? releaseResponse.status : 502, {
          githubStatus: String(releaseResponse.status),
          githubRequestId: releaseResponse.headers.get('x-github-request-id') || '',
        });
      }

      const payload = await releaseResponse.json() as unknown;
      if (!Array.isArray(payload)) {
        return jsonError('GitHub Releases API 返回的数据格式异常：预期为 Release 数组。', 502);
      }
      releases = payload as GitHubRelease[];
      releaseCache.set(cacheKey, { releases, expiresAt: Date.now() + RELEASE_CACHE_TTL_SECONDS * 1000 });
      if (releaseCache.size > 100) {
        const oldestKey = releaseCache.keys().next().value;
        if (oldestKey) releaseCache.delete(oldestKey);
      }
    }

    const release = releases.find((item) =>
      !item.draft && item.assets?.some((candidate) => candidate.name === ASSET_NAME && candidate.state !== 'starter') &&
      (!item.target_commitish || item.target_commitish === branch || branch === 'main')
    );
    const asset = release?.assets?.find((item) => item.name === ASSET_NAME);
    if (!release?.tag_name || !asset?.browser_download_url) {
      return jsonError('仓库 ' + owner + '/' + repo + ' 的已发布 Release 中没有找到 ' + ASSET_NAME +
        '。请确认已发布非 Draft Release，并将构建包作为同名附件上传；ZIP 根目录必须包含 index.html 和 _worker.js。', 404);
    }

    const archive = await fetch(asset.browser_download_url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'BianXinDeploy/1.0', Accept: 'application/octet-stream' },
    });
    if (!archive.ok || !archive.body) {
      const body = await archive.text().catch(() => '');
      return jsonError('已找到 Release ' + release.tag_name + ' 和附件 ' + ASSET_NAME +
        '，但下载附件失败（HTTP ' + archive.status + '）：' + body.slice(0, 800), 502, {
          downloadStatus: String(archive.status),
          releaseTag: release.tag_name,
        });
    }

    const archiveBytes = await archive.arrayBuffer();
    if (archiveBytes.byteLength < 4) {
      return jsonError('Release ' + release.tag_name + ' 的附件响应为空或文件过小（' + archiveBytes.byteLength + ' bytes）。', 502);
    }
    const signature = new Uint8Array(archiveBytes, 0, 4);
    if (signature[0] !== 0x50 || signature[1] !== 0x4b) {
      const preview = new TextDecoder().decode(new Uint8Array(archiveBytes, 0, Math.min(200, archiveBytes.byteLength)));
      return jsonError('GitHub 附件下载返回的内容不是 ZIP 文件。HTTP ' + archive.status + '，Content-Type：' +
        (archive.headers.get('content-type') || '未知') + '；响应开头：' + preview.slice(0, 160), 502);
    }

    const commit = release.body?.match(/Commit:\s*([a-f0-9]{40})/i)?.[1] || '';
    const headers = new Headers({
      'Content-Type': 'application/zip',
      'Content-Length': String(archiveBytes.byteLength),
      'Content-Disposition': 'attachment; filename="bianxinblog-pages.zip"',
      'Cache-Control': 'public, max-age=60, s-maxage=180',
      'X-BianXinBlog-Release': release.tag_name,
      'X-BianXinBlog-Commit': commit,
      'X-BianXinBlog-Source': owner + '/' + repo,
      'X-BianXinBlog-Branch': branch,
      'X-BianXinBlog-Archive-Bytes': String(archiveBytes.byteLength),
      'X-BianXinBlog-Release-Cache': cached && cached.expiresAt > Date.now() ? 'HIT' : 'MISS',
    });
    return new Response(archiveBytes, { status: 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError('获取 GitHub 发布包时发生异常：' + message, 502);
  }
}
