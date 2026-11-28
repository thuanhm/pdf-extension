'use strict';
/* ===== Nhóm 4: Chuyển đổi ===== */

/* ---------- PDF sang ảnh ---------- */
TOOLS.push({
  id: 'pdf2img', group: 'convert', icon: 'toimg', name: 'Xuất sang ảnh',
  desc: 'Kết xuất trang PDF sang ảnh PNG hoặc JPG sắc nét',
  accept: 'pdf', runLabel: 'Xuất ảnh',
  init(ctx) {
    ctx.opts.append(
      ui.row(ui.field('Định dạng', ui.radios('fmt', [['png', 'PNG'], ['jpg', 'JPG']], 'jpg')),
        ui.field('Độ phân giải', ui.radios('dpi', [['96', '96 dpi'], ['150', '150 dpi'], ['300', '300 dpi']], '150'))),
      ui.row(ui.field('Chất lượng JPG', ui.range('q', 0.85, 0.3, 1, 0.05, (v) => Math.round(v * 100) + '%')),
        ui.field('Trang cần chuyển', ui.text('pages', '', 'Bỏ trống = tất cả; VD: 1-3, 5'))),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const doc = await getPdfjs(f);
    const sel = [...pageSet(ctx.val('pages'), doc.numPages)].sort((a, b) => a - b);
    const fmt = ctx.val('fmt'), dpi = +ctx.val('dpi'), q = ctx.val('q');
    const pad = String(doc.numPages).length;
    let done = 0;
    return pMap(sel, async (pi) => {
      const c = await renderPage(doc, pi + 1, { scale: dpi / 72 });
      const blob = await canvasToBlob(c, fmt === 'png' ? 'image/png' : 'image/jpeg', q);
      c.width = c.height = 0;
      ctx.progress(++done, sel.length, `Đã xuất ${done}/${sel.length} trang`);
      return { name: `${baseName(f.name)}_trang_${String(pi + 1).padStart(pad, '0')}.${fmt}`, blob };
    }, Math.min(4, CORES));
  },
});

/* ---- Trích văn bản theo dòng/cột từ pdf.js ---- */
async function extractLines(pdfPage) {
  const tc = await pdfPage.getTextContent();
  const vp = pdfPage.getViewport({ scale: 1 });
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(tx[2], tx[3]) || 10;
    items.push({ str: it.str, x: tx[4], y: tx[5], w: it.width, size, bold: /bold|black|heavy/i.test((tc.styles[it.fontName] || {}).fontFamily || it.fontName || '') });
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    const ln = lines.find((l) => Math.abs(l.y - it.y) < Math.max(2, Math.min(l.size, it.size) * 0.5));
    if (ln) { ln.items.push(it); ln.size = Math.max(ln.size, it.size); }
    else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  lines.sort((a, b) => a.y - b.y);
  lines.forEach((l) => l.items.sort((a, b) => a.x - b.x));
  return { lines, width: vp.width, height: vp.height };
}
/** Lấy dòng chữ của trang; trang scan không có lớp chữ thì OCR (nếu bật) */
async function extractLinesAuto(pjs, num, useOcr, status) {
  const pg = await pjs.getPage(num);
  const r = await extractLines(pg);
  if (r.lines.length || !useOcr) return r;
  // trang trắng thì không cần OCR
  const c = await renderPage(pjs, num, { maxWidth: 200 });
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  c.width = c.height = 0;
  let ink = 0; for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 600) ink++;
  if (ink / (px.length / 4) < 0.002) return r;
  status && status(`OCR trang ${num}…`);
  const o = await ocrPdfPage(pjs, num, { dpi: 300, onStatus: status });
  const lines = o.lines.map((l) => {
    const size = Math.max(6, l.h * 0.78);
    return { y: l.y + l.h * 0.8, size, ocr: true, items: l.words.map((w) => ({ str: w.text, x: w.x, y: l.y + l.h * 0.8, w: w.w, size, bold: false })) };
  });
  return { lines, width: r.width, height: r.height, ocr: true };
}
function lineText(l) {
  let s = '', prev = null;
  for (const it of l.items) {
    if (prev) {
      const gap = it.x - (prev.x + prev.w);
      if (gap > prev.size * 0.15 && !s.endsWith(' ') && !it.str.startsWith(' ')) s += gap > prev.size * 2 ? '\t' : ' ';
    }
    s += it.str;
    prev = it;
  }
  return s.replace(/\s+$/, '');
}
function lineCells(l) {
  const cells = [];
  let cur = null, prev = null;
  for (const it of l.items) {
    const gap = prev ? it.x - (prev.x + prev.w) : Infinity;
    if (!cur || gap > Math.max(prev.size, it.size) * 0.9) { cur = { x: it.x, text: it.str }; cells.push(cur); }
    else cur.text += (gap > prev.size * 0.15 && !cur.text.endsWith(' ') ? ' ' : '') + it.str;
    prev = it;
  }
  cells.forEach((c) => (c.text = c.text.trim()));
  return cells;
}
/** Nhận dạng số theo kiểu Việt Nam (1.234.567,89) hoặc quốc tế (1,234,567.89) */
function parseNum(s) {
  const t = s.replace(/\s/g, '');
  if (!/^[-+(]?\d[\d.,]*\)?%?$/.test(t)) return null;
  const neg = t.startsWith('-') || (t.startsWith('(') && t.endsWith(')'));
  let n = t.replace(/[()+%-]/g, '');
  const dots = (n.match(/\./g) || []).length, commas = (n.match(/,/g) || []).length;
  if (dots && commas) {
    n = n.lastIndexOf(',') > n.lastIndexOf('.') ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  } else if (dots) {
    n = (dots > 1 || /^\d{1,3}\.\d{3}$/.test(n)) ? n.replace(/\./g, '') : n;
  } else if (commas) {
    n = (commas > 1 || /^\d{1,3},\d{3}$/.test(n)) ? n.replace(/,/g, '') : n.replace(',', '.');
  }
  if (!/^\d+(\.\d+)?$/.test(n)) return null;
  if (/^0\d/.test(n) && !n.startsWith('0.')) return null; // giữ số có 0 đầu (số TK, SĐT…)
  if (n.replace('.', '').length > 15) return null;
  let v = parseFloat(n);
  if (neg) v = -v;
  if (t.endsWith('%')) v /= 100;
  return v;
}

