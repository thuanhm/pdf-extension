'use strict';
/* ===== Cầu nối tới các engine WebAssembly (nạp lười, chỉ khi cần) =====
 * qpdf (pdfstudio)      – Apache-2.0 : nén không mất dữ liệu, mật khẩu, sửa tệp hỏng
 * PDFium (EmbedPDF)     – MIT/Apache : xoá vĩnh viễn nội dung (redaction)
 * MozJPEG (jSquash)     – Apache-2.0 : nén lại ảnh trong PDF, chạy song song trong Web Worker
 * Tesseract.js + vie    – Apache-2.0 : nhận dạng chữ tiếng Việt (OCR)
 */
const absUrl = (p) => new URL(p, location.href).href;

/* ---------- qpdf ---------- */
let _qpdf = null;
function qpdf() {
  if (!_qpdf) {
    _qpdf = import(absUrl('lib/pdfstudio/index.js'))
      .then((m) => m.createPdfToolkit({ wasmUrl: absUrl('lib/pdfstudio/wasm/qpdf.wasm') }))
      .catch((e) => { _qpdf = null; throw e; });
  }
  return _qpdf;
}
async function qpdfRepair(bytes) { return (await qpdf()).repair(bytes); }
async function qpdfCompress(bytes) { return (await qpdf()).compress(bytes, { compressionLevel: 9, objectStreams: true }); }

/* ---------- PDFium ---------- */
let _pdfium = null;
function pdfium() {
  if (!_pdfium) {
    _pdfium = (async () => {
      const m = await import(absUrl('lib/pdfium/index.browser.js'));
      const wasmBinary = await (await fetch(absUrl('lib/pdfium/pdfium.wasm'))).arrayBuffer();
      const P = await m.init({ wasmBinary });
      P.PDFiumExt_Init();
      return P;
    })().catch((e) => { _pdfium = null; throw e; });
  }
  return _pdfium;
}
/**
 * Xoá vĩnh viễn nội dung trong các vùng (toạ độ PDF: left, top, right, bottom).
 * mode 'all'  : xoá chữ + ảnh + hình vẽ nằm trong vùng (che thông tin)
 * mode 'text' : chỉ xoá chữ (dùng khi sửa chữ để giữ nền)
 * regions: [{ page, rects: [[l,t,r,b], ...] }]
 */
async function pdfiumRedact(bytes, regions, mode = 'all') {
  const P = await pdfium();
  const M = P.pdfium;
  const malloc = (n) => M.wasmExports.malloc(n), free = (p) => M.wasmExports.free(p);
  const src = malloc(bytes.length);
  M.HEAPU8.set(bytes, src);
  const doc = P.FPDF_LoadMemDocument(src, bytes.length, '');
  if (!doc) { free(src); throw new Error('PDFium không mở được tệp.'); }
  let changed = 0;
  try {
    for (const reg of regions) {
      if (!reg.rects.length) continue;
      const page = P.FPDF_LoadPage(doc, reg.page);
      if (!page) continue;
      if (mode === 'text') {
        const ptr = malloc(32 * reg.rects.length);
        const f = new Float32Array(M.HEAPU8.buffer, ptr, 8 * reg.rects.length);
        reg.rects.forEach(([l, t, r, b], i) => f.set([l, t, r, t, r, b, l, b], i * 8));
        if (P.EPDFText_RedactInQuads(page, ptr, reg.rects.length, true, false)) { P.FPDFPage_GenerateContent(page); changed++; }
        free(ptr);
      } else {
        const rp = malloc(16);
        for (const rc of reg.rects) {
          const annot = P.FPDFPage_CreateAnnot(page, 28); // FPDF_ANNOT_REDACT
          new Float32Array(M.HEAPU8.buffer, rp, 4).set(rc);
          P.FPDFAnnot_SetRect(annot, rp);
          P.FPDFPage_CloseAnnot(annot);
        }
        free(rp);
        if (P.EPDFPage_ApplyRedactions(page)) { P.FPDFPage_GenerateContent(page); changed++; }
      }
      P.FPDF_ClosePage(page);
    }
    const w = P.PDFiumExt_OpenFileWriter();
    P.PDFiumExt_SaveAsCopy(doc, w);
    const n = P.PDFiumExt_GetFileWriterSize(w);
    const dp = malloc(n);
    P.PDFiumExt_GetFileWriterData(w, dp, n);
    const out = M.HEAPU8.slice(dp, dp + n);
    free(dp);
    P.PDFiumExt_CloseFileWriter(w);
    return { bytes: out, changed };
  } finally {
    P.FPDF_CloseDocument(doc);
    free(src);
  }
}

