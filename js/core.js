'use strict';
/* ===== Bộ công cụ PDF – tiện ích dùng chung (chạy hoàn toàn trong trình duyệt) ===== */
const { PDFDocument, degrees, rgb, LineCapStyle, BlendMode } = PDFLib;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdfjs/pdf.worker.min.mjs';
const PDFJS_OPTS = {
  isEvalSupported: false,
  wasmUrl: 'lib/pdfjs/wasm/',
  standardFontDataUrl: 'lib/pdfjs/standard_fonts/',
  cMapUrl: 'lib/pdfjs/cmaps/',
  cMapPacked: true,
  iccUrl: 'lib/pdfjs/iccs/',
};

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const baseName = (n) => n.replace(/\.[^.]+$/, '');
const safeName = (n) => (n || 'tai_lieu').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'tai_lieu';
const vnNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
const DPR = Math.min(window.devicePixelRatio || 1, 2);

/** Nạp lười script thư viện ngoài (có cache theo URL) */
const _scriptCache = new Map();
function loadScript(src) {
  if (!_scriptCache.has(src)) {
    _scriptCache.set(src, new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => res();
      s.onerror = () => { _scriptCache.delete(src); rej(new Error('Không nạp được thư viện: ' + src)); };
      document.head.append(s);
    }));
  }
  return _scriptCache.get(src);
}

/** Gộp các sự kiện tần suất cao (slider, input) về tối đa 1 lần mỗi khung hình */
function rafThrottle(fn) {
  let id = 0, lastArgs = null;
  return (...args) => {
    lastArgs = args;
    if (id) return;
    id = requestAnimationFrame(() => { id = 0; fn(...lastArgs); });
  };
}

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1048576).toFixed(2) + ' MB';
}
async function readBytes(file) { return new Uint8Array(await file.arrayBuffer()); }
const pdfBlob = (bytes) => new Blob([bytes], { type: 'application/pdf' });

function hexToRgb(hex) {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/* ---- pdf-lib ---- */
async function loadPdfLib(bytes) {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypt|password/i.test(e.message)) throw new Error('Tệp PDF đang được bảo vệ (mật khẩu/mã hoá). Hãy dùng công cụ “Mật khẩu PDF” để mở khoá trước.');
    // tệp hỏng cấu trúc → thử sửa bằng qpdf rồi đọc lại
    try {
      const fixed = await qpdfRepair(bytes);
      return await PDFDocument.load(fixed, { updateMetadata: false });
    } catch (e2) {
      throw new Error('Không đọc được tệp PDF (tệp có thể bị hỏng): ' + e.message);
    }
  }
}
async function loadFilePdf(file) { return loadPdfLib(await readBytes(file)); }

let _fontBytes = null;
async function embedVNFont(pdfDoc) {
  if (typeof fontkit === 'undefined') await loadScript('lib/fontkit.umd.min.js');
  pdfDoc.registerFontkit(fontkit.create ? fontkit : fontkit.default);
  if (!_fontBytes) _fontBytes = await (await fetch('fonts/DejaVuSans.ttf')).arrayBuffer();
  return pdfDoc.embedFont(_fontBytes, { subset: true });
}

/** Hình học trang: chuyển toạ độ "nhìn thấy" (gốc trên-trái, đơn vị pt) sang toạ độ PDF có tính /Rotate */
function pageGeom(page) {
  const box = page.getCropBox();
  const R = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  const W = box.width, H = box.height;
  return { box, R, W, H, vw: R % 180 ? H : W, vh: R % 180 ? W : H };
}
function v2p(g, vx, vy) {
  let x, y;
  switch (g.R) {
    case 90: x = vy; y = vx; break;
    case 180: x = g.W - vx; y = vy; break;
    case 270: x = g.W - vy; y = g.H - vx; break;
    default: x = vx; y = g.H - vy;
  }
  return { x: x + g.box.x, y: y + g.box.y };
}

