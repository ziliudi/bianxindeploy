type PagesContext = { request: Request };

const ASSET_NAME = 'bianxinblog-pages.zip';
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

function jsonError(message: string, status: number, details: Record<string, string> = {}) {
  return Response.json({ error: message, ...details }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-BianXinBlog-Source-Status': String(status) },
  });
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

  try {
    // Resolve the latest stable release through GitHub's web page, not its REST API.
    // This avoids the unauthenticated GitHub API rate limit entirely.
    const releasePageUrl = 'https://github.com/' + encodeURIComponent(owner) + '/' +
      encodeURIComponent(repo) + '/releases/latest';
    const releasePage = await fetch(releasePageUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'BianXinDeploy/1.0', Accept: 'text/html' },
    });
    if (!releasePage.ok) {
      const body = await releasePage.text().catch(() => '');
      return jsonError('无法读取 GitHub 最新正式版页面（HTTP ' + releasePage.status + '）：' + body.slice(0, 500),
        releasePage.status === 404 ? 404 : 502);
    }
    const releasePath = new URL(releasePage.url || releasePageUrl).pathname.split('/');
    const tagIndex = releasePath.indexOf('tag');
    if (tagIndex < 0 || !releasePath[tagIndex + 1]) {
      return jsonError('GitHub 没有返回可识别的最新正式版 Release。请确认仓库已发布非 Draft、非 Pre-release 的正式版。', 404);
    }
    const tag = decodeURIComponent(releasePath[tagIndex + 1]);
    const downloadUrl = 'https://github.com/' + encodeURIComponent(owner) + '/' +
      encodeURIComponent(repo) + '/releases/download/' + encodeURIComponent(tag) + '/' + ASSET_NAME;
    const archive = await fetch(downloadUrl, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'BianXinDeploy/1.0',
        Accept: 'application/octet-stream',
      },
    });

    if (!archive.ok || !archive.body) {
      const body = await archive.text().catch(() => '');
      const message = archive.status === 404
        ? '已找到最新正式版 Release ' + tag + '，但没有同名附件 ' + ASSET_NAME +
          '。请确认该 Release 已上传正确的 ZIP 构建包。'
        : '从 GitHub 下载 Release 附件失败（HTTP ' + archive.status + '）：' + body.slice(0, 800);
      return jsonError(message, archive.status === 404 ? 404 : 502, {
        downloadStatus: String(archive.status),
        releaseTag: tag,
      });
    }

    const archiveBytes = await archive.arrayBuffer();
    if (archiveBytes.byteLength < 4) {
      return jsonError('GitHub Release 附件响应为空或文件过小（' + archiveBytes.byteLength + ' bytes）。', 502);
    }
    const signature = new Uint8Array(archiveBytes, 0, 4);
    if (signature[0] !== 0x50 || signature[1] !== 0x4b) {
      const preview = new TextDecoder().decode(new Uint8Array(archiveBytes, 0, Math.min(200, archiveBytes.byteLength)));
      return jsonError('GitHub Release 附件下载返回的内容不是 ZIP 文件。HTTP ' + archive.status + '，Content-Type：' +
        (archive.headers.get('content-type') || '未知') + '；响应开头：' + preview.slice(0, 160), 502);
    }

    const headers = new Headers({
      'Content-Type': 'application/zip',
      'Content-Length': String(archiveBytes.byteLength),
      'Content-Disposition': 'attachment; filename="bianxinblog-pages.zip"',
      'Cache-Control': 'public, max-age=60, s-maxage=300',
      'X-BianXinBlog-Release': tag,
      'X-BianXinBlog-Commit': '',
      'X-BianXinBlog-Source': owner + '/' + repo,
      'X-BianXinBlog-Branch': branch,
      'X-BianXinBlog-Archive-Bytes': String(archiveBytes.byteLength),
      'X-BianXinBlog-Release-Cache': 'DIRECT',
    });
    return new Response(archiveBytes, { status: 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError('获取 GitHub 发布包时发生异常：' + message, 502);
  }
}