/**
 * Tìm chữ theo biểu thức chính quy, trả về hộp bao chính xác từng cụm ký tự (toạ độ PDF).
 * → [{ page, text, rects: [[l, t, r, b], ...] }]
 */
async function pdfiumFindText(bytes, re, check) {
  const P = await pdfium();
  const M = P.pdfium;
  const malloc = (n) => M.wasmExports.malloc(n), free = (p) => M.wasmExports.free(p);
  const src = malloc(bytes.length);
  M.HEAPU8.set(bytes, src);
  const doc = P.FPDF_LoadMemDocument(src, bytes.length, '');
  const out = [];
  const box = malloc(32);
  try {
    const np = P.FPDF_GetPageCount(doc);
    for (let pi = 0; pi < np; pi++) {
      const page = P.FPDF_LoadPage(doc, pi);
      const tp = P.FPDFText_LoadPage(page);
      const n = P.FPDFText_CountChars(tp);
      if (n > 0) {
        const buf = malloc((n + 1) * 2);
        P.FPDFText_GetText(tp, 0, n, buf);
        const text = String.fromCharCode(...new Uint16Array(M.HEAPU8.buffer, buf, n));
        free(buf);
        for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
          if (check && !check(m[0])) continue;
          const rects = [];
          let cur = null;
          for (let ci = m.index; ci < m.index + m[0].length; ci++) {
            if (!P.FPDFText_GetCharBox(tp, ci, box, box + 8, box + 16, box + 24)) continue;
            const [l, r, b, t] = new Float64Array(M.HEAPU8.buffer, box, 4);
            if (r - l <= 0 && t - b <= 0) continue;
            if (cur && Math.abs(cur[3] - b) < (t - b) * 0.6 && l >= cur[0] - 1) { cur[0] = Math.min(cur[0], l); cur[1] = Math.max(cur[1], t); cur[2] = Math.max(cur[2], r); cur[3] = Math.min(cur[3], b); }
            else { cur = [l, t, r, b]; rects.push(cur); }
          }
          if (rects.length) out.push({ page: pi, text: m[0], rects });
        }
      }
      P.FPDFText_ClosePage(tp);
      P.FPDF_ClosePage(page);
    }
  } finally {
    free(box);
    P.FPDF_CloseDocument(doc);
    free(src);
  }
  return out;
}

