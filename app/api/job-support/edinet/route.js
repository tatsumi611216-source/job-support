// ============================================================
// EDINET API Route（有価証券報告書取得）
// GET  /api/job-support/edinet?company=<会社名>
// POST /api/job-support/edinet   body: { edinetCode }
// ============================================================

export const runtime = 'edge';

const EDINET_BASE = 'https://api.edinet-fsa.go.jp/api/v2';

export async function GET(req) {
  const company = req.nextUrl.searchParams.get('company');
  if (!company) {
    return Response.json({ error: 'company パラメータが必要です' }, { status: 400 });
  }

  try {
    const res = await fetch(
      `${EDINET_BASE}/companies.json?type=2&keyword=${encodeURIComponent(company)}`,
      { headers: { 'User-Agent': 'noe-hq/1.0', 'Subscription-Key': process.env.EDINET_API_KEY ?? '' } }
    );
    if (!res.ok) throw new Error(`EDINET API エラー: ${res.status}`);
    const data = await res.json();
    return Response.json(data);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const { edinetCode } = await req.json();
    if (!edinetCode) {
      return Response.json({ error: 'edinetCode は必須です' }, { status: 400 });
    }

    const today = new Date();
    const from = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    const dateStr = from.toISOString().split('T')[0];

    const listRes = await fetch(
      `${EDINET_BASE}/documents.json?date=${dateStr}&type=2`,
      { headers: { 'User-Agent': 'noe-hq/1.0', 'Subscription-Key': process.env.EDINET_API_KEY ?? '' } }
    );
    if (!listRes.ok) throw new Error(`書類一覧取得エラー: ${listRes.status}`);

    const listData = await listRes.json();
    const doc = (listData.results ?? []).find(
      (r) => r.edinetCode === edinetCode && r.docTypeCode === '120'
    );

    if (!doc) {
      return Response.json({ error: '該当する有価証券報告書が見つかりませんでした' }, { status: 404 });
    }

    const pdfUrl = `${EDINET_BASE}/documents/${doc.docID}?type=2`;
    return Response.json({ docId: doc.docID, docDescription: doc.docDescription, pdfUrl });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
