// ============================================================
// Notion 同期API（upsert対応版）
// POST /api/job-support/notion-sync
// body: { action: 'push', data: {...} }
// 同じタイトルのレコードが既存の場合は更新、なければ新規作成
// ============================================================

export const runtime = 'edge';

const NOTION_API = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

function notionHeaders() {
  return {
    'Authorization': `Bearer ${process.env.NOTION_API_KEY}`,
    'Notion-Version': NOTION_VERSION,
    'Content-Type': 'application/json',
  };
}

async function notionFetch(path, method = 'GET', body = null) {
  const res = await fetch(`${NOTION_API}${path}`, {
    method,
    headers: notionHeaders(),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Notion API エラー ${res.status}: ${err}`);
  }
  return res.json();
}

// DBのIDを取得（MCP経由で事前作成済みのDBを名前で検索）
async function getDatabaseId(title) {
  const search = await notionFetch('/search', 'POST', {
    query: title,
    filter: { value: 'database', property: 'object' },
  });
  const found = search.results?.find(r => r.title?.[0]?.plain_text === title);
  return found?.id ?? null;
}

// DBの既存レコードをタイトル文字列で検索し、ページIDを返す
async function findExistingPage(dbId, titlePropName, titleValue) {
  try {
    const res = await notionFetch(`/databases/${dbId}/query`, 'POST', {
      filter: {
        property: titlePropName,
        title: { equals: titleValue },
      },
      page_size: 1,
    });
    return res.results?.[0]?.id ?? null;
  } catch {
    return null;
  }
}

// upsert: 既存ページがあれば更新、なければ作成
async function upsertPage(dbId, titlePropName, titleValue, properties) {
  const existingId = await findExistingPage(dbId, titlePropName, titleValue);
  if (existingId) {
    // 既存レコードを更新
    await notionFetch(`/pages/${existingId}`, 'PATCH', { properties });
    return 'updated';
  } else {
    // 新規作成
    await notionFetch('/pages', 'POST', {
      parent: { database_id: dbId },
      properties,
    });
    return 'created';
  }
}

async function pushData(data) {
  const results = { pushed: 0, updated: 0, errors: [] };
  const today = new Date().toISOString().split('T')[0];

  // ── 経歴データ ──────────────────────────────────────────
  if (data.careerItems?.length) {
    const dbId = await getDatabaseId('転職支援_経歴データ');
    if (!dbId) {
      results.errors.push('DB「転職支援_経歴データ」が見つかりません');
    } else {
      for (const item of data.careerItems) {
        try {
          const titleVal = item.company ?? '';
          const props = {
            '会社名': { title: [{ text: { content: titleVal } }] },
            '在籍期間': { rich_text: [{ text: { content: item.period ?? '' } }] },
            '役職': { rich_text: [{ text: { content: item.position ?? '' } }] },
            '業務内容': { rich_text: [{ text: { content: (item.duties ?? '').slice(0, 2000) } }] },
            '成果・実績': { rich_text: [{ text: { content: (item.achievements ?? '').slice(0, 2000) } }] },
            '更新日': { date: { start: today } },
          };
          const op = await upsertPage(dbId, '会社名', titleVal, props);
          op === 'updated' ? results.updated++ : results.pushed++;
        } catch (e) { results.errors.push(`経歴: ${item.company} - ${e.message}`); }
      }
    }
  }

  // ── 企業情報 ───────────────────────────────────────────
  if (data.companies?.length) {
    const dbId = await getDatabaseId('転職支援_企業情報');
    if (!dbId) {
      results.errors.push('DB「転職支援_企業情報」が見つかりません');
    } else {
      for (const company of data.companies) {
        try {
          const titleVal = company.companyName ?? '';
          const props = {
            '企業名': { title: [{ text: { content: titleVal } }] },
            'マッチスコア': { number: company.matchScore ?? 0 },
            '宗教値親和性': { number: company.religionAffinityScore ?? 0 },
            '宗教値根拠': { rich_text: [{ text: { content: (company.religionAffinityReason ?? '').slice(0, 2000) } }] },
            '事業概要': { rich_text: [{ text: { content: (company.websiteSummary ?? '').slice(0, 2000) } }] },
            'カルチャーKW': { rich_text: [{ text: { content: (company.cultureKeywords ?? []).join(', ') } }] },
            '更新日': { date: { start: today } },
          };
          const op = await upsertPage(dbId, '企業名', titleVal, props);
          op === 'updated' ? results.updated++ : results.pushed++;
        } catch (e) { results.errors.push(`企業: ${company.companyName} - ${e.message}`); }
      }
    }
  }

  // ── 想定問答 ──────────────────────────────────────────
  if (data.qaItems?.length) {
    const dbId = await getDatabaseId('転職支援_想定問答');
    if (!dbId) {
      results.errors.push('DB「転職支援_想定問答」が見つかりません');
    } else {
      const catMap = {
        general: '一般質問', motivation: '転職動機', why_company: '志望動機',
        strength: '強み・弱み', episode: 'エピソード掘り下げ', pressure: '圧迫質問'
      };
      for (const item of data.qaItems) {
        try {
          const titleVal = (item.question ?? '').slice(0, 100);
          const props = {
            '質問': { title: [{ text: { content: titleVal } }] },
            'カテゴリ': { select: { name: catMap[item.category] ?? '一般質問' } },
            '回答': { rich_text: [{ text: { content: (item.answer ?? '').slice(0, 2000) } }] },
            '宗教値入り': { checkbox: !!item.hasReligion },
            '対象企業': { rich_text: [{ text: { content: item.companyId ? (data.companies?.find(c => c.id === item.companyId)?.companyName ?? '') : '' } }] },
            '更新日': { date: { start: today } },
          };
          const op = await upsertPage(dbId, '質問', titleVal, props);
          op === 'updated' ? results.updated++ : results.pushed++;
        } catch (e) { results.errors.push(`QA: ${item.question?.slice(0, 30)} - ${e.message}`); }
      }
    }
  }

  return results;
}

export async function POST(req) {
  if (!process.env.NOTION_API_KEY) {
    return Response.json({
      error: 'NOTION_API_KEY が .env.local に未設定です。\nhttps://www.notion.so/my-integrations でインテグレーションを作成し、APIキーを設定してください。'
    }, { status: 400 });
  }

  try {
    const { action, data } = await req.json();
    if (action === 'push') {
      const result = await pushData(data);
      return Response.json({ success: true, ...result });
    }
    return Response.json({ error: '未対応のアクション' }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