/* ---------- PDF sang Word/Excel ---------- */
TOOLS.push({
  id: 'pdf2office', group: 'convert', icon: 'tooffice', name: 'Xuất sang Word / Excel',
  desc: 'Trích xuất văn bản, bảng biểu sang .docx, .xlsx',
  keywords: 'word excel docx xlsx bang bieu cong thuc toan',
  accept: 'pdf', runLabel: 'Xuất tệp',
  init(ctx) {
    const upd = () => {
      const t = ctx.val('target');
      $('#po-word', ctx.opts).hidden = t !== 'docx';
      $('#po-xlsx', ctx.opts).hidden = t !== 'xlsx';
    };
    ctx.opts.append(
      ui.field('Chuyển sang', ui.radios('target', [['docx', 'Word (.docx)'], ['xlsx', 'Excel (.xlsx)']], 'docx', upd)),
      h('div', { id: 'po-word' },
        ui.field('Chế độ dựng trang Word', ui.radios('wmode', [
          ['layout', 'Giữ bảng biểu, định dạng & công thức (khuyên dùng)'],
          ['text', 'Văn bản thuần dễ biên tập'],
          ['image', 'Ảnh nguyên trang (cố định 100% bố cục)'],
        ], 'layout'),
          'Chế độ khuyên dùng tự dựng lại khung bảng Word (gộp ô, màu nền), giữ màu chữ, mũ/chỉ số và cắt ảnh nét cho công thức phức tạp.')),
      h('div', { id: 'po-xlsx', hidden: true },
        ui.field('Cách xếp trang', ui.radios('xmode', [['sheet', 'Mỗi trang một sheet'], ['one', 'Tất cả vào một sheet']], 'one')),
        ui.check('nums', 'Tự nhận dạng số (1.234.567,89 → số tính toán được)', true)),
      ui.field('Trang cần chuyển', ui.text('pages', '', 'Bỏ trống = tất cả')),
      h('div', { class: 'row' },
        ui.check('useOcr', 'Nhận dạng chữ tiếng Việt (OCR bản Best) cho trang scan', true),
        ui.check('autoOrient', 'Tự xoay trang scan bị ngang & làm thẳng trước khi chuyển', true)),
      ui.note('Tự động dựng khung bảng thật (kể cả bảng scan & bảng lồng nhau), xoá nét kẻ trước OCR, giữ màu chữ và cắt ảnh nét cho công thức toán phức tạp.'),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const doc = await getPdfjs(f);
    const sel = [...pageSet(ctx.val('pages'), doc.numPages)].sort((a, b) => a - b);
    return ctx.val('target') === 'xlsx' ? this.toXlsx(ctx, f, doc, sel) : this.toDocx(ctx, f, doc, sel);
  },
  async toDocx(ctx, f, doc, sel) {
    if (typeof docx === 'undefined') await loadScript('lib/docx.umd.js');
    const D = docx;
    const wmode = ctx.val('wmode'), useOcr = ctx.val('useOcr');
    let done = 0;

    if (wmode === 'layout') {
      const autoOrient = ctx.val('autoOrient');
      const analyzed = await pMap(sel, async (pi) => {
        const res = await analyzeOfficePage(doc, pi + 1, {
          useOcr,
          keepRichMedia: true,
          autoOrient,
          onStatus: (m) => ctx.progress(done, sel.length, m),
        });
        ctx.progress(++done, sel.length, `Đã phân tích bố cục ${done}/${sel.length} trang`);
        return { pi, res };
      }, 3);

      const hasAny = analyzed.some((a) => a.res.hasContent);
      if (!hasAny) throw new Error('Không trích xuất được nội dung nào. Nếu là bản scan, hãy bật tuỳ chọn OCR.');

      const sections = [];
      let preview = '', nTables = 0, nMath = 0;
      for (const { pi, res } of analyzed) {
        for (const b of res.blocks) {
          if (b.type === 'table') nTables++;
          else if (b.type === 'math') nMath++;
          else if (b.type === 'line') nMath += b.line.items.filter((x) => x.kind === 'math').length;
        }
        const built = buildDocxSection(D, res, pi);
        sections.push(built.section);
        if (preview.length < 1800 && built.previewText) preview += built.previewText + '\n';
      }
      const blob = await D.Packer.toBlob(new D.Document({
        creator: '444PDF - Bo cong cu PDF',
        styles: { default: { document: { run: { font: 'Times New Roman' } } } },
        sections,
      }));
      const extras = [
        nTables ? `${nTables} bảng biểu` : '',
        nMath ? `${nMath} công thức toán` : '',
      ].filter(Boolean).join(', ');
      return [{
        name: `${baseName(f.name)}.docx`,
        blob,
        previewText: preview.trim() || '(Tài liệu hình ảnh / công thức)',
        note: `Đã chuyển ${sel.length} trang sang Word` + (extras ? ` (giữ nguyên ${extras}).` : '.'),
      }];
    }

    const imgMode = wmode === 'image';
    const pageData = await pMap(sel, async (pi) => {
      const pg = await doc.getPage(pi + 1);
      const vp = pg.getViewport({ scale: 1 });
      if (imgMode) {
        const c = await renderPage(doc, pi + 1, { scale: 150 / 72 });
        const data = new Uint8Array(await (await canvasToBlob(c, 'image/png')).arrayBuffer());
        c.width = c.height = 0;
        ctx.progress(++done, sel.length, `Đã xử lý ${done}/${sel.length} trang`);
        return { pi, vp, data };
      }
      const { lines } = await extractLinesAuto(doc, pi + 1, useOcr, (m) => ctx.progress(done, sel.length, m));
      ctx.progress(++done, sel.length, `Đã xử lý ${done}/${sel.length} trang`);
      return { pi, vp, lines };
    }, 3);
    const sections = [];
    let preview = '', chars = 0;
    for (const item of pageData) {
      const { pi, vp } = item;
      const pageProps = { page: { size: { width: Math.round(vp.width * 20), height: Math.round(vp.height * 20) } } };
      if (imgMode) {
        pageProps.page.margin = { top: 0, right: 0, bottom: 0, left: 0, header: 0, footer: 0 };
        sections.push({ properties: pageProps, children: [new D.Paragraph({ spacing: { before: 0, after: 0 }, children: [
          new D.ImageRun({ data: item.data, transformation: { width: Math.floor(vp.width * 96 / 72) - 2, height: Math.floor(vp.height * 96 / 72) - 4 } })] })] });
        continue;
      }
      const lines = item.lines;
      const minX = lines.length ? Math.min(...lines.map((l) => l.items[0].x)) : 0;
      const margin = Math.max(18, Math.min(72, minX));
      pageProps.page.margin = { top: 720, bottom: 720, left: Math.round(margin * 20), right: Math.round(margin * 20) };
      const paras = [];
      let prevY = null, prevSize = 11;
      for (const l of lines) {
        const txt = lineText(l);
        chars += txt.length;
        if (preview.length < 1500) preview += txt + '\n';
        const gap = prevY == null ? 0 : l.y - prevY - prevSize * 1.2;
        const indent = Math.max(0, l.items[0].x - margin);
        const bold = l.items.every((i) => i.bold);
        paras.push(new D.Paragraph({
          spacing: { before: Math.max(0, Math.round(gap * 20 * 0.8)), after: 0, line: 276 },
          indent: indent > 4 ? { left: Math.round(indent * 20) } : undefined,
          children: txt.split('\t').flatMap((part, i) => [
            ...(i ? [new D.TextRun({ text: '\t' })] : []),
            new D.TextRun({ text: part, size: Math.max(12, Math.round(l.size * 2)), bold, font: 'Times New Roman' })]),
        }));
        prevY = l.y; prevSize = l.size;
      }
      if (!paras.length) paras.push(new D.Paragraph({ children: [new D.TextRun({ text: `[Trang ${pi + 1} không có lớp chữ – có thể là bản scan]`, italics: true, color: '888888' })] }));
      sections.push({ properties: pageProps, children: paras });
    }
    if (!imgMode && chars === 0) throw new Error('Không lấy được chữ nào. Nếu là bản scan, hãy bật OCR hoặc chọn chế độ “Ảnh nguyên trang”.');
    const blob = await D.Packer.toBlob(new D.Document({ creator: '444PDF - Bo cong cu PDF', styles: { default: { document: { run: { font: 'Times New Roman' } } } }, sections }));
    return [{ name: `${baseName(f.name)}.docx`, blob, previewText: preview || '(Tài liệu dạng ảnh trang)',
      note: `Đã chuyển ${sel.length} trang sang Word.` }];
  },
  async toXlsx(ctx, f, doc, sel) {
    if (typeof XLSX === 'undefined') await loadScript('lib/xlsx.full.min.js');
    const wb = XLSX.utils.book_new();
    const one = ctx.val('xmode') === 'one', nums = ctx.val('nums'), useOcr = ctx.val('useOcr'), autoOrient = ctx.val('autoOrient');
    let done = 0;
    const analyzed = await pMap(sel, async (pi) => {
      const res = await analyzeOfficePage(doc, pi + 1, {
        useOcr,
        keepRichMedia: false,
        autoOrient,
        onStatus: (m) => ctx.progress(done, sel.length, m),
      });
      ctx.progress(++done, sel.length, `Đã phân tích bảng biểu ${done}/${sel.length} trang`);
      return res;
    }, 3);

    let all = [], allPct = [], allMerges = [], firstRows = null, cellCount = 0;
    for (let k = 0; k < sel.length; k++) {
      const res = analyzed[k];
      const hasStructuredTable = res.blocks.some((b) => b.type === 'table');
      let rows, merges = [], pctMarks = [];

      if (hasStructuredTable) {
        const built = buildXlsxPageRows(res, parseNum, nums);
        rows = built.rows; merges = built.merges; pctMarks = built.pctMarks;
        cellCount += built.cellCount;
      } else {
        // Fallback gom cột theo X khi trang không có khung bảng rõ ràng
        const lines = res.blocks.filter((b) => b.type === 'line').map((b) => b.line);
        const rowsCells = lines.map(lineCells);
        const xs = rowsCells.flat().map((c) => c.x).sort((a, b) => a - b);
        const cols = [];
        for (const x of xs) { const last = cols[cols.length - 1]; if (last && x - last.max < 12) { last.max = x; last.sum += x; last.n++; } else cols.push({ min: x, max: x, sum: x, n: 1 }); }
        const colOf = (x) => { let best = 0, bd = Infinity; cols.forEach((c, i) => { const dd = Math.abs(c.sum / c.n - x); if (dd < bd) { bd = dd; best = i; } }); return best; };
        rows = rowsCells.map((cells, ri) => {
          const r = [];
          cells.forEach((c) => {
            let i = colOf(c.x);
            while (r[i] != null) i++;
            const v = nums ? parseNum(c.text) : null;
            r[i] = v != null ? v : c.text;
            if (v != null && c.text.trim().endsWith('%')) pctMarks.push([ri, i]);
            cellCount++;
          });
          for (let i = 0; i < r.length; i++) if (r[i] == null) r[i] = '';
          return r;
        });
      }

      if (!firstRows && rows.length) firstRows = rows;
      if (one) {
        if (k && rows.length && all.length) all.push([]);
        const off = all.length;
        allPct.push(...pctMarks.map(([r, c]) => [r + off, c]));
        allMerges.push(...merges.map((m) => ({ s: { r: m.s.r + off, c: m.s.c }, e: { r: m.e.r + off, c: m.e.c } })));
        all = all.concat(rows);
      } else {
        const ws = XLSX.utils.aoa_to_sheet(rows.length ? rows : [['(Trang không có dữ liệu)']]);
        if (merges.length) ws['!merges'] = merges;
        this.pctFmt(ws, pctMarks);
        this.autoWidth(ws, rows);
        XLSX.utils.book_append_sheet(wb, ws, `Trang ${sel[k] + 1}`);
      }
    }
    if (!cellCount) throw new Error('Không trích được ô dữ liệu nào. Nếu là bản scan, hãy bật OCR.');
    if (one) {
      const ws = XLSX.utils.aoa_to_sheet(all);
      if (allMerges.length) ws['!merges'] = allMerges;
      this.autoWidth(ws, all);
      this.pctFmt(ws, allPct);
      XLSX.utils.book_append_sheet(wb, ws, 'Du lieu');
    }
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return [{
      name: `${baseName(f.name)}.xlsx`,
      blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      previewRows: (one ? all : (firstRows || [])).slice(0, 40),
      note: `Đã trích ${cellCount} ô dữ liệu` + (allMerges.length ? ` (giữ ${allMerges.length} vùng gộp ô)` : '') + ` từ ${sel.length} trang.`,
    }];
  },
  pctFmt(ws, marks) {
    for (const [r, c] of marks) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell) cell.z = '0.0%'; }
  },
  autoWidth(ws, rows) {
    const w = [];
    rows.forEach((r) => r.forEach((v, i) => { w[i] = Math.min(60, Math.max(w[i] || 6, String(v ?? '').length + 2)); }));
    ws['!cols'] = w.map((wch) => ({ wch }));
  },
});

