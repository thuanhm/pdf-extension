'use strict';
/* ===== Nhóm 1: Thao tác cơ bản ===== */
const GROUPS = [
  { id: 'basic', name: 'Tác vụ cơ bản', desc: 'Gộp, tách, xoay, đối chiếu và tối ưu dung lượng' },
  { id: 'convert', name: 'Chuyển đổi định dạng', desc: 'Chuyển đổi hai chiều với Word, Excel, hình ảnh và OCR' },
  { id: 'edit', name: 'Chỉnh sửa nội dung', desc: 'Biên tập văn bản, chú thích, đóng dấu mờ và chuẩn hoá bản scan' },
  { id: 'secure', name: 'Bảo mật & chữ ký', desc: 'Mã hoá mật khẩu, xoá vĩnh viễn dữ liệu mật và ký tài liệu' },
];
const TOOLS = [];

/* ---------- Gộp PDF ---------- */
TOOLS.push({
  id: 'merge', group: 'basic', icon: 'merge', name: 'Gộp tài liệu',
  desc: 'Kết hợp nhiều tệp PDF theo thứ tự chỉ định',
  accept: 'pdf', multiple: true, minFiles: 2, runLabel: 'Gộp tài liệu',
  init(ctx) {
    ctx.opts.append(
      ui.note('Kéo thả hoặc dùng nút ▲▼ để sắp xếp thứ tự tệp trước khi gộp.'),
      ui.field('Tên tệp kết quả', ui.text('outName', 'Tai_lieu_gop')),
    );
  },
  async run(ctx) {
    const out = await PDFDocument.create();
    for (let i = 0; i < ctx.files.length; i++) {
      ctx.progress(i, ctx.files.length, `Đang gộp: ${ctx.files[i].name}`);
      const src = await loadFilePdf(ctx.files[i]);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
    }
    return [{ name: safeName(ctx.val('outName')) + '.pdf', blob: pdfBlob(await out.save()) }];
  },
});

/* ---------- Tách PDF ---------- */
TOOLS.push({
  id: 'split', group: 'basic', icon: 'split', name: 'Tách tài liệu',
  desc: 'Phân tách tệp theo khoảng trang hoặc định mức',
  accept: 'pdf', runLabel: 'Tách tài liệu',
  init(ctx) {
    const upd = () => {
      const m = ctx.val('mode');
      $('#sp-ranges', ctx.opts).hidden = m !== 'ranges';
      $('#sp-every', ctx.opts).hidden = m !== 'every';
    };
    ctx.opts.append(
      ui.field('Cách tách', ui.radios('mode', [['each', 'Mỗi trang một tệp'], ['ranges', 'Theo khoảng trang'], ['every', 'Cứ N trang một tệp']], 'ranges', upd)),
      h('div', { id: 'sp-ranges' }, ui.field('Khoảng trang', ui.text('ranges', '', 'VD: 1-3, 4-6, 7-'), 'Mỗi khoảng (ngăn cách bằng dấu phẩy) tạo thành 1 tệp.')),
      h('div', { id: 'sp-every', hidden: true }, ui.field('Số trang mỗi tệp', ui.num('every', 2, 1, 9999))),
      h('div', { class: 'info', id: 'sp-info' }),
    );
  },
  async onFiles(ctx) {
    const doc = await getPdfjs(ctx.files[0]);
    ctx.state.total = doc.numPages;
    $('#sp-info', ctx.opts).textContent = `Tệp có ${doc.numPages} trang.`;
    const r = $('[name=ranges]', ctx.opts);
    if (!r.value) r.value = doc.numPages > 1 ? `1-${Math.ceil(doc.numPages / 2)}, ${Math.ceil(doc.numPages / 2) + 1}-${doc.numPages}` : '1';
  },
  groups(ctx, total) {
    const mode = ctx.val('mode');
    let groups;
    if (mode === 'each') groups = [...Array(total).keys()].map((i) => ({ label: `${i + 1}`, pages: [i + 1] }));
    else if (mode === 'every') {
      const n = Math.max(1, Math.floor(ctx.val('every') || 1));
      groups = [];
      for (let a = 1; a <= total; a += n) {
        const b = Math.min(total, a + n - 1);
        groups.push({ label: a === b ? `${a}` : `${a}-${b}`, pages: Array.from({ length: b - a + 1 }, (_, k) => a + k) });
      }
    } else {
      groups = parseRanges(ctx.val('ranges'), total);
      if (!groups.length) throw new Error('Hãy nhập khoảng trang cần tách.');
    }
    return groups;
  },
  previewMark(ctx, cells, total) {
    let groups;
    try { groups = this.groups(ctx, total); } catch (e) { return e.message; }
    const owner = new Map();
    groups.forEach((g, gi) => g.pages.forEach((p) => { if (!owner.has(p - 1)) owner.set(p - 1, gi); }));
    cells.forEach((c, i) => {
      if (!owner.has(i)) { c.classList.add('pv-off'); return; }
      const gi = owner.get(i);
      c.classList.add('grp' + (gi % 8));
      $('.th-badge', c).textContent = `Tệp ${gi + 1}`;
    });
    const unused = total - owner.size;
    return `Sẽ tạo ${groups.length} tệp – mỗi màu là một tệp` + (unused ? ` · ${unused} trang mờ không được xuất.` : '.');
  },
  async run(ctx) {
    const f = ctx.files[0];
    const src = await loadFilePdf(f);
    const total = src.getPageCount();
    const groups = this.groups(ctx, total);
    const outs = [];
    for (let i = 0; i < groups.length; i++) {
      ctx.progress(i, groups.length, `Đang tạo tệp ${i + 1}/${groups.length}`);
      const d = await PDFDocument.create();
      (await d.copyPages(src, groups[i].pages.map((p) => p - 1))).forEach((p) => d.addPage(p));
      outs.push({ name: `${baseName(f.name)}_trang_${groups[i].label}.pdf`, blob: pdfBlob(await d.save()) });
    }
    return outs;
  },
});

