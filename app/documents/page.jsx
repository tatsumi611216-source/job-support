'use client';

import { useState, useEffect, useRef } from 'react';
import {
  getDocument, saveDocument,
  addCareerItem, updateCareerItem, deleteCareerItem,
  addEpisode, updateEpisode, deleteEpisode,
} from '@/lib/job-support/store';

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
      try { const j = JSON.parse(data); if (j.delta?.text) onChunk(j.delta.text); } catch {}
    }
  }
}

export default function DocumentsPage() {
  const [step, setStep] = useState(1);
  const [doc, setDoc] = useState(null);
  const [editingItem, setEditingItem] = useState({});
  const [brainstormChat, setBrainstormChat] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [loadingBrainstorm, setLoadingBrainstorm] = useState(false);
  const [editingEpisode, setEditingEpisode] = useState({});
  const [episodeChat, setEpisodeChat] = useState([]);
  const [episodeInput, setEpisodeInput] = useState('');
  const [loadingEpisode, setLoadingEpisode] = useState(false);
  const [generatedDoc, setGeneratedDoc] = useState('');
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [docType, setDocType] = useState('cv');
  const [importLoading, setImportLoading] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => { setDoc(getDocument()); }, []);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [brainstormChat, episodeChat]);

  async function handleFileImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportLoading(true);
    setImportStatus(`「${file.name}」を解析中...`);
    try {
      // Step1: ファイルからテキスト抽出
      const formData = new FormData();
      formData.append('file', file);
      const parseRes = await fetch('/api/job-support/parse-resume', { method: 'POST', body: formData });
      const parseData = await parseRes.json();
      if (parseData.error) throw new Error(parseData.error);

      setImportStatus(`テキスト抽出完了（${parseData.length}文字）。AIが経歴を解析中...`);

      // Step2: ClaudeでJSON構造化
      let raw = '';
      await streamClaude(
        'documents_brainstorm',
        [{
          role: 'user',
          content: `以下の履歴書・経歴書テキストから職歴を抽出し、必ずJSON配列のみで返してください（前後の説明不要）。
形式: [{"company":"会社名","period":"期間","position":"役職","duties":"業務内容","achievements":"定量成果・実績"}]

テキスト:
${parseData.text}`
        }],
        undefined,
        chunk => { raw += chunk; }
      );

      const match = raw.match(/\[[\s\S]*\]/);
      if (!match) throw new Error('経歴の抽出に失敗しました。テキストを確認してください。');
      const items = JSON.parse(match[0]);
      if (!Array.isArray(items) || items.length === 0) throw new Error('経歴が見つかりませんでした');

      items.forEach(item => {
        addCareerItem({
          company: item.company ?? '',
          period: item.period ?? '',
          position: item.position ?? '',
          duties: item.duties ?? '',
          achievements: item.achievements ?? '',
        });
      });
      setDoc(getDocument());
      setImportStatus(`✅ ${items.length}件の経歴を取り込みました！`);
    } catch (err) {
      setImportStatus(`❌ エラー: ${err.message}`);
    } finally {
      setImportLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleSaveCareerItem() {
    if (!editingItem.company || !editingItem.period) return;
    if (editingItem.id) updateCareerItem(editingItem.id, editingItem);
    else addCareerItem({ company: editingItem.company ?? '', period: editingItem.period ?? '', position: editingItem.position ?? '', duties: editingItem.duties ?? '', achievements: editingItem.achievements ?? '' });
    setEditingItem({});
    setDoc(getDocument());
  }

  async function handleBrainstorm() {
    if (!chatInput.trim()) return;
    const userMsg = chatInput.trim();
    setChatInput('');
    setBrainstormChat(prev => [...prev, `👤 ${userMsg}`]);
    setLoadingBrainstorm(true);
    let reply = '';
    await streamClaude('documents_brainstorm', [{ role: 'user', content: userMsg }], undefined, chunk => {
      reply += chunk;
      setBrainstormChat(prev => prev[prev.length - 1]?.startsWith('🤖') ? [...prev.slice(0, -1), `🤖 ${reply}`] : [...prev, `🤖 ${reply}`]);
    });
    setLoadingBrainstorm(false);
  }

  async function handleEpisodeChat() {
    if (!episodeInput.trim()) return;
    const userMsg = episodeInput.trim();
    setEpisodeInput('');
    setEpisodeChat(prev => [...prev, `👤 ${userMsg}`]);
    setLoadingEpisode(true);
    let reply = '';
    await streamClaude('documents_episode', [{ role: 'user', content: userMsg }], undefined, chunk => {
      reply += chunk;
      setEpisodeChat(prev => prev[prev.length - 1]?.startsWith('🤖') ? [...prev.slice(0, -1), `🤖 ${reply}`] : [...prev, `🤖 ${reply}`]);
    });
    try {
      const match = reply.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.situation || parsed.task) setEditingEpisode({ title: parsed.title ?? '', situation: parsed.situation ?? '', task: parsed.task ?? '', action: parsed.action ?? '', result: parsed.result ?? '' });
      }
    } catch {}
    setLoadingEpisode(false);
  }

  function handleSaveEpisode() {
    if (!editingEpisode.situation) return;
    if (editingEpisode.id) updateEpisode(editingEpisode.id, editingEpisode);
    else addEpisode({ title: editingEpisode.title ?? '', situation: editingEpisode.situation ?? '', task: editingEpisode.task ?? '', action: editingEpisode.action ?? '', result: editingEpisode.result ?? '' });
    setEditingEpisode({});
    setDoc(getDocument());
  }

  async function handleDownloadDocx() {
    if (!generatedDoc) return;
    setDownloadingDocx(true);
    try {
      const title = docType === 'cv' ? '職務経歴書' : '履歴書';
      const res = await fetch('/api/job-support/generate-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markdown: generatedDoc, title }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'ダウンロード失敗');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title}_${new Date().toISOString().split('T')[0]}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      alert(`❌ ${e.message}`);
    } finally {
      setDownloadingDocx(false);
    }
  }

  async function handleGenerate() {
    if (!doc?.careerItems.length) return;
    setLoadingGenerate(true);
    setGeneratedDoc('');
    await streamClaude('documents_generate',
      [{ role: 'user', content: `${docType === 'cv' ? '職務経歴書' : '履歴書'}を生成してください。` }],
      { careerItems: doc.careerItems, episodes: doc.episodes, type: docType === 'cv' ? '職務経歴書' : '履歴書' },
      chunk => setGeneratedDoc(prev => prev + chunk)
    );
    setLoadingGenerate(false);
  }

  if (!doc) return <div className="p-8 text-gray-500">読み込み中...</div>;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4">
        <h1 className="text-xl font-bold text-gray-800">① 書類作成</h1>
        <div className="flex gap-2 mt-3">
          {[1, 2, 3].map(s => (
            <button key={s} onClick={() => setStep(s)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${step === s ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {s === 1 ? '棚卸入力' : s === 2 ? 'エピソード作成' : '書類生成'}
            </button>
          ))}
        </div>
      </div>
      <div className="max-w-4xl mx-auto p-6 space-y-6">

        {step === 1 && (
          <div className="space-y-6">
            {/* ファイル取り込みセクション */}
            <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-100 p-5">
              <h2 className="font-semibold text-gray-700 mb-1">📄 既存の履歴書・経歴書から取り込む</h2>
              <p className="text-xs text-gray-500 mb-3">PDF / Word (.docx) / テキスト (.txt) に対応。AIが自動で経歴を抽出します。</p>
              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={handleFileImport}
                  disabled={importLoading}
                  className="hidden"
                  id="resume-file-input"
                />
                <label
                  htmlFor="resume-file-input"
                  className={`cursor-pointer bg-white border-2 border-dashed border-blue-300 rounded-lg px-6 py-3 text-sm font-medium text-blue-600 hover:bg-blue-50 transition-colors ${importLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  {importLoading ? '解析中...' : 'ファイルを選択'}
                </label>
                {importStatus && (
                  <p className={`text-sm ${importStatus.startsWith('✅') ? 'text-green-600' : importStatus.startsWith('❌') ? 'text-red-600' : 'text-blue-600'}`}>
                    {importStatus}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
              <h2 className="font-semibold text-gray-700">経歴を手動で追加</h2>
              <div className="grid grid-cols-2 gap-4">
                {[['company','会社名 *','株式会社〇〇'],['period','在籍期間 *','2020.04 - 2023.03'],['position','ポジション','プロダクトマネージャー'],['duties','主な業務','プロダクトロードマップ策定']].map(([k,l,p]) => (
                  <div key={k}>
                    <label className="text-xs text-gray-500 mb-1 block">{l}</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={editingItem[k] ?? ''} onChange={e => setEditingItem({...editingItem,[k]:e.target.value})} placeholder={p} />
                  </div>
                ))}
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">定量成果</label>
                <textarea className="w-full border rounded-lg px-3 py-2 text-sm resize-none" rows={2} value={editingItem.achievements ?? ''} onChange={e => setEditingItem({...editingItem,achievements:e.target.value})} placeholder="売上150%達成、チーム10名マネジメント" />
              </div>
              <button onClick={handleSaveCareerItem} disabled={!editingItem.company || !editingItem.period} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">追加する</button>
            </div>

            {doc.careerItems.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm p-6">
                <h2 className="font-semibold text-gray-700 mb-4">登録済み経歴 ({doc.careerItems.length}件)</h2>
                <div className="space-y-3">
                  {doc.careerItems.map(item => (
                    <div key={item.id} className="border rounded-lg p-4 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-medium text-gray-800">{item.company}</div>
                        <div className="text-sm text-gray-500">{item.period} / {item.position}</div>
                        <div className="text-sm text-gray-600 mt-1">{item.achievements}</div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => setEditingItem(item)} className="text-xs text-blue-600 hover:underline">編集</button>
                        <button onClick={() => { deleteCareerItem(item.id); setDoc(getDocument()); }} className="text-xs text-red-500 hover:underline">削除</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="font-semibold text-gray-700 mb-3">AIと一緒に棚卸する</h2>
              <div className="bg-gray-50 rounded-lg p-3 h-48 overflow-y-auto space-y-2 mb-3">
                {brainstormChat.length === 0 && <p className="text-sm text-gray-400">経歴について話しかけてみてください。</p>}
                {brainstormChat.map((m, i) => <p key={i} className={`text-sm ${m.startsWith('👤') ? 'text-blue-800' : 'text-gray-700'}`}>{m}</p>)}
                <div ref={chatEndRef} />
              </div>
              <div className="flex gap-2">
                <input className="flex-1 border rounded-lg px-3 py-2 text-sm" value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleBrainstorm()} placeholder="例：前職で力を入れた仕事を教えてください" disabled={loadingBrainstorm} />
                <button onClick={handleBrainstorm} disabled={loadingBrainstorm || !chatInput.trim()} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">送信</button>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
              <h2 className="font-semibold text-gray-700">STARエピソードを追加</h2>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">タイトル</label>
                <input className="w-full border rounded-lg px-3 py-2 text-sm" value={editingEpisode.title ?? ''} onChange={e => setEditingEpisode({...editingEpisode,title:e.target.value})} placeholder="新規事業立ち上げでの課題解決" />
              </div>
              {['situation','task','action','result'].map(key => (
                <div key={key}>
                  <label className="text-xs text-gray-500 mb-1 block">{{situation:'Situation（状況）',task:'Task（課題）',action:'Action（行動）',result:'Result（結果・定量）'}[key]}</label>
                  <textarea className="w-full border rounded-lg px-3 py-2 text-sm resize-none" rows={2} value={editingEpisode[key] ?? ''} onChange={e => setEditingEpisode({...editingEpisode,[key]:e.target.value})} />
                </div>
              ))}
              <button onClick={handleSaveEpisode} disabled={!editingEpisode.situation} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">エピソードを保存</button>
            </div>

            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="font-semibold text-gray-700 mb-3">AIに話してSTARに整理してもらう</h2>
              <div className="bg-gray-50 rounded-lg p-3 h-56 overflow-y-auto space-y-2 mb-3">
                {episodeChat.length === 0 && <p className="text-sm text-gray-400">経験したエピソードを自由に話してください。AIがSTAR形式に整理します。</p>}
                {episodeChat.map((m, i) => <p key={i} className={`text-sm whitespace-pre-wrap ${m.startsWith('👤') ? 'text-blue-800' : 'text-gray-700'}`}>{m}</p>)}
                <div ref={chatEndRef} />
              </div>
              <div className="flex gap-2">
                <textarea className="flex-1 border rounded-lg px-3 py-2 text-sm resize-none" rows={2} value={episodeInput} onChange={e => setEpisodeInput(e.target.value)} placeholder="例：前職でチームが分裂しかけた時、私が間に入って..." disabled={loadingEpisode} />
                <button onClick={handleEpisodeChat} disabled={loadingEpisode || !episodeInput.trim()} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40 self-end">送信</button>
              </div>
            </div>

            {doc.episodes.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm p-6">
                <h2 className="font-semibold text-gray-700 mb-4">登録済みエピソード ({doc.episodes.length}件)</h2>
                <div className="space-y-3">
                  {doc.episodes.map(ep => (
                    <div key={ep.id} className="border rounded-lg p-4">
                      <div className="flex items-start justify-between">
                        <div className="font-medium text-gray-800">{ep.title || '無題'}</div>
                        <div className="flex gap-2">
                          <button onClick={() => setEditingEpisode(ep)} className="text-xs text-blue-600 hover:underline">編集</button>
                          <button onClick={() => { deleteEpisode(ep.id); setDoc(getDocument()); }} className="text-xs text-red-500 hover:underline">削除</button>
                        </div>
                      </div>
                      <div className="mt-2 text-sm text-gray-600 grid grid-cols-2 gap-2">
                        <div><span className="text-xs font-medium text-gray-500">S: </span>{ep.situation?.slice(0, 60)}...</div>
                        <div><span className="text-xs font-medium text-gray-500">R: </span>{ep.result?.slice(0, 60)}...</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h2 className="font-semibold text-gray-700 mb-4">書類を生成する</h2>
              {doc.careerItems.length === 0 && <p className="text-sm text-amber-600 bg-amber-50 rounded-lg p-3 mb-4">Step 1 で経歴を入力してから生成してください。</p>}
              <div className="flex gap-3 mb-4">
                {['cv','resume'].map(t => <button key={t} onClick={() => setDocType(t)} className={`px-4 py-2 rounded-lg text-sm font-medium ${docType === t ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}`}>{t === 'cv' ? '職務経歴書' : '履歴書（概要）'}</button>)}
              </div>
              <button onClick={handleGenerate} disabled={loadingGenerate || doc.careerItems.length === 0} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">{loadingGenerate ? '生成中...' : '生成する'}</button>
            </div>
            {generatedDoc && (
              <div className="bg-white rounded-xl shadow-sm p-6">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-gray-700">生成結果</h2>
                  <div className="flex gap-2">
                    <button
                      onClick={handleDownloadDocx}
                      disabled={downloadingDocx}
                      className="flex items-center gap-1.5 bg-green-600 text-white text-xs px-3 py-1.5 rounded-lg hover:bg-green-700 disabled:opacity-40"
                    >
                      <span>📄</span>
                      {downloadingDocx ? '生成中...' : 'Word(.docx)でDL'}
                    </button>
                    <button onClick={() => navigator.clipboard.writeText(generatedDoc)} className="text-xs text-blue-600 hover:underline px-2">コピー</button>
                  </div>
                </div>
                <pre className="whitespace-pre-wrap text-sm text-gray-700 bg-gray-50 rounded-lg p-4 max-h-[600px] overflow-y-auto font-mono leading-relaxed">{generatedDoc}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
