'use strict';
/* ===== Che thông tin – xoá vĩnh viễn nội dung bằng PDFium ===== */
const REDACT_PRESETS = {
  stk: { label: 'Số tài khoản / số thẻ', re: /(?<![\d.,])\d(?:[\d -]{7,24})\d(?![\d.,]\d)/g, check: (m) => { const n = m.replace(/\D/g, '').length; return n >= 9 && n <= 19; } },
  cccd: { label: 'Số CCCD / CMND', re: /(?<!\d)(?:\d{12}|\d{9})(?!\d)/g },
  phone: { label: 'Số điện thoại', re: /(?:\+84|0)(?:[\s.]?\d){9,10}(?!\d)/g },
  email: { label: 'Email', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  money: { label: 'Số tiền (≥ 4 chữ số)', re: /\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?/g },
};

TOOLS.push({
  id: 'redact', group: 'secure', icon: 'redact', name: 'Xoá thông tin mật',
  desc: 'Loại bỏ vĩnh viễn số tài khoản, CCCD và số điện thoại khỏi nội dung tệp',
  accept: 'pdf', runLabel: 'Xoá vĩnh viễn', wide: true,
  init(ctx) {
    const st = ctx.state;
    st.boxes = [];
    const sel = ui.select('preset', [['text', 'Từ/cụm từ tự nhập'], ...Object.entries(REDACT_PRESETS).map(([k, v]) => [k, v.label])], 'stk');
    const q = ui.text('q', '', 'Nhập từ cần che (VD: tên khách hàng)');
    const upd = () => { q.hidden = sel.value !== 'text'; };
    sel.addEventListener('change', upd); upd();
    ctx.opts.append(
      h('div', { class: 'toolbar sticky' },
        h('span', { class: 'muted' }, 'Kéo chuột trên trang để chọn vùng, hoặc tự tìm:'), sel, q,
        h('button', { class: 'btn primary sm', onclick: () => this.search(ctx) }, icon('search'), 'Tìm & đánh dấu'),
        h('button', { class: 'btn ghost sm', onclick: () => { st.boxes.forEach((b) => b.el.remove()); st.boxes = []; this.count(ctx); } }, icon('trash'), 'Bỏ hết vùng'),
        h('span', { class: 'info', id: 'rd-count' }, '0 vùng')),
      ui.row(
        ui.field('Ô che sau khi xoá', ui.radios('fill', [['black', 'Ô đen'], ['white', 'Để trắng']], 'black')),
        h('div', { class: 'field' },
          ui.check('ocrSearch', 'Tìm cả trong trang scan (dùng OCR)', true),
          ui.check('meta', 'Xoá thông tin ẩn (tác giả, tiêu đề, metadata)', true))),
      ui.note('Nội dung (chữ và hình ảnh) nằm trong vùng chọn bị xoá hẳn khỏi tệp, không thể bôi đen, sao chép hay khôi phục. Sau khi xử lý, công cụ tự kiểm tra lại để chắc chắn nội dung đã tìm không còn trong tệp kết quả. Với trang scan, kết quả OCR có thể đọc sai ký tự (VD: @ trong email) – hãy xem lại và kéo chọn bổ sung nếu thiếu.'),
    );
  },
  count(ctx) { $('#rd-count', ctx.opts).textContent = `${ctx.state.boxes.length} vùng`; },
  addBox(ctx, p, x, y, w, hh, label) {
    const st = ctx.state;
    if (w < 2 || hh < 2) return;
    if (st.boxes.some((b) => b.page === p.index && Math.abs(b.x - x) < 1 && Math.abs(b.y - y) < 1 && Math.abs(b.w - w) < 1)) return;
    const rec = { page: p.index, x, y, w, h: hh, label };
    const el = h('div', { class: 'rbox', title: label || 'Vùng sẽ bị xoá', style: { left: x * p.scale + 'px', top: y * p.scale + 'px', width: w * p.scale + 'px', height: hh * p.scale + 'px' } },
      h('button', { class: 'placed-x', title: 'Bỏ vùng này', onclick: (e) => { e.stopPropagation(); el.remove(); st.boxes.splice(st.boxes.indexOf(rec), 1); this.count(ctx); } }, '×'));
    rec.el = el;
    p.layer.append(el);
    st.boxes.push(rec);
    this.count(ctx);
  },
  async onFiles(ctx) {
    const st = ctx.state;
    st.boxes = []; this.count(ctx);
    ctx.work.className = 'stack';
    const { pages } = await buildPageStack(ctx.work, ctx.files[0], {
      onPage: (p) => {
        const layer = h('div', { class: 'rd-layer' });
        p.layer = layer;
        p.wrap.append(layer);
        let start = null, ghost = null;
        const pt = (e) => { const r = layer.getBoundingClientRect(); return [(e.clientX - r.left) / p.scale, (e.clientY - r.top) / p.scale]; };
        layer.addEventListener('pointerdown', (e) => {
          if (e.target !== layer) return;
          start = pt(e); layer.setPointerCapture(e.pointerId);
          ghost = h('div', { class: 'rbox ghost' }); layer.append(ghost);
        });
        layer.addEventListener('pointermove', (e) => {
          if (!start) return;
          const [x, y] = pt(e);
          Object.assign(ghost.style, { left: Math.min(x, start[0]) * p.scale + 'px', top: Math.min(y, start[1]) * p.scale + 'px',
            width: Math.abs(x - start[0]) * p.scale + 'px', height: Math.abs(y - start[1]) * p.scale + 'px' });
        });
        layer.addEventListener('pointerup', (e) => {
          if (!start) return;
          const [x, y] = pt(e);
          ghost.remove();
          this.addBox(ctx, p, Math.min(x, start[0]), Math.min(y, start[1]), Math.abs(x - start[0]), Math.abs(y - start[1]));
          start = null;
        });
      },
    });
    st.pages = pages;
  },
  pattern(ctx) {
    const key = ctx.val('preset');
    if (key === 'text') {
      const t = (ctx.val('q') || '').trim();
      if (!t) throw new Error('Hãy nhập từ cần che.');
      return { re: new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'giu') };
    }
    const p = REDACT_PRESETS[key];
    return { re: new RegExp(p.re.source, p.re.flags), check: p.check };
  },
  async search(ctx) {
    const st = ctx.state;
    let pat;
    try { pat = this.pattern(ctx); } catch (e) { return toast(e.message, 'warn'); }
    st.found = st.found || [];
    let n = 0, ocrPages = 0;
    const info = $('#rd-count', ctx.opts);
    // trang có lớp chữ: hộp bao chính xác từng ký tự (PDFium)
    const hits = await pdfiumFindText(await readBytes(ctx.files[0]), pat.re, pat.check);
    for (const p of st.pages) {
      const vp1 = p.page.getViewport({ scale: 1 });
      const items = (await p.page.getTextContent()).items.filter((it) => it.str && it.str.trim());
      for (const hit of hits.filter((x) => x.page === p.index)) {
        for (const [l, t, r, b] of hit.rects) {
          const m = vp1.transform, tp = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
          const [x1, y1] = tp(l, b), [x2, y2] = tp(r, t);
          const pad = Math.max(1, Math.abs(y2 - y1) * 0.12);
          this.addBox(ctx, p, Math.min(x1, x2) - pad, Math.min(y1, y2) - pad, Math.abs(x2 - x1) + 2 * pad, Math.abs(y2 - y1) + 2 * pad, hit.text);
        }
        st.found.push(hit.text); n++;
      }
      if (!items.length && ctx.val('ocrSearch')) {
        info.textContent = `OCR trang ${p.num}…`;
        try {
          const pjs = await getPdfjs(ctx.files[0]);
          const r = await ocrPdfPage(pjs, p.num, { dpi: 300, onStatus: (m) => (info.textContent = m) });
          ocrPages++;
          for (const l of r.lines) {
            let pos = 0;
            const spans = l.words.map((w) => { const s = pos; pos += w.text.length + 1; return [s, s + w.text.length, w]; });
            for (const m of l.text.matchAll(pat.re)) {
              if (pat.check && !pat.check(m[0])) continue;
              const ws = spans.filter(([s, e]) => e > m.index && s < m.index + m[0].length).map((x) => x[2]);
              if (!ws.length) continue;
              const x0 = Math.min(...ws.map((w) => w.x)), y0 = Math.min(...ws.map((w) => w.y));
              const x1 = Math.max(...ws.map((w) => w.x + w.w)), y1 = Math.max(...ws.map((w) => w.y + w.h));
              this.addBox(ctx, p, x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4, m[0]);
              st.found.push(m[0]); n++;
            }
          }
        } catch (e) { console.error(e); toast('OCR lỗi: ' + e.message, 'warn'); }
      }
    }
    this.count(ctx);
    toast(n ? `Đã đánh dấu ${n} vị trí${ocrPages ? ` (OCR ${ocrPages} trang scan)` : ''}. Hãy xem lại trước khi xoá.` : 'Không tìm thấy nội dung phù hợp.', n ? 'info' : 'warn');
  },
  async run(ctx) {
    const st = ctx.state;
    if (!st.boxes.length) throw new Error('Chưa có vùng nào cần che.');
    const f = ctx.files[0];
    const orig = await readBytes(f);
    const geoDoc = await loadPdfLib(orig);
    const gpages = geoDoc.getPages();
    const byPage = new Map();
    for (const b of st.boxes) {
      const g = pageGeom(gpages[b.page]);
      const c = [v2p(g, b.x, b.y), v2p(g, b.x + b.w, b.y + b.h)];
      const l = Math.min(c[0].x, c[1].x), r = Math.max(c[0].x, c[1].x), bt = Math.min(c[0].y, c[1].y), t = Math.max(c[0].y, c[1].y);
      if (!byPage.has(b.page)) byPage.set(b.page, []);
      byPage.get(b.page).push([l, t, r, bt]);
    }
    ctx.progress(0, 3, 'Đang xoá vĩnh viễn nội dung (PDFium)…');
    const { bytes: red } = await pdfiumRedact(orig, [...byPage].map(([page, rects]) => ({ page, rects })), 'all');
    ctx.progress(1, 3, 'Đang hoàn thiện tệp…');
    const d = await loadPdfLib(red);
    if (ctx.val('fill') === 'black') {
      const pages = d.getPages();
      for (const [pi, rects] of byPage) for (const [l, t, r, b] of rects) pages[pi].drawRectangle({ x: l, y: b, width: r - l, height: t - b, color: rgb(0, 0, 0) });
    }
    if (ctx.val('meta')) {
      const { PDFName } = PDFLib;
      const info = d.getInfoDict && d.getInfoDict();
      if (info) ['Title', 'Author', 'Subject', 'Keywords', 'Creator'].forEach((k) => info.delete(PDFName.of(k)));
      d.catalog.delete(PDFName.of('Metadata'));
      d.setProducer('Bo cong cu PDF');
    }
    const out = await d.save({ useObjectStreams: true });
    // tự kiểm tra: nội dung đã tìm còn xuất hiện trong lớp chữ của tệp kết quả không?
    ctx.progress(2, 3, 'Đang kiểm tra lại kết quả…');
    const chk = await pdfjsFromBytes(out);
    let all = '';
    for (let i = 1; i <= chk.numPages; i++) all += (await (await chk.getPage(i)).getTextContent()).items.map((x) => x.str).join('');
    const norm = (s) => s.replace(/\s+/g, '');
    const left = [...new Set(st.boxes.map((b) => b.label).filter(Boolean).map(norm))].filter((s) => s.length > 2 && norm(all).includes(s));
    const note = left.length
      ? `Cảnh báo: vẫn còn ${left.length} nội dung trong lớp chữ (${left.slice(0, 3).join(', ')}…). Hãy kiểm tra lại vùng chọn.`
      : `Đã xoá vĩnh viễn ${st.boxes.length} vùng trên ${byPage.size} trang. Kiểm tra lại: không còn tìm thấy nội dung đã che trong tệp.`;
    return [{ name: `${baseName(f.name)}_da_che.pdf`, blob: pdfBlob(out), note }];
  },
});
