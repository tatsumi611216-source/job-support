'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { getCompanies, getDocument, getQaItems } from '@/lib/job-support/store';

async function streamClaude(module, messages, context, onChunk) {
  const res = await fetch('/api/job-support/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ module, messages, context }),
  });
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return full;
      try { const t = JSON.parse(data).delta?.text ?? ''; if (t) { full += t; onChunk(t); } } catch {}
    }
  }
  return full;
}

function speakText(text) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP'; u.rate = 0.95;
  window.speechSynthesis.speak(u);
}

export default function RoleplayPage() {
  const [companies, setCompanies] = useState([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [started, setStarted] = useState(false);
  const [messages, setMessages] = useState([]);
  const [currentInput, setCurrentInput] = useState('');
  const [loadingAI, setLoadingAI] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [sttSupported, setSttSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSupported, setRecordingSupported] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    setCompanies(getCompanies());
    setSttSupported(!!(window.SpeechRecognition || window.webkitSpeechRecognition));
    setRecordingSupported(!!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia));
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const startListening = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SR();
    recognition.lang = 'ja-JP'; recognition.continuous = false; recognition.interimResults = false;
    recognition.onresult = e => setCurrentInput(Array.from(e.results).map(r => r[0].transcript).join(''));
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);
    recognitionRef.current = recognition;
    recognition.start(); setIsListening(true);
  }, []);

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play(); }
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
      recorder.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        setRecordedBlob(blob);
        if (videoRef.current) { videoRef.current.srcObject = null; videoRef.current.src = URL.createObjectURL(blob); videoRef.current.controls = true; }
      };
      mediaRecorderRef.current = recorder; recorder.start(1000); setIsRecording(true);
    } catch { alert('カメラ・マイクへのアクセスを許可してください'); }
  }

  function stopRecording() { mediaRecorderRef.current?.stop(); streamRef.current?.getTracks().forEach(t => t.stop()); setIsRecording(false); }
  function downloadRecording() {
    if (!recordedBlob) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(recordedBlob); a.download = `roleplay-${Date.now()}.webm`; a.click();
  }

  async function handleStart() {
    const company = companies.find(c => c.id === selectedCompanyId);
    const doc = getDocument();
    const qaItems = selectedCompanyId ? getQaItems(selectedCompanyId) : [];
    setStarted(true); setMessages([]); setFeedback(null); setLoadingAI(true);
    const context = { companyName: company?.companyName, websiteSummary: company?.websiteSummary, jdStructured: company?.jdStructured, careerItems: doc.careerItems, cvMd: doc.cvMd, qaScenarios: qaItems.slice(0, 5).map(q => ({ question: q.question, exampleAnswer: q.answer })) };
    let first = '';
    await streamClaude('roleplay_interviewer', [{ role: 'user', content: '面接を開始してください。最初の質問をしてください。' }], context, chunk => {
      first += chunk;
      setMessages([{ role: 'interviewer', content: first, timestamp: new Date().toISOString() }]);
    });
    speakText(first); setLoadingAI(false);
  }

  async function handleSend() {
    if (!currentInput.trim() || loadingAI) return;
    const userMsg = currentInput.trim(); setCurrentInput('');
    const newMessages = [...messages, { role: 'candidate', content: userMsg, timestamp: new Date().toISOString() }];
    setMessages(newMessages); setLoadingAI(true);
    const apiMessages = newMessages.map(m => ({ role: m.role === 'interviewer' ? 'assistant' : 'user', content: m.content }));
    const company = companies.find(c => c.id === selectedCompanyId);
    const doc = getDocument();
    const context = { companyName: company?.companyName, websiteSummary: company?.websiteSummary, jdStructured: company?.jdStructured, careerItems: doc.careerItems, cvMd: doc.cvMd };
    let aiReply = '';
    const updated = [...newMessages];
    await streamClaude('roleplay_interviewer', apiMessages, context, chunk => {
      aiReply += chunk;
      const aiMsg = { role: 'interviewer', content: aiReply, timestamp: new Date().toISOString() };
      if (updated[updated.length - 1]?.role === 'interviewer') { setMessages([...updated.slice(0, -1), aiMsg]); }
      else { setMessages([...updated, aiMsg]); updated.push(aiMsg); }
    });
    speakText(aiReply); setLoadingAI(false);
  }

  async function handleFeedback() {
    setLoadingFeedback(true);
    const transcript = messages.map(m => `【${m.role === 'interviewer' ? '面接官' : '候補者'}】${m.content}`).join('\n\n');
    const company = companies.find(c => c.id === selectedCompanyId);
    const doc = getDocument();
    const context = { companyName: company?.companyName, careerItems: doc.careerItems, cvMd: doc.cvMd, religionAffinityReason: company?.religionAffinityReason };
    let raw = '';
    await streamClaude('roleplay_feedback', [{ role: 'user', content: `以下の面接ロープレをNOE Theory視点でフィードバックしてください（JSON形式）:\n\n${transcript}` }], context, chunk => { raw += chunk; });
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) { try { setFeedback(JSON.parse(match[0])); } catch {} }
    setLoadingFeedback(false);
  }

  const selectedCompany = companies.find(c => c.id === selectedCompanyId);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4">
        <h1 className="text-xl font-bold text-gray-800">⑤ 面接ロープレ</h1>
        {!sttSupported && <p className="text-xs text-amber-600 mt-1">⚠️ 音声入力はChrome / Edge をご利用ください（Firefox非対応）</p>}
      </div>
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        {!started ? (
          <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
            <h2 className="font-semibold text-gray-700">ロープレを開始する</h2>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">企業を選択（任意）</label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm" value={selectedCompanyId} onChange={e => setSelectedCompanyId(e.target.value)}>
                <option value="">企業を選択しない（汎用面接）</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
              </select>
            </div>
            {selectedCompany && <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-800"><span className="font-medium">{selectedCompany.companyName}</span>の企業情報を参照してロープレを行います。</div>}
            <div className="flex gap-3">
              <button onClick={handleStart} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700">ロープレ開始</button>
              {recordingSupported && <button onClick={isRecording ? stopRecording : startRecording} className={`px-4 py-2 rounded-lg text-sm font-medium ${isRecording ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{isRecording ? '● 録画停止' : '○ 録画開始'}</button>}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {(isRecording || recordedBlob) && <div className="bg-black rounded-xl overflow-hidden aspect-video"><video ref={videoRef} className="w-full h-full" muted={isRecording} /></div>}
            <div className="bg-white rounded-xl shadow-sm">
              <div className="p-4 border-b flex items-center justify-between">
                <h2 className="font-semibold text-gray-700">面接ロープレ {selectedCompany ? `— ${selectedCompany.companyName}` : ''}</h2>
                <div className="flex gap-2">
                  {recordingSupported && <button onClick={isRecording ? stopRecording : startRecording} className={`text-xs px-3 py-1 rounded-full ${isRecording ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-600'}`}>{isRecording ? '● 録画中' : '録画'}</button>}
                  {recordedBlob && <button onClick={downloadRecording} className="text-xs px-3 py-1 rounded-full bg-gray-100 text-gray-600">動画を保存</button>}
                  <button onClick={() => { setStarted(false); window.speechSynthesis?.cancel(); }} className="text-xs px-3 py-1 rounded-full bg-gray-100 text-gray-600">終了</button>
                </div>
              </div>
              <div className="p-4 h-96 overflow-y-auto space-y-4">
                {messages.map((msg, i) => (
                  <div key={i} className={`flex ${msg.role === 'candidate' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-xl px-4 py-3 text-sm ${msg.role === 'candidate' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-800'}`}>
                      <div className="text-xs opacity-70 mb-1">{msg.role === 'interviewer' ? '面接官' : 'あなた'}</div>
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    </div>
                  </div>
                ))}
                {loadingAI && <div className="flex justify-start"><div className="bg-gray-100 rounded-xl px-4 py-3 text-sm text-gray-400">面接官が考えています...</div></div>}
                <div ref={chatEndRef} />
              </div>
              <div className="p-4 border-t">
                <div className="flex gap-2">
                  <textarea className="flex-1 border rounded-lg px-3 py-2 text-sm resize-none" rows={2} value={currentInput} onChange={e => setCurrentInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }} placeholder="回答を入力（Enter で送信 / Shift+Enter で改行）" disabled={loadingAI} />
                  <div className="flex flex-col gap-2">
                    {sttSupported && <button onClick={isListening ? () => recognitionRef.current?.stop() : startListening} disabled={loadingAI} className={`px-3 py-2 rounded-lg text-sm font-medium ${isListening ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} disabled:opacity-40`}>{isListening ? '●' : '🎤'}</button>}
                    <button onClick={handleSend} disabled={loadingAI || !currentInput.trim()} className="bg-blue-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40">送信</button>
                  </div>
                </div>
              </div>
            </div>
            {messages.length >= 4 && (
              <div className="bg-white rounded-xl shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-gray-700">AIフィードバック</h2>
                  <button onClick={handleFeedback} disabled={loadingFeedback} className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-purple-700 disabled:opacity-40">{loadingFeedback ? '分析中...' : 'フィードバックを生成'}</button>
                </div>
                {feedback && (
                  <div className="space-y-5">
                    {/* スコア一覧 */}
                    <div className="grid grid-cols-4 gap-3">
                      {[
                        { label: '機能値', score: feedback.functional_score, color: 'blue' },
                        { label: '★宗教値', score: feedback.religion_score, color: 'purple' },
                        { label: '具体性', score: feedback.specificity_score, color: 'gray' },
                        { label: 'STAR充足', score: feedback.star_score, color: 'gray' },
                      ].map(item => (
                        <div key={item.label} className={`rounded-lg p-3 text-center ${item.color === 'purple' ? 'bg-purple-50' : item.color === 'blue' ? 'bg-blue-50' : 'bg-gray-50'}`}>
                          <div className={`text-2xl font-bold ${item.score >= 8 ? 'text-green-600' : item.score >= 6 ? 'text-yellow-600' : 'text-red-600'}`}>
                            {item.score ?? '–'}<span className="text-sm text-gray-400">/10</span>
                          </div>
                          <div className={`text-xs mt-1 ${item.color === 'purple' ? 'text-purple-600 font-medium' : 'text-gray-500'}`}>{item.label}</div>
                        </div>
                      ))}
                    </div>

                    {/* NOE Theory評価 */}
                    {feedback.religion_feedback && (
                      <div className="bg-purple-50 border border-purple-100 rounded-xl p-4 space-y-3">
                        <h3 className="text-sm font-semibold text-purple-800">★ NOE Theory評価</h3>
                        {feedback.religion_feedback.expression_moments?.length > 0 && (
                          <div><p className="text-xs text-purple-600 font-medium mb-1">宗教値が出ていた場面</p>
                            <ul className="space-y-1">{feedback.religion_feedback.expression_moments.map((m, i) => <li key={i} className="text-xs text-purple-800 bg-white rounded px-2 py-1">✨ {m}</li>)}</ul>
                          </div>
                        )}
                        {feedback.religion_feedback.missed_moments?.length > 0 && (
                          <div><p className="text-xs text-purple-600 font-medium mb-1">宗教値を出すべきだった場面</p>
                            <ul className="space-y-1">{feedback.religion_feedback.missed_moments.map((m, i) => <li key={i} className="text-xs text-purple-800 bg-white rounded px-2 py-1">△ {m}</li>)}</ul>
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          {feedback.religion_feedback.unpredictability && (
                            <div className="bg-white rounded-lg p-2"><p className="text-xs text-gray-500 mb-1">予測不能性</p><p className="text-xs text-gray-700">{feedback.religion_feedback.unpredictability}</p></div>
                          )}
                          {feedback.religion_feedback.margin_design && (
                            <div className="bg-white rounded-lg p-2"><p className="text-xs text-gray-500 mb-1">余白設計</p><p className="text-xs text-gray-700">{feedback.religion_feedback.margin_design}</p></div>
                          )}
                        </div>
                        {feedback.religion_feedback.core_talk_used !== undefined && (
                          <p className="text-xs text-purple-700">核心トーク構造（一般論→反論→確信）: {feedback.religion_feedback.core_talk_used ? '✅ 使えていた' : '❌ 未使用'}</p>
                        )}
                      </div>
                    )}

                    {/* 良かった点 */}
                    {feedback.good_points?.length > 0 && (
                      <div><h3 className="text-sm font-medium text-gray-600 mb-2">良かった点</h3>
                        <ul className="space-y-1">{feedback.good_points.map((p, i) => <li key={i} className="text-sm text-gray-700 bg-green-50 rounded-lg px-3 py-2">✅ {p}</li>)}</ul>
                      </div>
                    )}

                    {/* 改善点 */}
                    {feedback.improvements?.length > 0 && (
                      <div><h3 className="text-sm font-medium text-gray-600 mb-2">改善すべき点</h3>
                        <ul className="space-y-1">{feedback.improvements.map((p, i) => <li key={i} className="text-sm text-gray-700 bg-amber-50 rounded-lg px-3 py-2">⚠️ {p}</li>)}</ul>
                      </div>
                    )}

                    {/* 次回の注意点 */}
                    {feedback.next_actions?.length > 0 && (
                      <div><h3 className="text-sm font-medium text-gray-600 mb-2">次回試行時の注意点</h3>
                        <ul className="space-y-1">{feedback.next_actions.map((a, i) => <li key={i} className="text-sm text-gray-700 bg-blue-50 rounded-lg px-3 py-2">{i + 1}. {a}</li>)}</ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
