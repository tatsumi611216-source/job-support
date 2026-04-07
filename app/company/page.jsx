'use client';

import { useState, useEffect } from 'react';
import { getCompanies, saveCompany, updateCompany, deleteCompany, getDocument } from '@/lib/job-support/store';

async function callClaude(module, content, context) {
  const res = await fetch('/api/job-support/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ module, messages: [{ role: 'user', content }], context }),
  });
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let result = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return result;
      try { result += JSON.parse(data).delta?.text ?? ''; } catch {}
    }
  }
  return result;
}

function scoreColor(score) {
  if (score >= 80) return 'text-green-600 bg-green-50 border-green-200';
  if (score >= 60) return 'text-yellow-600 bg-yellow-50 border-yellow-200';
  return 'text-red-600 bg-red-50 border-red-200';
}

function religionColor(score) {
  if (score >= 80) return 'text-purple-700 bg-purple-50 border-purple-200';
  if (score >= 60) return 'text-purple-500 bg-purple-50 border-purple-100';
  return 'text-gray-500 bg-gray-50 border-gray-200';
}

export default function CompanyPage() {
  const [companies, setCompanies] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [jdRaw, setJdRaw] = useState('');
  const [loading, setLoading] = useState(null);
  const [irText, setIrText] = useState('');
  const [edinetResults, setEdinetResults] = useState([]);
  const [irLoading, setIrLoading] = useState(false);

  useEffect(() => { setCompanies(getCompanies().sort((a, b) => b.matchScore - a.matchScore)); }, []);
  function reload() { setCompanies(getCompanies().sort((a, b) => b.matchScore - a.matchScore)); }

  async function handleEdinetSearch() {
    if (!companyName.trim()) return;
    setIrLoading(true); setEdinetResults([]);
    try {
      const res = await fetch(`/api/job-support/edinet?company=${encodeURIComponent(companyName.trim())}`);
      const data = await res.json();
      setEdinetResults(data.results ?? []);
    } catch { setEdinetResults([]); }
    setIrLoading(false);
  }

  async function handleIrAnalyze(companyId) {
    if (!irText.trim()) return;
    setLoading(`ir-${companyId}`);
    const doc = getDocument();
    const summary = await callClaude(
      'company_summarize',
      `以下は有価証券報告書のテキストです。指定のJSONで返してください:\n\n${irText.trim().slice(0, 10000)}`,
      { companyName: companies.find(c => c.id === companyId)?.companyName, careerItems: doc.careerItems, episodes: doc.episodes }
    );
    const match = summary.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        updateCompany(companyId, {
          irSummary: parsed.business_summary ?? '',
          matchScore: parsed.match_score ?? 0,
          religionAffinityScore: parsed.religion_affinity_score ?? 0,
          religionAffinityReason: parsed.religion_affinity_reason ?? '',
          cultureKeywords: [...(companies.find(c => c.id === companyId)?.cultureKeywords ?? []), ...(parsed.culture_keywords ?? [])],
        });
      } catch { updateCompany(companyId, { irSummary: summary.slice(0, 500) }); }
    }
    setIrText(''); setLoading(null); reload();
    setSelected(getCompanies().find(c => c.id === companyId) ?? null);
  }

  async function handleAdd() {
    if (!companyName.trim()) return;
    setLoading('add');
    const company = saveCompany({
      companyName: companyName.trim(),
      websiteUrl: websiteUrl.trim(),
      websiteSummary: '',
      irSummary: '',
      jdRaw: jdRaw.trim(),
      jdStructured: null,
      matchScore: 0,
      religionAffinityScore: 0,
      religionAffinityReason: '',
    });

    if (websiteUrl.trim()) {
      try {
        const scrapeRes = await fetch('/api/job-support/scrape', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: websiteUrl.trim() }) });
        const scrapeData = await scrapeRes.json();
        if (scrapeData.markdown) {
          const doc = getDocument();
          const summary = await callClaude(
            'company_summarize',
            `以下のWebサイトの情報を分析して指定のJSONで返してください:\n\n${scrapeData.markdown.slice(0, 8000)}`,
            { source: 'website', companyName: companyName.trim(), careerItems: doc.careerItems, episodes: doc.episodes }
          );
          const match = summary.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              const parsed = JSON.parse(match[0]);
              updateCompany(company.id, {
                websiteSummary: parsed.business_summary ?? summary,
                matchScore: parsed.match_score ?? 0,
                religionAffinityScore: parsed.religion_affinity_score ?? 0,
                religionAffinityReason: parsed.religion_affinity_reason ?? '',
                cultureKeywords: parsed.culture_keywords ?? [],
              });
            } catch { updateCompany(company.id, { websiteSummary: summary }); }
          }
        }
      } catch (e) { console.error('スクレイプエラー:', e); }
    }

    if (jdRaw.trim()) {
      try {
        const doc = getDocument();
        const jdJson = await callClaude(
          'company_summarize',
          `以下の求人票を分析して指定のJSONで返してください:\n\n${jdRaw.trim()}`,
          { companyName: companyName.trim(), careerItems: doc.careerItems, episodes: doc.episodes }
        );
        const match = jdJson.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            const parsed = JSON.parse(match[0]);
            updateCompany(company.id, {
              jdStructured: { required: parsed.required_skills, preferred: parsed.preferred_skills },
              matchScore: parsed.match_score ?? 0,
              religionAffinityScore: parsed.religion_affinity_score ?? 0,
              religionAffinityReason: parsed.religion_affinity_reason ?? '',
              cultureKeywords: parsed.culture_keywords ?? [],
            });
          } catch {}
        }
      } catch (e) { console.error('JD構造化エラー:', e); }
    }

    setCompanyName(''); setWebsiteUrl(''); setJdRaw(''); setShowForm(false); setLoading(null); reload();
  }

  async function handleRefreshScore(company) {
    setLoading(`score-${company.id}`);
    const doc = getDocument();
    const scoreResponse = await callClaude(
      'company_score',
      '書類データと企業情報を比較して適合スコアと宗教値親和性スコアを算出してください。',
      { careerItems: doc.careerItems, episodes: doc.episodes, companyName: company.companyName, jdRaw: company.jdRaw, websiteSummary: company.websiteSummary }
    );
    const match = scoreResponse.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const sd = JSON.parse(match[0]);
        updateCompany(company.id, {
          matchScore: sd.score ?? 0,
          religionAffinityScore: sd.religion_affinity_score ?? 0,
          religionAffinityReason: sd.religion_affinity_reason ?? '',
        });
      } catch {}
    }
    setLoading(null); reload();
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">② 企業情報</h1>
          <p className="text-xs text-gray-400 mt-0.5">マッチスコア + ★宗教値親和性スコアで企業を評価</p>
        </div>
        <button onClick={() => setShowForm(!showForm)} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700">+ 企業を追加</button>
      </div>
      <div className="max-w-5xl mx-auto p-6">
        {showForm && (
          <div className="bg-white rounded-xl shadow-sm p-6 mb-6 space-y-4">
            <h2 className="font-semibold text-gray-700">企業情報を入力</h2>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="text-xs text-gray-500 mb-1 block">会社名 *</label><input className="w-full border rounded-lg px-3 py-2 text-sm" value={companyName} onChange={e => setCompanyName(e.target.value)} placeholder="株式会社〇〇" /></div>
              <div><label className="text-xs text-gray-500 mb-1 block">公式サイト URL</label><input className="w-full border rounded-lg px-3 py-2 text-sm" value={websiteUrl} onChange={e => setWebsiteUrl(e.target.value)} placeholder="https://example.com" /></div>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">求人票テキスト（貼り付け）</label>
              <textarea className="w-full border rounded-lg px-3 py-2 text-sm resize-none" rows={6} value={jdRaw} onChange={e => setJdRaw(e.target.value)} placeholder="求人サイトからコピーした求人票テキストをここに貼り付けてください..." />
            </div>
            {/* EDINET 有報検索 */}
            <div className="border border-orange-100 rounded-xl p-4 bg-orange-50 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-orange-700">📊 有価証券報告書（EDINET）</p>
                  <p className="text-xs text-orange-500">上場企業の場合、有報を読み込むことで宗教値親和性スコアの精度が上がります</p>
                </div>
                <button onClick={handleEdinetSearch} disabled={!companyName.trim() || irLoading} className="text-xs bg-orange-600 text-white px-3 py-1.5 rounded-lg hover:bg-orange-700 disabled:opacity-40">
                  {irLoading ? '検索中...' : 'EDINETで検索'}
                </button>
              </div>
              {edinetResults.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-gray-500 mb-1">検索結果（EDINETコードをメモして有報PDFをコピー貼り付けください）:</p>
                  {edinetResults.slice(0, 3).map((r, i) => (
                    <div key={i} className="text-xs bg-white rounded p-2 flex items-center justify-between">
                      <span className="text-gray-700">{r.filerName} <span className="text-gray-400">({r.edinetCode})</span></span>
                      <a href={`https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?S1${r.edinetCode}`} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">EDINETで開く</a>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <p className="text-xs text-gray-500 mb-1">有報テキスト貼り付け（PDFをコピーして貼り付け）</p>
                <textarea className="w-full border rounded-lg px-3 py-2 text-xs resize-none" rows={3} value={irText} onChange={e => setIrText(e.target.value)} placeholder="EDINETの有報PDFからテキストをコピー＆ペーストしてください..." />
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={handleAdd} disabled={!companyName.trim() || loading === 'add'} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">{loading === 'add' ? '分析中...' : '追加・分析する'}</button>
              <button onClick={() => setShowForm(false)} className="text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-100">キャンセル</button>
            </div>
          </div>
        )}

        {companies.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-lg mb-2">企業がまだ登録されていません</p>
            <p className="text-sm">「+ 企業を追加」から志望企業を登録してください</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {companies.map(company => (
              <div key={company.id} className={`bg-white rounded-xl shadow-sm p-5 cursor-pointer hover:shadow-md transition-shadow border-2 ${selected?.id === company.id ? 'border-blue-400' : 'border-transparent'}`} onClick={() => setSelected(selected?.id === company.id ? null : company)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-gray-800">{company.companyName}</h3>
                    {company.websiteUrl && <a href={company.websiteUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-xs text-blue-500 hover:underline truncate block">{company.websiteUrl}</a>}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className={`text-sm font-bold rounded-lg px-2 py-1 border ${scoreColor(company.matchScore)}`}>
                      機能 {company.matchScore}
                    </div>
                    <div className={`text-sm font-bold rounded-lg px-2 py-1 border ${religionColor(company.religionAffinityScore ?? 0)}`}>
                      宗教 {company.religionAffinityScore ?? '–'}
                    </div>
                  </div>
                </div>

                {company.cultureKeywords?.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {company.cultureKeywords.slice(0, 4).map((kw, i) => (
                      <span key={i} className="text-xs bg-purple-50 text-purple-600 rounded-full px-2 py-0.5">{kw}</span>
                    ))}
                  </div>
                )}

                {company.websiteSummary && <p className="text-sm text-gray-600 mt-2 line-clamp-3">{company.websiteSummary}</p>}

                {company.religionAffinityReason && (
                  <p className="text-xs text-purple-600 mt-2 bg-purple-50 rounded-lg px-2 py-1">
                    ★ {company.religionAffinityReason}
                  </p>
                )}

                {company.jdStructured && (
                  <div className="mt-3">
                    <p className="text-xs font-medium text-gray-500 mb-1">必須要件</p>
                    <div className="flex flex-wrap gap-1">
                      {company.jdStructured.required?.slice(0, 3).map((req, i) => <span key={i} className="text-xs bg-blue-50 text-blue-700 rounded px-2 py-0.5">{String(req).slice(0, 20)}</span>)}
                    </div>
                  </div>
                )}
                <div className="flex gap-3 mt-4">
                  <button onClick={e => { e.stopPropagation(); handleRefreshScore(company); }} disabled={loading === `score-${company.id}`} className="text-xs text-blue-600 hover:underline disabled:opacity-40">{loading === `score-${company.id}` ? '計算中...' : 'スコア更新'}</button>
                  <button onClick={e => { e.stopPropagation(); deleteCompany(company.id); reload(); if (selected?.id === company.id) setSelected(null); }} className="text-xs text-red-500 hover:underline">削除</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {selected && (
          <div className="mt-6 bg-white rounded-xl shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-800 text-lg">{selected.companyName} 詳細</h2>
              <div className="flex gap-2">
                <span className={`text-sm font-bold rounded-lg px-3 py-1 border ${scoreColor(selected.matchScore)}`}>機能値 {selected.matchScore}</span>
                <span className={`text-sm font-bold rounded-lg px-3 py-1 border ${religionColor(selected.religionAffinityScore ?? 0)}`}>宗教値親和 {selected.religionAffinityScore ?? '–'}</span>
              </div>
            </div>
            {selected.religionAffinityReason && (
              <div className="bg-purple-50 border border-purple-100 rounded-xl p-4">
                <p className="text-xs font-medium text-purple-700 mb-1">★ 宗教値親和性の根拠</p>
                <p className="text-sm text-purple-800">{selected.religionAffinityReason}</p>
              </div>
            )}
            {selected.websiteSummary && <div><h3 className="text-sm font-medium text-gray-600 mb-1">Web サイト要約</h3><p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-lg p-3">{selected.websiteSummary}</p></div>}
            {selected.jdStructured && (
              <div>
                <h3 className="text-sm font-medium text-gray-600 mb-2">求人票（構造化）</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-gray-50 rounded-lg p-3"><p className="text-xs font-medium text-gray-500 mb-1">必須要件</p><ul className="text-sm text-gray-700 space-y-1">{selected.jdStructured.required?.map((r, i) => <li key={i}>• {r}</li>)}</ul></div>
                  <div className="bg-gray-50 rounded-lg p-3"><p className="text-xs font-medium text-gray-500 mb-1">歓迎要件</p><ul className="text-sm text-gray-700 space-y-1">{selected.jdStructured.preferred?.map((r, i) => <li key={i}>• {r}</li>)}</ul></div>
                </div>
              </div>
            )}
            {selected.jdRaw && !selected.jdStructured && <div><h3 className="text-sm font-medium text-gray-600 mb-1">求人票（テキスト）</h3><pre className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-lg p-3 max-h-48 overflow-y-auto">{selected.jdRaw}</pre></div>}
            {selected.irSummary && <div><h3 className="text-sm font-medium text-gray-600 mb-1">📊 有報サマリー</h3><p className="text-sm text-gray-700 bg-orange-50 rounded-lg p-3">{selected.irSummary}</p></div>}

            {/* 有報追加読み込み */}
            <div className="border border-orange-100 rounded-xl p-4 bg-orange-50 space-y-2">
              <p className="text-xs font-medium text-orange-700">📊 有報テキストを追加読み込み</p>
              <textarea className="w-full border rounded-lg px-3 py-2 text-xs resize-none" rows={3} value={irText} onChange={e => setIrText(e.target.value)} placeholder="EDINETの有報PDFからテキストをコピー＆ペースト..." />
              <button onClick={() => handleIrAnalyze(selected.id)} disabled={!irText.trim() || loading === `ir-${selected.id}`} className="text-xs bg-orange-600 text-white px-3 py-1.5 rounded-lg hover:bg-orange-700 disabled:opacity-40">
                {loading === `ir-${selected.id}` ? '分析中...' : '有報を分析してスコアを更新'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
