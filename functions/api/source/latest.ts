type PagesContext = { request: Request };

const RELEASES_URL = 'https://api.github.com/repos/ziliudi/bianxinblog/releases?per_page=1';
const ASSET_NAME = 'bianxinblog-pages.zip';

export async function onRequest({ request }: PagesContext): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  }

  try {
    const releaseResponse = await fetch(RELEASES_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BianXinDeploy' },
    });
    if (!releaseResponse.ok) {
      return Response.json({ error: 'Unable to read the latest BianXinBlog release.' }, { status: 502 });
    }

    const releases = await releaseResponse.json() as {
      tag_name?: string;
      name?: string;
      body?: string;
      assets?: { name: string; browser_download_url: string }[];
    }[];
    const release = releases.find((item) => item.assets?.some((candidate) => candidate.name === ASSET_NAME));
    const asset = release?.assets?.find((item) => item.name === ASSET_NAME);
    if (!release?.tag_name || !asset?.browser_download_url) {
      return Response.json({ error: 'The latest BianXinBlog release does not contain its deployment package yet.' }, { status: 404 });
    }

    const archive = await fetch(asset.browser_download_url, { redirect: 'follow' });
    if (!archive.ok || !archive.body) {
      return Response.json({ error: 'Unable to download the BianXinBlog deployment package.' }, { status: 502 });
    }

    const commit = release.body?.match(/Commit:\s*([a-f0-9]{40})/i)?.[1] || '';
    const headers = new Headers({
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="bianxinblog-pages.zip"',
      'Cache-Control': 'no-store',
      'X-BianXinBlog-Release': release.tag_name,
      'X-BianXinBlog-Commit': commit,
    });
    return new Response(archive.body, { status: 200, headers });
  } catch {
    return Response.json({ error: 'The release service is temporarily unavailable.' }, { status: 502 });
  }
}
