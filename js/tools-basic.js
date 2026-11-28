'use strict';
/* ===== Nhóm 1: Thao tác cơ bản ===== */
const GROUPS = [
  { id: 'basic', name: 'Tác vụ cơ bản', desc: 'Gộp, tách, sắp xếp và giảm dung lượng tài liệu' },
  { id: 'convert', name: 'Chuyển đổi định dạng', desc: 'Xuất sang Word, Excel, ảnh và nhận dạng ký tự' },
  { id: 'edit', name: 'Chỉnh sửa nội dung', desc: 'Sửa văn bản, chú thích, hình mờ và chuẩn hoá bản scan' },
  { id: 'secure', name: 'Bảo mật & chữ ký', desc: 'Mật khẩu, xoá thông tin mật và ký tài liệu' },
];
const TOOLS = [];

/* ---------- Gộp PDF ---------- */
TOOLS.push({
  id: 'merge', group: 'basic', icon: 'merge', name: 'Gộp tài liệu',
  desc: 'Ghép nhiều tệp PDF thành một tài liệu theo thứ tự đã sắp',
  accept: 'pdf', multiple: true, minFiles: 2, runLabel: 'Gộp tài liệu',
  init(ctx) {
    ctx.opts.append(
      ui.note('Kéo thả các dòng trong danh sách tệp (hoặc dùng nút ▲▼) để sắp xếp thứ tự gộp.'),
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
  desc: 'Chia một tệp thành nhiều tệp theo khoảng trang hoặc số trang mỗi tệp',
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
      const r = await imgPool().run({ op: 'image', kind: j.kind, pre: j.pre, bytes: j.bytes.slice(), w: j.w, h: j.h, comps: j.comps, predictor: j.predictor, maxDim, quality });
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
  desc: 'Nén ảnh bên trong tài liệu, giữ nguyên lớp văn bản và khả năng tìm kiếm',
  accept: 'pdf', multiple: true, runLabel: 'Giảm dung lượng',
  init(ctx) {
    ctx.opts.append(
      ui.field('Mức nén', ui.radios('level', [
        ['light', 'Không mất dữ liệu'],
        ['medium', 'Cân bằng (khuyên dùng)'],
        ['strong', 'Mạnh'],
        ['raster', 'Tối đa – ảnh hoá trang'],
      ], 'medium')),
      ui.note('“Không mất dữ liệu”: tối ưu cấu trúc bằng qpdf, không đụng tới ảnh. “Cân bằng/Mạnh”: nén lại từng ảnh bằng MozJPEG (song song nhiều luồng) – chữ, bảng, chữ ký số hoá… vẫn giữ nguyên, bôi đen/sao chép được. “Tối đa”: chuyển mỗi trang thành ảnh – chỉ dùng cho bản scan cần gửi gấp, chữ sẽ không còn chọn được.'),
    );
  },
  async compressOne(ctx, f, level, step) {
    const orig = await readBytes(f);
    let bytes;
    if (level === 'raster') {
      const src = await getPdfjs(f);
      const out = await PDFDocument.create();
      const pages = await pMap([...Array(src.numPages).keys()], async (k) => {
        const pg = await src.getPage(k + 1);
        const vp = pg.getViewport({ scale: 1 });
        const c = await renderPage(src, k + 1, { scale: 120 / 72 });
        const id = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        c.width = c.height = 0;
        const r = await imgPool().run({ op: 'encodeRaw', rgba: id.data.buffer, w: id.width, h: id.height, quality: 55 }, [id.data.buffer]);
        step(`Ảnh hoá trang ${k + 1}/${src.numPages}`);
        return { vp, bytes: r.bytes };
      }, CORES);
      for (const p of pages) {
        const jpg = await out.embedJpg(p.bytes);
        out.addPage([p.vp.width, p.vp.height]).drawImage(jpg, { x: 0, y: 0, width: p.vp.width, height: p.vp.height });
      }
      bytes = await out.save({ useObjectStreams: true });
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
    const outs = [];
    let tb = 0, ta = 0;
    for (let i = 0; i < ctx.files.length; i++) {
      const f = ctx.files[i];
      const bytes = await this.compressOne(ctx, f, level, (m) => ctx.progress(i, ctx.files.length, m));
      tb += f.size; ta += bytes.length;
      const same = bytes.length >= f.size;
      outs.push({ name: `${baseName(f.name)}_nen.pdf`, blob: pdfBlob(bytes),
        note: same ? `Tệp đã tối ưu sẵn (${fmtSize(f.size)}) – giữ nguyên bản gốc.` : `${fmtSize(f.size)} → ${fmtSize(bytes.length)} (giảm ${((1 - bytes.length / f.size) * 100).toFixed(1)}%)` });
    }
    if (outs.length > 1) outs[0].note = `Tổng: ${fmtSize(tb)} → ${fmtSize(ta)} (giảm ${((1 - ta / tb) * 100).toFixed(1)}%) cho ${outs.length} tệp.`;
    else if (ta >= tb) outs[0].note = `Tệp đã được tối ưu sẵn (${fmtSize(tb)}), không giảm thêm được ở mức này. Thử mức “Mạnh” nếu tệp có nhiều ảnh.`;
    else outs[0].note = 'Dung lượng: ' + outs[0].note;
    return outs;
  },
});

/* ---------- Xoay PDF ---------- */
TOOLS.push({
  id: 'rotate', group: 'basic', icon: 'rotate', name: 'Xoay trang',
  desc: 'Xoay trang theo góc 90, 180 hoặc 270 độ',
  accept: 'pdf', runLabel: 'Áp dụng góc xoay',
  init(ctx) {
    const all = (d) => { ctx.state.rot = ctx.state.rot.map((r) => (r + d + 360) % 360); paint(); };
    const paint = () => $$('.th', ctx.work).forEach((c) => {
      const r = ctx.state.rot[+c.dataset.i];
      $('.th-img', c).style.transform = `rotate(${r}deg)` + (r % 180 ? ' scale(0.72)' : '');
      $('.th-badge', c).textContent = r ? `+${r}°` : '';
    });
    ctx.state.paint = paint;
    ctx.opts.append(h('div', { class: 'toolbar' },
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
  desc: 'Phát hiện trang không có nội dung và loại khỏi tài liệu',
  accept: 'pdf', runLabel: 'Loại trang trống',
  init(ctx) {
    ctx.opts.append(
      ui.field('Ngưỡng nhận diện (tỉ lệ điểm mực tối đa)', ui.range('thr', 0.1, 0, 2, 0.05, (v) => `${(+v).toFixed(2)}%`),
        'Trang có tỉ lệ điểm mực ≤ ngưỡng được coi là trang trắng. Bản scan có nhiễu/đốm thì tăng lên 0,3–1%.'),
      h('div', { class: 'info', id: 'bl-info' }, 'Đang chờ tệp…'),
    );
    $('[name=thr]', ctx.opts).addEventListener('input', () => this.mark(ctx));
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
      const cell = $(`.th[data-i="${i}"]`, ctx.work);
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
    const { doc } = await buildThumbs(ctx.work, ctx.files[0], {
      decorate: (cell, i) => {
        cell.append(h('div', { class: 'th-badge' }));
        cell.classList.add('clickable');
        cell.addEventListener('click', () => { st.override[i] = !st.remove[i]; this.mark(ctx); });
      },
    });
    st.ink = Array(doc.numPages).fill(null);
    st.override = {};
    st.remove = [];
    st.done = false;
    const token = (st.token = {});
    for (let i = 1; i <= doc.numPages; i++) {
      if (st.token !== token) return;
      const c = await renderPage(doc, i, { maxWidth: 200 });
      const { width: w, height: hh } = c;
      const data = c.getContext('2d').getImageData(0, 0, w, hh).data;
      const mx = Math.floor(w * 0.04), my = Math.floor(hh * 0.04);
      let ink = 0, tot = 0;
      for (let y = my; y < hh - my; y++) for (let x = mx; x < w - mx; x++) {
        const k = (y * w + x) * 4;
        tot++;
        if ((data[k] + data[k + 1] + data[k + 2]) / 3 < 200) ink++;
      }
      st.ink[i - 1] = ink / tot;
      if (i % 5 === 0 || i === doc.numPages) { st.done = i === doc.numPages; this.mark(ctx); await nextFrame(); }
    }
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
