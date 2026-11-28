// Web Worker: giải mã ảnh trong PDF → thu nhỏ → mã hoá lại bằng MozJPEG (chạy song song nhiều worker)
import encode from '../lib/jsquash/jpeg/encode.js';

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
/** Bỏ bộ lọc dự đoán PNG (Predictor 10–15) */
function unpredict(data, colors, columns) {
  const bpp = colors, row = columns * colors, out = new Uint8Array(row * Math.floor(data.length / (row + 1)));
  let prev = new Uint8Array(row);
  for (let r = 0, i = 0; i * (row + 1) < data.length && r * row < out.length; r++, i++) {
    const ft = data[i * (row + 1)], line = data.subarray(i * (row + 1) + 1, (i + 1) * (row + 1));
    const cur = out.subarray(r * row, (r + 1) * row);
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return out;
}
function ascii85(src) {
  const s = new TextDecoder('latin1').decode(src).replace(/^<~|~>[\s\S]*$/g, '').replace(/\s+/g, '');
  const out = [];
  let tuple = 0, n = 0;
  for (const ch of s) {
    if (ch === 'z' && n === 0) { out.push(0, 0, 0, 0); continue; }
    const c = ch.charCodeAt(0) - 33;
    if (c < 0 || c > 84) continue;
    tuple = tuple * 85 + c; n++;
    if (n === 5) { out.push((tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255); tuple = 0; n = 0; }
  }
  if (n > 0) { for (let i = n; i < 5; i++) tuple = tuple * 85 + 84; for (let i = 0; i < n - 1; i++) out.push((tuple >>> (24 - 8 * i)) & 255); }
  return new Uint8Array(out);
}
function asciiHex(src) {
  const s = new TextDecoder('latin1').decode(src).replace(/>[\s\S]*$/, '').replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.ceil(s.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt((s.substr(i * 2, 2) + '0').slice(0, 2), 16);
  return out;
}
async function toBitmap(job) {
  for (const f of job.pre || []) job.bytes = f === '/ASCII85Decode' || f === '/A85' ? ascii85(job.bytes) : asciiHex(job.bytes);
  if (job.kind === 'dct') return createImageBitmap(new Blob([job.bytes], { type: 'image/jpeg' }));
  let raw = await inflate(job.bytes);
  if (job.predictor >= 10) raw = unpredict(raw, job.comps, job.w);
  const n = job.w * job.h;
  if (raw.length < n * job.comps) throw new Error('dữ liệu ảnh thiếu');
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    if (job.comps === 1) { const g = raw[i]; rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = g; }
    else { rgba[i * 4] = raw[i * 3]; rgba[i * 4 + 1] = raw[i * 3 + 1]; rgba[i * 4 + 2] = raw[i * 3 + 2]; }
    rgba[i * 4 + 3] = 255;
  }
  return createImageBitmap(new ImageData(rgba, job.w, job.h));
}

async function processImage(job) {
  const bmp = await toBitmap(job);
  const k = Math.min(1, job.maxDim / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));
  const oc = new OffscreenCanvas(w, hh);
  const g = oc.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, hh);
  bmp.close();
  const id = g.getImageData(0, 0, w, hh);
  const gray = job.comps === 1;
  const buf = await encode(id, { quality: job.quality, color_space: gray ? 1 : 3, progressive: true, optimize_coding: true });
  return { bytes: new Uint8Array(buf), w, h: hh, gray };
}

async function encodeRaw(job) {
  const id = new ImageData(new Uint8ClampedArray(job.rgba), job.w, job.h);
  const buf = await encode(id, { quality: job.quality, progressive: true, optimize_coding: true });
  return { bytes: new Uint8Array(buf) };
}

/* ---- Nắn phối cảnh ảnh chụp tài liệu ---- */
function solve(A, b) { // Gauss 8x8
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
function homography(from, to) { // ánh xạ 4 điểm from → to
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return [...solve(A, b), 1];
}
async function warp(job) {
  const bmp = job.bitmap, sw = bmp.width, sh = bmp.height;
  const src = new OffscreenCanvas(sw, sh).getContext('2d');
  src.drawImage(bmp, 0, 0); bmp.close();
  const sd = src.getImageData(0, 0, sw, sh).data;
  const q = job.quad.map(([x, y]) => [x * sw, y * sh]); // TL, TR, BR, BL
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(d(q[0], q[1]), d(q[3], q[2])), H = Math.max(d(q[0], q[3]), d(q[1], q[2]));
  const k = Math.min(1, job.maxDim / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
  const m = homography([[0, 0], [W, 0], [W, H], [0, H]], q);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const den = m[6] * x + m[7] * y + 1;
    const sx = (m[0] * x + m[1] * y + m[2]) / den, sy = (m[3] * x + m[4] * y + m[5]) / den;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, o = (y * W + x) * 4;
    if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue; }
    const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
    for (let c = 0; c < 3; c++) out[o + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
    out[o + 3] = 255;
  }
  if (job.enhance) { // chia cho nền ước lượng theo vùng → nền trắng đều, rồi tăng tương phản chữ
    const full = new OffscreenCanvas(W, H), fg = full.getContext('2d');
    fg.putImageData(new ImageData(out, W, H), 0, 0);
    const sw2 = Math.max(8, Math.round(W / 24)), sh2 = Math.max(8, Math.round(H / 24));
    const small = new OffscreenCanvas(sw2, sh2), sg = small.getContext('2d');
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(full, 0, 0, sw2, sh2);
    const blur = new OffscreenCanvas(W, H), bgx = blur.getContext('2d');
    bgx.filter = 'blur(6px)';
    bgx.imageSmoothingQuality = 'high';
    bgx.drawImage(small, 0, 0, W, H);
    const bgd = bgx.getImageData(0, 0, W, H).data;
    for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) {
      let v = (out[i + c] / Math.max(40, bgd[i + c])) * 255 * 1.06;
      v = (v - 70) * (255 / 185);
      out[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  const buf = await encode(new ImageData(out, W, H), { quality: 85, progressive: true, optimize_coding: true });
  return { bytes: new Uint8Array(buf), w: W, h: H };
}

self.onmessage = async (e) => {
  const { id, op } = e.data;
  try {
    const result = op === 'encodeRaw' ? await encodeRaw(e.data) : op === 'warp' ? await warp(e.data) : await processImage(e.data);
    self.postMessage({ id, ok: true, result }, [result.bytes.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
