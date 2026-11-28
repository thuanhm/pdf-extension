'use strict';
// Web Worker: đối chiếu điểm ảnh hai trang PDF, gom vùng khác biệt và dựng ảnh kết quả
const CMP_CELL = 8;
const CMP_MAX_BOX = 400;

function cmpDiff(da, db, tol) {
  const n = da.length >> 2;
  const mask = new Uint8Array(n);
  let count = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (Math.abs(da[p] - db[p]) > tol
      || Math.abs(da[p + 1] - db[p + 1]) > tol
      || Math.abs(da[p + 2] - db[p + 2]) > tol) { mask[i] = 1; count++; }
  }
  return { mask, count };
}

function cmpBoxes(mask, W, H) {
  const cw = Math.ceil(W / CMP_CELL), ch = Math.ceil(H / CMP_CELL);
  const cell = new Uint8Array(cw * ch);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % W, y = (i / W) | 0;
    cell[((y / CMP_CELL) | 0) * cw + ((x / CMP_CELL) | 0)] = 1;
  }
  const seen = new Uint8Array(cw * ch);
  const boxes = [];
  const stack = [];
  for (let s = 0; s < cell.length && boxes.length < CMP_MAX_BOX; s++) {
    if (!cell[s] || seen[s]) continue;
    seen[s] = 1; stack.length = 0; stack.push(s);
    let x0 = s % cw, x1 = x0, y0 = (s / cw) | 0, y1 = y0;
    while (stack.length) {
      const c = stack.pop();
      const cx = c % cw, cy = (c / cw) | 0;
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
          const k = ny * cw + nx;
          if (cell[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
        }
      }
    }
    boxes.push({
      x: x0 * CMP_CELL, y: y0 * CMP_CELL,
      w: (x1 - x0 + 1) * CMP_CELL, h: (y1 - y0 + 1) * CMP_CELL,
    });
  }
  return boxes;
}

self.onmessage = (e) => {
  const { id, aBuf, bBuf, W, H, chTol, pxTol, mode, mark, skipSame, onlyIn, sizeDiff } = e.data;
  try {
    const da = new Uint8ClampedArray(aBuf);
    const db = new Uint8ClampedArray(bBuf);
    const { mask, count } = cmpDiff(da, db, chTol);
    const changed = !!onlyIn || sizeDiff || count > pxTol;
    if (skipSame && !changed) {
      self.postMessage({ id, ok: true, result: { count, changed, skipped: true } });
      return;
    }
    const boxes = changed && mark ? cmpBoxes(mask, W, H) : [];
    if (mode === 'side') {
      self.postMessage({ id, ok: true, result: { count, changed, boxes, aBuf, bBuf } }, [aBuf, bBuf]);
      return;
    }
    const out = new Uint8ClampedArray(da.length);
    if (mode === 'gray') {
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        const ga = 0.2126 * da[p] + 0.7152 * da[p + 1] + 0.0722 * da[p + 2];
        const gb = 0.2126 * db[p] + 0.7152 * db[p + 1] + 0.0722 * db[p + 2];
        out[p] = ga; out[p + 1] = (ga + gb) / 2; out[p + 2] = gb; out[p + 3] = 255;
      }
    } else {
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        out[p] = db[p]; out[p + 1] = da[p + 1]; out[p + 2] = da[p + 2]; out[p + 3] = 255;
      }
    }
    self.postMessage({ id, ok: true, result: { count, changed, boxes, outBuf: out.buffer } }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