/* ---------- Bể Web Worker dùng chung (tự thu hồi sau khi nhàn rỗi) ---------- */
class WorkerPool {
  constructor(url, size, type, idleMs = 60000) {
    this.url = url; this.size = size; this.type = type; this.idleMs = idleMs;
    this.workers = []; this.idle = []; this.queue = []; this.jobs = new Map(); this.activeJob = new Map();
    this.seq = 0; this._timer = null;
  }
  _cancelIdle() { if (this._timer) { clearTimeout(this._timer); this._timer = null; } }
  _scheduleIdle() {
    if (!this.idleMs || this.jobs.size || this.queue.length) return;
    this._cancelIdle();
    this._timer = setTimeout(() => this.terminate(), this.idleMs);
  }
  terminate() {
    this._cancelIdle();
    for (const w of this.workers) { try { w.terminate(); } catch {} }
    this.workers.length = 0;
    this.idle.length = 0;
    this.activeJob.clear();
  }
  _spawn() {
    const w = new Worker(absUrl(this.url), this.type ? { type: this.type } : undefined);
    w.onmessage = (e) => {
      const { id, ok, result, error } = e.data;
      const j = this.jobs.get(id);
      this.jobs.delete(id);
      this.activeJob.delete(w);
      if (j) ok ? j.res(result) : j.rej(new Error(error));
      this._release(w);
    };
    w.onerror = (e) => {
      console.error('worker error', e.message);
      const jid = this.activeJob.get(w);
      this.activeJob.delete(w);
      if (jid != null) {
        const j = this.jobs.get(jid);
        this.jobs.delete(jid);
        if (j) j.rej(new Error(e.message || 'Lỗi Web Worker'));
      }
      const idx = this.workers.indexOf(w);
      if (idx >= 0) this.workers.splice(idx, 1);
      try { w.terminate(); } catch {}
      const next = this.queue.shift();
      if (next) this._send(this._spawn(), next);
      else this._scheduleIdle();
    };
    this.workers.push(w);
    return w;
  }
  _release(w) {
    const next = this.queue.shift();
    if (next) this._send(w, next);
    else { this.idle.push(w); this._scheduleIdle(); }
  }
  _send(w, job) {
    this._cancelIdle();
    this.jobs.set(job.id, job);
    this.activeJob.set(w, job.id);
    w.postMessage({ id: job.id, ...job.msg }, job.transfer || []);
  }
  run(msg, transfer) {
    this._cancelIdle();
    return new Promise((res, rej) => {
      const job = { id: ++this.seq, msg, transfer, res, rej };
      let w = this.idle.pop();
      if (!w && this.workers.length < this.size) w = this._spawn();
      if (w) this._send(w, job); else this.queue.push(job);
    });
  }
}
let _imgPool = null, _scanPool = null, _cmpPool = null;
const imgPool = () => (_imgPool ||= new WorkerPool('js/img-worker.mjs', Math.max(2, CORES - 1), 'module'));
const scanPool = () => (_scanPool ||= new WorkerPool('js/scan-worker.js', Math.max(2, CORES - 1)));
const comparePool = () => (_cmpPool ||= new WorkerPool('js/compare-worker.js', Math.max(2, Math.min(4, CORES - 1))));

/* ---------- OCR tiếng Việt (nạp lười & tự giải phóng RAM sau 90 giây nhàn rỗi) ---------- */
let _ocr = null, _ocrActive = 0, _ocrIdleTimer = null;
function _touchOcrIdle() {
  if (_ocrIdleTimer) { clearTimeout(_ocrIdleTimer); _ocrIdleTimer = null; }
  if (_ocrActive > 0 || !_ocr) return;
  _ocrIdleTimer = setTimeout(async () => {
    if (_ocrActive > 0 || !_ocr) return;
    const p = _ocr;
    _ocr = null;
    try { const sched = await p; await sched.terminate(); } catch {}
  }, 90000);
}
function ocrScheduler(onStatus) {
  if (_ocrIdleTimer) { clearTimeout(_ocrIdleTimer); _ocrIdleTimer = null; }
  if (!_ocr) {
    _ocr = (async () => {
      if (typeof Tesseract === 'undefined') await loadScript('lib/tesseract/tesseract.min.js');
      const n = Math.max(1, Math.min(3, CORES - 1));
      const sched = Tesseract.createScheduler();
      for (let i = 0; i < n; i++) {
        onStatus && onStatus(`Đang nạp bộ nhận dạng chữ tiếng Việt (${i + 1}/${n})…`);
        const w = await Tesseract.createWorker('vie', 1, {
          workerPath: absUrl('lib/tesseract/worker.min.js'),
          corePath: absUrl('lib/tesseract/tesseract-core-simd-lstm.wasm.js'),
          langPath: absUrl('lib/tesseract/lang'),
          workerBlobURL: false,
          gzip: true,
        });
        await w.setParameters({ preserve_interword_spaces: '1' });
        sched.addWorker(w);
      }
      return sched;
    })().catch((e) => { _ocr = null; throw e; });
  }
  return _ocr;
}
/** OCR trực tiếp một canvas đã dựng sẵn (hỗ trợ ảnh đã xoay/làm thẳng/xoá đường kẻ) */
async function ocrCanvas(canvas, { dpi = 240, onStatus } = {}) {
  _ocrActive++;
  try {
    const sched = await ocrScheduler(onStatus);
    const { data } = await sched.addJob('recognize', canvas, {}, { blocks: true, text: true });
    const k = 72 / dpi;
    const lines = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      const words = (l.words || []).filter((w) => w.text && w.text.trim()).map((w) => ({
        text: w.text, conf: w.confidence, x: w.bbox.x0 * k, y: w.bbox.y0 * k, w: (w.bbox.x1 - w.bbox.x0) * k, h: (w.bbox.y1 - w.bbox.y0) * k,
      }));
      if (!words.length) continue;
      lines.push({ text: words.map((w) => w.text).join(' '), conf: l.confidence, x: l.bbox.x0 * k, y: l.bbox.y0 * k,
        w: (l.bbox.x1 - l.bbox.x0) * k, h: (l.bbox.y1 - l.bbox.y0) * k, words });
    }
    return { lines, conf: data.confidence, text: data.text || '' };
  } finally {
    _ocrActive--;
    _touchOcrIdle();
  }
}

