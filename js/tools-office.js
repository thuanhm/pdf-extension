'use strict';
/* ===== Nhóm công cụ văn phòng nâng cao: Scan 2 mặt, Đánh số/Bút lục, Chuẩn hoá khổ A4, Làm phẳng & làm sạch ===== */

const PT_PER_MM = 72 / 25.4;
const PAPER_SIZES = {
  a4: [595.28, 841.89],
  a3: [841.89, 1190.55],
  a5: [419.53, 595.28],
  letter: [612, 792],
};

/* ---------- 1. Ghép bản scan 2 mặt & trộn xen kẽ ---------- */
TOOLS.push({
  id: 'duplex', group: 'basic', icon: 'duplex', name: 'Ghép scan 2 mặt',
  desc: 'Ghép mặt lẻ, mặt chẵn hoặc trộn xen kẽ hai tệp',
  keywords: 'scan hai mat chan le gop xen ke duplex collate',
  accept: 'pdf', multiple: true, minFiles: 1, runLabel: 'Ghép trang',
  init(ctx) {
    const repaint = () => this.paintPlan(ctx);
    ctx.opts.append(
      ui.row(
        ui.field('Nguồn trang quét', ui.radios('srcMode', [
          ['auto', 'Tự động theo số tệp (1 hoặc 2 tệp)'],
          ['single', '1 tệp (nửa đầu mặt trước, nửa sau mặt sau)'],
          ['pair', '2 tệp riêng (Tệp 1 mặt trước, Tệp 2 mặt sau)'],
        ], 'auto', repaint)),
      ),
      ui.row(
        ui.field('Thứ tự mặt sau', ui.radios('backOrder', [
          ['rev', 'Đảo ngược (khi lật xấp giấy quét mặt 2)'],
          ['norm', 'Giữ nguyên thứ tự'],
        ], 'rev', repaint)),
        ui.field('Trang bắt đầu', ui.radios('firstSide', [
          ['front', 'Mặt trước (trang lẻ) trước'],
          ['back', 'Mặt sau (trang chẵn) trước'],
        ], 'front', repaint)),
      ),
      ui.field('Tên tệp kết quả', ui.text('outName', 'Ho_so_ghep_2_mat')),
      ui.note('Dùng cho máy scan một mặt: quét toàn bộ mặt lẻ trước, sau đó lật xấp giấy quét toàn bộ mặt chẵn rồi ghép tự động đúng thứ tự 1, 2, 3, 4…'),
    );
  },
  buildPlan(ctx) {
    const counts = ctx.state.counts || [];
    if (!counts.length) return null;
    let mode = ctx.val('srcMode');
    if (mode === 'auto') mode = counts.length >= 2 ? 'pair' : 'single';
    if (mode === 'pair' && counts.length < 2) return { error: 'Chế độ 2 tệp cần chọn ít nhất 2 tệp PDF (Tệp 1: mặt trước, Tệp 2: mặt sau).' };
    const rev = ctx.val('backOrder') === 'rev';
    const frontFirst = ctx.val('firstSide') === 'front';
    let front = [], back = [];
    if (mode === 'single') {
      const n = counts[0], mid = Math.ceil(n / 2);
      for (let i = 0; i < mid; i++) front.push({ fi: 0, pi: i, label: `Tr.${i + 1}` });
      for (let i = mid; i < n; i++) back.push({ fi: 0, pi: i, label: `Tr.${i + 1}` });
    } else {
      for (let i = 0; i < counts[0]; i++) front.push({ fi: 0, pi: i, label: `Tệp 1 · tr.${i + 1}` });
      for (let i = 0; i < counts[1]; i++) back.push({ fi: 1, pi: i, label: `Tệp 2 · tr.${i + 1}` });
    }
    if (rev) back.reverse();
    const steps = [];
    const max = Math.max(front.length, back.length);
    for (let i = 0; i < max; i++) {
      if (frontFirst) { if (i < front.length) steps.push(front[i]); if (i < back.length) steps.push(back[i]); }
      else { if (i < back.length) steps.push(back[i]); if (i < front.length) steps.push(front[i]); }
    }
    return { mode, steps };
  },
  paintPlan(ctx) {
    ctx.work.innerHTML = '';
    const plan = this.buildPlan(ctx);
    if (!plan) return;
    if (plan.error) { ctx.work.append(ui.note(plan.error, 'warn')); return; }
    const sample = plan.steps.slice(0, 16);
    ctx.work.append(
      h('p', { class: 'muted', style: { margin: '0 0 8px' } }, `Xem trước thứ tự ${plan.steps.length} trang sau khi ghép:`),
      h('div', { class: 'dp-flow' },
        sample.map((s, idx) => h('span', { class: 'dp-chip' + (s.fi === 1 ? ' alt' : '') }, h('b', null, `${idx + 1}.`), ` ${s.label}`)),
        plan.steps.length > sample.length ? h('span', { class: 'muted' }, `… +${plan.steps.length - sample.length} trang`) : null),
    );
  },
  async onFiles(ctx) {
    const docs = await Promise.all(ctx.files.slice(0, 2).map((f) => getPdfjs(f)));
    ctx.state.counts = docs.map((d) => d.numPages);
    if (ctx.files.length > 2) toast('Chỉ sử dụng 2 tệp đầu tiên trong danh sách.', 'warn');
    this.paintPlan(ctx);
  },
  async run(ctx) {
    const plan = this.buildPlan(ctx);
    if (!plan || plan.error) throw new Error(plan?.error || 'Chưa chọn tệp hợp lệ.');
    if (plan.steps.length < 2) throw new Error('Tài liệu cần ít nhất 2 trang để ghép xen kẽ.');
    const srcs = await Promise.all(ctx.files.slice(0, plan.mode === 'pair' ? 2 : 1).map((f) => loadFilePdf(f)));
    const out = await PDFDocument.create();
    for (let i = 0; i < plan.steps.length; i++) {
      if (i % 10 === 0) ctx.progress(i, plan.steps.length, `Đang ghép trang ${i + 1}/${plan.steps.length}`);
      const s = plan.steps[i];
      const [p] = await out.copyPages(srcs[s.fi], [s.pi]);
      out.addPage(p);
    }
    return [{
      name: safeName(ctx.val('outName')) + '.pdf',
      blob: pdfBlob(await out.save({ useObjectStreams: true })),
      note: `Đã ghép xen kẽ thành công ${plan.steps.length} trang.`,
    }];
  },
});

