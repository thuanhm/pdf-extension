'use strict';
/* ===== Tự động chỉnh bản scan: xoay đúng chiều chữ, làm thẳng trang nghiêng, xoá trang trắng ===== */

/** Phân tích 1 trang: hướng chữ (độ xoay theo chiều kim đồng hồ cần bù), góc nghiêng, tỉ lệ mực */
async function analyzeScanPage(doc, num) {
  const page = await doc.getPage(num);
  const vp1 = page.getViewport({ scale: 1 });
  const res = { num, orient: 0, skew: 0, ink: 0, hasText: false, unsure: false, method: 'scan' };

  // 1) Lớp chữ (PDF điện tử hoặc scan đã OCR): hướng chữ chính xác tuyệt đối
  const tc = await page.getTextContent();
  const dirs = { 0: 0, 90: 0, 180: 0, 270: 0 };
  let chars = 0;
  for (const it of tc.items) {
    const n = (it.str || '').trim().length;
    if (!n) continue;
    const tx = pdfjsLib.Util.transform(vp1.transform, it.transform);
    const th = (Math.atan2(tx[1], tx[0]) * 180) / Math.PI;
    const corr = (((Math.round(-th / 90) * 90) % 360) + 360) % 360;
    dirs[corr] += n;
    chars += n;
  }

  // 2) Ảnh trang
  const S = 1100 / Math.max(vp1.width, vp1.height);
  const c = await renderPage(doc, num, { scale: S });
  const W = c.width, H = c.height;
  const img = c.getContext('2d').getImageData(0, 0, W, H);
  c.width = c.height = 0;
  return scanPool().run({ data: img.data.buffer, W, H, res, chars, dirs }, [img.data.buffer]);
}

/**
 * Xác định hướng trang scan bằng OCR: thử đọc ở hướng dự đoán, rồi các hướng còn lại;
 * chỉ chọn khi một hướng đọc rõ hơn hẳn (đúng chiều ~75–95%, sai chiều < 40%).
 * → { pick: 0|90|180|270|null, conf }
 */
async function ocrOrientation(doc, num, base = 0) {
  const confAt = async (rot) => {
    const score = (r) => { const ws = r.lines.flatMap((l) => l.words).filter((w) => w.text.trim().length > 1); return { n: ws.length, c: ws.length ? ws.reduce((s, w) => s + w.conf, 0) / ws.length : 0 }; };
    let r = score(await ocrPdfPage(doc, num, { dpi: 150, rotate: rot, band: 0.45 }));
    if (r.n < 12) r = score(await ocrPdfPage(doc, num, { dpi: 150, rotate: rot }));
    return r.n >= 6 ? r.c : 0;
  };
  const order = [base, (base + 180) % 360, (base + 90) % 360, (base + 270) % 360];
  const conf = {};
  for (const rot of order) {
    conf[rot] = await confAt(rot);
    if (conf[rot] >= 65) {
      const others = Object.entries(conf).filter(([k]) => +k !== rot).map(([, v]) => v);
      if (!others.length || conf[rot] - Math.max(...others) >= 20) return { pick: rot, conf: conf[rot] };
    }
  }
  const best = Object.entries(conf).sort((x, y) => y[1] - x[1]);
  if (best[0][1] >= 60 && best[0][1] - (best[1] ? best[1][1] : 0) >= 20) return { pick: +best[0][0], conf: best[0][1] };
  return { pick: null, conf: best[0][1] };
}