/* ---- pdf.js ---- */
const _pdfjsCache = new WeakMap();
function getPdfjs(file) {
  if (!_pdfjsCache.has(file)) {
    const p = readBytes(file).then((bytes) =>
      pdfjsLib.getDocument({ data: bytes, ...PDFJS_OPTS }).promise
    ).catch((e) => {
      _pdfjsCache.delete(file);
      if (e && e.name === 'PasswordException') throw new Error('Tệp PDF có mật khẩu nên không xem được.');
      throw new Error('Không đọc được tệp PDF: ' + (e.message || e));
    });
    _pdfjsCache.set(file, p);
  }
  return _pdfjsCache.get(file);
}
async function pdfjsFromBytes(bytes) {
  return pdfjsLib.getDocument({ data: bytes.slice ? bytes.slice() : bytes, ...PDFJS_OPTS }).promise;
}
async function renderPage(doc, num, { scale, maxWidth } = {}) {
  const page = await doc.getPage(num);
  const vp1 = page.getViewport({ scale: 1 });
  const s = scale ?? (maxWidth ? maxWidth / vp1.width : 1);
  const vp = page.getViewport({ scale: s });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(vp.width));
  c.height = Math.max(1, Math.ceil(vp.height));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  return c;
}
const canvasToBlob = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q));

/* ---- Phạm vi trang: "1-3, 5, 8-" ---- */
function parseRanges(str, total) {
  const groups = [];
  for (const part of String(str).split(/[,;]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/);
    let a, b;
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : total; }
    else if (/^\d+$/.test(part)) { a = b = +part; }
    else throw new Error(`Phạm vi trang "${part}" không hợp lệ. Ví dụ đúng: 1-3, 5, 8-10`);
    if (a < 1 || b > total || a > b) throw new Error(`Phạm vi "${part}" vượt quá số trang (1–${total}).`);
    const arr = [];
    for (let i = a; i <= b; i++) arr.push(i);
    groups.push({ label: a === b ? `${a}` : `${a}-${b}`, pages: arr });
  }
  return groups;
}
/** Tập trang (0-based). Bỏ trống = tất cả */
function pageSet(str, total) {
  if (!String(str || '').trim()) return new Set([...Array(total).keys()]);
  const s = new Set();
  parseRanges(str, total).forEach((g) => g.pages.forEach((p) => s.add(p - 1)));
  return s;
}

/* ---- Tải về ---- */
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function zipOutputs(outputs) {
  if (typeof JSZip === 'undefined') await loadScript('lib/jszip.min.js');
  const zip = new JSZip();
  const used = new Set();
  for (const o of outputs) {
    let n = o.name, i = 1;
    while (used.has(n)) n = baseName(o.name) + `_${++i}` + (o.name.match(/\.[^.]+$/) || [''])[0];
    used.add(n);
    zip.file(n, o.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}

/* ---- Lưu trữ cục bộ (chữ ký) ---- */
const store = {
  async get(key, def) {
    try {
      if (window.chrome?.storage?.local) {
        const r = await chrome.storage.local.get(key);
        return r[key] ?? def;
      }
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : def;
    } catch { return def; }
  },
  async set(key, val) {
    try {
      if (window.chrome?.storage?.local) return chrome.storage.local.set({ [key]: val });
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  },
};

/* ---- Ảnh ---- */
function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Không đọc được ảnh.'));
    img.src = src;
  });
}
function readDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}
function dataURLToBytes(d) {
  const b = atob(d.split(',')[1]);
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
/** Cắt sát vùng có nội dung của canvas trong suốt */
function trimCanvas(c, pad = 6) {
  const ctx = c.getContext('2d');
  const { width: w, height: hh } = c;
  const d = ctx.getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hh - 1, y1 + pad);
  const out = h('canvas', { width: x1 - x0 + 1, height: y1 - y0 + 1 });
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/* ---- Thông báo ---- */
function toast(msg, type = 'info') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + type }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

/* ---- Thành phần form tuỳ chọn ---- */
const ui = {
  field(label, control, hint) {
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('small', { class: 'hint' }, hint) : null);
  },
  radios(name, items, value, onchange) {
    return h('div', { class: 'seg' }, items.map(([v, label]) =>
      h('label', { class: 'seg-item' },
        h('input', { type: 'radio', name, value: v, checked: v === value, onchange }),
        h('span', null, label))));
  },
  text(name, value = '', ph = '', attrs = {}) { return h('input', { type: 'text', name, value, placeholder: ph, ...attrs }); },
  num(name, value, min, max, step = 1) { return h('input', { type: 'number', name, min, max, step, value }); },
  color(name, value) { return h('input', { type: 'color', name, value }); },
  check(name, label, checked) {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', name, checked }), h('span', null, label));
  },
  select(name, items, value) {
    return h('select', { name }, items.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  },
  range(name, value, min, max, step, fmt = (v) => v) {
    const out = h('output', null, fmt(value));
    const inp = h('input', { type: 'range', name, min, max, step, value, oninput: () => (out.textContent = fmt(inp.value)) });
    return h('div', { class: 'range' }, inp, out);
  },
  row(...els) { return h('div', { class: 'row' }, els); },
  note(text, type = '') { return h('div', { class: 'note ' + type }, text); },
};
function formVal(root, name) {
  const els = $$(`[name="${name}"]`, root);
  if (!els.length) return undefined;
  const el = els[0];
  if (el.type === 'radio') return (els.find((e) => e.checked) || {}).value;
  if (el.type === 'checkbox') return el.checked;
  if (el.type === 'number' || el.type === 'range') return parseFloat(el.value);
  return el.value;
}

