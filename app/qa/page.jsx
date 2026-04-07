'use client';

import { useState, useEffect } from 'react';
import { getCompanies, getDocument, getQaItems, saveQaItem, deleteQaItem } from '@/lib/job-support/store';

const CATEGORIES = [
  { value: 'general', label: '一般質問', description: '自己紹介・長所短所・チームワーク', hasReligion: false },
  { value: 'motivation', label: '転職動機', description: 'なぜ現職を離れるのか・なぜ今なのか', hasReligion: false },
  { value: 'why_company', label: '志望動機', description: 'なぜこの会社か・入社後にやりたいこと', hasReligion: true },
  { value: 'strength', label: '強み・弱み', description: '強みの発揮場面・弱みの改善取り組み', hasReligion: true },
  { value: 'episode', label: 'エピソード掘り下げ', description: '判断の根拠・失敗からの学び', hasReligion: false },
  { value: 'pressure', label: '圧迫質問', description: '批判・反論・前提を崩す質問', hasReligion: true },
];

const QUESTIONS = {
  general: ['自己紹介をしてください', 'あなたの強みと弱みを教えてください', 'チームで働く上で大切にしていることは何ですか？'],
  motivation: ['なぜ転職を考えているのですか？', 'なぜ今のタイミングなのですか？', '現職でもっとやれることはないのでしょうか？'],
  why_company: ['なぜ弊社に興味を持ったのですか？', '入社後にやりたいことを教えてください', '将来のビジョンを教えてください'],
  strength: ['あなたの最大の強みを教えてください', '弱みはどのように克服していますか？', '過去に最も苦労した経験と、そこから何を学びましたか？'],
  episode: ['具体的なエピソードを教えてください', 'その時の判断の根拠は何でしたか？', '失敗した経験と、そこからの学びを教えてください'],
  pressure: ['その程度の実績で弊社でやっていけると思いますか？', 'あなたより優秀な候補者が他にいますが、なぜあなたなのですか？', 'その考え方は一般的ではないと思いますが？'],
};

async function streamClaude(module, messages, context, onChunk) {
  const res = await fetch('/api/job-support/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ module, messages, context }),
  });
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try { const t = JSON.parse(data).delta?.text ?? ''; if (t) onChunk(t); } catch {}
    }
  }
}

