// ============================================================
// 職務経歴書・履歴書 Word形式ダウンロードAPI
// POST /api/job-support/generate-docx
// body: { markdown: string, title: string }
// ============================================================

export const runtime = 'nodejs';

/**
 * Markdown → docx 要素変換
 * 対応: # h1, ## h2, ### h3, **bold**, 表(|col|col|), 箇条書き(- /)空行
 */
function parseMdToElements(markdown, docxLib) {
  const {
    Paragraph, TextRun, Table, TableRow, TableCell,
    HeadingLevel, AlignmentType, BorderStyle, WidthType, ShadingType,
    LevelFormat,
  } = docxLib;

  const cellBorder = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' };
  const cellBorders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

  const elements = [];
  const lines = markdown.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // ─── 表の検出 ───────────────────────────────────────
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      // セパレーター行（|---|---| など）を除外
      const dataLines = tableLines.filter(l => !l.replace(/\|/g, '').replace(/-+/g, '').replace(/:/g, '').trim().length === 0 && !/^[\s|:-]+$/.test(l));
      if (dataLines.length > 0) {
        const parseRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        const rows = dataLines.map(l => parseRow(l));
        const colCount = Math.max(...rows.map(r => r.length));
        const colWidth = Math.floor(9026 / colCount);

        const tableRows = rows.map((row, ri) => new TableRow({
          children: row.map((cell) => new TableCell({
            borders: cellBorders,
            width: { size: colWidth, type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            shading: ri === 0 ? { fill: 'EBF3FF', type: ShadingType.CLEAR } : undefined,
            children: [new Paragraph({
              children: parseInline(cell, TextRun),
              ...(ri === 0 ? { spacing: { after: 0 } } : {}),
            })],
          })),
        }));

        elements.push(new Table({
          width: { size: 9026, type: WidthType.DXA },
          columnWidths: Array(colCount).fill(colWidth),
          rows: tableRows,
        }));
        elements.push(new Paragraph({ children: [], spacing: { after: 120 } }));
      }
      continue;
    }

    // ─── 見出し ──────────────────────────────────────────
    const h1 = line.match(/^#\s+(.+)/);
    const h2 = line.match(/^##\s+(.+)/);
    const h3 = line.match(/^###\s+(.+)/);
    if (h1) {
      elements.push(new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: h1[1], bold: true, size: 32, font: 'メイリオ', color: '1a3a6b' })],
        spacing: { before: 360, after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '2E75B6', space: 1 } },
      }));
      i++; continue;
    }
    if (h2) {
      elements.push(new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [new TextRun({ text: h2[1], bold: true, size: 26, font: 'メイリオ', color: '2e5a8e' })],
        spacing: { before: 240, after: 80 },
      }));
      i++; continue;
    }
    if (h3) {
      elements.push(new Paragraph({
        heading: HeadingLevel.HEADING_3,
        children: [new TextRun({ text: h3[1], bold: true, size: 22, font: 'メイリオ' })],
        spacing: { before: 160, after: 60 },
      }));
      i++; continue;
    }

    // ─── 箇条書き ─────────────────────────────────────────
    if (/^[-・]\s+/.test(line)) {
      elements.push(new Paragraph({
        numbering: { reference: 'bullets', level: 0 },
        children: parseInline(line.replace(/^[-・]\s+/, ''), TextRun),
        spacing: { after: 60 },
      }));
      i++; continue;
    }

    // ─── 水平線 ───────────────────────────────────────────
    if (/^---+$/.test(line.trim())) {
      elements.push(new Paragraph({
        children: [],
        border: { bottom: { style: BorderStyle.SINGLE, size: 2, color: 'CCCCCC', space: 1 } },
        spacing: { before: 120, after: 120 },
      }));
      i++; continue;
    }

    // ─── 空行 ─────────────────────────────────────────────
    if (!line.trim()) {
      elements.push(new Paragraph({ children: [], spacing: { after: 80 } }));
      i++; continue;
    }

    // ─── 通常テキスト ─────────────────────────────────────
    elements.push(new Paragraph({
      children: parseInline(line, TextRun),
      spacing: { after: 80 },
    }));
    i++;
  }

  return elements;
}

/** インラインMarkdown（**bold**）を TextRun 配列に変換 */
function parseInline(text, TextRun) {
  const runs = [];
  // **bold** or __bold__
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
  for (const part of parts) {
    if ((part.startsWith('**') && part.endsWith('**')) ||
        (part.startsWith('__') && part.endsWith('__'))) {
      const inner = part.slice(2, -2);
      runs.push(new TextRun({ text: inner, bold: true, font: 'メイリオ', size: 22 }));
    } else if (part) {
      runs.push(new TextRun({ text: part, font: 'メイリオ', size: 22 }));
    }
  }
  return runs.length ? runs : [new TextRun({ text: text, font: 'メイリオ', size: 22 })];
}

export async function POST(req) {
  try {
    const { markdown, title = '職務経歴書' } = await req.json();
    if (!markdown) {
      return new Response(JSON.stringify({ error: 'markdown が必要です' }), { status: 400 });
    }

    const docxLib = await import('docx');
    const { Document, Packer, Paragraph, TextRun, BorderStyle } = docxLib;

    // ヘッダー
    const headerParagraph = new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 32, font: 'メイリオ', color: '1a3a6b' })],
      alignment: 'center',
      spacing: { after: 240 },
    });

    const contentElements = parseMdToElements(markdown, docxLib);

    const doc = new Document({
      numbering: {
        config: [{
          reference: 'bullets',
          levels: [{
            level: 0,
            format: LevelFormat.BULLET,
            text: '・',
            alignment: 'left',
            style: { paragraph: { indent: { left: 480, hanging: 240 } } },
          }],
        }],
      },
      styles: {
        default: {
          document: { run: { font: 'メイリオ', size: 22 } },
        },
      },
      sections: [{
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 }, // 2cm margins
          },
        },
        children: [headerParagraph, ...contentElements],
      }],
    });

    const buffer = await Packer.toBuffer(doc);

    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(title)}.docx`,
      },
    });
  } catch (e) {
    console.error('[generate-docx] エラー:', e);
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
