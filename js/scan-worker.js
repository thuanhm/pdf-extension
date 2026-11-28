'use strict';
// Web Worker: phân tích ảnh trang scan (tỉ lệ mực, hướng chữ, góc nghiêng) – chạy song song
function analyzePixels(d, W, H, res, chars, dirs) {
  const gray = new Uint8Array(W * H);
  const hist = new Uint32Array(256);
  for (let i = 0, k = 0; i < gray.length; i++, k += 4) {
    const g = (d[k] * 77 + d[k + 1] * 150 + d[k + 2] * 29) >> 8;
    gray[i] = g; hist[g]++;
  }
  // tỉ lệ mực (cùng cách đo với công cụ Xoá trang trắng, bỏ lề 4%)
  {
    const mx = Math.floor(W * 0.04), my = Math.floor(H * 0.04);
    let ink = 0, tot = 0;
    for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) { tot++; if (gray[y * W + x] < 200) ink++; }
    res.ink = ink / tot;
  }
  if (chars >= 20) {
    res.hasText = true; res.method = 'text';
    res.orient = +Object.keys(dirs).reduce((a, b) => (dirs[b] > dirs[a] ? b : a));
    return res;
  }
  if (res.ink < 0.002) return res;

  // ngưỡng Otsu (giới hạn ≤ 190 để không bắt nền xám)
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = gray.length - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  thr = Math.min(thr, 190);
  // điểm mực (bỏ lề 3% để tránh viền đen của máy scan), lấy mẫu tối đa ~60k điểm
  const mx = Math.floor(W * 0.03), my = Math.floor(H * 0.03);
  let cnt = 0;
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) if (gray[y * W + x] < thr) cnt++;
  const step = Math.max(1, Math.ceil(cnt / 60000));
  const xs = [], ys = [];
  let q = 0;
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) if (gray[y * W + x] < thr && (q++ % step === 0)) { xs.push(x); ys.push(y); }
  const n = xs.length;
  if (n < 300) return res;

  const rot90 = (k) => { // xoay toạ độ điểm k×90° theo chiều kim đồng hồ
    const X = new Float32Array(n), Y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = xs[i], y = ys[i];
      if (k === 0) { X[i] = x; Y[i] = y; } else if (k === 1) { X[i] = H - 1 - y; Y[i] = x; }
      else if (k === 2) { X[i] = W - 1 - x; Y[i] = H - 1 - y; } else { X[i] = y; Y[i] = W - 1 - x; }
    }
    return [X, Y];
  };
  const D = Math.ceil(Math.hypot(W, H)) + 4;
  const rowsAt = (X, Y, t) => {
    const ct = Math.cos(t), st = Math.sin(t);
    const h = new Float32Array(2 * D);
    for (let i = 0; i < n; i++) h[Math.round(Y[i] * ct + X[i] * st) + D]++;
    return h;
  };
  const sharp = (h) => { let s = 0; for (let i = 0; i < h.length; i++) s += h[i] * h[i]; return s; };
  const bestAngle = (X, Y) => {
    let bt = 0, bs = -1;
    for (let a = -8; a <= 8.001; a += 0.5) { const s = sharp(rowsAt(X, Y, (a * Math.PI) / 180)); if (s > bs) { bs = s; bt = a; } }
    const c0 = bt;
    for (let a = c0 - 0.5; a <= c0 + 0.501; a += 0.1) { const s = sharp(rowsAt(X, Y, (a * Math.PI) / 180)); if (s > bs) { bs = s; bt = a; } }
    return { angle: bt, score: bs };
  };
  // 3) Dòng chữ nằm ngang hay dọc?
  const [X0, Y0] = rot90(0), [X1, Y1] = rot90(1);
  const h0 = bestAngle(X0, Y0), h1 = bestAngle(X1, Y1);
  // Dòng chữ nằm ngang hay dọc: chỉ coi là trang nằm ngang khi chênh lệch rất rõ (≥ 1,6 lần)
  res.ratio = h1.score / Math.max(1, h0.score);
  const base = res.ratio >= 1.6 ? 1 : 0;
  res.base = base * 90;
  const ang = base ? h1.angle : h0.angle;
  // Hướng xuôi/ngược KHÔNG đoán bằng hình dáng dòng chữ (không đủ tin cậy với tài liệu thực tế) – để OCR xác minh.
  res.orient = res.base;
  res.unsure = true;
  res.skew = Math.abs(ang) >= 0.3 && Math.abs(ang) <= 7.6 ? Math.round(ang * 10) / 10 : 0;
  return res;
}
function measureInk(d, W, H) {
  const mx = Math.floor(W * 0.04), my = Math.floor(H * 0.04);
  let ink = 0, tot = 0;
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) {
    const k = (y * W + x) * 4;
    tot++;
    if (d[k] + d[k + 1] + d[k + 2] < 600) ink++;
  }
  return tot ? ink / tot : 0;
}
self.onmessage = (e) => {
  const { id, op, data, W, H, res, chars, dirs } = e.data;
  try {
    const px = new Uint8ClampedArray(data);
    const out = op === 'ink' ? measureInk(px, W, H) : analyzePixels(px, W, H, res, chars, dirs);
    self.postMessage({ id, ok: true, result: out });
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
