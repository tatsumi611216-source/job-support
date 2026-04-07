// ============================================================
// Web スクレイプ API Route
// POST /api/job-support/scrape
// ============================================================

export const runtime = 'edge';

export async function POST(req) {
  try {
    const { url } = await req.json();

    if (!url) {
      return Response.json({ error: 'url は必須です' }, { status: 400 });
    }

    try { new URL(url); } catch {
      return Response.json({ error: '無効なURLです' }, { status: 400 });
    }

    const firecrawlKey = process.env.FIRECRAWL_API_KEY;
    let markdown;

    if (firecrawlKey) {
      const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firecrawlKey}`,
        },
        body: JSON.stringify({ url, formats: ['markdown'], onlyMainContent: true }),
      });

      if (!res.ok) throw new Error(`Firecrawl API エラー: ${res.status}`);
      const data = await res.json();
      markdown = data.data?.markdown ?? data.data?.content ?? '';
    } else {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; noe-hq/1.0)' },
      });
      if (!res.ok) throw new Error(`取得エラー: ${res.status}`);
      const html = await res.text();
      markdown = html
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 10000);
    }

    if (!markdown) {
      return Response.json({ error: 'コンテンツを取得できませんでした' }, { status: 422 });
    }

    return Response.json({ markdown });
  } catch (e) {
    const message = e instanceof Error ? e.message : '内部サーバーエラー';
    return Response.json({ error: message }, { status: 500 });
  }
}