/* ---------- Nén PDF ---------- */
/** Nén lại các ảnh trong PDF (giữ nguyên chữ/vector). Trả về số ảnh đã thay. */
async function recompressImages(doc, { maxDim, quality, onProgress }) {
  const { PDFName, PDFRawStream, PDFArray, PDFNumber, PDFBool } = PDFLib;
  const ctxt = doc.context;
  const N = (n) => PDFName.of(n);
  const get = (d, k) => { const v = d.get(N(k)); return v ? ctxt.lookup(v) : undefined; };
  const jobs = [];
  for (const [ref, obj] of ctxt.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (get(d, 'Subtype') !== N('Image')) continue;
    if (get(d, 'ImageMask') === PDFBool.True) continue;
    const dec = get(d, 'Decode');
    if (dec && !(dec instanceof PDFArray && dec.asArray().every((v, i) => ctxt.lookup(v).asNumber() === (i % 2 ? 1 : 0)))) continue;
    const bpc = get(d, 'BitsPerComponent'); if (!bpc || bpc.asNumber() !== 8) continue;
    let filter = get(d, 'Filter');
    const chain = filter instanceof PDFArray ? filter.asArray().map((x) => ctxt.lookup(x).toString()) : filter ? [filter.toString()] : [];
    const pre = chain.slice(0, -1);
    if (pre.some((x) => x !== '/ASCII85Decode' && x !== '/A85' && x !== '/ASCIIHexDecode' && x !== '/AHx')) continue;
    const fname = chain[chain.length - 1];
    if (fname !== '/DCTDecode' && fname !== '/FlateDecode') continue;
    let cs = get(d, 'ColorSpace'), comps = 0;
    if (cs === N('DeviceRGB')) comps = 3; else if (cs === N('DeviceGray')) comps = 1;
    else if (cs instanceof PDFArray && ctxt.lookup(cs.get(0)) === N('ICCBased')) {
      const icc = ctxt.lookup(cs.get(1)); const n = icc && icc.dict && icc.dict.get(N('N'));
      comps = n ? n.asNumber() : 0;
      if (comps !== 1 && comps !== 3) comps = 0;
    }
    if (!comps) continue;
    const w = get(d, 'Width').asNumber(), hh = get(d, 'Height').asNumber();
    const bytes = obj.getContents();
    if (bytes.length < 24 * 1024) continue;
    let predictor = 0;
    if (fname === '/FlateDecode') {
      let dp = get(d, 'DecodeParms');
      if (dp instanceof PDFArray) dp = ctxt.lookup(dp.get(dp.size() - 1));
      if (dp && dp.get) {
        const pr = dp.get(N('Predictor')); predictor = pr ? pr.asNumber() : 0;
        const cl = dp.get(N('Colors')), col = dp.get(N('Columns'));
        if (predictor === 2) continue;
        if ((cl && cl.asNumber() !== comps) || (col && col.asNumber() !== w)) continue;
      }
    }
    jobs.push({ ref, d, kind: fname === '/DCTDecode' ? 'dct' : 'flate', pre, bytes, w, h: hh, comps, predictor, oldSize: bytes.length });
  }
  let done = 0, replaced = 0, saved = 0;
  await pMap(jobs, async (j) => {
    try {
      const buf = j.bytes.slice();
      const r = await imgPool().run({ op: 'image', kind: j.kind, pre: j.pre, bytes: buf, w: j.w, h: j.h, comps: j.comps, predictor: j.predictor, maxDim, quality }, [buf.buffer]);
      if (r.bytes.length < j.oldSize * 0.9) {
        const nd = ctxt.obj({ Type: 'XObject', Subtype: 'Image', Width: r.w, Height: r.h, ColorSpace: r.gray ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' });
        for (const k of ['SMask', 'Mask', 'Interpolate', 'Intent', 'OC']) { const v = j.d.get(N(k)); if (v) nd.set(N(k), v); }
        ctxt.assign(j.ref, PDFRawStream.of(nd, r.bytes));
        replaced++; saved += j.oldSize - r.bytes.length;
      }
    } catch (e) { console.warn('Bỏ qua ảnh', e.message); }
    onProgress && onProgress(++done, jobs.length);
  }, CORES);
  return { total: jobs.length, replaced, saved };
}

TOOLS.push({
  id: 'compress', group: 'basic', icon: 'compress', name: 'Giảm dung lượng',
  desc: 'Tối ưu dung lượng tệp, bảo toàn lớp văn bản',
  accept: 'pdf', multiple: true, runLabel: 'Giảm dung lượng',
  init(ctx) {
    ctx.opts.append(
      ui.field('Mức nén tiêu chuẩn', ui.radios('level', [
        ['light', 'Không mất dữ liệu'],
        ['medium', 'Cân bằng (khuyên dùng)'],
        ['strong', 'Mạnh'],
        ['raster', 'Tối đa – ảnh hoá trang'],
      ], 'medium')),
      ui.row(
        ui.field('Giới hạn dung lượng tối đa (MB – tuỳ chọn)', ui.num('targetMb', '', 0.1, 500, 0.5),
          'Nhập mức trần (VD: 2 hoặc 5 MB để nộp hồ sơ trực tuyến). Bỏ trống nếu nén theo mức chọn ở trên.'),
        h('div', { class: 'field', style: { justifyContent: 'center' } },
          ui.check('keepText', 'Luôn giữ lớp văn bản (không ảnh hoá trang khi dò mức trần)', false))),
      ui.note('• Không mất dữ liệu: tối ưu cấu trúc tệp (qpdf), giữ nguyên chất lượng ảnh.\n• Cân bằng / Mạnh: nén lại ảnh nhúng (MozJPEG), bảo toàn văn bản và chữ ký số hoá.\n• Giới hạn MB: tự động dò thang nén từ nhẹ đến mạnh cho tới khi đạt dung lượng yêu cầu.'),
    );
    const inp = $('[name=targetMb]', ctx.opts);
    inp.placeholder = 'Bỏ trống = không giới hạn (VD: 2, 5)';
  },
  async rasterCompress(f, dpi, quality, step) {
    const src = await getPdfjs(f);
    const out = await PDFDocument.create();
    let done = 0;
    const pages = await pMap([...Array(src.numPages).keys()], async (k) => {
      const pg = await src.getPage(k + 1);
      const vp = pg.getViewport({ scale: 1 });
      const c = await renderPage(src, k + 1, { scale: dpi / 72 });
      const id = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      c.width = c.height = 0;
      const r = await imgPool().run({ op: 'encodeRaw', rgba: id.data.buffer, w: id.width, h: id.height, quality }, [id.data.buffer]);
      step(`Ảnh hoá (${dpi} dpi) trang ${++done}/${src.numPages}`);
      return { vp, bytes: r.bytes };
    }, CORES);
    for (const p of pages) {
      const jpg = await out.embedJpg(p.bytes);
      out.addPage([p.vp.width, p.vp.height]).drawImage(jpg, { x: 0, y: 0, width: p.vp.width, height: p.vp.height });
    }
    return out.save({ useObjectStreams: true });
  },
  async compressToTarget(f, orig, targetBytes, keepText, step) {
    if (orig.length <= targetBytes) return { bytes: orig, reached: true, alreadyUnder: true };
    let best = orig;
    const pick = (b) => { if (b && b.length < best.length) best = b; return best.length <= targetBytes; };

    step(`Bước 1: Tối ưu cấu trúc không mất dữ liệu · ${f.name}`);
    try { if (pick(await qpdfCompress(orig))) return { bytes: best, reached: true }; } catch {}

    const imgLadder = [[2000, 72], [1500, 55], [1150, 42], [850, 32]];
    for (let s = 0; s < imgLadder.length; s++) {
      const [maxDim, quality] = imgLadder[s];
      const doc = await loadPdfLib(orig);
      const r = await recompressImages(doc, { maxDim, quality, onProgress: (i, n) => step(`Dò mức nén ảnh ${s + 1}/${imgLadder.length} (${i}/${n}) · ${f.name}`) });
      if (!r.replaced) break; // không có ảnh nào giảm thêm được ở nấc này thì thử nấc thấp hơn nếu tổng số ảnh > 0
      let cand = await doc.save({ useObjectStreams: true });
      try { const qc = await qpdfCompress(cand); if (qc.length < cand.length) cand = qc; } catch {}
      if (pick(cand)) return { bytes: best, reached: true };
      if (!r.total) break;
    }

    if (!keepText) {
      const rasterLadder = [[130, 58], [105, 48], [85, 38], [72, 30]];
      for (const [dpi, quality] of rasterLadder) {
        let cand = await this.rasterCompress(f, dpi, quality, step);
        try { const qc = await qpdfCompress(cand); if (qc.length < cand.length) cand = qc; } catch {}
        if (pick(cand)) return { bytes: best, reached: true, rasterized: true };
      }
    }
    return { bytes: best, reached: best.length <= targetBytes };
  },
  async compressOne(ctx, f, level, step) {
    const orig = await readBytes(f);
    let bytes;
    if (level === 'raster') {
      bytes = await this.rasterCompress(f, 120, 55, step);
    } else {
      let work = orig;
      if (level !== 'light') {
        const doc = await loadPdfLib(orig);
        const [maxDim, quality] = level === 'medium' ? [2200, 72] : [1500, 55];
        const r = await recompressImages(doc, { maxDim, quality, onProgress: (i, n) => step(`Nén ảnh ${i}/${n} · ${f.name}`) });
        if (r.replaced) work = await doc.save({ useObjectStreams: true });
      }
      step('Tối ưu cấu trúc tệp (qpdf)…');
      try { bytes = await qpdfCompress(work); } catch (e) { console.warn(e); bytes = work; }
      if (work.length < bytes.length) bytes = work;
    }
    if (bytes.length >= orig.length) bytes = orig;
    return bytes;
  },
  async run(ctx) {
    const level = ctx.val('level');
    const targetMb = ctx.val('targetMb');
    const hasTarget = Number.isFinite(targetMb) && targetMb > 0;
    const targetBytes = hasTarget ? Math.round(targetMb * 1048576) : 0;
    const keepText = ctx.val('keepText');
    const outs = [];
    let tb = 0, ta = 0, missed = 0;
    for (let i = 0; i < ctx.files.length; i++) {
      const f = ctx.files[i];
      let bytes, meta = null;
      if (hasTarget) {
        const orig = await readBytes(f);
        meta = await this.compressToTarget(f, orig, targetBytes, keepText, (m) => ctx.progress(i, ctx.files.length, m));
        bytes = meta.bytes;
        if (!meta.reached) missed++;
      } else {
        bytes = await this.compressOne(ctx, f, level, (m) => ctx.progress(i, ctx.files.length, m));
      }
      tb += f.size; ta += bytes.length;
      const same = bytes.length >= f.size;
      let note;
      if (meta && meta.alreadyUnder) note = `Đã nhỏ hơn mức trần ${targetMb} MB (${fmtSize(f.size)}) – giữ nguyên bản gốc.`;
      else if (meta && !meta.reached) note = `${fmtSize(f.size)} → ${fmtSize(bytes.length)} (chưa đạt ≤ ${targetMb} MB; có thể tách nhỏ tệp${keepText ? ' hoặc bỏ tích “Luôn giữ lớp văn bản”' : ''}).`;
      else note = same ? `Tệp đã tối ưu sẵn (${fmtSize(f.size)}) – giữ nguyên bản gốc.` : `${fmtSize(f.size)} → ${fmtSize(bytes.length)} (giảm ${((1 - bytes.length / f.size) * 100).toFixed(1)}%)`;
      outs.push({ name: `${baseName(f.name)}_nen.pdf`, blob: pdfBlob(bytes), note });
    }
    if (outs.length > 1) {
      outs[0].note = `Tổng: ${fmtSize(tb)} → ${fmtSize(ta)} (giảm ${((1 - ta / tb) * 100).toFixed(1)}%) cho ${outs.length} tệp`
        + (missed ? ` · ${missed} tệp chưa giảm được xuống dưới ${targetMb} MB.` : '.');
    } else if (hasTarget) {
      outs[0].note = 'Kết quả nén theo mức trần: ' + outs[0].note;
    } else if (ta >= tb) {
      outs[0].note = `Tệp đã được tối ưu sẵn (${fmtSize(tb)}), không giảm thêm được ở mức này. Thử mức “Mạnh” hoặc đặt giới hạn MB nếu tệp có nhiều ảnh.`;
    } else outs[0].note = 'Dung lượng: ' + outs[0].note;
    return outs;
  },
});

/* ---------- Xoay PDF ---------- */
TOOLS.push({
  id: 'rotate', group: 'basic', icon: 'rotate', name: 'Xoay trang',
  desc: 'Hiệu chỉnh hướng trang theo góc 90°, 180°, 270°',
  accept: 'pdf', runLabel: 'Áp dụng góc xoay',
  init(ctx) {
    const all = (d) => { ctx.state.rot = ctx.state.rot.map((r) => (r + d + 360) % 360); paint(); };
    const paint = () => $$('.th', ctx.work).forEach((c) => {
      const r = ctx.state.rot[+c.dataset.i];
      $('.th-img', c).style.transform = `rotate(${r}deg)` + (r % 180 ? ' scale(0.72)' : '');
      $('.th-badge', c).textContent = r ? `+${r}°` : '';
    });
    ctx.state.paint = paint;
    ctx.opts.append(h('div', { class: 'toolbar sticky' },
      h('button', { class: 'btn ghost', onclick: () => all(-90) }, icon('rotl'), 'Xoay tất cả trái'),
      h('button', { class: 'btn ghost', onclick: () => all(90) }, icon('rotr'), 'Xoay tất cả phải'),
      h('button', { class: 'btn ghost', onclick: () => { ctx.state.rot = ctx.state.rot.map(() => 0); paint(); } }, 'Đặt lại'),
      h('span', { class: 'muted' }, 'Hoặc bấm nút xoay trên từng trang.')));
  },
  async onFiles(ctx) {
    ctx.work.className = 'thumbs';
    const { doc } = await buildThumbs(ctx.work, ctx.files[0], {
      decorate: (cell, i) => {
        cell.append(h('div', { class: 'th-badge' }), h('div', { class: 'th-tools' },
          iconBtn('rotl', 'Xoay trái', () => { ctx.state.rot[i] = (ctx.state.rot[i] + 270) % 360; ctx.state.paint(); }),
          iconBtn('rotr', 'Xoay phải', () => { ctx.state.rot[i] = (ctx.state.rot[i] + 90) % 360; ctx.state.paint(); })));
      },
    });
    ctx.state.rot = Array(doc.numPages).fill(0);
  },
  async run(ctx) {
    if (!ctx.state.rot.some(Boolean)) throw new Error('Chưa có trang nào được xoay.');
    const d = await loadFilePdf(ctx.files[0]);
    d.getPages().forEach((p, i) => {
      if (ctx.state.rot[i]) p.setRotation(degrees((p.getRotation().angle + ctx.state.rot[i]) % 360));
    });
    return [{ name: `${baseName(ctx.files[0].name)}_xoay.pdf`, blob: pdfBlob(await d.save()) }];
  },
});

/* ---------- Xoá trang trắng ---------- */
TOOLS.push({
  id: 'blank', group: 'edit', icon: 'blank', name: 'Loại trang trống',
  desc: 'Tự động phát hiện và loại bỏ các trang trắng',
  accept: 'pdf', runLabel: 'Loại trang trống',
  init(ctx) {
    ctx.opts.append(
      ui.field('Ngưỡng nhận diện (tỉ lệ điểm mực tối đa)', ui.range('thr', 0.1, 0, 2, 0.05, (v) => `${(+v).toFixed(2)}%`),
        'Trang có tỉ lệ điểm mực ≤ ngưỡng được coi là trang trắng. Bản scan có nhiễu/đốm thì tăng lên 0,3–1%.'),
      h('div', { class: 'info', id: 'bl-info' }, 'Đang chờ tệp…'),
    );
    $('[name=thr]', ctx.opts).addEventListener('input', rafThrottle(() => this.mark(ctx)));
  },
  mark(ctx) {
    const thr = ctx.val('thr');
    const st = ctx.state;
    if (!st.ink) return;
    let n = 0;
    st.ink.forEach((ink, i) => {
      const auto = ink != null && ink * 100 <= thr;
      const blank = st.override[i] ?? auto;
      st.remove[i] = blank;
      if (blank) n++;
      const cell = st.cells ? st.cells[i] : $(`.th[data-i="${i}"]`, ctx.work);
      if (!cell) return;
      cell.classList.toggle('is-blank', blank);
      $('.th-badge', cell).textContent = ink == null ? '…' : (blank ? 'Sẽ xoá' : 'Giữ') + ` · ${(ink * 100).toFixed(2)}%`;
    });
    $('#bl-info', ctx.opts).textContent = st.done
      ? `Phát hiện ${n}/${st.ink.length} trang sẽ bị xoá. Bấm vào trang để đổi Giữ/Xoá thủ công.`
      : `Đang phân tích… (${st.ink.filter((x) => x != null).length}/${st.ink.length})`;
  },
  async onFiles(ctx) {
    const st = ctx.state;
    ctx.work.className = 'thumbs';
    const { doc, cells } = await buildThumbs(ctx.work, ctx.files[0], {
      decorate: (cell, i) => {
        cell.append(h('div', { class: 'th-badge' }));
        cell.classList.add('clickable');
        cell.addEventListener('click', () => { st.override[i] = !st.remove[i]; this.mark(ctx); });
      },
    });
    st.cells = cells;
    st.ink = Array(doc.numPages).fill(null);
    st.override = {};
    st.remove = [];
    st.done = false;
    const token = (st.token = {});
    ctx.onCleanup(() => { st.token = null; });
    let doneN = 0;
    await pMap([...Array(doc.numPages).keys()], async (k) => {
      if (st.token !== token) return;
      const c = await renderPage(doc, k + 1, { maxWidth: 200 });
      const { width: W, height: H } = c;
      const img = c.getContext('2d').getImageData(0, 0, W, H);
      c.width = c.height = 0;
      if (st.token !== token) return;
      st.ink[k] = await scanPool().run({ op: 'ink', data: img.data.buffer, W, H }, [img.data.buffer]);
      if (st.token === token && (++doneN % 5 === 0 || doneN === doc.numPages)) {
        st.done = doneN === doc.numPages;
        this.mark(ctx);
      }
    }, CORES);
  },
  async run(ctx) {
    const st = ctx.state;
    if (!st.done) throw new Error('Đang phân tích trang, vui lòng chờ giây lát.');
    const keep = st.remove.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0);
    if (keep.length === st.ink.length) throw new Error('Không có trang nào bị đánh dấu xoá.');
    if (!keep.length) throw new Error('Không thể xoá toàn bộ các trang.');
    const src = await loadFilePdf(ctx.files[0]);
    const d = await PDFDocument.create();
    (await d.copyPages(src, keep)).forEach((p) => d.addPage(p));
    return [{
      name: `${baseName(ctx.files[0].name)}_bo_trang_trang.pdf`, blob: pdfBlob(await d.save()),
      note: `Đã xoá ${st.ink.length - keep.length} trang, còn lại ${keep.length} trang.`,
    }];
  },
});
