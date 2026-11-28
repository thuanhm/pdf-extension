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
  thr = Math.max(1, Math.min(thr || 128, 190));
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
/** Dò đường kẻ bảng (ngang/dọc) từ ảnh scan (chịu được độ nghiêng nhẹ) và xoá sạch đường kẻ trước khi OCR */
function extractRasterGrid(d, W, H, dpi = 240) {
  const bin = new Uint8Array(W * H);
  for (let i = 0, k = 0; i < bin.length; i++, k += 4) {
    bin[i] = ((d[k] * 77 + d[k + 1] * 150 + d[k + 2] * 29) >> 8) < 185 ? 1 : 0;
  }
  const pxPerPt = dpi / 72;
  const minH = Math.max(24, Math.round(28 * pxPerPt));
  const minV = Math.max(18, Math.round(14 * pxPerPt));
  const maxGap = Math.max(4, Math.round(dpi / 45));
  const maxThick = Math.max(7, Math.round(dpi / 22));

  // Kiểm tra bề dày cục bộ của nét kẻ tại 5 điểm mẫu (tránh nhận nhầm khối ảnh đen, nhưng vẫn giữ nét kẻ mảnh bị nghiêng nhẹ)
  const localVThick = (x, y) => {
    let up = 0, dn = 0;
    while (y - up > 0 && up <= maxThick && bin[(y - up - 1) * W + x]) up++;
    while (y + dn < H - 1 && dn <= maxThick && bin[(y + dn + 1) * W + x]) dn++;
    return up + dn + 1;
  };
  const localHThick = (x, y) => {
    let lf = 0, rt = 0;
    while (x - lf > 0 && lf <= maxThick && bin[y * W + x - lf - 1]) lf++;
    while (x + rt < W - 1 && rt <= maxThick && bin[y * W + x + rt + 1]) rt++;
    return lf + rt + 1;
  };

  // 1) Quét đoạn ngang (nối các dải mảnh liền kề nhau khi trang hơi nghiêng 0.2–1°)
  const hRaw = [];
  for (let y = 1; y < H - 1; y++) {
    const r0 = (y - 1) * W, r1 = y * W, r2 = (y + 1) * W;
    let start = -1, lastOn = -1, onCnt = 0;
    const flush = () => {
      const len = lastOn - start + 1;
      if (len >= minH && onCnt / len >= 0.68) {
        let thinOk = 0;
        for (let t = 1; t <= 5; t++) {
          const sx = Math.round(start + (len * t) / 6);
          if (localVThick(sx, y) <= maxThick) thinOk++;
        }
        if (thinOk >= 3) hRaw.push({ y, x0: start, x1: lastOn });
      }
      start = -1;
    };
    for (let x = 0; x < W; x++) {
      const on = bin[r1 + x] || bin[r0 + x] || bin[r2 + x];
      if (on) {
        if (start < 0) { start = x; onCnt = 0; }
        lastOn = x; onCnt++;
      } else if (start >= 0 && x - lastOn > maxGap) flush();
    }
    if (start >= 0) flush();
  }
  const hLines = [];
  for (const s of hRaw) {
    let best = null;
    for (let i = hLines.length - 1; i >= 0; i--) {
      const p = hLines[i];
      if (s.y - p.yLast > 3) break;
      if (s.x0 <= p.x1 + 14 && p.x0 <= s.x1 + 14) { best = p; break; }
    }
    if (best) {
      if (s.x0 < best.x0) { best.x0 = s.x0; best.y0 = s.y; }
      if (s.x1 > best.x1) { best.x1 = s.x1; best.y1 = s.y; }
      best.yLast = s.y;
      best.ySum += s.y * (s.x1 - s.x0 + 1);
      best.wSum += (s.x1 - s.x0 + 1);
      best.y = best.ySum / best.wSum;
    } else {
      const w = s.x1 - s.x0 + 1;
      hLines.push({ x0: s.x0, x1: s.x1, y0: s.y, y1: s.y, y: s.y, yLast: s.y, ySum: s.y * w, wSum: w });
    }
  }

  // 2) Quét đoạn dọc
  const vRaw = [];
  for (let x = 1; x < W - 1; x++) {
    let start = -1, lastOn = -1, onCnt = 0;
    const flush = () => {
      const len = lastOn - start + 1;
      if (len >= minV && onCnt / len >= 0.68) {
        let thinOk = 0;
        for (let t = 1; t <= 5; t++) {
          const sy = Math.round(start + (len * t) / 6);
          if (localHThick(x, sy) <= maxThick) thinOk++;
        }
        if (thinOk >= 3) vRaw.push({ x, y0: start, y1: lastOn });
      }
      start = -1;
    };
    for (let y = 0; y < H; y++) {
      const o = y * W + x;
      const on = bin[o] || bin[o - 1] || bin[o + 1];
      if (on) {
        if (start < 0) { start = y; onCnt = 0; }
        lastOn = y; onCnt++;
      } else if (start >= 0 && y - lastOn > maxGap) flush();
    }
    if (start >= 0) flush();
  }
  const vLines = [];
  for (const s of vRaw) {
    let best = null;
    for (let i = vLines.length - 1; i >= 0; i--) {
      const p = vLines[i];
      if (s.x - p.xLast > 3) break;
      if (s.y0 <= p.y1 + 14 && p.y0 <= s.y1 + 14) { best = p; break; }
    }
    if (best) {
      if (s.y0 < best.y0) { best.y0 = s.y0; best.x0 = s.x; }
      if (s.y1 > best.y1) { best.y1 = s.y1; best.x1 = s.x; }
      best.xLast = s.x;
      best.xSum += s.x * (s.y1 - s.y0 + 1);
      best.hSum += (s.y1 - s.y0 + 1);
      best.x = best.xSum / best.hSum;
    } else {
      const hh = s.y1 - s.y0 + 1;
      vLines.push({ y0: s.y0, y1: s.y1, x0: s.x, x1: s.x, x: s.x, xLast: s.x, xSum: s.x * hh, hSum: hh });
    }
  }

  // 3) Chỉ giữ và xoá các đường kẻ tham gia lưới (giao cắt với ít nhất 1 đường vuông góc)
  const hitTol = Math.max(8, Math.round(5 * pxPerPt));
  const gridH = hLines.filter((h) => vLines.some((v) => v.x >= h.x0 - hitTol && v.x <= h.x1 + hitTol && h.y >= v.y0 - hitTol && h.y <= v.y1 + hitTol));
  const gridV = vLines.filter((v) => hLines.some((h) => v.x >= h.x0 - hitTol && v.x <= h.x1 + hitTol && h.y >= v.y0 - hitTol && h.y <= v.y1 + hitTol));

  // 4) Xoá đường kẻ bảng dọc theo đường nội suy (y0→y1 hoặc x0→x1) để xử lý chuẩn cả nét nghiêng nhẹ
  const pad = Math.max(4, Math.round(dpi / 60));
  const setWhite = (x, y) => { const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = 255; };
  for (const h of gridH) {
    const span = Math.max(1, h.x1 - h.x0);
    for (let x = h.x0; x <= h.x1; x++) {
      const yc = Math.round(h.y0 + ((h.y1 - h.y0) * (x - h.x0)) / span);
      const yUp = Math.max(0, yc - pad), yDn = Math.min(H - 1, yc + pad);
      if (!bin[yUp * W + x] && !bin[yDn * W + x]) {
        for (let y = Math.max(0, yc - 2); y <= Math.min(H - 1, yc + 2); y++) setWhite(x, y);
      }
    }
  }
  for (const v of gridV) {
    const span = Math.max(1, v.y1 - v.y0);
    for (let y = v.y0; y <= v.y1; y++) {
      const xc = Math.round(v.x0 + ((v.x1 - v.x0) * (y - v.y0)) / span);
      const xL = Math.max(0, xc - pad), xR = Math.min(W - 1, xc + pad);
      if (!bin[y * W + xL] && !bin[y * W + xR]) {
        for (let x = Math.max(0, xc - 2); x <= Math.min(W - 1, xc + 2); x++) setWhite(x, y);
      }
    }
  }

  const kPt = 72 / dpi;
  return {
    hSegs: gridH.map((s) => ({ y: s.y * kPt, x0: s.x0 * kPt, x1: s.x1 * kPt, color: '000000', lw: 1 })),
    vSegs: gridV.map((s) => ({ x: s.x * kPt, y0: s.y0 * kPt, y1: s.y1 * kPt, color: '000000', lw: 1 })),
    cleaned: d.buffer,
  };
}

self.onmessage = (e) => {
  const { id, op, data, W, H, dpi, res, chars, dirs } = e.data;
  try {
    const px = new Uint8ClampedArray(data);
    if (op === 'rasterGrid') {
      const out = extractRasterGrid(px, W, H, dpi);
      self.postMessage({ id, ok: true, result: out }, [out.cleaned]);
      return;
    }
    const out = op === 'ink' ? measureInk(px, W, H) : analyzePixels(px, W, H, res, chars, dirs);
    self.postMessage({ id, ok: true, result: out });
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
