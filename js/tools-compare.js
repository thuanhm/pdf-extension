'use strict';
/* ===== So sánh hai tài liệu =====
   Cách làm theo diff-pdf (vslavik/diff-pdf): kết xuất từng trang của hai tệp ra ảnh ở
   cùng độ phân giải rồi đối chiếu theo điểm ảnh. Không so sánh văn bản hay cấu trúc,
   nên mọi khác biệt nhìn thấy được đều phát hiện được, kể cả chữ ký, con dấu, bảng biểu.

   Hai ngưỡng bỏ qua sai khác, đặt tên theo diff-pdf:
   - Ngưỡng kênh màu (channel tolerance): lệch tới mức này vẫn coi là một màu.
   - Ngưỡng điểm ảnh mỗi trang (per-page pixel tolerance): số điểm lệch tối đa mà vẫn
     coi trang là giống nhau. */

const CMP_DPI = [['72', 'Thấp (72 DPI)'], ['110', 'Vừa (110 DPI)'], ['150', 'Cao (150 DPI)'], ['200', 'Rất cao (200 DPI)']];
const CMP_MODE = [
  ['overlay', 'Chồng màu'],
  ['gray', 'Làm xám phần giống nhau'],
  ['side', 'Đặt cạnh nhau'],
];

/** Vẽ một trang ra canvas trắng kích thước W×H; trang thiếu thì trả về nền trắng. */
async function cmpRender(doc, num, scale, W, H) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  if (doc && num >= 1 && num <= doc.numPages) {
    const src = await renderPage(doc, num, { scale });
    g.drawImage(src, 0, 0);
    src.width = src.height = 0;
  }
  const img = g.getImageData(0, 0, W, H);
  cv.width = cv.height = 0;
  return img;
}

/** Kích thước trang (điểm ảnh) ở độ phân giải đã chọn. */
async function cmpSize(doc, num, scale) {
  if (!doc || num < 1 || num > doc.numPages) return { w: 0, h: 0 };
  const vp = (await doc.getPage(num)).getViewport({ scale });
  return { w: Math.ceil(vp.width), h: Math.ceil(vp.height) };
}

/** Dựng canvas kết quả từ dữ liệu đã xử lý trong compare-worker. */
function cmpFinishCanvas(mode, W, H, r, mark) {
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d');
  if (mode === 'side') {
    const gap = Math.max(8, Math.round(W * 0.02));
    cv.width = W * 2 + gap; cv.height = H;
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    const ca = document.createElement('canvas'); ca.width = W; ca.height = H;
    ca.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.aBuf), W, H), 0, 0);
    const cb = document.createElement('canvas'); cb.width = W; cb.height = H;
    cb.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.bBuf), W, H), 0, 0);
    g.drawImage(ca, 0, 0);
    g.drawImage(cb, W + gap, 0);
    ca.width = ca.height = 0;
    cb.width = cb.height = 0;
    g.fillStyle = '#d8e3ec'; g.fillRect(W, 0, gap, H);
    if (mark && r.boxes.length) {
      g.strokeStyle = '#d71249'; g.lineWidth = Math.max(2, W / 500);
      r.boxes.forEach((b) => { g.strokeRect(b.x, b.y, b.w, b.h); g.strokeRect(W + gap + b.x, b.y, b.w, b.h); });
    }
    return cv;
  }
  cv.width = W; cv.height = H;
  g.putImageData(new ImageData(new Uint8ClampedArray(r.outBuf), W, H), 0, 0);
  if (mark && r.boxes.length) {
    g.strokeStyle = '#d71249'; g.lineWidth = Math.max(2, W / 500);
    r.boxes.forEach((b) => g.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4));
  }
  return cv;
}

const cmpBlob = (cv) => new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));

