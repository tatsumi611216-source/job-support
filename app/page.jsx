'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getDocument, getCompanies, getQaItems, getStorageUsageKB } from '@/lib/job-support/store';

const MODULES = [
  {
    id: 'documents', step: 1, number: '①', title: '書類作成',
    description: '経歴棚卸・エピソード整理・書類生成',
    detail: 'PDF/Wordから経歴を自動取り込み。AIが職務経歴書をWordでダウンロード可能な形式で生成します。',
    href: '/documents',
    phase: 'Phase 1', phaseColor: 'bg-blue-100 text-blue-700',
    accent: 'border-l-blue-500', iconBg: 'bg-blue-50', iconText: 'text-blue-600',
    icon: '📄', tag: 'まずここから',
  },
  {
    id: 'company', step: 2, number: '②', title: '企業情報',
    description: 'Web・有報(EDINET)・求人票を集約してスコアリング',
    detail: '企業サイトをAI要約。カルチャー親和性スコア（宗教値）と機能マッチスコアを算出します。',
    href: '/company',
    phase: 'Phase 1', phaseColor: 'bg-blue-100 text-blue-700',
    accent: 'border-l-blue-500', iconBg: 'bg-blue-50', iconText: 'text-blue-600',
    icon: '🏢', tag: '',
  },
  {
    id: 'interview-plan', step: 3, number: '③', title: '面談設計',
    description: '自己紹介スクリプト・時間配分・逆質問設計',
    detail: '書類と企業情報を元に当日の動き方・話す順番・逆質問をAIが設計します。',
    href: '/interview-plan',
    phase: 'Phase 2', phaseColor: 'bg-violet-100 text-violet-700',
    accent: 'border-l-violet-500', iconBg: 'bg-violet-50', iconText: 'text-violet-600',
    icon: '🗺️', tag: '',
  },
  {
    id: 'qa', step: 4, number: '④', title: '想定問答',
    description: '2段階生成で転職動機・志望動機・圧迫質問に対応',
    detail: '機能値ベースで回答生成後、NOE理論で宗教値（人間的魅力）を注入して唯一無二の回答に仕上げます。',
    href: '/qa',
    phase: 'Phase 2', phaseColor: 'bg-violet-100 text-violet-700',
    accent: 'border-l-violet-500', iconBg: 'bg-violet-50', iconText: 'text-violet-600',
    icon: '💬', tag: 'NOE Theory',
  },
  {
    id: 'roleplay', step: 5, number: '⑤', title: '面接ロープレ',
    description: 'AIが面接官になりNOE Theory視点でフィードバック',
    detail: '音声入力・動画録画対応。機能値・宗教値スコアで自分の面接を客観的に分析できます。',
    href: '/roleplay',
    phase: 'Phase 3', phaseColor: 'bg-rose-100 text-rose-700',
    accent: 'border-l-rose-500', iconBg: 'bg-rose-50', iconText: 'text-rose-600',
    icon: '🎤', tag: '音声対応',
  },
];

