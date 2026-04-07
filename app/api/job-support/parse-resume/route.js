// ============================================================
// 履歴書・経歴書ファイル解析API
// POST /api/job-support/parse-resume
// FormData: file (PDF / DOCX / TXT / MD)
// ============================================================

export const runtime = 'nodejs'; // edge では Buffer が使えないので nodejs

/**
 * pdfjs-dist を使ってPDFからテキストを抽出する
 * pdf-parse は High CVE のため非使用
 */
async function extractTextFromPdf(buffer) {
  // pdfjs-dist 4.x — legacy build for Node.js compatibility
  // next.config.js の serverComponentsExternalPackages でバンドル除外済み
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(
    () => import('pdfjs-dist/build/pdf.mjs')
  );

  // Node.js環境ではWorkerを無効化
  pdfjsLib.GlobalWorkerOptions.workerSrc = '';

  const uint8Array = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({
    data: uint8Array,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const pdfDoc = await loadingTask.promise;

  let fullText = '';
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map((item) => item.str).join(' ');
    fullText += pageText + '\n';
  }
  return fullText;
}

export async function POST(req) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');

    if (!file) {
      return Response.json({ error: 'ファイルが見つかりません' }, { status: 400 });
    }

    const fileName = file.name ?? '';
    const ext = fileName.split('.').pop()?.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    let text = '';

    // ファイルサイズ制限: 10MB
    if (buffer.byteLength > 10 * 1024 * 1024) {
      return Response.json({ error: 'ファイルサイズが大きすぎます（上限10MB）' }, { status: 400 });
    }

    if (ext === 'pdf') {
      text = await extractTextFromPdf(buffer);
    } else if (ext === 'docx') {
      const mammoth = await import('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else if (ext === 'txt' || ext === 'md') {
      text = buffer.toString('utf-8');
    } else {
      return Response.json({ error: '対応形式: PDF / DOCX / TXT / MD' }, { status: 400 });
    }

    // 長すぎる場合は先頭12000字に切り詰め
    const trimmed = text.slice(0, 12000).trim();

    return Response.json({ text: trimmed, fileName, length: trimmed.length });
  } catch (e) {
    console.error('[parse-resume] エラー:', e);
    return Response.json({ error: `解析失敗: ${e.message}` }, { status: 500 });
  }
}