/* ---------- 2. Đánh số trang, Bút lục & Đầu/Chân trang ---------- */
TOOLS.push({
  id: 'pagenum', group: 'edit', icon: 'pagenum', name: 'Đánh số trang & tiêu đề',
  desc: 'Đánh số trang, bút lục và chèn đầu, chân trang',
  keywords: 'danh so trang but luc header footer dau trang chan trang',
  accept: 'pdf', runLabel: 'Chèn số trang',
  init(ctx) {
    const presetSel = ui.select('preset', [
      ['Trang {n}/{t}', 'Trang 1/10'],
      ['{n} / {t}', '1 / 10'],
      ['{n}', 'Chỉ số trang (1, 2, 3…)'],
      ['Bút lục: {n}', 'Bút lục: 01, 02…'],
      ['custom', 'Tự nhập mẫu bên cạnh'],
    ], 'Trang {n}/{t}');
    const tplInp = ui.text('tpl', 'Trang {n}/{t}', 'VD: Trang {n}/{t} hoặc Bút lục {n}');
    presetSel.addEventListener('change', () => {
      if (presetSel.value !== 'custom') tplInp.value = presetSel.value;
      if (presetSel.value.startsWith('Bút lục')) { $('[name=pos]', ctx.opts).value = 'tr'; $('[name=pad]', ctx.opts).value = 2; }
    });
    tplInp.addEventListener('input', () => { presetSel.value = 'custom'; });
    ctx.opts.append(
      ui.row(
        ui.field('Kiểu đánh số nhanh', presetSel),
        ui.field('Mẫu hiển thị ({n} = số, {t} = tổng)', tplInp)),
      ui.row(
        ui.field('Vị trí số trang', ui.select('pos', [
          ['bc', 'Dưới – Giữa trang'],
          ['br', 'Dưới – Góc phải'],
          ['bl', 'Dưới – Góc trái'],
          ['tr', 'Trên – Góc phải (Bút lục)'],
          ['tc', 'Trên – Giữa trang'],
          ['tl', 'Trên – Góc trái'],
          ['none', 'Không đánh số (chỉ chèn tiêu đề)'],
        ], 'bc')),
        ui.field('Bắt đầu từ số', ui.num('start', 1, 1, 999999)),
        ui.field('Số chữ số tối thiểu', ui.num('pad', 1, 1, 6), 'Đặt 2 hoặc 3 để hiện 01, 001')),
      ui.row(
        ui.field('Tiêu đề đầu trang (tuỳ chọn)', ui.text('header', '', 'VD: HỒ SƠ TÍN DỤNG – CHI NHÁNH BẮC NGHỆ AN')),
        ui.field('Chú thích chân trang (tuỳ chọn)', ui.text('footer', '', 'VD: Lưu hành nội bộ'))),
      ui.row(
        ui.field('Cỡ chữ (pt)', ui.num('size', 10, 6, 36)),
        ui.field('Cách mép giấy (mm)', ui.num('marginMm', 10, 4, 40)),
        ui.field('Màu chữ', ui.color('color', '#12304a')),
        ui.field('Áp dụng cho trang', ui.text('pages', '', 'Bỏ trống = tất cả; VD: 2-'))),
      ui.check('skipFirst', 'Bỏ qua trang đầu tiên (trang bìa)', false),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const d = await loadFilePdf(f);
    const pages = d.getPages();
    const sel = pageSet(ctx.val('pages'), pages.length);
    if (ctx.val('skipFirst')) sel.delete(0);
    if (!sel.size) throw new Error('Không có trang nào trong phạm vi áp dụng.');
    const pos = ctx.val('pos');
    const tpl = (ctx.val('tpl') || '').trim();
    const header = (ctx.val('header') || '').trim();
    const footer = (ctx.val('footer') || '').trim();
    if ((pos === 'none' || !tpl) && !header && !footer) throw new Error('Hãy chọn kiểu đánh số hoặc nhập tiêu đề đầu/chân trang.');

    const font = await embedVNFont(d);
    const size = Math.max(6, ctx.val('size') || 10);
    const margin = Math.max(8, (ctx.val('marginMm') || 10) * PT_PER_MM);
    const color = hexToRgb(ctx.val('color') || '#12304a');
    const start = Math.max(1, Math.floor(ctx.val('start') || 1));
    const pad = Math.max(1, Math.min(6, Math.floor(ctx.val('pad') || 1)));
    const totalNum = start + pages.length - (ctx.val('skipFirst') ? 2 : 1);
    const fmtN = (v) => String(v).padStart(pad, '0');

    const drawAligned = (page, g, text, vPos, hAlign) => {
      const tw = font.widthOfTextAtSize(text, size);
      const vx = hAlign === 'l' ? margin : hAlign === 'r' ? Math.max(margin, g.vw - margin - tw) : Math.max(margin, (g.vw - tw) / 2);
      const vy = vPos === 't' ? margin + size * 0.8 : g.vh - margin;
      const q = v2p(g, vx, vy);
      page.drawText(text, { x: q.x, y: q.y, size, font, color, rotate: degrees(g.R) });
    };

    let count = 0, cur = start;
    pages.forEach((page, i) => {
      if (!sel.has(i)) return;
      const g = pageGeom(page);
      if (pos !== 'none' && tpl) {
        const numStr = tpl.replace(/\{n\}/g, fmtN(cur)).replace(/\{t\}/g, fmtN(Math.max(cur, totalNum)));
        drawAligned(page, g, numStr, pos[0], pos[1]);
      }
      if (header) drawAligned(page, g, header, 't', pos === 'tc' ? 'l' : 'c');
      if (footer) drawAligned(page, g, footer, 'b', pos === 'bl' ? 'r' : 'l');
      cur++; count++;
    });
    return [{
      name: `${baseName(f.name)}_danh_so.pdf`,
      blob: pdfBlob(await d.save({ useObjectStreams: true })),
      note: `Đã đánh số / chèn tiêu đề cho ${count}/${pages.length} trang.`,
    }];
  },
});

/* ---------- 3. Chuẩn hoá khổ giấy (A4/A3/Letter) & Cắt lề ---------- */
TOOLS.push({
  id: 'pagesize', group: 'edit', icon: 'crop', name: 'Chuẩn hoá khổ giấy & lề',
  desc: 'Đưa mọi trang về chuẩn khổ A4 và căn chỉnh lề',
  keywords: 'chuan hoa kho giay a4 a3 a5 letter cat le crop vien den',
  accept: 'pdf', runLabel: 'Áp dụng khổ trang',
  init(ctx) {
    const upd = () => {
      const m = ctx.val('mode');
      $('#ps-norm', ctx.opts).hidden = m !== 'norm';
      $('#ps-crop', ctx.opts).hidden = m !== 'crop';
    };
    ctx.opts.append(
      ui.field('Chế độ xử lý', ui.radios('mode', [
        ['norm', 'Đồng bộ về khổ giấy chuẩn (A4, A3, Letter…)'],
        ['crop', 'Cắt bớt lề / viền đen máy scan'],
      ], 'norm', upd)),
      h('div', { id: 'ps-norm' },
        ui.row(
          ui.field('Khổ giấy đích', ui.select('paper', [
            ['a4', 'A4 chuẩn (210 × 297 mm)'],
            ['a3', 'A3 (297 × 420 mm)'],
            ['a5', 'A5 (148 × 210 mm)'],
            ['letter', 'Letter (216 × 279 mm)'],
          ], 'a4')),
          ui.field('Hướng trang', ui.select('orient', [
            ['auto', 'Tự động giữ hướng dọc/ngang từng trang'],
            ['portrait', 'Tất cả khổ dọc'],
            ['landscape', 'Tất cả khổ ngang'],
          ], 'auto')),
          ui.field('Lề trắng bổ sung (mm)', ui.num('padMm', 0, 0, 40)))),
      h('div', { id: 'ps-crop', hidden: true },
        ui.row(
          ui.field('Cắt trên (mm)', ui.num('cTop', 5, 0, 100)),
          ui.field('Cắt dưới (mm)', ui.num('cBottom', 5, 0, 100)),
          ui.field('Cắt trái (mm)', ui.num('cLeft', 5, 0, 100)),
          ui.field('Cắt phải (mm)', ui.num('cRight', 5, 0, 100)))),
      ui.field('Áp dụng cho trang', ui.text('pages', '', 'Bỏ trống = tất cả; VD: 1-5, 8')),
      ui.note('Giữ nguyên 100% độ nét văn bản vector và khả năng tìm kiếm. Rất hữu ích khi gộp hồ sơ từ nhiều nguồn có kích thước trang lệch nhau.'),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const mode = ctx.val('mode');
    if (mode === 'crop') {
      const d = await loadFilePdf(f);
      const pages = d.getPages();
      const sel = pageSet(ctx.val('pages'), pages.length);
      const tPt = Math.max(0, ctx.val('cTop') || 0) * PT_PER_MM;
      const bPt = Math.max(0, ctx.val('cBottom') || 0) * PT_PER_MM;
      const lPt = Math.max(0, ctx.val('cLeft') || 0) * PT_PER_MM;
      const rPt = Math.max(0, ctx.val('cRight') || 0) * PT_PER_MM;
      if (!tPt && !bPt && !lPt && !rPt) throw new Error('Hãy nhập ít nhất một lề cần cắt (> 0 mm).');
      let changed = 0;
      pages.forEach((p, i) => {
        if (!sel.has(i)) return;
        const g = pageGeom(p);
        if (g.vw - lPt - rPt < 36 || g.vh - tPt - bPt < 36) throw new Error(`Lề cắt quá lớn so với kích thước trang ${i + 1}.`);
        const c0 = v2p(g, lPt, tPt), c1 = v2p(g, g.vw - rPt, g.vh - bPt);
        const nx = Math.min(c0.x, c1.x), ny = Math.min(c0.y, c1.y), nw = Math.abs(c1.x - c0.x), nh = Math.abs(c1.y - c0.y);
        p.setCropBox(nx, ny, nw, nh);
        p.setTrimBox(nx, ny, nw, nh);
        changed++;
      });
      return [{ name: `${baseName(f.name)}_cat_le.pdf`, blob: pdfBlob(await d.save({ useObjectStreams: true })), note: `Đã cắt lề ${changed} trang.` }];
    }

    const src = await loadFilePdf(f);
    const srcPages = src.getPages();
    const sel = pageSet(ctx.val('pages'), srcPages.length);
    const [baseW, baseH] = PAPER_SIZES[ctx.val('paper')] || PAPER_SIZES.a4;
    const orient = ctx.val('orient');
    const pad = Math.max(0, ctx.val('padMm') || 0) * PT_PER_MM;
    const out = await PDFDocument.create();

    for (let i = 0; i < srcPages.length; i++) {
      if (i % 8 === 0) ctx.progress(i, srcPages.length, `Đang chuẩn hoá trang ${i + 1}/${srcPages.length}`);
      if (!sel.has(i)) {
        const [cp] = await out.copyPages(src, [i]);
        out.addPage(cp);
        continue;
      }
      const sp = srcPages[i];
      const g = pageGeom(sp);
      const land = orient === 'landscape' || (orient === 'auto' && g.vw > g.vh);
      const tw = land ? baseH : baseW, th = land ? baseW : baseH;
      const uW = g.R % 180 ? th : tw, uH = g.R % 180 ? tw : th;
      const np = out.addPage([uW, uH]);
      if (g.R) np.setRotation(degrees(g.R));
      if (sp.node.Contents()) {
        const emb = await out.embedPage(sp, { left: g.box.x, bottom: g.box.y, right: g.box.x + g.W, top: g.box.y + g.H });
        const k = Math.min(Math.max(10, uW - 2 * pad) / g.W, Math.max(10, uH - 2 * pad) / g.H);
        const dw = g.W * k, dh = g.H * k;
        np.drawPage(emb, { x: (uW - dw) / 2, y: (uH - dh) / 2, width: dw, height: dh });
      }
    }
    return [{
      name: `${baseName(f.name)}_${ctx.val('paper').toUpperCase()}.pdf`,
      blob: pdfBlob(await out.save({ useObjectStreams: true })),
      note: `Đã chuẩn hoá ${sel.size}/${srcPages.length} trang về khổ ${ctx.val('paper').toUpperCase()}.`,
    }];
  },
});

/* ---------- 4. Làm phẳng biểu mẫu & Làm sạch dữ liệu ẩn ---------- */
TOOLS.push({
  id: 'sanitize', group: 'secure', icon: 'clean', name: 'Làm phẳng & làm sạch PDF',
  desc: 'Khoá cứng biểu mẫu, chữ ký và xoá dữ liệu ẩn',
  keywords: 'lam phang flatten lam sach sanitize xoa metadata javascript bieu mau',
  accept: 'pdf', multiple: true, runLabel: 'Làm sạch tài liệu',
  init(ctx) {
    ctx.opts.append(
      h('div', { class: 'opts-body' },
        ui.check('flatten', 'Làm phẳng biểu mẫu (AcroForm) – khoá cứng nội dung đã điền, chống chỉnh sửa', true),
        ui.check('meta', 'Xoá toàn bộ siêu dữ liệu ẩn (Tác giả, phần mềm tạo, lịch sử XMP)', true),
        ui.check('scripts', 'Gỡ bỏ mã kịch bản nhúng (JavaScript, hành động tự chạy OpenAction/AA)', true),
        ui.check('annots', 'Xoá các khung bình luận / liên kết tương tác đính kèm trên trang', false)),
      ui.note('Phù hợp để chốt hồ sơ trước khi gửi khách hàng hoặc lưu trữ: gỡ bỏ các thành phần động tiềm ẩn rủi ro và thu gọn cấu trúc tệp bằng qpdf.'),
    );
  },
  async cleanOne(f, opts) {
    const { PDFName } = PDFLib;
    const d = await loadFilePdf(f);
    let actions = 0;
    if (opts.flatten) {
      try { const form = d.getForm(); if (form.getFields().length) { form.flatten(); actions++; } } catch {}
    }
    if (opts.meta) {
      const info = d.getInfoDict && d.getInfoDict();
      if (info) ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate'].forEach((k) => info.delete(PDFName.of(k)));
      d.catalog.delete(PDFName.of('Metadata'));
      d.catalog.delete(PDFName.of('PieceInfo'));
      actions++;
    }
    if (opts.scripts) {
      d.catalog.delete(PDFName.of('OpenAction'));
      d.catalog.delete(PDFName.of('AA'));
      const names = d.catalog.lookup(PDFName.of('Names'));
      if (names && names.delete) { names.delete(PDFName.of('JavaScript')); names.delete(PDFName.of('EmbeddedFiles')); }
      d.getPages().forEach((p) => p.node.delete(PDFName.of('AA')));
      actions++;
    }
    if (opts.annots) {
      d.getPages().forEach((p) => p.node.delete(PDFName.of('Annots')));
      actions++;
    }
    let out = await d.save({ useObjectStreams: true });
    try { const qc = await qpdfCompress(out); if (qc.length <= out.length) out = qc; } catch {}
    return { bytes: out, actions };
  },
  async run(ctx) {
    const opts = { flatten: ctx.val('flatten'), meta: ctx.val('meta'), scripts: ctx.val('scripts'), annots: ctx.val('annots') };
    if (!opts.flatten && !opts.meta && !opts.scripts && !opts.annots) throw new Error('Hãy chọn ít nhất một hạng mục cần làm sạch.');
    const outs = [];
    for (let i = 0; i < ctx.files.length; i++) {
      const f = ctx.files[i];
      ctx.progress(i, ctx.files.length, `Đang làm sạch: ${f.name}`);
      const { bytes } = await this.cleanOne(f, opts);
      outs.push({ name: `${baseName(f.name)}_sach.pdf`, blob: pdfBlob(bytes) });
    }
    outs[0].note = `Đã làm phẳng và làm sạch cấu trúc cho ${outs.length} tệp.`;
    return outs;
  },
});