/**
 * OCR một trang PDF. Trả về các dòng theo toạ độ "nhìn thấy" (pt, gốc trên-trái):
 * [{ text, conf, x, y, w, h, words: [{ text, conf, x, y, w, h }] }]
 */
async function ocrPdfPage(pjs, num, { dpi = 300, rotate = 0, band = 0, onStatus } = {}) {
  _ocrActive++;
  let c = null;
  try {
    const sched = await ocrScheduler(onStatus);
    c = await renderPage(pjs, num, { scale: dpi / 72 });
    if (rotate) {
      const r = h('canvas', { width: rotate % 180 ? c.height : c.width, height: rotate % 180 ? c.width : c.height });
      const g = r.getContext('2d');
      g.translate(r.width / 2, r.height / 2); g.rotate((rotate * Math.PI) / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
      c.width = c.height = 0; c = r;
    }
    if (band > 0 && band < 1) { // chỉ đọc dải giữa trang (dùng khi xác minh hướng – nhanh hơn)
      const hh2 = Math.round(c.height * band), y0 = Math.round((c.height - hh2) / 2);
      const b = h('canvas', { width: c.width, height: hh2 });
      b.getContext('2d').drawImage(c, 0, y0, c.width, hh2, 0, 0, c.width, hh2);
      c.width = c.height = 0; c = b;
    }
    const { data } = await sched.addJob('recognize', c, {}, { blocks: true, text: true });
    c.width = c.height = 0; c = null;
    const k = 72 / dpi;
    const lines = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      const words = (l.words || []).filter((w) => w.text && w.text.trim()).map((w) => ({
        text: w.text, conf: w.confidence, x: w.bbox.x0 * k, y: w.bbox.y0 * k, w: (w.bbox.x1 - w.bbox.x0) * k, h: (w.bbox.y1 - w.bbox.y0) * k,
      }));
      if (!words.length) continue;
      lines.push({ text: words.map((w) => w.text).join(' '), conf: l.confidence, x: l.bbox.x0 * k, y: l.bbox.y0 * k,
        w: (l.bbox.x1 - l.bbox.x0) * k, h: (l.bbox.y1 - l.bbox.y0) * k, words });
    }
    return { lines, conf: data.confidence, text: data.text || '' };
  } finally {
    if (c) c.width = c.height = 0;
    _ocrActive--;
    _touchOcrIdle();
  }
}
