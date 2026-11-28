'use strict';
/* ===== Nhận dạng chữ (OCR) tiếng Việt → PDF tìm kiếm được ===== */

/** Thêm lớp chữ ẩn (chế độ hiển thị Invisible) theo kết quả OCR vào trang pdf-lib */
function addInvisibleText(page, font, lines) {
  const { beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode, setTextMatrix, showText } = PDFLib;
  const g = pageGeom(page);
  page.setFont(font);
  const key = page.fontKey;
  const th = (g.R * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
  const ops = [beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  for (const l of lines) for (const w of l.words) {
    const text = w.text.replace(/[\u0000-\u001f]/g, '');
    if (!text) continue;
    const size = Math.max(2, w.h * 0.85);
    const nat = font.widthOfTextAtSize(text, size) || 1;
    const hs = Math.min(4, Math.max(0.2, w.w / nat));
    const q = v2p(g, w.x, w.y + w.h * 0.8);
    ops.push(setFontAndSize(key, size), setTextMatrix(hs * cs, hs * sn, -sn, cs, q.x, q.y), showText(font.encodeText(text + ' ')));
  }
  ops.push(endText());
  page.pushOperators(...ops);
}

TOOLS.push({
  id: 'ocr', group: 'convert', icon: 'ocr', name: 'Nhận dạng ký tự (OCR)',
  desc: 'Tạo lớp văn bản tiếng Việt cho bản scan để tìm kiếm và sao chép được',
  accept: 'pdf', runLabel: 'Nhận dạng ký tự',
  init(ctx) {
    ctx.opts.append(
      ui.row(
        ui.field('Độ phân giải nhận dạng', ui.radios('dpi', [['200', 'Nhanh (200 dpi)'], ['300', 'Chuẩn (300 dpi)']], '300')),
        ui.field('Trang cần nhận dạng', ui.text('pages', '', 'Bỏ trống = tất cả'))),
      h('div', { class: 'row' },
        ui.check('skipText', 'Bỏ qua trang đã có lớp chữ', true),
        ui.check('orient', 'Tự xoay trang đúng chiều trước khi nhận dạng', true),
        ui.check('txt', 'Xuất thêm tệp văn bản .txt', true)),
      ui.note('Nhận dạng tiếng Việt (Tesseract LSTM) chạy ngay trên máy, song song nhiều luồng. Lớp chữ được đặt ẩn đúng vị trí bên dưới ảnh scan: tìm kiếm (Ctrl+F), bôi đen, sao chép được, hình thức trang giữ nguyên. Lần đầu chạy cần vài giây để nạp bộ nhận dạng. Chất lượng phụ thuộc bản scan – nên kiểm tra lại số liệu quan trọng.'),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const pjs = await getPdfjs(f);
    const sel = [...pageSet(ctx.val('pages'), pjs.numPages)].sort((a, b) => a - b);
    const dpi = +ctx.val('dpi'), skip = ctx.val('skipText');
    const results = new Map();
    let done = 0, skipped = 0;
    ctx.progress(0, sel.length, 'Đang nạp bộ nhận dạng chữ tiếng Việt…');
    await ocrScheduler((m) => ctx.progress(0, sel.length, m));
    await pMap(sel, async (i) => {
      const pg = await pjs.getPage(i + 1);
      if (skip) {
        const tc = await pg.getTextContent();
        if (tc.items.reduce((n, it) => n + (it.str || '').trim().length, 0) >= 20) { skipped++; ctx.progress(++done, sel.length, `Bỏ qua trang ${i + 1} (đã có chữ)`); return; }
      }
      let rot = 0;
      if (ctx.val('orient')) {
        const a = await analyzeScanPage(pjs, i + 1);
        if (!a.hasText && a.ink >= 0.002) { const o = await ocrOrientation(pjs, i + 1, a.base || 0); if (o.pick != null) rot = o.pick; }
      }
      const r = await ocrPdfPage(pjs, i + 1, { dpi, rotate: rot });
      r.rot = rot;
      results.set(i, r);
      ctx.progress(++done, sel.length, `Đã nhận dạng ${done}/${sel.length} trang`);
    }, 3);
    if (!results.size) throw new Error('Các trang đã có lớp chữ sẵn – không cần OCR.');
    const d = await loadFilePdf(f);
    const font = await embedVNFont(d);
    const pages = d.getPages();
    let words = 0, confSum = 0;
    let rotated = 0;
    for (const [i, r] of results) {
      if (r.rot) { pages[i].setRotation(degrees((pages[i].getRotation().angle + r.rot) % 360)); rotated++; }
      addInvisibleText(pages[i], font, r.lines);
      for (const l of r.lines) for (const w of l.words) { words++; confSum += w.conf; }
    }
    const outs = [{ name: `${baseName(f.name)}_ocr.pdf`, blob: pdfBlob(await d.save({ useObjectStreams: true })),
      note: `Đã nhận dạng ${results.size} trang, ${words.toLocaleString('vi-VN')} từ, độ tin cậy trung bình ${words ? Math.round(confSum / words) : 0}%` + (rotated ? ` · đã xoay đúng chiều ${rotated} trang` : '') + (skipped ? ` · bỏ qua ${skipped} trang đã có chữ.` : '.') }];
    if (ctx.val('txt')) {
      const txt = [...results].sort((a, b) => a[0] - b[0]).map(([i, r]) => `===== Trang ${i + 1} =====\n` + r.lines.map((l) => l.text).join('\n')).join('\n\n');
      outs.push({ name: `${baseName(f.name)}_ocr.txt`, blob: new Blob(['﻿' + txt], { type: 'text/plain;charset=utf-8' }), previewText: txt.slice(0, 3000) });
    }
    return outs;
  },
});