TOOLS.push({
  id: 'autofix', group: 'basic', icon: 'auto', name: 'Tự động chỉnh bản scan', isNew: true,
  desc: 'Tự xoay đúng chiều chữ, làm thẳng trang nghiêng, xoá trang trắng',
  accept: 'pdf', runLabel: 'Tự động chỉnh & xuất tệp', wide: true,
  init(ctx) {
    const repaint = () => this.paint(ctx);
    ctx.opts.append(
      h('div', { class: 'row' },
        ui.check('doRotate', 'Xoay trang đúng chiều chữ', true),
        ui.check('doDeskew', 'Làm thẳng trang bị nghiêng', true),
        ui.check('doBlank', 'Xoá trang trắng', true),
        ui.check('useOcr', 'Xác minh hướng trang scan bằng OCR (khuyên dùng)', true)),
      ui.row(
        ui.field('Ngưỡng trang trắng', ui.range('thr', 0.1, 0, 2, 0.05, (v) => `${(+v).toFixed(2)}%`), 'Bản scan nhiều đốm bẩn thì tăng lên 0,3–1%.'),
        ui.field('Chất lượng ảnh trang được làm thẳng', ui.radios('dpi', [['150', '150 dpi'], ['200', '200 dpi'], ['300', '300 dpi']], '200'))),
      h('div', { class: 'info', id: 'af-info' }, 'Đang chờ tệp…'),
      ui.note('Trang có lớp chữ (PDF điện tử, scan đã OCR) được nhận hướng chính xác theo chữ. Trang ảnh scan được xác minh bằng OCR tiếng Việt: thử đọc chữ ở các hướng và chỉ xoay khi một hướng đọc rõ hơn hẳn (trang đúng chiều thường đạt 75–95%, sai chiều dưới 40%). Trang chủ yếu là hình vẽ/ảnh/chữ viết tay không đủ chắc chắn sẽ được giữ nguyên và gắn nhãn “?” – bấm ⟲ ⟳ để xoay tay nếu cần. Bấm vào trang để đổi Giữ/Xoá.'),
    );
    ['doRotate', 'doDeskew', 'doBlank', 'useOcr'].forEach((n) => $(`[name=${n}]`, ctx.opts).addEventListener('change', repaint));
    $('[name=useOcr]', ctx.opts).addEventListener('change', async (e) => {
      const st = ctx.state;
      if (e.target.checked && st.res && st.res.every(Boolean) && !st.ocrBusy) await this.ocrCheck(ctx, await getPdfjs(ctx.files[0]), st.token);
    });
    $('[name=thr]', ctx.opts).addEventListener('input', repaint);
  },
  /** Trang scan chưa chắc hướng: nhận dạng chữ ở 2 hướng và chọn hướng có độ tin cậy cao hơn */
  async ocrCheck(ctx, doc, token) {
    const st = ctx.state;
    // mọi trang scan có nội dung đều được xác minh hướng bằng OCR (đúng chiều: ~75–95%, sai chiều: < 40%)
    const todo = st.res.map((a, i) => (a && a.unsure && !a.hasText && a.ink >= 0.002 ? i : -1)).filter((i) => i >= 0);
    if (!todo.length) return;
    let n = 0;
    st.ocrBusy = true; st.ocrDone = 0; st.ocrTotal = todo.length;
    this.paint(ctx);
    try {
      await ocrScheduler((m) => ($('#af-info', ctx.opts).textContent = m));
      await pMap(todo, async (i) => {
        if (st.token !== token) return;
        const a = st.res[i];
        const base = a.base || 0;
        const { pick, conf: bestConf } = await ocrOrientation(doc, i + 1, base);
        a.ocrConf = Math.round(bestConf);
        if (pick != null) {
          if (pick % 180 !== base % 180) a.skew = 0; // góc nghiêng đo theo hướng khác → bỏ
          a.orient = pick; a.unsure = false; a.method = 'ocr';
        } else { a.orient = 0; a.method = 'ocr-fail'; }
        st.ocrDone = ++n;
        if (n % 3 === 0 || n === todo.length) this.paint(ctx);
      }, 3);
    } catch (e) { console.error(e); toast('Không chạy được OCR: ' + e.message, 'warn'); }
    finally { st.ocrBusy = false; }
    if (st.token === token) this.paint(ctx);
  },
  /** Quyết định cuối cho trang i */
  decide(ctx, i) {
    const st = ctx.state, a = st.res[i];
    if (!a) return null;
    const ov = st.ov[i] || {};
    const orient = ov.orient ?? (ctx.val('doRotate') && !a.unsure ? a.orient : 0);
    const skew = ctx.val('doDeskew') && !a.hasText ? a.skew : 0;
    const autoBlank = ctx.val('doBlank') && a.ink * 100 <= ctx.val('thr');
    const remove = ov.remove ?? autoBlank;
    return { orient, skew, remove };
  },
  paint(ctx) {
    const st = ctx.state;
    if (!st.res) return;
    let nRot = 0, nSkew = 0, nBlank = 0, nUnsure = 0, done = 0;
    st.res.forEach((a, i) => {
      const cell = $(`.th[data-i="${i}"]`, ctx.work);
      if (!a) return;
      done++;
      const dc = this.decide(ctx, i);
      if (dc.remove) nBlank++; else { if (dc.orient) nRot++; if (dc.skew) nSkew++; }
      if (a.unsure && !a.hasText && a.ink >= 0.002 && !dc.remove) nUnsure++;
      if (!cell) return;
      const deg = dc.orient + dc.skew;
      $('.th-img', cell).style.transform = `rotate(${deg}deg)` + (dc.orient % 180 ? ' scale(0.72)' : '');
      cell.classList.toggle('is-blank', dc.remove);
      const tags = [];
      if (dc.remove) tags.push(['Xoá · trang trắng', 'red']);
      else {
        if (dc.orient) tags.push([`Xoay ${dc.orient}°`, 'blue']);
        if (dc.skew) tags.push([`Thẳng ${dc.skew > 0 ? '+' : ''}${dc.skew}°`, 'green']);
        if (a.unsure && !a.hasText && a.ink >= 0.002 && (st.ov[i] || {}).orient == null) tags.push([a.method === 'ocr-fail' ? '? hướng – xoay tay nếu cần' : a.base ? '? nằm ngang' : '? chưa xác minh', 'gray']);
        if (!tags.length) tags.push(['Giữ nguyên', 'gray']);
      }
      const box = $('.af-tags', cell);
      box.innerHTML = '';
      tags.forEach(([t, cl]) => box.append(h('span', { class: 'tag ' + cl }, t)));
      $('.af-src', cell).textContent = (a.hasText ? 'lớp chữ' : a.method === 'ocr' ? `ảnh scan · OCR ${a.ocrConf}%` : 'ảnh scan') + ` · mực ${(a.ink * 100).toFixed(2)}%`;
    });
    $('#af-info', ctx.opts).textContent = done < st.res.length
      ? `Đang phân tích… ${done}/${st.res.length} trang`
      : st.ocrBusy ? `Đang xác minh hướng bằng OCR… ${st.ocrDone || 0}/${st.ocrTotal} trang scan (chạy song song)`
      : `Kết quả: ${nRot} trang cần xoay · ${nSkew} trang cần làm thẳng · ${nBlank} trang trắng sẽ xoá` + (nUnsure ? ` · ${nUnsure} trang chưa xác định được hướng (giữ nguyên)` : '');
  },
  async onFiles(ctx) {
    const st = ctx.state;
    ctx.work.className = 'thumbs';
    const doc0 = await getPdfjs(ctx.files[0]);
    st.res = Array(doc0.numPages).fill(null);
    st.ov = {};
    const token = (st.token = {});
    await buildThumbs(ctx.work, ctx.files[0], {
      decorate: (cell, i) => {
        cell.append(h('div', { class: 'af-tags' }), h('div', { class: 'af-src' }), h('div', { class: 'th-tools' },
          iconBtn('rotl', 'Xoay trái', (e) => { e.stopPropagation(); const dc = this.decide(ctx, i); if (!dc) return; st.ov[i] = { ...st.ov[i], orient: (dc.orient + 270) % 360 }; this.paint(ctx); }),
          iconBtn('rotr', 'Xoay phải', (e) => { e.stopPropagation(); const dc = this.decide(ctx, i); if (!dc) return; st.ov[i] = { ...st.ov[i], orient: (dc.orient + 90) % 360 }; this.paint(ctx); })));
        cell.classList.add('clickable');
        cell.title = 'Bấm để đổi Giữ/Xoá trang';
        cell.addEventListener('click', () => { const dc = this.decide(ctx, i); if (!dc) return; st.ov[i] = { ...st.ov[i], remove: !dc.remove }; this.paint(ctx); });
      },
    });
    let doneN = 0;
    await pMap([...Array(doc0.numPages).keys()], async (k) => {
      if (st.token !== token) return;
      try { st.res[k] = await analyzeScanPage(doc0, k + 1); }
      catch (e) { console.error(e); st.res[k] = { num: k + 1, orient: 0, skew: 0, ink: 1, hasText: false, unsure: true }; }
      if (st.token === token && (++doneN % 3 === 0 || doneN === doc0.numPages)) this.paint(ctx);
    }, CORES);
    if (st.token !== token) return;
    this.paint(ctx);
    if (ctx.val('useOcr')) await this.ocrCheck(ctx, doc0, token);
  },
  async run(ctx) {
    const st = ctx.state;
    if (!st.res || st.res.some((r) => !r) || st.ocrBusy) throw new Error('Đang phân tích trang, vui lòng chờ giây lát.');
    const f = ctx.files[0];
    const src = await loadFilePdf(f);
    const pjs = await getPdfjs(f);
    const out = await PDFDocument.create();
    const dpi = +ctx.val('dpi');
    let kept = 0, rot = 0, sk = 0;
    const total = st.res.length;
    const decs = st.res.map((_, i) => this.decide(ctx, i));
    // làm thẳng: dựng lại trang từ ảnh đã xoay chính xác – song song, mã hoá MozJPEG trong worker
    let doneN = 0;
    const rebuilt = await pMap(decs.map((dc, i) => (dc.skew && !dc.remove ? i : -1)).filter((i) => i >= 0), async (i) => {
      const dc = decs[i];
      const pg = await pjs.getPage(i + 1);
      const vp = pg.getViewport({ scale: 1 });
      const img = await renderPage(pjs, i + 1, { scale: dpi / 72 });
      const swap = dc.orient % 180 !== 0;
      const pw = swap ? vp.height : vp.width, ph = swap ? vp.width : vp.height;
      const c = h('canvas', { width: Math.round(pw * dpi / 72), height: Math.round(ph * dpi / 72) });
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.translate(c.width / 2, c.height / 2);
      g.rotate(((dc.orient + dc.skew) * Math.PI) / 180);
      g.drawImage(img, -img.width / 2, -img.height / 2);
      const id = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      img.width = img.height = 0;
      const r = await imgPool().run({ op: 'encodeRaw', rgba: id.data.buffer, w: c.width, h: c.height, quality: 82 }, [id.data.buffer]);
      c.width = c.height = 0;
      ctx.progress(++doneN, total, `Đang làm thẳng trang ${i + 1}`);
      return { i, pw, ph, bytes: r.bytes };
    }, CORES);
    const byIdx = new Map(rebuilt.map((r) => [r.i, r]));
    for (let i = 0; i < total; i++) {
      const dc = decs[i];
      if (dc.remove) continue;
      kept++;
      if (dc.orient) rot++;
      const rb = byIdx.get(i);
      if (!rb) {
        const [p] = await out.copyPages(src, [i]);
        if (dc.orient) p.setRotation(degrees((p.getRotation().angle + dc.orient) % 360));
        out.addPage(p);
        continue;
      }
      sk++;
      const jpg = await out.embedJpg(rb.bytes);
      const np = out.addPage([rb.pw, rb.ph]);
      np.drawImage(jpg, { x: 0, y: 0, width: rb.pw, height: rb.ph });
    }
    if (!kept) throw new Error('Tất cả các trang đều bị đánh dấu xoá.');
    return [{ name: `${baseName(f.name)}_da_chinh.pdf`, blob: pdfBlob(await out.save({ useObjectStreams: true })),
      note: `Đã xoay ${rot} trang, làm thẳng ${sk} trang, xoá ${total - kept} trang trắng. Tệp còn ${kept} trang.` }];
  },
});