export default function JobSupportDashboard() {
  const [careerCount, setCareerCount] = useState(0);
  const [companyCount, setCompanyCount] = useState(0);
  const [qaCount, setQaCount] = useState(0);
  const [hasDocument, setHasDocument] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [storageKB, setStorageKB] = useState(0);
  const [showNotionSetup, setShowNotionSetup] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const hasData = careerCount > 0 || companyCount > 0 || qaCount > 0;

  useEffect(() => {
    const doc = getDocument();
    setCareerCount(doc.careerItems.length);
    setHasDocument(!!(doc.cvMd || doc.resumeMd));
    setCompanyCount(getCompanies().length);
    setQaCount(getQaItems().length);
    setStorageKB(getStorageUsageKB());
  }, []);

  async function handleNotionSync() {
    setSyncing(true); setSyncStatus('同期中...');
    try {
      const doc = getDocument();
      const companies = getCompanies();
      const qaItems = getQaItems();
      const res = await fetch('/api/job-support/notion-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'push', data: { careerItems: doc.careerItems, companies, qaItems } }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const msgs = [];
      if (data.pushed > 0) msgs.push(`新規${data.pushed}件`);
      if (data.updated > 0) msgs.push(`更新${data.updated}件`);
      setSyncStatus(`✅ ${msgs.join('・') || '変更なし'}`);
    } catch (e) {
      if (e.message.includes('NOTION_API_KEY')) { setShowNotionSetup(true); setSyncStatus(''); }
      else { setSyncStatus(`❌ ${e.message}`); }
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">

      {/* Notionセットアップモーダル */}
      {showNotionSetup && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold text-gray-900">🔗 Notion連携の設定</h2>
              <button onClick={() => setShowNotionSetup(false)} className="text-gray-400 hover:text-gray-600 text-2xl leading-none mt-1">×</button>
            </div>
            <p className="text-sm text-gray-500">NOTION_API_KEY が未設定です。Vercelの環境変数に追加してください。</p>
            <button onClick={() => setShowNotionSetup(false)} className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-medium transition-colors">閉じる</button>
          </div>
        </div>
      )}

      {/* ヘッダー */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 flex items-center justify-center text-white text-sm font-bold shadow">N</div>
            <div>
              <span className="font-bold text-gray-900 text-sm">AI転職支援ツール</span>
              <span className="ml-2 text-xs text-gray-400 hidden sm:inline">by NOE Theory</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGuide(!showGuide)}
              className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-colors ${showGuide ? 'bg-blue-50 border-blue-200 text-blue-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
            >
              📖 使い方
            </button>
            <button
              onClick={handleNotionSync}
              disabled={syncing}
              className="flex items-center gap-1.5 text-xs bg-gray-900 hover:bg-gray-700 text-white px-3 py-1.5 rounded-lg font-medium transition-colors disabled:opacity-40"
            >
              {syncing ? '⏳' : '🔄'} Notionに保存
            </button>
            {syncStatus && (
              <span className={`text-xs font-medium ${syncStatus.startsWith('✅') ? 'text-green-600' : 'text-red-500'}`}>
                {syncStatus}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* ヒーロー */}
      <div className="bg-white border-b border-gray-100">
        <div className="max-w-5xl mx-auto px-6 py-10">
          <div className="flex items-start justify-between gap-6">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-full mb-3">
                ✦ NOE Theory — 唯一無二転職面接論 v1.3
              </span>
              <h1 className="text-3xl font-bold text-gray-900 leading-tight mb-2">
                転職活動を、AIで制する。
              </h1>
              <p className="text-gray-500 text-base max-w-xl">
                書類作成から面接合格まで5つのモジュールで全プロセスをカバー。
                NOE Theoryの「機能値×宗教値」で面接官に刺さる回答を生成します。
              </p>
            </div>
            {hasData && (
              <div className="shrink-0 hidden md:flex flex-col gap-2 bg-gray-50 border border-gray-200 rounded-2xl px-5 py-4 text-center min-w-36">
                <div className="text-xs text-gray-400 font-medium mb-1">進捗状況</div>
                <div className="flex gap-4">
                  <div><div className="text-2xl font-bold text-blue-600">{careerCount}</div><div className="text-xs text-gray-400">経歴</div></div>
                  <div><div className="text-2xl font-bold text-violet-600">{companyCount}</div><div className="text-xs text-gray-400">企業</div></div>
                  <div><div className="text-2xl font-bold text-green-600">{qaCount}</div><div className="text-xs text-gray-400">問答</div></div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 使い方ガイド */}
      {showGuide && (
        <div className="bg-blue-50 border-b border-blue-100">
          <div className="max-w-5xl mx-auto px-6 py-7">
            <h2 className="text-sm font-bold text-blue-900 mb-5">📖 このツールの使い方</h2>
            <div className="flex items-center gap-2 mb-6 flex-wrap">
              {[
                { label: '① 書類作成', color: 'bg-blue-600' },
                { label: '② 企業情報', color: 'bg-blue-500' },
                { label: '③ 面談設計', color: 'bg-violet-500' },
                { label: '④ 想定問答', color: 'bg-violet-600' },
                { label: '⑤ ロープレ', color: 'bg-rose-500' },
              ].map((s, i, arr) => (
                <div key={s.label} className="flex items-center gap-2">
                  <span className={`${s.color} text-white text-xs font-bold px-3 py-1.5 rounded-lg`}>{s.label}</span>
                  {i < arr.length - 1 && <span className="text-blue-300">→</span>}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { icon: '📄', title: '書類から着手', body: 'PDF/Wordから経歴を取り込みSTAR整理。AIが職務経歴書をWordで出力。' },
                { icon: '🏢', title: '企業を登録・分析', body: 'URLを貼るだけでAI要約。有報やJDから宗教値スコアを算出。' },
                { icon: '💬', title: '問答を2段階で作成', body: '機能値ベースの回答 → NOE理論で宗教値を注入して差別化。' },
                { icon: '🎤', title: 'ロープレで仕上げ', body: 'AI面接官と音声練習。NOE Theory視点のスコアでフィードバック。' },
              ].map(item => (
                <div key={item.title} className="bg-white rounded-xl p-4 border border-blue-100 shadow-sm">
                  <div className="text-xl mb-2">{item.icon}</div>
                  <div className="text-sm font-semibold text-gray-800 mb-1">{item.title}</div>
                  <div className="text-xs text-gray-500 leading-relaxed">{item.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* ストレージ警告 */}
        {hasData && (
          <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-sm ${storageKB >= 4000 ? 'bg-red-50 border-red-200 text-red-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`}>
            <span className="text-base shrink-0">{storageKB >= 4000 ? '🚨' : '⚠️'}</span>
            <div className="flex-1">
              <span className="font-semibold">データはブラウザのみに保存されています。</span>
              {' '}定期的に「Notionに保存」でバックアップしてください。
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-20 bg-white rounded-full h-1.5 overflow-hidden border border-current/20">
                <div className={`h-1.5 rounded-full ${storageKB >= 4000 ? 'bg-red-500' : storageKB >= 2000 ? 'bg-amber-500' : 'bg-green-500'}`}
                  style={{ width: `${Math.min(100, (storageKB / 5120) * 100).toFixed(1)}%` }} />
              </div>
              <span className="text-xs">{storageKB}KB</span>
            </div>
          </div>
        )}

        {/* モジュールカード */}
        <div>
          <h2 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Modules</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {MODULES.map(mod => (
              <Link key={mod.id} href={mod.href}
                className={`group bg-white rounded-2xl border-2 border-gray-100 hover:border-gray-200 hover:shadow-md transition-all p-5 flex gap-4 items-start border-l-4 ${mod.accent}`}>
                <div className={`shrink-0 w-11 h-11 rounded-xl ${mod.iconBg} flex items-center justify-center text-xl`}>
                  {mod.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${mod.phaseColor}`}>{mod.phase}</span>
                    {mod.tag && <span className="text-xs text-gray-400 font-medium">{mod.tag}</span>}
                  </div>
                  <h3 className="font-bold text-gray-900 text-base mb-1">
                    <span className="text-gray-400 font-normal text-sm mr-1">Step {mod.step}</span>
                    {mod.title}
                  </h3>
                  <p className="text-xs text-gray-500 leading-relaxed">{mod.detail}</p>
                </div>
                <span className="text-gray-300 group-hover:text-gray-500 group-hover:translate-x-0.5 transition-all text-lg mt-1 shrink-0">›</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-gray-200 text-xs text-gray-400">
          <span>NOE HQ — 転職支援ツール v1.3</span>
          <button onClick={() => setShowGuide(!showGuide)} className="hover:text-gray-600 transition-colors">
            {showGuide ? '▲ 使い方を閉じる' : '▼ 使い方を見る'}
          </button>
        </div>
      </div>
    </div>
  );
}
