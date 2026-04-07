// ============================================================
// Claude API Proxy（共通）
// POST /api/job-support/claude
// ============================================================

import { PROMPTS } from '@/lib/job-support/prompts';

export const runtime = 'edge';

export async function POST(req) {
  try {
    const body = await req.json();
    const { module, messages, context } = body;

    if (!module || !messages) {
      return new Response(
        JSON.stringify({ error: 'module と messages は必須です' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const systemPrompt = PROMPTS[module];
    if (!systemPrompt) {
      return new Response(
        JSON.stringify({ error: `未知のモジュール: ${module}` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const fullSystem = context
      ? `${systemPrompt}\n\n---\n## コンテキスト\n${JSON.stringify(context, null, 2)}`
      : systemPrompt;

    const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-6',
        max_tokens: 4096,
        system: fullSystem,
        messages,
        stream: true,
      }),
    });

    if (!anthropicRes.ok) {
      const err = await anthropicRes.text();
      return new Response(
        JSON.stringify({ error: `Anthropic API エラー: ${err}` }),
        { status: anthropicRes.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(anthropicRes.body, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (e) {
    console.error('[claude/route] エラー:', e);
    return new Response(
      JSON.stringify({ error: '内部サーバーエラー' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