TOOLS.push({
  id: 'compare', group: 'basic', icon: 'compare', name: 'So sánh hai tài liệu',
  desc: 'Đối chiếu trực quan từng trang và đánh dấu lệch',
  accept: 'pdf', multiple: true, minFiles: 2, runLabel: 'So sánh',
  wide: true, noUploadPreview: true,

  init(ctx) {
    ctx.opts.append(
      ui.note('Tệp 1 là bản gốc, Tệp 2 là bản đối chiếu. Kéo thả để đổi vị trí hai tệp.'),
      ui.row(
        ui.field('Chế độ hiển thị', ui.radios('mode', CMP_MODE, 'overlay'),
          'Chồng màu: phần lệch hiện màu đỏ hoặc xanh. Đặt cạnh nhau: dễ đọc nội dung hơn.'),
        ui.field('Độ phân giải đối chiếu', ui.radios('dpi', CMP_DPI, '110'),
          'Càng cao càng bắt được khác biệt nhỏ, nhưng xử lý lâu hơn.')),
      ui.row(
        ui.field('Ngưỡng kênh màu', ui.num('chtol', 8, 0, 255),
          'Lệch màu tới mức này vẫn coi là giống nhau. Đặt 0 để so khớp tuyệt đối.'),
        ui.field('Ngưỡng điểm ảnh mỗi trang', ui.num('pxtol', 40, 0, 1000000),
          'Số điểm lệch tối đa mà vẫn coi trang là giống nhau. Giúp bỏ qua nhiễu khi scan.')),
      ui.row(
        ui.check('mark', 'Khoanh vùng khác biệt', true),
        ui.check('skipsame', 'Chỉ xuất các trang khác biệt', false)),
    );
  },

  async onFiles(ctx) {
    ctx.work.className = 'work cmp-out';
    ctx.work.innerHTML = '';
    if (ctx.files.length < 2) return;
    if (ctx.files.length > 2) toast('Chỉ so sánh hai tệp đầu tiên trong danh sách.', 'warn');
    const [a, b] = ctx.files;
    const [da, db] = await Promise.all([getPdfjs(a), getPdfjs(b)]);
    ctx.state.counts = [da.numPages, db.numPages];
    ctx.work.append(h('div', { class: 'cmp-pair' },
      h('div', { class: 'cmp-side' }, h('span', { class: 'cmp-tag a' }, 'Tệp 1 · bản gốc'),
        h('strong', { title: a.name }, a.name), h('span', { class: 'muted' }, `${da.numPages} trang`)),
      h('div', { class: 'cmp-side' }, h('span', { class: 'cmp-tag b' }, 'Tệp 2 · bản đối chiếu'),
        h('strong', { title: b.name }, b.name), h('span', { class: 'muted' }, `${db.numPages} trang`))));
    if (da.numPages !== db.numPages) {
      ctx.work.append(ui.note(`Số trang không bằng nhau (${da.numPages} và ${db.numPages}). `
        + 'Trang chỉ có ở một tệp sẽ được đối chiếu với một trang trắng và luôn bị tính là khác biệt.', 'warn'));
    }
  },

  async run(ctx) {
    const [fa, fb] = ctx.files;
    const mode = ctx.val('mode');
    const dpi = parseInt(ctx.val('dpi'), 10);
    const chTol = Math.max(0, Math.min(255, ctx.val('chtol') || 0));
    const pxTol = Math.max(0, ctx.val('pxtol') || 0);
    const mark = ctx.val('mark');
    const skipSame = ctx.val('skipsame');
    const scale = dpi / 72;

    const [da, db] = await Promise.all([getPdfjs(fa), getPdfjs(fb)]);
    const total = Math.max(da.numPages, db.numPages);
    const out = await PDFDocument.create();
    const report = [];
    let diffPages = 0;

    let done = 0;
    const results = await pMap([...Array(total).keys()], async (k) => {
      const i = k + 1;
      const [sa, sb] = await Promise.all([cmpSize(da, i, scale), cmpSize(db, i, scale)]);
      const W = Math.max(sa.w, sb.w, 1), H = Math.max(sa.h, sb.h, 1);
      const onlyIn = sa.w === 0 ? 2 : sb.w === 0 ? 1 : 0;
      const sizeDiff = !onlyIn && (sa.w !== sb.w || sa.h !== sb.h);

      const [A, B] = await Promise.all([cmpRender(da, i, scale, W, H), cmpRender(db, i, scale, W, H)]);
      const r = await comparePool().run(
        { aBuf: A.data.buffer, bBuf: B.data.buffer, W, H, chTol, pxTol, mode, mark, skipSame, onlyIn, sizeDiff },
        [A.data.buffer, B.data.buffer],
      );
      const rec = { page: i, changed: r.changed, count: r.count, onlyIn, sizeDiff, sa, sb };
      let imgBytes = null, pw = 0, ph = 0;
      if (!r.skipped) {
        const cv = cmpFinishCanvas(mode, W, H, r, mark && r.changed);
        pw = (cv.width / dpi) * 72; ph = (cv.height / dpi) * 72;
        imgBytes = new Uint8Array(await (await cmpBlob(cv)).arrayBuffer());
        cv.width = cv.height = 0;
      }
      ctx.progress(++done, total, `Đã đối chiếu ${done}/${total} trang…`);
      return { rec, imgBytes, pw, ph };
    }, Math.min(4, CORES));

    for (const item of results) {
      report.push(item.rec);
      if (item.rec.changed) diffPages++;
      if (!item.imgBytes) continue;
      const jpg = await out.embedJpg(item.imgBytes);
      const page = out.addPage([item.pw, item.ph]);
      page.drawImage(jpg, { x: 0, y: 0, width: item.pw, height: item.ph });
    }

    if (!out.getPageCount()) {
      const p = out.addPage([595, 842]);
      const font = await embedVNFont(out);
      p.drawText('Hai tài liệu giống nhau ở mọi trang.', { x: 56, y: 760, size: 13, font });
    }

    this.paintReport(ctx, report, { total, diffPages, dpi, chTol, pxTol });
    const name = `so-sanh_${safeName(baseName(fa.name))}_${safeName(baseName(fb.name))}.pdf`;
    const note = diffPages
      ? `Khác biệt ở ${diffPages}/${total} trang.`
      : `Hai tài liệu giống nhau ở cả ${total} trang (theo ngưỡng đã đặt).`;
    return [{ name, blob: pdfBlob(await out.save()), note }];
  },

  /** Bảng kết quả từng trang, hiển thị ngay trong vùng làm việc. */
  paintReport(ctx, report, sum) {
    const badge = (r) => {
      if (r.onlyIn) return h('span', { class: 'cmp-badge warn' }, `Chỉ có ở tệp ${r.onlyIn}`);
      if (r.sizeDiff) return h('span', { class: 'cmp-badge warn' }, 'Khác khổ trang');
      if (r.changed) return h('span', { class: 'cmp-badge diff' }, `${r.count.toLocaleString('vi-VN')} điểm lệch`);
      return h('span', { class: 'cmp-badge same' }, 'Giống nhau');
    };
    ctx.work.innerHTML = '';
    ctx.work.className = 'work cmp-out';
    ctx.work.append(
      h('div', { class: 'cmp-sum' },
        h('strong', null, sum.diffPages ? `Khác biệt ở ${sum.diffPages}/${sum.total} trang` : 'Không có khác biệt'),
        h('span', { class: 'muted' }, `Đối chiếu ở ${sum.dpi} DPI · ngưỡng kênh màu ${sum.chTol} · ngưỡng ${sum.pxTol} điểm/trang`)),
      h('div', { class: 'cmp-rows' }, report.map((r) =>
        h('div', { class: 'cmp-row' + (r.changed ? ' on' : '') },
          h('span', { class: 'cmp-pg' }, `Trang ${r.page}`), badge(r)))));
  },
});
