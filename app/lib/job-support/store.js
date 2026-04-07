/**
 * job-support/store.js
 * ブラウザ localStorage を使ったクライアントサイドデータストア
 * 'use client' コンポーネントからのみ呼び出す
 */

// ── キー定数 ─────────────────────────────────────────
const KEY_DOCUMENT = 'jbs_document';
const KEY_COMPANIES = 'jbs_companies';
const KEY_PLANS = 'jbs_plans';
const KEY_QA = 'jbs_qa';

// ── ユーティリティ ────────────────────────────────────
function load(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(value));
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ── ストレージ使用量 ──────────────────────────────────
export function getStorageUsageKB() {
  if (typeof window === 'undefined') return 0;
  let total = 0;
  for (const key of [KEY_DOCUMENT, KEY_COMPANIES, KEY_PLANS, KEY_QA]) {
    total += (localStorage.getItem(key) ?? '').length;
  }
  return Math.round(total / 1024);
}

// ══════════════════════════════════════════════════════
// Document（職務経歴書・履歴書 + 経歴・エピソード）
// ══════════════════════════════════════════════════════
const DEFAULT_DOCUMENT = {
  careerItems: [],  // [{id, companyName, period, role, tasks, achievements}]
  episodes: [],     // [{id, title, situation, task, action, result}]
  cvMd: '',         // 職務経歴書 Markdown
  resumeMd: '',     // 履歴書 Markdown
};

export function getDocument() {
  return load(KEY_DOCUMENT, DEFAULT_DOCUMENT);
}

export function saveDocument(doc) {
  save(KEY_DOCUMENT, doc);
}

// ── 経歴アイテム ──────────────────────────────────────
export function addCareerItem(item) {
  const doc = getDocument();
  const newItem = { id: uid(), companyName: '', period: '', role: '', tasks: '', achievements: '', ...item };
  doc.careerItems = [...doc.careerItems, newItem];
  saveDocument(doc);
  return newItem;
}

export function updateCareerItem(id, patch) {
  const doc = getDocument();
  doc.careerItems = doc.careerItems.map(c => c.id === id ? { ...c, ...patch } : c);
  saveDocument(doc);
}

export function deleteCareerItem(id) {
  const doc = getDocument();
  doc.careerItems = doc.careerItems.filter(c => c.id !== id);
  saveDocument(doc);
}

// ── エピソード（STAR形式） ────────────────────────────
export function addEpisode(episode) {
  const doc = getDocument();
  const newEp = { id: uid(), title: '', situation: '', task: '', action: '', result: '', ...episode };
  doc.episodes = [...doc.episodes, newEp];
  saveDocument(doc);
  return newEp;
}

export function updateEpisode(id, patch) {
  const doc = getDocument();
  doc.episodes = doc.episodes.map(e => e.id === id ? { ...e, ...patch } : e);
  saveDocument(doc);
}

export function deleteEpisode(id) {
  const doc = getDocument();
  doc.episodes = doc.episodes.filter(e => e.id !== id);
  saveDocument(doc);
}

// ══════════════════════════════════════════════════════
// Companies（企業情報）
// ══════════════════════════════════════════════════════

export function getCompanies() {
  return load(KEY_COMPANIES, []);
}

export function saveCompany(company) {
  const list = getCompanies();
  const newCompany = {
    id: uid(),
    companyName: '',
    websiteUrl: '',
    websiteSummary: '',
    irSummary: '',
    jdRaw: '',
    jdStructured: null,
    matchScore: 0,
    religionAffinityScore: 0,
    religionAffinityReason: '',
    cultureKw: '',
    createdAt: new Date().toISOString(),
    ...company,
  };
  save(KEY_COMPANIES, [...list, newCompany]);
  return newCompany;
}

export function updateCompany(id, patch) {
  const list = getCompanies();
  save(KEY_COMPANIES, list.map(c => c.id === id ? { ...c, ...patch } : c));
}

export function deleteCompany(id) {
  save(KEY_COMPANIES, getCompanies().filter(c => c.id !== id));
}

// ══════════════════════════════════════════════════════
// Interview Plans（面談設計）
// ══════════════════════════════════════════════════════

export function getPlans(companyId) {
  const list = load(KEY_PLANS, []);
  return companyId ? list.filter(p => p.companyId === companyId) : list;
}

export function savePlan(plan) {
  const list = load(KEY_PLANS, []);
  const newPlan = {
    id: uid(),
    companyId: '',
    title: '',
    content: '',
    createdAt: new Date().toISOString(),
    ...plan,
  };
  save(KEY_PLANS, [...list, newPlan]);
  return newPlan;
}

export function updatePlan(id, patch) {
  const list = load(KEY_PLANS, []);
  save(KEY_PLANS, list.map(p => p.id === id ? { ...p, ...patch } : p));
}

export function deletePlan(id) {
  save(KEY_PLANS, load(KEY_PLANS, []).filter(p => p.id !== id));
}

// ══════════════════════════════════════════════════════
// QA Items（想定問答）
// ══════════════════════════════════════════════════════

export function getQaItems(companyId) {
  const list = load(KEY_QA, []);
  return companyId ? list.filter(q => q.companyId === companyId) : list;
}

export function saveQaItem(item) {
  const list = load(KEY_QA, []);
  const newItem = {
    id: uid(),
    companyId: '',
    question: '',
    category: 'general',
    answer: '',
    religionAnswer: '',
    hasReligion: false,
    createdAt: new Date().toISOString(),
    ...item,
  };
  save(KEY_QA, [...list, newItem]);
  return newItem;
}

export function updateQaItem(id, patch) {
  const list = load(KEY_QA, []);
  save(KEY_QA, list.map(q => q.id === id ? { ...q, ...patch } : q));
}

export function deleteQaItem(id) {
  save(KEY_QA, load(KEY_QA, []).filter(q => q.id !== id));
}