export default function QaPage() {
  const [companies, setCompanies] = useState([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('general');
  const [selectedQuestion, setSelectedQuestion] = useState('');
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [religionAnswer, setReligionAnswer] = useState('');
  const [followups, setFollowups] = useState([]);
  const [loading, setLoading] = useState(null);
  const [savedItems, setSavedItems] = useState([]);
  const [showReligion, setShowReligion] = useState(false);

  useEffect(() => { setCompanies(getCompanies()); setSavedItems(getQaItems()); }, []);
  function reload() { setSavedItems(getQaItems(selectedCompanyId || undefined)); }

  const selectedCompany = companies.find(c => c.id === selectedCompanyId);
  const currentCategory = CATEGORIES.find(c => c.value === selectedCategory);

  function buildContext() {
    const doc = getDocument();
    return {
      careerItems: doc.careerItems,
      episodes: doc.episodes,
      cvMd: doc.cvMd,
      companyName: selectedCompany?.companyName,
      websiteSummary: selectedCompany?.websiteSummary,
      irSummary: selectedCompany?.irSummary,
      jdStructured: selectedCompany?.jdStructured,
      religionAffinityReason: selectedCompany?.religionAffinityReason,
    };
  }

  const question = customQuestion.trim() || selectedQuestion;

  async function handleGenerateAnswer() {
    if (!question) return;
    setLoading('answer'); setAnswer(''); setReligionAnswer(''); setFollowups([]);
    await streamClaude(
      'qa_answer',
      [{ role: 'user', content: `質問: ${question}\n\nStep1（機能値ベース）の回答例を生成してください。` }],
      buildContext(),
      chunk => setAnswer(prev => prev + chunk)
    );
    setLoading(null);
  }

  async function handleInjectReligion() {
    if (!answer) return;
    setLoading('religion'); setReligionAnswer('');
    await streamClaude(
      'qa_answer_step2',
      [
        { role: 'user', content: `質問: ${question}` },
        { role: 'assistant', content: answer },
        { role: 'user', content: `この回答にNOE Theory Step2（宗教値注入）を適用してください。カテゴリ: ${currentCategory?.label}` },
      ],
      buildContext(),
      chunk => setReligionAnswer(prev => prev + chunk)
    );
    setLoading(null);
    setShowReligion(true);
  }

  async function handleGenerateFollowups() {
    if (!answer) return;
    setLoading('followup'); setFollowups([]);
    let raw = '';
    const finalAnswer = showReligion && religionAnswer ? religionAnswer : answer;
    await streamClaude(
      'qa_followup',
      [
        { role: 'user', content: `質問: ${question}` },
        { role: 'assistant', content: finalAnswer },
        { role: 'user', content: 'この回答に対して面接官として深掘りする追加質問を3つ生成してください。番号付きリストで出力してください。' },
      ],
      buildContext(),
      chunk => {
        raw += chunk;
        setFollowups(raw.split('\n').filter(l => /^\d+\./.test(l.trim())).map(l => l.replace(/^\d+\.\s*/, '').trim()).filter(Boolean));
      }
    );
    setLoading(null);
  }

  function handleSave() {
    if (!question || !answer) return;
    const finalAnswer = showReligion && religionAnswer ? religionAnswer : answer;
    saveQaItem({ companyId: selectedCompanyId, category: selectedCategory, question, answer: finalAnswer, hasReligion: showReligion && !!religionAnswer });
    reload();
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4">
        <h1 className="text-xl font-bold text-gray-800">④ 想定問答</h1>
        <p className="text-xs text-gray-400 mt-0.5">Step1：機能値ベース → Step2：★宗教値注入（2段階生成）</p>
      </div>
      <div className="max-w-5xl mx-auto p-6">
        <div className="grid grid-cols-3 gap-6">
          {/* 左カラム: 設定 */}
          <div className="col-span-1 space-y-4">
            <div className="bg-white rounded-xl shadow-sm p-4">
              <label className="text-xs text-gray-500 mb-1 block">企業（任意）</label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm" value={selectedCompanyId} onChange={e => { setSelectedCompanyId(e.target.value); setAnswer(''); setReligionAnswer(''); setFollowups([]); }}>
                <option value="">企業を選択しない</option>
                {companies.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.companyName} {c.religionAffinityScore ? `(宗教${c.religionAffinityScore})` : ''}
                  </option>
                ))}
              </select>
              {selectedCompany?.religionAffinityReason && (
                <p className="text-xs text-purple-600 mt-2 bg-purple-50 rounded p-2">★ {selectedCompany.religionAffinityReason}</p>
              )}
            </div>
            <div className="bg-white rounded-xl shadow-sm p-4">
              <p className="text-xs text-gray-500 mb-2">カテゴリ</p>
              <div className="space-y-1">
                {CATEGORIES.map(cat => (
                  <button key={cat.value} onClick={() => { setSelectedCategory(cat.value); setSelectedQuestion(''); setAnswer(''); setReligionAnswer(''); setFollowups([]); setShowReligion(false); }} className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${selectedCategory === cat.value ? 'bg-blue-600 text-white' : 'hover:bg-gray-100 text-gray-700'}`}>
                    <div className="flex items-center gap-1">
                      <span className="font-medium">{cat.label}</span>
                      {cat.hasReligion && <span className={`text-xs ${selectedCategory === cat.value ? 'text-purple-200' : 'text-purple-500'}`}>★宗</span>}
                    </div>
                    <div className={`text-xs ${selectedCategory === cat.value ? 'text-blue-200' : 'text-gray-400'}`}>{cat.description}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm p-4">
              <p className="text-xs text-gray-500 mb-2">質問を選択 または 自由入力</p>
              <div className="space-y-1 mb-3">
                {QUESTIONS[selectedCategory].map(q => (
                  <button key={q} onClick={() => { setSelectedQuestion(q); setCustomQuestion(''); setAnswer(''); setReligionAnswer(''); setFollowups([]); setShowReligion(false); }} className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${selectedQuestion === q && !customQuestion ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'hover:bg-gray-50 text-gray-700'}`}>{q}</button>
                ))}
              </div>
              <textarea className="w-full border rounded-lg px-3 py-2 text-xs resize-none" rows={2} value={customQuestion} onChange={e => { setCustomQuestion(e.target.value); setSelectedQuestion(''); }} placeholder="自由に質問を入力..." />
            </div>
          </div>

          {/* 右カラム: 生成エリア */}
          <div className="col-span-2 space-y-4">
            {question && <div className="bg-blue-50 rounded-xl p-4 border border-blue-200"><p className="text-xs text-blue-500 mb-1">質問</p><p className="text-sm font-medium text-blue-800">{question}</p></div>}

            {/* Step1: 機能値回答 */}
            <div className="bg-white rounded-xl shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="font-semibold text-gray-700">Step1：機能値ベース回答</h2>
                  <p className="text-xs text-gray-400">数字・実績・STAR形式で構成</p>
                </div>
                <button onClick={handleGenerateAnswer} disabled={!question || loading !== null} className="bg-blue-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">
                  {loading === 'answer' ? '生成中...' : '生成'}
                </button>
              </div>
              {answer
                ? <textarea className="w-full border rounded-lg px-3 py-2 text-sm resize-none" rows={7} value={answer} onChange={e => setAnswer(e.target.value)} />
                : <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-400 min-h-[100px]">「生成」ボタンを押してください</div>
              }
            </div>

            {/* Step2: 宗教値注入 */}
            {answer && currentCategory?.hasReligion && (
              <div className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-purple-400">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="font-semibold text-gray-700">Step2：★宗教値注入</h2>
                    <p className="text-xs text-purple-500">核心トーク構造（一般論→反論→確信）を追加</p>
                  </div>
                  <button onClick={handleInjectReligion} disabled={loading !== null} className="bg-purple-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-purple-700 disabled:opacity-40">
                    {loading === 'religion' ? '注入中...' : '宗教値を注入'}
                  </button>
                </div>
                {religionAnswer
                  ? (
                    <>
                      <textarea className="w-full border border-purple-200 rounded-lg px-3 py-2 text-sm resize-none bg-purple-50" rows={7} value={religionAnswer} onChange={e => setReligionAnswer(e.target.value)} />
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-xs text-gray-500">保存する回答:</span>
                        <button onClick={() => setShowReligion(false)} className={`text-xs px-3 py-1 rounded-full border ${!showReligion ? 'bg-blue-600 text-white border-blue-600' : 'text-gray-600 border-gray-300 hover:bg-gray-50'}`}>Step1（機能値）</button>
                        <button onClick={() => setShowReligion(true)} className={`text-xs px-3 py-1 rounded-full border ${showReligion ? 'bg-purple-600 text-white border-purple-600' : 'text-gray-600 border-gray-300 hover:bg-gray-50'}`}>Step2（宗教値入り）</button>
                      </div>
                    </>
                  )
                  : <div className="bg-purple-50 rounded-lg p-4 text-sm text-purple-300 min-h-[80px]">「宗教値を注入」で志望動機末尾・将来ビジョン・強みの独自軸に核心トークを追加します</div>
                }
              </div>
            )}

            {/* アクション */}
            {answer && (
              <div className="flex gap-3">
                <button onClick={handleGenerateFollowups} disabled={loading !== null} className="bg-gray-700 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-800 disabled:opacity-40">
                  {loading === 'followup' ? '生成中...' : '深掘りして'}
                </button>
                <button onClick={handleSave} className="border border-blue-600 text-blue-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-50">
                  {showReligion && religionAnswer ? '宗教値入りで保存' : '保存'}
                </button>
              </div>
            )}

            {/* 深掘り質問 */}
            {followups.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm p-5">
                <h2 className="font-semibold text-gray-700 mb-3">面接官からの深掘り質問</h2>
                <ul className="space-y-2">
                  {followups.map((q, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-gray-500 font-medium text-sm shrink-0">Q{i + 1}.</span>
                      <button onClick={() => { setCustomQuestion(q); setSelectedQuestion(''); setAnswer(''); setReligionAnswer(''); setFollowups([]); setShowReligion(false); }} className="text-sm text-gray-700 hover:text-blue-600 text-left hover:underline">{q}</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 保存済み */}
            {savedItems.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm p-5">
                <h2 className="font-semibold text-gray-700 mb-3">保存済みの問答 ({savedItems.length}件)</h2>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {savedItems.map(item => (
                    <div key={item.id} className="border rounded-lg px-3 py-2 text-sm flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs bg-gray-100 rounded px-1.5 py-0.5 text-gray-500 mr-1">{CATEGORIES.find(c => c.value === item.category)?.label}</span>
                        {item.hasReligion && <span className="text-xs bg-purple-100 rounded px-1.5 py-0.5 text-purple-600 mr-2">★宗</span>}
                        <span className="text-gray-700">{item.question}</span>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => { setAnswer(item.answer); setCustomQuestion(item.question); setSelectedQuestion(''); setReligionAnswer(''); setShowReligion(false); }} className="text-xs text-blue-600 hover:underline">表示</button>
                        <button onClick={() => { deleteQaItem(item.id); reload(); }} className="text-xs text-red-500 hover:underline">削除</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
