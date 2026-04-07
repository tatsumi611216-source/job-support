'use client';

import { useState, useEffect } from 'react';
import { getCompanies, getPlans, savePlan, updatePlan, getDocument } from '@/lib/job-support/store';

const ROUNDS = [
  { value: 'casual', label: 'カジュアル面談' },
  { value: 'first', label: '1次面接' },
  { value: 'second', label: '2次面接' },
  { value: 'final', label: '最終面接' },
];

async function generatePlan(companyId, round, context) {
  const roundLabel = ROUNDS.find(r => r.value === round)?.label ?? round;
  const res = await fetch('/api/job-support/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      module: 'interview_plan',
      messages: [{ role: 'user', content: `${roundLabel}の面談設計を作成してください。以下のJSON形式で出力:\n{"selfIntro1min":"...","selfIntro3min":"...","timeAllocation":[{"label":"自己紹介","minutes":3}],"reverseQuestions":["質問1"]}` }],
      context,
    }),
  });
  if (!res.body) return {};
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let result = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') break;
      try { result += JSON.parse(data).delta?.text ?? ''; } catch {}
    }
  }
  const match = result.match(/\{[\s\S]*\}/);
  if (!match) return {};
  try { return JSON.parse(match[0]); } catch { return {}; }
}

export default function InterviewPlanPage() {
  const [companies, setCompanies] = useState([]);
  const [plans, setPlans] = useState([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedRound, setSelectedRound] = useState('first');
  const [loading, setLoading] = useState(false);
  const [activePlan, setActivePlan] = useState(null);
  const [editMode, setEditMode] = useState(false);

  useEffect(() => { setCompanies(getCompanies()); setPlans(getPlans()); }, []);
  function reload() { setPlans(getPlans()); }

  async function handleGenerate() {
    if (!selectedCompanyId) return;
    setLoading(true);
    const company = companies.find(c => c.id === selectedCompanyId);
    const doc = getDocument();
    const generated = await generatePlan(selectedCompanyId, selectedRound, {
      companyName: company?.companyName, websiteSummary: company?.websiteSummary,
      irSummary: company?.irSummary, jdStructured: company?.jdStructured,
      round: ROUNDS.find(r => r.value === selectedRound)?.label,
      careerItems: doc.careerItems, episodes: doc.episodes, cvMd: doc.cvMd,
    });
    const plan = savePlan({ companyId: selectedCompanyId, round: selectedRound, selfIntro1min: generated.selfIntro1min ?? '', selfIntro3min: generated.selfIntro3min ?? '', timeAllocation: generated.timeAllocation ?? [], reverseQuestions: generated.reverseQuestions ?? [] });
    setActivePlan(plan); reload(); setLoading(false);
  }

  const companyName = id => companies.find(c => c.id === id)?.companyName ?? id;
  const roundLabel = r => ROUNDS.find(x => x.value === r)?.label ?? r;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4"><h1 className="text-xl font-bold text-gray-800">③ 面談設計</h1></div>
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
          <h2 className="font-semibold text-gray-700">面談設計を生成する</h2>
          {companies.length === 0 ? (
            <p className="text-sm text-amber-600 bg-amber-50 rounded-lg p-3">先に「② 企業情報」で企業を登録してください。</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">企業を選択</label>
                  <select className="w-full border rounded-lg px-3 py-2 text-sm" value={selectedCompanyId} onChange={e => setSelectedCompanyId(e.target.value)}>
                    <option value="">選択してください</option>
                    {companies.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">面接ラウンド</label>
                  <select className="w-full border rounded-lg px-3 py-2 text-sm" value={selectedRound} onChange={e => setSelectedRound(e.target.value)}>
                    {ROUNDS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                </div>
              </div>
              <button onClick={handleGenerate} disabled={!selectedCompanyId || loading} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">{loading ? '生成中...' : '面談設計を生成する'}</button>
            </>
          )}
        </div>

        {plans.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="font-semibold text-gray-700 mb-4">生成済みの面談設計</h2>
            <div className="space-y-2">
              {plans.map(plan => (
                <button key={plan.id} onClick={() => setActivePlan(plan)} className={`w-full text-left border rounded-lg px-4 py-3 text-sm hover:bg-gray-50 transition-colors ${activePlan?.id === plan.id ? 'border-blue-400 bg-blue-50' : ''}`}>
                  <span className="font-medium">{companyName(plan.companyId)}</span>
                  <span className="text-gray-500 ml-2">— {roundLabel(plan.round)}</span>
                  <span className="text-xs text-gray-400 ml-2">{plan.updatedAt?.slice(0, 10)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activePlan && (
          <div className="bg-white rounded-xl shadow-sm p-6 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-800">{companyName(activePlan.companyId)} / {roundLabel(activePlan.round)}</h2>
              <button onClick={() => setEditMode(!editMode)} className="text-sm text-blue-600 hover:underline">{editMode ? '完了' : '編集'}</button>
            </div>
            {['selfIntro1min','selfIntro3min'].map(key => (
              <div key={key}>
                <h3 className="text-sm font-semibold text-gray-600 mb-2">{key === 'selfIntro1min' ? '自己紹介スクリプト（1分版）' : '自己紹介スクリプト（3分版）'}</h3>
                {editMode ? (
                  <textarea className="w-full border rounded-lg px-3 py-2 text-sm resize-none" rows={key === 'selfIntro1min' ? 4 : 8} value={activePlan[key]} onChange={e => { const u = {...activePlan,[key]:e.target.value}; setActivePlan(u); updatePlan(activePlan.id,{[key]:e.target.value}); }} />
                ) : (
                  <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-lg p-3">{activePlan[key] || '（未生成）'}</p>
                )}
              </div>
            ))}
            {activePlan.timeAllocation?.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-gray-600 mb-2">時間配分</h3>
                <div className="flex flex-wrap gap-2">
                  {activePlan.timeAllocation.map((slot, i) => (
                    <div key={i} className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-sm">
                      <span className="font-medium text-blue-800">{slot.label}</span><span className="text-blue-600 ml-2">{slot.minutes}分</span>
                    </div>
                  ))}
                  <div className="bg-gray-100 rounded-lg px-3 py-2 text-sm font-medium text-gray-600">合計: {activePlan.timeAllocation.reduce((s, sl) => s + sl.minutes, 0)}分</div>
                </div>
              </div>
            )}
            {activePlan.reverseQuestions?.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-gray-600 mb-2">逆質問リスト</h3>
                <ul className="space-y-2">
                  {activePlan.reverseQuestions.map((q, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                      <span className="text-blue-600 font-bold shrink-0">Q{i + 1}.</span><span>{q}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
