type PagesContext = { request: Request };

const ASSET_NAME = 'bianxinblog-pages.zip';
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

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
    return Response.json({ error: 'Invalid source repository. BianXinDeploy cannot be used as a blog source.' }, { status: 400 });
  }

  try {
    const apiUrl = 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) + '/releases?per_page=10';
    const releaseResponse = await fetch(apiUrl, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BianXinDeploy' },
    });
    if (!releaseResponse.ok) {
      return Response.json({ error: 'Unable to read releases from ' + owner + '/' + repo + '. Ensure the repository is public and has a published deployment release.' }, { status: releaseResponse.status === 404 ? 404 : 502 });
    }

    const releases = await releaseResponse.json() as {
      tag_name?: string;
      name?: string;
      body?: string;
      target_commitish?: string;
      assets?: { name: string; browser_download_url: string }[];
    }[];
    const release = releases.find((item) =>
      item.assets?.some((candidate) => candidate.name === ASSET_NAME) &&
      (!item.target_commitish || item.target_commitish === branch || branch === 'main')
    );
    const asset = release?.assets?.find((item) => item.name === ASSET_NAME);
    if (!release?.tag_name || !asset?.browser_download_url) {
      return Response.json({
        error: 'The selected repository has no published release containing ' + ASSET_NAME + '. Build the project and attach this deployment archive to a GitHub Release. The archive must contain index.html and a root-level _worker.js.',
      }, { status: 404 });
    }

    const archive = await fetch(asset.browser_download_url, { redirect: 'follow' });
    if (!archive.ok || !archive.body) {
      return Response.json({ error: 'Unable to download the deployment package from ' + owner + '/' + repo + '.' }, { status: 502 });
    }

    const commit = release.body?.match(/Commit:\s*([a-f0-9]{40})/i)?.[1] || '';
    const headers = new Headers({
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="bianxinblog-pages.zip"',
      'Cache-Control': 'no-store',
      'X-BianXinBlog-Release': release.tag_name,
      'X-BianXinBlog-Commit': commit,
      'X-BianXinBlog-Source': owner + '/' + repo,
      'X-BianXinBlog-Branch': branch,
    });
    return new Response(archive.body, { status: 200, headers });
  } catch {
    return Response.json({ error: 'The GitHub release service is temporarily unavailable.' }, { status: 502 });
  }
}