/* ---- Lưới ảnh thu nhỏ (render lười & tự thu hồi canvas ngoài vùng nhìn) ---- */
function lazyRender(items, renderFn, rootOrOpts) {
  const opts = rootOrOpts && !(rootOrOpts instanceof Element) ? rootOrOpts : { root: rootOrOpts || null };
  const evictFn = opts.evictFn || null;
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (e.isIntersecting) {
        if (!evictFn) io.unobserve(e.target);
        renderFn(e.target);
      } else if (evictFn) {
        evictFn(e.target);
      }
    }
  }, { root: opts.root || null, rootMargin: opts.rootMargin || '400px' });
  items.forEach((el) => io.observe(el));
  return io;
}

/** Chạy hàm bất đồng bộ cho từng phần tử với tối đa `limit` việc song song */
async function pMap(items, fn, limit = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1))) {
  const out = new Array(items.length);
  let next = 0;
  const run = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}
const CORES = Math.max(2, Math.min(8, navigator.hardwareConcurrency || 4));

/** Hiển thị toàn bộ trang PDF theo chiều dọc để thao tác (ghi chú, ký, sửa chữ) */
async function buildPageStack(container, file, { maxWidth = 860, onPage } = {}) {
  if (container._lazyIO) { container._lazyIO.disconnect(); container._lazyIO = null; }
  const doc = await getPdfjs(file);
  container.innerHTML = '';
  const width = Math.min(maxWidth, Math.max(320, (container.clientWidth || maxWidth) - 8));
  const pdfPages = await pMap([...Array(doc.numPages).keys()], (k) => doc.getPage(k + 1), Math.min(8, CORES * 2));
  const pages = [];
  const byWrap = new Map();
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = pdfPages[i - 1];
    const vp1 = pg.getViewport({ scale: 1 });
    const scale = width / vp1.width;
    const vp = pg.getViewport({ scale });
    const wrap = h('div', { class: 'pg', style: { width: vp.width + 'px', height: vp.height + 'px' } },
      h('div', { class: 'pg-num' }, `Trang ${i}/${doc.numPages}`));
    frag.append(wrap);
    const info = { index: i - 1, num: i, wrap, page: pg, vp, scale, w: vp.width, h: vp.height, _seq: 0, _canvas: null };
    pages.push(info);
    byWrap.set(wrap, info);
    onPage && onPage(info);
  }
  container.append(frag);
  const io = lazyRender(pages.map((p) => p.wrap), async (wrap) => {
    const p = byWrap.get(wrap);
    if (!p || p._canvas) return;
    const seq = ++p._seq;
    const vp = p.page.getViewport({ scale: p.scale * DPR });
    const c = h('canvas', { class: 'pg-canvas', width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    p._canvas = c;
    wrap.prepend(c);
    try {
      await p.page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    } catch {}
    if (p._seq !== seq) { c.width = c.height = 0; c.remove(); }
  }, {
    rootMargin: '1200px 0px',
    evictFn: (wrap) => {
      const p = byWrap.get(wrap);
      if (!p || !p._canvas) return;
      p._seq++;
      p._canvas.width = p._canvas.height = 0;
      p._canvas.remove();
      p._canvas = null;
    },
  });
  container._lazyIO = io;
  return { doc, pages, io };
}

/** Lưới thumbnail cho từng trang của 1 tệp */
async function buildThumbs(container, file, { width = 150, decorate, root = null } = {}) {
  if (container._lazyIO) { container._lazyIO.disconnect(); container._lazyIO = null; }
  const doc = await getPdfjs(file);
  container.innerHTML = '';
  const cells = [];
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= doc.numPages; i++) {
    const holder = h('div', { class: 'th-img' });
    const cell = h('div', { class: 'th', 'data-i': i - 1 }, holder, h('div', { class: 'th-cap' }, `Trang ${i}`));
    frag.append(cell);
    cells.push(cell);
    decorate && decorate(cell, i - 1);
  }
  container.append(frag);
  const seqs = new WeakMap();
  const io = lazyRender(cells, async (cell) => {
    const holder = $('.th-img', cell);
    if (!holder || holder._canvas) return;
    const seq = (seqs.get(cell) || 0) + 1;
    seqs.set(cell, seq);
    const i = +cell.dataset.i;
    const c = await renderPage(doc, i + 1, { maxWidth: width * DPR });
    if (seqs.get(cell) !== seq || !cell.isConnected) { c.width = c.height = 0; return; }
    c.style.width = '100%';
    holder.style.aspectRatio = `${c.width} / ${c.height}`;
    holder._canvas = c;
    holder.append(c);
  }, {
    root,
    rootMargin: '800px 0px',
    evictFn: (cell) => {
      const holder = $('.th-img', cell);
      if (!holder || !holder._canvas) return;
      seqs.set(cell, (seqs.get(cell) || 0) + 1);
      holder._canvas.width = holder._canvas.height = 0;
      holder._canvas.remove();
      holder._canvas = null;
    },
  });
  container._lazyIO = io;
  return { doc, cells, io };
}