/* ---------- Ảnh sang PDF ---------- */
/** Tự tìm 4 góc tờ giấy trong ảnh chụp (giấy sáng trên nền tối hơn). Trả về toạ độ chuẩn hoá [TL, TR, BR, BL]. */
async function detectPaper(file) {
  const img = await createImageBitmap(file);
  const k = 500 / Math.max(img.width, img.height);
  const w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
  const c = h('canvas', { width: w, height: hh });
  const g = c.getContext('2d');
  g.filter = 'blur(2px)';
  g.drawImage(img, 0, 0, w, hh);
  img.close();
  const d = g.getImageData(0, 0, w, hh).data;
  c.width = c.height = 0;
  const hist = new Uint32Array(256), gray = new Uint8Array(w * hh);
  for (let i = 0; i < gray.length; i++) { const v = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; gray[i] = v; hist[v]++; }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = gray.length - wB; if (!wF) break; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; thr = t; } }
  let tl = null, tr = null, br = null, bl = null, cnt = 0;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    if (gray[y * w + x] <= thr) continue;
    cnt++;
    if (!tl || x + y < tl[0] + tl[1]) tl = [x, y];
    if (!br || x + y > br[0] + br[1]) br = [x, y];
    if (!tr || x - y > tr[0] - tr[1]) tr = [x, y];
    if (!bl || x - y < bl[0] - bl[1]) bl = [x, y];
  }
  const full = [[0, 0], [1, 0], [1, 1], [0, 1]];
  if (!tl || cnt < w * hh * 0.15) return { quad: full, found: false };
  const quad = [tl, tr, br, bl].map(([x, y]) => [x / w, y / hh]);
  const area = Math.abs(quad.reduce((s, p, i) => { const q = quad[(i + 1) % 4]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const nearFull = quad.every((p, i) => Math.hypot(p[0] - full[i][0], p[1] - full[i][1]) < 0.03);
  if (area < 0.2 || nearFull) return { quad: full, found: false };
  return { quad, found: true };
}

TOOLS.push({
  id: 'img2pdf', group: 'convert', icon: 'img2pdf', name: 'Tạo PDF từ ảnh',
  desc: 'Đóng gói ảnh rời và căn phẳng ảnh chụp tài liệu',
  accept: 'image', multiple: true, runLabel: 'Tạo tài liệu',
  init(ctx) {
    const toggle = () => { ctx.work.hidden = !ctx.val('warp'); };
    ctx.opts.append(
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'warp', onchange: toggle }), h('span', null, h('b', null, 'Ảnh chụp tài liệu bằng điện thoại: '), 'tự tìm 4 góc giấy và nắn thẳng')),
        ui.check('enhance', 'Làm trắng nền, đậm chữ (giống bản scan)', true)),
      ui.row(ui.field('Khổ giấy', ui.select('size', [['a4', 'A4 (210 × 297 mm)'], ['letter', 'Letter'], ['fit', 'Vừa khít kích thước ảnh']], 'a4')),
        ui.field('Hướng giấy', ui.select('orient', [['auto', 'Tự động theo ảnh'], ['portrait', 'Dọc'], ['landscape', 'Ngang']], 'auto'))),
      ui.row(ui.field('Lề', ui.select('margin', [['0', 'Không lề'], ['20', 'Lề nhỏ (7 mm)'], ['40', 'Lề lớn (14 mm)']], '20')),
        ui.field('Tên tệp kết quả', ui.text('outName', 'Anh_sang_PDF'))),
      ui.note('Hỗ trợ JPG, PNG, WEBP, GIF, BMP. Kéo thả để sắp xếp thứ tự; khi bật căn phẳng ảnh chụp, có thể kéo 4 góc để tinh chỉnh vùng trang giấy.'),
    );
    ctx.work.hidden = true;
  },
  async onFiles(ctx) {
    const st = ctx.state;
    st.quads = st.quads || new Map();
    if (st.urls) { for (const u of st.urls) URL.revokeObjectURL(u); }
    st.urls = [];
    if (!st.cleanBound) {
      st.cleanBound = true;
      ctx.onCleanup(() => { if (st.urls) { for (const u of st.urls) URL.revokeObjectURL(u); st.urls = []; } });
    }
    ctx.work.className = 'warp-grid';
    ctx.work.hidden = !ctx.val('warp');
    ctx.work.innerHTML = '';
    for (const f of ctx.files) {
      if (!st.quads.has(f)) { try { st.quads.set(f, await detectPaper(f)); } catch { st.quads.set(f, { quad: [[0, 0], [1, 0], [1, 1], [0, 1]], found: false }); } }
      const info = st.quads.get(f);
      const u = URL.createObjectURL(f);
      st.urls.push(u);
      const img = h('img', { src: u, draggable: false });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 1000 1000'); svg.setAttribute('preserveAspectRatio', 'none');
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      svg.append(poly);
      const box = h('div', { class: 'warp-box' }, img, svg);
      const draw = () => {
        poly.setAttribute('points', info.quad.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' '));
        $$('.hdl', box).forEach((d, i) => Object.assign(d.style, { left: info.quad[i][0] * 100 + '%', top: info.quad[i][1] * 100 + '%' }));
      };
      info.quad.forEach((_, i) => {
        const d = h('span', { class: 'hdl', title: ['Góc trên trái', 'Góc trên phải', 'Góc dưới phải', 'Góc dưới trái'][i] });
        d.addEventListener('pointerdown', (e) => { d.setPointerCapture(e.pointerId); e.preventDefault(); });
        d.addEventListener('pointermove', (e) => {
          if (!d.hasPointerCapture(e.pointerId)) return;
          const r = box.getBoundingClientRect();
          info.quad[i] = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
          draw();
        });
        box.append(d);
      });
      draw();
      ctx.work.append(h('div', { class: 'warp-card' }, box, h('div', { class: 'warp-cap' }, h('span', { title: f.name }, f.name),
        h('span', { class: info.found ? 'tag green' : 'tag gray' }, info.found ? 'Đã tìm thấy góc giấy' : 'Chưa thấy – kéo góc'),
        h('button', { class: 'btn ghost sm', onclick: () => { info.quad = [[0, 0], [1, 0], [1, 1], [0, 1]]; draw(); } }, 'Cả ảnh'))));
    }
  },
  async run(ctx) {
    const d = await PDFDocument.create();
    const sizes = { a4: [595.28, 841.89], letter: [612, 792] };
    const m = +ctx.val('margin'), sz = ctx.val('size'), orient = ctx.val('orient');
    const warpOn = ctx.val('warp'), enhance = ctx.val('enhance');
    let done = 0;
    const prepared = await pMap(ctx.files, async (f) => {
      let r;
      if (warpOn) {
        const bitmap = await createImageBitmap(f);
        r = await imgPool().run({ op: 'warp', bitmap, quad: ctx.state.quads.get(f).quad, maxDim: 2480, enhance }, [bitmap]);
        r.jpg = true;
      } else if (f.type === 'image/jpeg' || f.type === 'image/png') r = { bytes: await readBytes(f), jpg: f.type === 'image/jpeg' };
      else {
        const im = await loadImage(await readDataURL(f));
        const c = h('canvas', { width: im.naturalWidth, height: im.naturalHeight });
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0);
        r = { bytes: new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', 0.92)).arrayBuffer()), jpg: true };
        c.width = c.height = 0;
      }
      ctx.progress(++done, ctx.files.length, warpOn ? `Đã nắn ${done}/${ctx.files.length} ảnh` : `Đã đọc ${done}/${ctx.files.length} ảnh`);
      return r;
    });
    for (const r of prepared) {
      const img = r.jpg ? await d.embedJpg(r.bytes) : await d.embedPng(r.bytes);
      let pw, ph;
      if (sz === 'fit') { pw = img.width * 0.75 + 2 * m; ph = img.height * 0.75 + 2 * m; }
      else {
        [pw, ph] = sizes[sz];
        const land = orient === 'landscape' || (orient === 'auto' && img.width > img.height);
        if (land) [pw, ph] = [ph, pw];
      }
      const page = d.addPage([pw, ph]);
      const k = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
      const w = img.width * k, hh = img.height * k;
      page.drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
    }
    return [{ name: safeName(ctx.val('outName')) + '.pdf', blob: pdfBlob(await d.save()) }];
  },
});