/* ---- Biểu tượng ---- */
const ICON_PATHS = {
  merge: '<path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><path d="M12 8v8M8 12h8"/>',
  split: '<rect x="5" y="3" width="14" height="7" rx="1.5"/><rect x="5" y="14" width="14" height="7" rx="1.5"/><path d="M2 12h2M7 12h2M11 12h2M15 12h2M20 12h2"/>',
  compress: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  blank: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9.5 13.5l5 5M14.5 13.5l-5 5"/>',
  rename: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  watermark: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
  edit: '<path d="M4 7V5h11v2M9.5 5v14M7 19h5"/><path d="M18 10v11M16 10h4M16 21h4"/>',
  pages: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="15" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/>',
  sign: '<path d="M3 17c3-1 4-6 6-6s-1 7 2 7 3-4 5-4 2 3 5 3"/><path d="M3 21h18"/>',
  toimg: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  tooffice: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M7.5 12.5l1.5 5 2.5-4 2.5 4 1.5-5"/>',
  img2pdf: '<rect x="3" y="4" width="13" height="13" rx="2"/><path d="M3 14l4-4 4 4"/><path d="M19 8h2v13H8v-2"/>',
  auto: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 16.5l2.5-2.5 2 2 3.5-4"/><path d="M18.5 2.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path d="M12 15v2"/>',
  redact: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10" stroke-width="3.2"/><path d="M7 15h6"/>',
  ocr: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  compare: '<rect x="2.5" y="4" width="8" height="16" rx="1.5"/><rect x="13.5" y="4" width="8" height="16" rx="1.5"/><path d="M12 2.5v19"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  rotl: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  rotr: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  marker: '<path d="M9 15l-4 5h6l1-2"/><path d="M8 13l7-9 5 4-7 9z"/>',
  type: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  square: '<rect x="4" y="5" width="16" height="14" rx="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  star: '<polygon points="12 2.5 14.9 8.4 21.4 9.3 16.7 13.9 17.8 20.4 12 17.3 6.2 20.4 7.3 13.9 2.6 9.3 9.1 8.4 12 2.5"/>',
  forward: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  duplex: '<rect x="3" y="3" width="9" height="12" rx="1.5"/><rect x="12" y="9" width="9" height="12" rx="1.5"/><path d="M15 5h4l-1.5-2M5 19h4l-1.5 2"/>',
  pagenum: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8.5 16.5h7M10 13.5h4"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  clean: '<path d="M12 3l1.8 3.8L18 8.5l-3 2.9.7 4.1L12 13.6 8.3 15.5 9 11.4 6 8.5l4.2-1.7z"/><path d="M5 19h14M8 22h8"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
};
function icon(name, cls = 'ico') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', cls);
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = ICON_PATHS[name] || ICON_PATHS.file;
  return s;
}
function iconBtn(name, title, onclick, cls = '') {
  return h('button', { type: 'button', class: 'ibtn ' + cls, title, 'aria-label': title, onclick }, icon(name));
}
