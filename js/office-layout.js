'use strict';
/* ===== Bộ phân tích bố cục PDF nâng cao cho Word (.docx) & Excel (.xlsx) =====
 * - Trích xuất đường kẻ vector & ô màu nền từ getOperatorList() → dựng bảng thật (rowSpan, colSpan, shading)
 * - Giữ định dạng chữ (màu sắc, đậm, nghiêng, gạch chân, chỉ số trên/dưới x², H₂O, căn lề trái/giữa/phải/đều)
 * - Nhận diện công thức toán nhiều tầng (phân số, căn thức, tích phân, tổng ∑…) & hình minh hoạ → cắt ảnh 300 DPI sắc nét
 */

const MATH_OP_RE = /[∑∏∫∮√∛∜∂∇∞±∓×÷≈≠≡≤≥≪≫∈∉⊂⊃⊆⊇∪∩∀∃⇒⇔↔↑↓⟨⟩⎧⎨⎩⎡⎣⎛⎝]/;
const MATH_FONT_RE = /math|cmmi|cmsy|cmex|msam|msbm|euclid|symbol|stmary|mt-extra/i;
const PROSE_VI_RE = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i;

function _byteHex(v) {
  const n = Math.max(0, Math.min(255, Math.round(v)));
  return n.toString(16).padStart(2, '0').toUpperCase();
}
function _colorToHex(args) {
  if (!args || !args.length) return null;
  if (typeof args[0] === 'string') {
    const s = args[0].replace('#', '').trim();
    if (s.length === 3) return s.split('').map((c) => c + c).join('').toUpperCase();
    if (s.length >= 6) return s.slice(0, 6).toUpperCase();
  }
  if (args.length >= 3 && typeof args[0] === 'number') {
    const scale = args[0] <= 1 && args[1] <= 1 && args[2] <= 1 && (args[0] % 1 !== 0 || args[1] % 1 !== 0 || args[2] % 1 !== 0 || Math.max(args[0], args[1], args[2]) <= 1) ? 255 : 1;
    return _byteHex(args[0] * scale) + _byteHex(args[1] * scale) + _byteHex(args[2] * scale);
  }
  if (args.length === 1 && typeof args[0] === 'number') {
    const v = args[0] <= 1 ? args[0] * 255 : args[0];
    const h = _byteHex(v);
    return h + h + h;
  }
  return null;
}
const _tp = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Giải mã luồng lệnh vẽ PDF (pdf.js 6.x) sang các đoạn thẳng ngang/dọc, ô tô màu, vị trí ảnh & màu chữ */
async function analyzePageGraphics(pdfPage, vp) {
  const OPS = pdfjsLib.OPS;
  const opList = await pdfPage.getOperatorList();
  const hSegs = [], vSegs = [], diagSegs = [], fillRects = [], imgBoxes = [], textColors = [];
  const stack = [];
  let st = { ctm: vp.transform.slice(), fill: '000000', stroke: '000000', lw: 1, tm: [1, 0, 0, 1, 0, 0], tlm: [1, 0, 0, 1, 0, 0] };

  const addSeg = (x1, y1, x2, y2, color, lw) => {
    const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
    if (dx < 2 && dy < 2) return;
    if (dy <= 1.8 && dx >= 4.5) hSegs.push({ y: (y1 + y2) / 2, x0: Math.min(x1, x2), x1: Math.max(x1, x2), color, lw });
    else if (dx <= 1.8 && dy >= 4.5) vSegs.push({ x: (x1 + x2) / 2, y0: Math.min(y1, y2), y1: Math.max(y1, y2), color, lw });
    else if (Math.hypot(dx, dy) >= 3) diagSegs.push({ x0: Math.min(x1, x2), y0: Math.min(y1, y2), x1: Math.max(x1, x2), y1: Math.max(y1, y2) });
  };

  const handleSubpath = (pts, closed, isStroke, isFill) => {
    if (pts.length < 2) return;
    if (pts.length === 4 || (pts.length === 5 && Math.hypot(pts[0][0] - pts[4][0], pts[0][1] - pts[4][1]) < 1)) {
      const xs = pts.slice(0, 4).map((p) => p[0]), ys = pts.slice(0, 4).map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const w = x1 - x0, hh = y1 - y0;
      const isAxisRect = pts.slice(0, 4).every(([x, y]) => (Math.abs(x - x0) < 1.8 || Math.abs(x - x1) < 1.8) && (Math.abs(y - y0) < 1.8 || Math.abs(y - y1) < 1.8));
      if (isAxisRect) {
        if (isFill) {
          if (hh <= 3.2 && w >= 4.5 && st.fill !== 'FFFFFF') { hSegs.push({ y: (y0 + y1) / 2, x0, x1, color: st.fill, lw: hh }); return; }
          if (w <= 3.2 && hh >= 4.5 && st.fill !== 'FFFFFF') { vSegs.push({ x: (x0 + x1) / 2, y0, y1, color: st.fill, lw: w }); return; }
          if (w >= 12 && hh >= 8 && w < vp.width * 0.96 && st.fill !== 'FFFFFF') fillRects.push({ x0, y0, x1, y1, fill: st.fill });
        }
        if (isStroke) {
          addSeg(x0, y0, x1, y0, st.stroke, st.lw); addSeg(x0, y1, x1, y1, st.stroke, st.lw);
          addSeg(x0, y0, x0, y1, st.stroke, st.lw); addSeg(x1, y0, x1, y1, st.stroke, st.lw);
          return;
        }
        if (isFill) return;
      }
    }
    if (isStroke) {
      for (let i = 0; i < pts.length - 1; i++) addSeg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], st.stroke, st.lw);
      if (closed && pts.length > 2) addSeg(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], st.stroke, st.lw);
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i], a = opList.argsArray[i];
    if (fn === OPS.save) stack.push({ ...st, ctm: st.ctm.slice(), tm: st.tm.slice(), tlm: st.tlm.slice() });
    else if (fn === OPS.restore) { if (stack.length) st = stack.pop(); }
    else if (fn === OPS.transform) st.ctm = pdfjsLib.Util.transform(st.ctm, a);
    else if (fn === OPS.setLineWidth) st.lw = a[0] || 1;
    else if (fn === OPS.setFillRGBColor || fn === OPS.setFillGray || fn === OPS.setFillColor) { const c = _colorToHex(a); if (c) st.fill = c; }
    else if (fn === OPS.setStrokeRGBColor || fn === OPS.setStrokeGray || fn === OPS.setStrokeColor) { const c = _colorToHex(a); if (c) st.stroke = c; }
    else if (fn === OPS.beginText) { st.tm = [1, 0, 0, 1, 0, 0]; st.tlm = [1, 0, 0, 1, 0, 0]; }
    else if (fn === OPS.setTextMatrix) { const m0 = a && (Array.isArray(a[0]) || ArrayBuffer.isView(a[0])) ? a[0] : a; st.tm = [...m0]; st.tlm = [...m0]; }
    else if (fn === OPS.moveText || fn === OPS.setLeadingMoveText) {
      st.tlm = pdfjsLib.Util.transform(st.tlm, [1, 0, 0, 1, a[0], a[1]]);
      st.tm = st.tlm.slice();
    } else if (fn === OPS.showText || fn === OPS.showSpacedText) {
      const m = pdfjsLib.Util.transform(st.ctm, st.tm);
      textColors.push({ x: m[4], y: m[5], color: st.fill });
    } else if (fn === OPS.constructPath) {
      const paintOp = a[0];
      const isStroke = paintOp === OPS.stroke || paintOp === OPS.closeStroke || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke || paintOp === OPS.closeFillStroke || paintOp === OPS.closeEOFillStroke;
      const isFill = paintOp === OPS.fill || paintOp === OPS.eoFill || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke || paintOp === OPS.closeFillStroke || paintOp === OPS.closeEOFillStroke;
      const raw = a[1] && a[1][0];
      if (raw && typeof raw.length === 'number') {
        let cur = [], k = 0;
        const len = raw.length;
        while (k < len) {
          const op = raw[k++];
          if (op === 0) { if (cur.length) handleSubpath(cur, false, isStroke, isFill); cur = [_tp(st.ctm, raw[k++], raw[k++])]; }
          else if (op === 1) { cur.push(_tp(st.ctm, raw[k++], raw[k++])); }
          else if (op === 2) { k += 4; cur.push(_tp(st.ctm, raw[k++], raw[k++])); }
          else if (op === 3) { k += 2; cur.push(_tp(st.ctm, raw[k++], raw[k++])); }
          else if (op === 4) { handleSubpath(cur, true, isStroke, isFill); cur = []; }
          else break;
        }
        if (cur.length) handleSubpath(cur, paintOp === OPS.closeStroke || paintOp === OPS.closeFillStroke, isStroke, isFill);
      }
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const c0 = _tp(st.ctm, 0, 0), c1 = _tp(st.ctm, 1, 0), c2 = _tp(st.ctm, 1, 1), c3 = _tp(st.ctm, 0, 1);
      const x0 = Math.min(c0[0], c1[0], c2[0], c3[0]), x1 = Math.max(c0[0], c1[0], c2[0], c3[0]);
      const y0 = Math.min(c0[1], c1[1], c2[1], c3[1]), y1 = Math.max(c0[1], c1[1], c2[1], c3[1]);
      const w = x1 - x0, hh = y1 - y0;
      if (w >= 18 && hh >= 18 && !(w > vp.width * 0.92 && hh > vp.height * 0.92)) {
        imgBoxes.push({ x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(vp.width, x1), y1: Math.min(vp.height, y1) });
      }
    }
  }
  return { hSegs: _mergeHSegs(hSegs), vSegs: _mergeVSegs(vSegs), diagSegs, fillRects, imgBoxes: _dedupBoxes(imgBoxes), textColors };
}

function _mergeHSegs(segs) {
  const s = [...segs].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out = [];
  for (const g of s) {
    const prev = out.findLast((p) => Math.abs(p.y - g.y) <= 2 && g.x0 <= p.x1 + 3 && p.x0 <= g.x1 + 3);
    if (prev) { prev.x0 = Math.min(prev.x0, g.x0); prev.x1 = Math.max(prev.x1, g.x1); prev.y = (prev.y + g.y) / 2; }
    else out.push({ ...g });
  }
  return out;
}
function _mergeVSegs(segs) {
  const s = [...segs].sort((a, b) => a.x - b.x || a.y0 - b.y0);
  const out = [];
  for (const g of s) {
    const prev = out.findLast((p) => Math.abs(p.x - g.x) <= 2 && g.y0 <= p.y1 + 3 && p.y0 <= g.y1 + 3);
    if (prev) { prev.y0 = Math.min(prev.y0, g.y0); prev.y1 = Math.max(prev.y1, g.y1); prev.x = (prev.x + g.x) / 2; }
    else out.push({ ...g });
  }
  return out;
}
function _dedupBoxes(boxes) {
  const out = [];
  for (const b of boxes) {
    if (!out.some((o) => Math.abs(o.x0 - b.x0) < 6 && Math.abs(o.y0 - b.y0) < 6 && Math.abs(o.x1 - b.x1) < 6 && Math.abs(o.y1 - b.y1) < 6)) out.push(b);
  }
  return out;
}
function _cluster1D(vals, tol = 3.5, minGap = 8) {
  const s = [...vals].sort((a, b) => a - b);
  const groups = [];
  for (const v of s) {
    const last = groups[groups.length - 1];
    if (last && v - last.max <= tol) { last.max = v; last.sum += v; last.n++; }
    else groups.push({ min: v, max: v, sum: v, n: 1 });
  }
  const pts = groups.map((g) => g.sum / g.n);
  const filtered = [];
  for (const p of pts) {
    if (!filtered.length || p - filtered[filtered.length - 1] >= minGap) filtered.push(p);
  }
  return filtered;
}

/** Trích các phần tử văn bản kèm thông tin font, đậm/nghiêng, màu sắc và hộp bao */
async function extractRichItems(pdfPage, vp, textColors, hSegs) {
  const tc = await pdfPage.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 10;
    const x = tx[4], y = tx[5];
    const w = Math.max(size * 0.3, it.width ? it.width * (vp.scale || 1) : it.str.length * size * 0.5);
    const top = y - size * 0.88, bottom = y + size * 0.22;
    const rawFont = ((tc.styles[it.fontName] || {}).fontFamily || '') + ' ' + (it.fontName || '');
    const bold = /bold|black|heavy|demi|semibold/i.test(rawFont);
    const italic = /italic|oblique/i.test(rawFont);
    const isMathFont = MATH_FONT_RE.test(rawFont);
    const font = /sans|arial|helvetica|calibri|segoe|roboto|tahoma/i.test(rawFont) ? 'Arial'
      : /mono|courier|consolas/i.test(rawFont) ? 'Courier New' : 'Times New Roman';
    let color = '000000', bestD = 18;
    for (const c of textColors) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestD) { bestD = d; color = c.color; }
    }
    const underline = hSegs.some((s) => s.x0 <= x + 4 && s.x1 >= x + w - 4 && s.y >= y + 0.3 && s.y <= y + size * 0.32 && (s.x1 - s.x0) <= w * 1.25);
    items.push({
      str: it.str, x, y, w, h: bottom - top, top, bottom, cx: x + w / 2, cy: (top + bottom) / 2,
      size, font, bold, italic, color, underline, isMathFont, hasMathOp: MATH_OP_RE.test(it.str),
    });
  }
  return items;
}

/** Nhận diện các bảng có khung kẻ từ đoạn ngang/dọc (hỗ trợ gộp ô rowSpan / colSpan & màu nền ô) */
function detectBorderedTables(hSegs, vSegs, fillRects, items) {
  const longH = hSegs.filter((s) => s.x1 - s.x0 >= 28);
  const longV = vSegs.filter((s) => s.y1 - s.y0 >= 12);
  if (longH.length < 2 || longV.length < 2) return [];

  const nH = longH.length, nV = longV.length;
  const parent = Array.from({ length: nH + nV }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const unite = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

  const tol = 4.5;
  for (let i = 0; i < nH; i++) {
    const h = longH[i];
    for (let j = 0; j < nV; j++) {
      const v = longV[j];
      if (v.x >= h.x0 - tol && v.x <= h.x1 + tol && h.y >= v.y0 - tol && h.y <= v.y1 + tol) unite(i, nH + j);
    }
  }
  const comps = new Map();
  for (let i = 0; i < nH; i++) { const r = find(i); if (!comps.has(r)) comps.set(r, { hs: [], vs: [] }); comps.get(r).hs.push(longH[i]); }
  for (let j = 0; j < nV; j++) { const r = find(nH + j); if (comps.has(r)) comps.get(r).vs.push(longV[j]); }

  const tables = [];
  for (const comp of comps.values()) {
    if (comp.hs.length < 2 || comp.vs.length < 2) continue;
    // Chỉ giữ các đường kẻ thực sự nối giữa ít nhất 2 đường vuông góc (loại bỏ gạch chân chữ/rác mép)
    const validH = comp.hs.filter((h) => comp.vs.filter((v) => v.x >= h.x0 - tol && v.x <= h.x1 + tol && h.y >= v.y0 - tol && h.y <= v.y1 + tol).length >= 2);
    const validV = comp.vs.filter((v) => comp.hs.filter((h) => v.x >= h.x0 - tol && v.x <= h.x1 + tol && h.y >= v.y0 - tol && h.y <= v.y1 + tol).length >= 2);
    if (validH.length < 2 || validV.length < 2) continue;
    const xs = _cluster1D(validV.map((v) => v.x), 6, 16);
    const ys = _cluster1D(validH.map((h) => h.y), 5.5, 10);
    if (xs.length < 2 || ys.length < 2) continue;
    const R = ys.length - 1, C = xs.length - 1;
    if (R * C < 2) continue;
    const x0 = xs[0], x1 = xs[xs.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
    if (x1 - x0 < 60 || y1 - y0 < 16) continue;

    const hasVWall = (c, r) => {
      if (c <= 0 || c >= C) return true;
      const x = xs[c], ya = ys[r], yb = ys[r + 1], ch = yb - ya;
      let cov = 0;
      for (const v of validV) {
        if (Math.abs(v.x - x) <= 6.5) cov += Math.max(0, Math.min(yb, v.y1) - Math.max(ya, v.y0));
      }
      return cov >= ch * 0.45;
    };
    const hasHWall = (r, c) => {
      if (r <= 0 || r >= R) return true;
      const y = ys[r], xa = xs[c], xb = xs[c + 1], cw = xb - xa;
      let cov = 0;
      for (const h of validH) {
        if (Math.abs(h.y - y) <= 6) cov += Math.max(0, Math.min(xb, h.x1) - Math.max(xa, h.x0));
      }
      return cov >= cw * 0.45;
    };

    const used = Array.from({ length: R }, () => Array(C).fill(false));
    const gridRows = Array.from({ length: R }, () => []);
    const merges = [];

    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (used[r][c]) continue;
        let cs = 1;
        while (c + cs < C && !used[r][c + cs] && !hasVWall(c + cs, r)) cs++;
        let rs = 1;
        while (r + rs < R) {
          let canExpand = true;
          for (let k = 0; k < cs; k++) {
            if (used[r + rs][c + k] || hasHWall(r + rs, c + k)) { canExpand = false; break; }
          }
          if (!canExpand) break;
          rs++;
        }
        for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) used[r + dr][c + dc] = true;
        if (rs > 1 || cs > 1) merges.push({ r, c, rowSpan: rs, colSpan: cs });

        const cx0 = xs[c], cx1 = xs[c + cs], cy0 = ys[r], cy1 = ys[r + rs];
        let fill = null;
        for (const fr of fillRects) {
          const ox = Math.max(0, Math.min(cx1, fr.x1) - Math.max(cx0, fr.x0));
          const oy = Math.max(0, Math.min(cy1, fr.y1) - Math.max(cy0, fr.y0));
          if (ox * oy >= (cx1 - cx0) * (cy1 - cy0) * 0.55) { fill = fr.fill; break; }
        }
        gridRows[r].push({ r, c, rowSpan: rs, colSpan: cs, x0: cx0, x1: cx1, y0: cy0, y1: cy1, items: [], subTables: [], fill });
      }
    }
    tables.push({ type: 'table', bordered: true, x0, y0, x1, y1, xs, ys, colWidths: xs.slice(1).map((x, i) => x - xs[i]), rows: gridRows, merges });
  }

  // Gắn các bảng con (nested sub-tables, VD bảng 9 cột trong mục 17) vào đúng ô chứa nó
  tables.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
  const nested = new Set();
  for (let i = tables.length - 1; i >= 0; i--) {
    const sub = tables[i];
    for (let j = i - 1; j >= 0; j--) {
      const par = tables[j];
      if (sub.x0 >= par.x0 - 4 && sub.x1 <= par.x1 + 4 && sub.y0 >= par.y0 - 4 && sub.y1 <= par.y1 + 4) {
        let hostCell = null;
        for (const row of par.rows) {
          for (const cell of row) {
            if (sub.x0 >= cell.x0 - 4 && sub.x1 <= cell.x1 + 4 && sub.y0 >= cell.y0 - 4 && sub.y1 <= cell.y1 + 4) {
              hostCell = cell; break;
            }
          }
          if (hostCell) break;
        }
        if (hostCell) { hostCell.subTables.push(sub); nested.add(sub); break; }
      }
    }
  }
  const topTables = tables.filter((t) => !nested.has(t));
  if (items && items.length) assignItemsToTables(topTables, items);
  return topTables;
}

/** Phân bổ các phần tử chữ vào đúng ô bảng (ưu tiên bảng con sâu nhất trước để không trùng chữ) */
function assignItemsToTables(tables, items) {
  const assignOne = (tbl) => {
    for (const row of tbl.rows) {
      for (const cell of row) {
        if (cell.subTables && cell.subTables.length) {
          cell.subTables.sort((a, b) => a.y0 - b.y0);
          cell.subTables.forEach(assignOne);
        }
        for (const it of items) {
          if (it._taken) continue;
          if (it.cx >= cell.x0 - 2 && it.cx <= cell.x1 + 2 && it.cy >= cell.y0 - 2 && it.cy <= cell.y1 + 2) {
            it._taken = true;
            cell.items.push(it);
          }
        }
      }
    }
  };
  tables.forEach(assignOne);
}

/** Nhận diện vùng công thức toán học nhiều tầng (phân số, căn thức, tích phân, giới hạn trên/dưới) */
function detectMathRegions(items, hSegs, diagSegs, tables, imgBoxes) {
  const inBox = (x, y, b) => x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2;
  const freeItems = items.filter((it) => !it._taken && !imgBoxes.some((b) => inBox(it.cx, it.cy, b)));
  const shortH = hSegs.filter((s) => {
    const len = s.x1 - s.x0;
    if (len < 5 || len > 240) return false;
    return !tables.some((t) => inBox((s.x0 + s.x1) / 2, s.y, t));
  });

  const seeds = [];
  // 1) Gạch phân số: đoạn ngang ngắn có chữ sát phía trên (tử số) VÀ sát phía dưới (mẫu số)
  for (const hs of shortH) {
    const above = freeItems.filter((it) => it.x < hs.x1 + 4 && it.x + it.w > hs.x0 - 4 && it.cy < hs.y && hs.y - it.bottom <= it.size * 1.35 && hs.y - it.top <= it.size * 2.4);
    const below = freeItems.filter((it) => it.x < hs.x1 + 4 && it.x + it.w > hs.x0 - 4 && it.cy > hs.y && it.top - hs.y <= it.size * 1.35 && it.bottom - hs.y <= it.size * 2.4);
    if (above.length && below.length) {
      let x0 = hs.x0, y0 = hs.y - 2, x1 = hs.x1, y1 = hs.y + 2;
      for (const t of [...above, ...below]) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.top); x1 = Math.max(x1, t.x + t.w); y1 = Math.max(y1, t.bottom); }
      seeds.push({ x0, y0, x1, y1 });
    }
  }

  // 2) Căn thức (nét chéo + gạch ngang trên đầu chữ)
  for (const hs of shortH) {
    const hasRad = diagSegs.some((d) => Math.abs(d.x1 - hs.x0) <= 5 && Math.abs(d.y0 - hs.y) <= 5 && d.y1 - d.y0 >= 6);
    const under = freeItems.filter((it) => it.x < hs.x1 + 3 && it.x + it.w > hs.x0 - 3 && it.top >= hs.y - 3 && it.top - hs.y <= it.size * 0.9);
    if (hasRad && under.length) {
      let x0 = hs.x0 - 10, y0 = hs.y - 2, x1 = hs.x1 + 2, y1 = hs.y + 12;
      for (const t of under) { x0 = Math.min(x0, t.x - 8); y0 = Math.min(y0, t.top - 2); x1 = Math.max(x1, t.x + t.w); y1 = Math.max(y1, t.bottom); }
      seeds.push({ x0, y0, x1, y1 });
    }
  }

  // 3) Ký hiệu toán học lớn (∑, ∫, ∏, lim…) có chỉ số chồng tầng trên/dưới
  for (const it of freeItems) {
    if (!it.hasMathOp && !it.isMathFont) continue;
    const stacked = freeItems.filter((o) => o !== it && o.x < it.x + it.w + 8 && o.x + o.w > it.x - 8
      && Math.abs(o.cy - it.cy) >= Math.min(o.size, it.size) * 0.35 && Math.abs(o.cy - it.cy) <= Math.max(o.size, it.size) * 1.8);
    if (stacked.length) {
      let x0 = it.x, y0 = it.top, x1 = it.x + it.w, y1 = it.bottom;
      for (const t of stacked) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.top); x1 = Math.max(x1, t.x + t.w); y1 = Math.max(y1, t.bottom); }
      seeds.push({ x0, y0, x1, y1 });
    }
  }

  if (!seeds.length) return [];

  // Mở rộng để gom trọn biểu thức toán cùng vế (=, +, -, ngoặc…) nhưng không nuốt câu văn tiếng Việt dài
  const boxes = seeds.map((s) => ({ ...s }));
  for (const b of boxes) {
    let grown = true;
    while (grown) {
      grown = false;
      for (const it of freeItems) {
        if (it.x >= b.x0 && it.x + it.w <= b.x1 && it.top >= b.y0 && it.bottom <= b.y1) continue;
        const vOverlap = Math.min(b.y1, it.bottom) - Math.max(b.y0, it.top) > -3;
        const hNear = it.x <= b.x1 + 9 && it.x + it.w >= b.x0 - 9;
        if (!vOverlap || !hNear) continue;
        const cleanStr = it.str.trim();
        const isVietnameseProse = cleanStr.length > 10 && PROSE_VI_RE.test(cleanStr) && !it.hasMathOp && !/[=+\-*/^_()[\]{}0-9]/.test(cleanStr);
        if (isVietnameseProse) continue;
        if (cleanStr.length > 18 && !it.hasMathOp && !it.isMathFont && !/[=+\-^]/.test(cleanStr)) continue;
        b.x0 = Math.min(b.x0, it.x); b.y0 = Math.min(b.y0, it.top);
        b.x1 = Math.max(b.x1, it.x + it.w); b.y1 = Math.max(b.y1, it.bottom);
        grown = true;
      }
      for (const hs of shortH) {
        if (hs.x0 <= b.x1 + 6 && hs.x1 >= b.x0 - 6 && hs.y >= b.y0 - 4 && hs.y <= b.y1 + 4) {
          if (hs.x0 < b.x0 || hs.x1 > b.x1) { b.x0 = Math.min(b.x0, hs.x0); b.x1 = Math.max(b.x1, hs.x1); grown = true; }
        }
      }
    }
  }

  // Hợp nhất các hộp công thức giao nhau
  const merged = [];
  for (const b of boxes) {
    let hit = merged.find((m) => b.x0 <= m.x1 + 6 && b.x1 >= m.x0 - 6 && b.y0 <= m.y1 + 4 && b.y1 >= m.y0 - 4);
    if (hit) { hit.x0 = Math.min(hit.x0, b.x0); hit.y0 = Math.min(hit.y0, b.y0); hit.x1 = Math.max(hit.x1, b.x1); hit.y1 = Math.max(hit.y1, b.y1); }
    else merged.push({ ...b });
  }

  for (const m of merged) {
    m.x0 = Math.max(0, m.x0 - 3); m.y0 = Math.max(0, m.y0 - 3);
    m.x1 += 3; m.y1 += 3;
    for (const it of freeItems) {
      if (it.cx >= m.x0 && it.cx <= m.x1 && it.cy >= m.y0 && it.cy <= m.y1) it._taken = true;
    }
  }
  return merged;
}

/** Gom các phần tử chữ (và công thức inline) thành các dòng, nhận diện chỉ số trên/dưới (x², H₂O) */
function groupRichLines(items, inlineMath = []) {
  const tokens = [
    ...items.map((it) => ({ kind: 'text', ...it })),
    ...inlineMath.map((m) => ({ kind: 'math', x: m.x0, y: (m.y0 + m.y1) / 2 + (m.y1 - m.y0) * 0.2, w: m.x1 - m.x0, h: m.y1 - m.y0, top: m.y0, bottom: m.y1, size: Math.min(18, (m.y1 - m.y0) * 0.55), box: m })),
  ];
  tokens.sort((a, b) => a.top - b.top || a.x - b.x);
  const lines = [];
  for (const tk of tokens) {
    let best = null, bestOv = 0;
    for (const ln of lines) {
      const ov = Math.min(ln.bottom, tk.bottom) - Math.max(ln.top, tk.top);
      const minH = Math.min(ln.bottom - ln.top, tk.bottom - tk.top);
      const yDist = Math.abs(ln.baseY - tk.y);
      // cùng dòng nếu giao nhau theo chiều dọc ≥ 35% hoặc là chỉ số trên/dưới sát ngay bên phải chữ trước
      const isSubSup = tk.kind === 'text' && tk.size <= ln.baseSize * 0.82 && yDist <= ln.baseSize * 0.65
        && ln.items.some((p) => Math.abs(tk.x - (p.x + p.w)) <= ln.baseSize * 0.6);
      if ((minH > 0 && ov / minH >= 0.35) || yDist < Math.max(2.2, Math.min(ln.baseSize, tk.size) * 0.45) || isSubSup) {
        const score = ov + (isSubSup ? 5 : 0);
        if (!best || score > bestOv) { best = ln; bestOv = score; }
      }
    }
    if (best) {
      best.items.push(tk);
      best.top = Math.min(best.top, tk.top);
      best.bottom = Math.max(best.bottom, tk.bottom);
      if (tk.kind === 'text' && tk.size >= best.baseSize) { best.baseSize = tk.size; best.baseY = tk.y; }
    } else {
      lines.push({
        top: tk.top, bottom: tk.bottom, baseY: tk.y,
        baseSize: tk.kind === 'text' ? tk.size : 11,
        items: [tk],
      });
    }
  }
  lines.sort((a, b) => a.top - b.top);
  for (const ln of lines) {
    ln.items.sort((a, b) => a.x - b.x);
    // Tính lại baseline chuẩn từ các chữ cỡ lớn nhất trên dòng
    const mainText = ln.items.filter((x) => x.kind === 'text');
    if (mainText.length) {
      const maxSz = Math.max(...mainText.map((x) => x.size));
      const mains = mainText.filter((x) => x.size >= maxSz * 0.85);
      ln.baseSize = maxSz;
      ln.baseY = mains.reduce((s, x) => s + x.y, 0) / mains.length;
      for (const it of mainText) {
        if (it.size <= maxSz * 0.82) {
          if (it.y < ln.baseY - maxSz * 0.14) it.superScript = true;
          else if (it.y > ln.baseY + maxSz * 0.08) it.subScript = true;
        }
      }
    }
    ln.x0 = ln.items[0].x;
    ln.x1 = Math.max(...ln.items.map((x) => x.x + x.w));
    ln.y = ln.baseY;
    ln.size = ln.baseSize;
  }
  return lines;
}

/** Nhận diện bảng không viền dọc (bảng kế toán/sao kê có các cột thẳng hàng qua ≥ 3 dòng liên tiếp) */
function splitLinesAndBorderlessTables(lines) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const cellsOf = (ln) => {
      if (ln.items.some((x) => x.kind === 'math')) return null;
      const cells = [];
      let cur = null, prev = null;
      for (const it of ln.items) {
        const gap = prev ? it.x - (prev.x + prev.w) : Infinity;
        if (!cur || gap > Math.max(prev.size, it.size) * 1.65) {
          cur = { x0: it.x, x1: it.x + it.w, items: [it] };
          cells.push(cur);
        } else {
          cur.items.push(it);
          cur.x1 = Math.max(cur.x1, it.x + it.w);
        }
        prev = it;
      }
      return cells;
    };

    const c0 = cellsOf(lines[i]);
    if (c0 && c0.length >= 2) {
      const run = [{ ln: lines[i], cells: c0 }];
      let j = i + 1;
      while (j < lines.length && lines[j].top - lines[j - 1].bottom <= lines[j].size * 2.2) {
        const cj = cellsOf(lines[j]);
        if (!cj || cj.length < 2) break;
        run.push({ ln: lines[j], cells: cj });
        j++;
      }
      if (run.length >= 3) {
        const colAnchors = _cluster1D(run.flatMap((r) => r.cells.map((c) => c.x0)), 14, 24);
        if (colAnchors.length >= 2 && colAnchors.length <= 12) {
          const C = colAnchors.length;
          const x0 = Math.min(...run.map((r) => r.ln.x0));
          const x1 = Math.max(...run.map((r) => r.ln.x1));
          const colBounds = [...colAnchors.map((x, idx) => (idx === 0 ? x0 : x - 6)), x1 + 6];
          const colWidths = colBounds.slice(1).map((x, idx) => Math.max(24, x - colBounds[idx]));
          const rows = run.map((r, ri) => {
            const buckets = Array.from({ length: C }, () => []);
            for (const cell of r.cells) {
              let best = 0, bd = Infinity;
              colAnchors.forEach((ax, ci) => { const d = Math.abs(ax - cell.x0); if (d < bd) { bd = d; best = ci; } });
              buckets[best].push(...cell.items);
            }
            return buckets.map((its, ci) => ({
              r: ri, c: ci, rowSpan: 1, colSpan: 1,
              x0: colBounds[ci], x1: colBounds[ci + 1], y0: r.ln.top, y1: r.ln.bottom,
              items: its, fill: null,
            }));
          });
          blocks.push({
            type: 'table', bordered: false,
            x0, y0: run[0].ln.top, x1, y1: run[run.length - 1].ln.bottom,
            colWidths, rows, merges: [],
          });
          i = j;
          continue;
        }
      }
    }
    blocks.push({ type: 'line', line: lines[i], y0: lines[i].top, y1: lines[i].bottom });
    i++;
  }
  return blocks;
}

/** Cắt danh sách hộp [x0, y0, x1, y1] (đơn vị pt) thành PNG Uint8Array ở độ phân giải cao */
async function cropBoxesHighDpi(pjsDoc, pageNum, boxes, dpi = 260) {
  if (!boxes.length) return [];
  const scale = dpi / 72;
  const pageCanvas = await renderPage(pjsDoc, pageNum, { scale });
  const out = [];
  try {
    for (const b of boxes) {
      const sx = Math.max(0, Math.floor(b.x0 * scale));
      const sy = Math.max(0, Math.floor(b.y0 * scale));
      const sw = Math.max(1, Math.min(pageCanvas.width - sx, Math.ceil((b.x1 - b.x0) * scale)));
      const sh = Math.max(1, Math.min(pageCanvas.height - sy, Math.ceil((b.y1 - b.y0) * scale)));
      const sub = h('canvas', { width: sw, height: sh });
      const g = sub.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, sw, sh);
      g.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const bytes = new Uint8Array(await (await canvasToBlob(sub, 'image/png')).arrayBuffer());
      sub.width = sub.height = 0;
      out.push(bytes);
    }
  } finally {
    pageCanvas.width = pageCanvas.height = 0;
  }
  return out;
}

/** Chuyển kết quả OCR (lines/words theo pt) thành mảng rich items và lọc bỏ rác dấu giáp lai ngoài lề */
function _ocrToRichItems(ocrRes, pageW, pageH, tables, ox = 0, oy = 0) {
  const out = [];
  const inTable = (x, y) => tables.some((t) => x >= t.x0 - 3 && x <= t.x1 + 3 && y >= t.y0 - 3 && y <= t.y1 + 3);
  for (const l of ocrRes.lines || []) {
    const size = Math.max(6.5, l.h * 0.78);
    for (const w of l.words || []) {
      const txt = (w.text || '').trim();
      if (!txt) continue;
      const x = w.x + ox, y = l.y + oy + l.h * 0.82, top = w.y + oy, bottom = w.y + oy + w.h;
      const cx = x + w.w / 2, cy = (top + bottom) / 2;
      // Loại bỏ rác dấu giáp lai ở 2.5% mép trái/phải nằm ngoài bảng
      if (!inTable(cx, cy) && (cx < pageW * 0.025 || cx > pageW * 0.972 || cy < pageH * 0.012 || cy > pageH * 0.988)) continue;
      // Loại bỏ ký tự nhiễu đơn lẻ độ tin cậy rất thấp (VD "|", "!", ".")
      if (txt.length === 1 && !/[a-zA-Z0-9À-ỹ%]/.test(txt) && w.conf < 60) continue;
      out.push({
        str: txt, x, y, w: w.w, h: w.h, top, bottom, cx, cy,
        size, font: 'Times New Roman', bold: false, italic: false, color: '000000', underline: false,
        isMathFont: false, hasMathOp: MATH_OP_RE.test(txt), conf: w.conf,
      });
    }
  }
  return out;
}

/** Kiểm tra ô bảng trên ảnh đã xoá kẻ có mực (chữ bị OCR toàn trang bỏ sót) hay không */
function _cellInkPixels(px, W, H, cell, dpi) {
  const k = dpi / 72;
  const pad = Math.max(3, Math.round(2.5 * k));
  const x0 = Math.max(0, Math.floor(cell.x0 * k) + pad);
  const y0 = Math.max(0, Math.floor(cell.y0 * k) + pad);
  const x1 = Math.min(W - 1, Math.ceil(cell.x1 * k) - pad);
  const y1 = Math.min(H - 1, Math.ceil(cell.y1 * k) - pad);
  if (x1 <= x0 + 2 || y1 <= y0 + 2) return 0;
  let ink = 0;
  for (let y = y0; y < y1; y += 2) {
    const row = y * W;
    for (let x = x0; x < x1; x += 2) {
      if (px[(row + x) * 4] < 175) ink++;
    }
  }
  return ink;
}

/** Dựng canvas trang scan đã xoay đúng chiều & làm thẳng góc nghiêng */
async function _renderStraightScan(pjsDoc, pageNum, vp, dpi, orient, skew) {
  const raw = await renderPage(pjsDoc, pageNum, { scale: dpi / 72 });
  const swap = orient % 180 !== 0;
  const outW = swap ? vp.height : vp.width;
  const outH = swap ? vp.width : vp.height;
  const deg = orient + (Math.abs(skew) >= 0.3 ? skew : 0);
  if (Math.abs(deg) < 0.2) return { canvas: raw, width: outW, height: outH };
  const c = h('canvas', { width: Math.round(outW * (dpi / 72)), height: Math.round(outH * (dpi / 72)) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2);
  g.rotate((deg * Math.PI) / 180);
  g.drawImage(raw, -raw.width / 2, -raw.height / 2);
  raw.width = raw.height = 0;
  return { canvas: c, width: outW, height: outH };
}

/** Phân tích toàn diện 1 trang PDF sang cấu trúc khối (hỗ trợ cả PDF điện tử lẫn bản scan bảng biểu phức tạp) */
async function analyzeOfficePage(pjsDoc, pageNum, { useOcr = true, keepRichMedia = true, autoOrient = true, onStatus } = {}) {
  const pg = await pjsDoc.getPage(pageNum);
  const vp = pg.getViewport({ scale: 1 });
  const gfx = await analyzePageGraphics(pg, vp);
  let items = await extractRichItems(pg, vp, gfx.textColors, gfx.hSegs);

  // Nhánh 1: Trang scan không có lớp chữ → Tự xoay/làm thẳng + Dò khung bảng điểm ảnh + Xoá đường kẻ + OCR
  if (!items.length && useOcr) {
    let orient = 0, skew = 0, ink = 1;
    if (typeof analyzeScanPage === 'function') {
      const a = await analyzeScanPage(pjsDoc, pageNum);
      ink = a.ink;
      skew = a.skew || 0;
      if (ink < 0.002) return { width: vp.width, height: vp.height, blocks: [], hasContent: false };
      if (autoOrient && (a.base !== 0 || vp.width > vp.height) && typeof ocrOrientation === 'function') {
        onStatus && onStatus(`Xác minh hướng trang ${pageNum}…`);
        const o = await ocrOrientation(pjsDoc, pageNum, a.base || 0);
        if (o.pick != null) { orient = o.pick; if (orient % 180 !== a.base % 180) skew = 0; }
        else orient = a.base;
      }
    }

    const dpi = 260;
    onStatus && onStatus(`Phân tích bảng & OCR trang ${pageNum}…`);
    const { canvas: straight, width: outW, height: outH } = await _renderStraightScan(pjsDoc, pageNum, vp, dpi, orient, skew);
    const W = straight.width, H = straight.height;
    const imgData = straight.getContext('2d').getImageData(0, 0, W, H);
    straight.width = straight.height = 0;

    // Dò đường kẻ bảng từ điểm ảnh và xoá sạch đường kẻ (giữ nét chữ) trong Web Worker
    const grid = await scanPool().run({ op: 'rasterGrid', data: imgData.data.buffer, W, H, dpi }, [imgData.data.buffer]);
    const cleanPx = new Uint8ClampedArray(grid.cleaned);
    const cleanCanvas = h('canvas', { width: W, height: H });
    cleanCanvas.getContext('2d').putImageData(new ImageData(cleanPx, W, H), 0, 0);

    try {
      const scanTables = detectBorderedTables(grid.hSegs, grid.vSegs, [], []);
      const ocrFull = await ocrCanvas(cleanCanvas, { dpi, onStatus });
      items = _ocrToRichItems(ocrFull, outW, outH, scanTables);
      assignItemsToTables(scanTables, items);

      // OCR bổ sung cho các ô hẹp (VD cột STT, Nhóm: A, B, 1, 2, 4.1…) có mực nhưng bị OCR toàn trang bỏ sót
      const missedCells = [];
      const collectMissed = (tbl) => {
        for (const row of tbl.rows) {
          for (const cell of row) {
            if (cell.subTables && cell.subTables.length) cell.subTables.forEach(collectMissed);
            else if (!cell.items.length && _cellInkPixels(cleanPx, W, H, cell, dpi) >= 8) missedCells.push(cell);
          }
        }
      };
      scanTables.forEach(collectMissed);

      if (missedCells.length) {
        const k = dpi / 72;
        await pMap(missedCells.slice(0, 48), async (cell) => {
          const sx = Math.max(0, Math.floor(cell.x0 * k) + 2);
          const sy = Math.max(0, Math.floor(cell.y0 * k) + 2);
          const sw = Math.max(4, Math.min(W - sx, Math.ceil((cell.x1 - cell.x0) * k) - 4));
          const sh = Math.max(4, Math.min(H - sy, Math.ceil((cell.y1 - cell.y0) * k) - 4));
          const up = sh < 80 || sw < 80 ? 2 : 1;
          const pad = 14;
          const sub = h('canvas', { width: sw * up + pad * 2, height: sh * up + pad * 2 });
          const g = sub.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, sub.width, sub.height);
          g.drawImage(cleanCanvas, sx, sy, sw, sh, pad, pad, sw * up, sh * up);
          try {
            const subOcr = await ocrCanvas(sub, { dpi: dpi * up });
            const subItems = _ocrToRichItems(subOcr, outW, outH, [cell], cell.x0 - pad / (k * up), cell.y0 - pad / (k * up));
            for (const it of subItems) { it._taken = true; cell.items.push(it); items.push(it); }
          } catch {}
          sub.width = sub.height = 0;
        }, 3);
      }

      const remItems = items.filter((it) => !it._taken);
      const richLines = groupRichLines(remItems);
      const textBlocks = splitLinesAndBorderlessTables(richLines);
      const blocks = [...scanTables, ...textBlocks].sort((a, b) => a.y0 - b.y0);
      return { width: outW, height: outH, blocks, hasContent: items.length > 0 || scanTables.length > 0, rotated: orient !== 0 };
    } finally {
      cleanCanvas.width = cleanCanvas.height = 0;
    }
  }

  // Nhánh 2: PDF điện tử có lớp văn bản & đường kẻ vector
  const borderedTables = detectBorderedTables(gfx.hSegs, gfx.vSegs, gfx.fillRects, items);
  const figBoxes = keepRichMedia
    ? gfx.imgBoxes.filter((ib) => !borderedTables.some((t) => ib.x0 >= t.x0 - 4 && ib.x1 <= t.x1 + 4 && ib.y0 >= t.y0 - 4 && ib.y1 <= t.y1 + 4))
    : [];
  const mathBoxes = keepRichMedia ? detectMathRegions(items, gfx.hSegs, gfx.diagSegs, borderedTables, figBoxes) : [];

  if (keepRichMedia && (figBoxes.length || mathBoxes.length)) {
    const allCrop = [...figBoxes, ...mathBoxes];
    const pngs = await cropBoxesHighDpi(pjsDoc, pageNum, allCrop, mathBoxes.length ? 300 : 220);
    figBoxes.forEach((b, idx) => { b.png = pngs[idx]; });
    mathBoxes.forEach((b, idx) => { b.png = pngs[figBoxes.length + idx]; });
  }

  const remItems = items.filter((it) => !it._taken);
  const displayMath = [], inlineMath = [];
  for (const mb of mathBoxes) {
    const sameRowText = remItems.some((it) => Math.min(mb.y1, it.bottom) - Math.max(mb.y0, it.top) > 2);
    if (sameRowText) inlineMath.push(mb);
    else displayMath.push({ type: 'math', box: mb, y0: mb.y0, y1: mb.y1 });
  }

  const richLines = groupRichLines(remItems, inlineMath);
  const textAndSoftTables = splitLinesAndBorderlessTables(richLines);
  const figBlocks = figBoxes.map((b) => ({ type: 'image', box: b, y0: b.y0, y1: b.y1 }));

  const blocks = [...borderedTables, ...textAndSoftTables, ...displayMath, ...figBlocks]
    .sort((a, b) => a.y0 - b.y0);

  return { width: vp.width, height: vp.height, blocks, hasContent: items.length > 0 || figBoxes.length > 0 || mathBoxes.length > 0 };
}

/** Chuyển danh sách item trong 1 dòng thành mảng docx.TextRun / docx.ImageRun (giữ màu, đậm/nghiêng, chỉ số trên/dưới, toán inline) */
function _lineToRuns(D, ln, plainTextOut) {
  const runs = [];
  let prev = null;
  for (const it of ln.items) {
    if (prev) {
      const gap = it.x - (prev.x + prev.w);
      const refSz = prev.size || ln.baseSize || 11;
      const isScript = it.superScript || it.subScript || prev.superScript || prev.subScript;
      if (gap > refSz * (isScript ? 0.35 : 0.16) && !(prev.str && prev.str.endsWith(' ')) && !(it.str && it.str.startsWith(' '))) {
        const sep = gap > refSz * 2.4 ? '\t' : ' ';
        runs.push(new D.TextRun({ text: sep, size: Math.max(14, Math.round(ln.baseSize * 2)), font: 'Times New Roman' }));
        plainTextOut && (plainTextOut.s += sep);
      }
    }
    if (it.kind === 'math' && it.box && it.box.png) {
      const wPx = Math.max(8, Math.round((it.box.x1 - it.box.x0) * (96 / 72)));
      const hPx = Math.max(8, Math.round((it.box.y1 - it.box.y0) * (96 / 72)));
      runs.push(new D.ImageRun({ data: it.box.png, transformation: { width: wPx, height: hPx } }));
      plainTextOut && (plainTextOut.s += '[Công thức]');
    } else if (it.str) {
      const sz = it.superScript || it.subScript ? ln.baseSize : it.size;
      const color = it.color && it.color !== '000000' ? it.color : undefined;
      runs.push(new D.TextRun({
        text: it.str,
        size: Math.max(12, Math.round(sz * 2)),
        bold: !!it.bold,
        italics: !!it.italic,
        underline: it.underline ? {} : undefined,
        color,
        superScript: !!it.superScript || undefined,
        subScript: !!it.subScript || undefined,
        font: it.font || 'Times New Roman',
      }));
      plainTextOut && (plainTextOut.s += it.str);
    }
    prev = it;
  }
  return runs;
}

/** Dựng một bảng docx.Table thật (có khung viền, độ rộng cột chuẩn DXA, gộp ô rowSpan/colSpan, tô nền ô) */
function _buildDocxTable(D, tbl, contentWidthPt, plainTextOut) {
  const totalPt = tbl.colWidths.reduce((s, w) => s + w, 0) || contentWidthPt;
  const scaleDxa = (Math.min(contentWidthPt, totalPt) * 20) / totalPt;
  const colDxa = tbl.colWidths.map((w) => Math.max(360, Math.round(w * scaleDxa)));
  const tableDxa = colDxa.reduce((s, w) => s + w, 0);

  const thinBorder = { style: D.BorderStyle.SINGLE, size: 4, color: '8FA3B5' };
  const subtleBorder = { style: D.BorderStyle.SINGLE, size: 2, color: 'DCE5ED' };
  const noneBorder = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const cellBorders = tbl.bordered
    ? { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder }
    : { top: noneBorder, bottom: subtleBorder, left: noneBorder, right: noneBorder };

  const docxRows = tbl.rows.map((rowCells) => new D.TableRow({
    children: rowCells.map((cell) => {
      const cellLines = groupRichLines(cell.items);
      const cellW = colDxa.slice(cell.c, cell.c + cell.colSpan).reduce((s, w) => s + w, 0);
      const cellPtW = cell.x1 - cell.x0;
      const subs = (cell.subTables || []).map((st) => ({ kind: 'sub', y0: st.y0, tbl: st }));
      const lns = cellLines.map((ln) => ({ kind: 'ln', y0: ln.top, ln }));
      const ordered = [...lns, ...subs].sort((a, b) => a.y0 - b.y0);
      const cellChildren = [];
      for (const node of ordered) {
        if (node.kind === 'sub') {
          cellChildren.push(_buildDocxTable(D, node.tbl, Math.max(80, cellPtW - 10), plainTextOut));
        } else {
          const ln = node.ln;
          const lGap = ln.x0 - cell.x0, rGap = cell.x1 - ln.x1;
          let align = D.AlignmentType.LEFT;
          if (cellPtW > 30 && lGap > 6 && rGap > 6 && Math.abs(lGap - rGap) <= Math.max(10, cellPtW * 0.15)) align = D.AlignmentType.CENTER;
          else if (cellPtW > 30 && lGap > cellPtW * 0.3 && rGap <= 10) align = D.AlignmentType.RIGHT;
          const buf = { s: '' };
          const runs = _lineToRuns(D, ln, buf);
          if (plainTextOut && plainTextOut.s.length < 2000) plainTextOut.s += buf.s + '\t';
          cellChildren.push(new D.Paragraph({ alignment: align, spacing: { before: 20, after: 20, line: 250 }, children: runs }));
        }
      }
      // OOXML yêu cầu TableCell luôn kết thúc bằng 1 Paragraph sau Table con
      if (!cellChildren.length || ordered[ordered.length - 1]?.kind === 'sub') {
        cellChildren.push(new D.Paragraph({ spacing: { before: 10, after: 10 }, children: [new D.TextRun({ text: '' })] }));
      }

      return new D.TableCell({
        width: { size: cellW, type: D.WidthType.DXA },
        rowSpan: cell.rowSpan > 1 ? cell.rowSpan : undefined,
        columnSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
        borders: cellBorders,
        shading: cell.fill ? { type: D.ShadingType.CLEAR, color: 'auto', fill: cell.fill } : undefined,
        margins: { top: 60, bottom: 60, left: 90, right: 90 },
        children: cellChildren,
      });
    }),
  }));

  if (plainTextOut && plainTextOut.s.length < 2000) plainTextOut.s += '\n';
  return new D.Table({
    width: { size: tableDxa, type: D.WidthType.DXA },
    columnWidths: colDxa,
    rows: docxRows,
  });
}

/** Dựng section Word (.docx) cho 1 trang đã phân tích */
function buildDocxSection(D, pageAnalysis, pageIdx) {
  const { width, height, blocks } = pageAnalysis;
  const lineBlocks = blocks.filter((b) => b.type === 'line').map((b) => b.line);
  const allX0 = [
    ...lineBlocks.map((l) => l.x0),
    ...blocks.filter((b) => b.type === 'table').map((t) => t.x0),
  ];
  const allX1 = [
    ...lineBlocks.map((l) => l.x1),
    ...blocks.filter((b) => b.type === 'table').map((t) => t.x1),
  ];
  const leftPt = allX0.length ? Math.max(24, Math.min(72, Math.min(...allX0))) : 54;
  const rightPt = allX1.length ? Math.max(24, Math.min(72, width - Math.max(...allX1))) : 54;
  const contentW = Math.max(120, width - leftPt - rightPt);

  const pageProps = {
    page: {
      size: { width: Math.round(width * 20), height: Math.round(height * 20) },
      margin: { top: 640, bottom: 640, left: Math.round(leftPt * 20), right: Math.round(rightPt * 20) },
    },
  };

  const children = [];
  const plain = { s: '' };
  let prevBottom = null;

  for (let bi = 0; bi < blocks.length; bi++) {
    const blk = blocks[bi];
    const gapPt = prevBottom == null ? 0 : Math.max(0, blk.y0 - prevBottom);
    prevBottom = blk.y1;

    if (blk.type === 'table') {
      if (gapPt > 6) children.push(new D.Paragraph({ spacing: { before: Math.round(gapPt * 14), after: 0 }, children: [] }));
      children.push(_buildDocxTable(D, blk, contentW, plain));
      continue;
    }

    if ((blk.type === 'math' || blk.type === 'image') && blk.box && blk.box.png) {
      const boxW = blk.box.x1 - blk.box.x0, boxH = blk.box.y1 - blk.box.y0;
      const maxW = contentW * (96 / 72);
      let wPx = Math.max(12, Math.round(boxW * (96 / 72)));
      let hPx = Math.max(12, Math.round(boxH * (96 / 72)));
      if (wPx > maxW) { const k = maxW / wPx; wPx = Math.round(wPx * k); hPx = Math.round(hPx * k); }
      children.push(new D.Paragraph({
        alignment: D.AlignmentType.CENTER,
        spacing: { before: Math.max(60, Math.round(gapPt * 16)), after: 60 },
        children: [new D.ImageRun({ data: blk.box.png, transformation: { width: wPx, height: hPx } })],
      }));
      if (plain.s.length < 2000) plain.s += (blk.type === 'math' ? '[Công thức toán]\n' : '[Hình ảnh]\n');
      continue;
    }

    if (blk.type === 'line') {
      const ln = blk.line;
      const lGap = Math.max(0, ln.x0 - leftPt);
      const rGap = Math.max(0, (width - rightPt) - ln.x1);
      const spanW = ln.x1 - ln.x0;
      let align = D.AlignmentType.LEFT;
      let indent = undefined;

      if (spanW < contentW * 0.84 && lGap > 18 && rGap > 18 && Math.abs(lGap - rGap) <= Math.max(22, contentW * 0.08)) {
        align = D.AlignmentType.CENTER;
      } else if (spanW < contentW * 0.65 && lGap > contentW * 0.35 && rGap <= 28) {
        align = D.AlignmentType.RIGHT;
      } else {
        if (spanW >= contentW * 0.88 && rGap <= 18) align = D.AlignmentType.JUSTIFIED;
        if (lGap > 8 && lGap < contentW * 0.55) indent = { left: Math.round(lGap * 20) };
      }

      const buf = { s: '' };
      const runs = _lineToRuns(D, ln, buf);
      if (plain.s.length < 2000) plain.s += buf.s + '\n';
      children.push(new D.Paragraph({
        alignment: align,
        indent,
        spacing: { before: Math.min(360, Math.round(gapPt * 16)), after: 0, line: 268 },
        children: runs,
      }));
    }
  }

  if (!children.length) {
    children.push(new D.Paragraph({
      children: [new D.TextRun({ text: `[Trang ${pageIdx + 1} không có nội dung văn bản]`, italics: true, color: '888888' })],
    }));
  }
  return { section: { properties: pageProps, children }, previewText: plain.s };
}

/** Chuyển kết quả phân tích 1 trang sang danh sách hàng + vùng gộp ô (!merges) cho Excel (hỗ trợ cả bảng con lồng nhau) */
function buildXlsxPageRows(pageAnalysis, parseNumFn, detectNums = true) {
  const rows = [];
  const merges = [];
  const pctMarks = [];
  let cellCount = 0;

  const appendTable = (blk) => {
    if (rows.length && rows[rows.length - 1].some((x) => x !== '')) rows.push([]);
    const baseR = rows.length;
    const R = blk.rows.length;
    const C = blk.colWidths.length;
    const grid = Array.from({ length: R }, () => Array(C).fill(''));
    const extraSubs = [];

    for (const rowCells of blk.rows) {
      for (const cell of rowCells) {
        if (cell.subTables && cell.subTables.length) extraSubs.push(...cell.subTables);
        const cellLines = groupRichLines(cell.items);
        const rawTxt = cellLines.map((ln) => {
          const b = { s: '' };
          for (let i = 0; i < ln.items.length; i++) {
            const it = ln.items[i];
            if (i > 0 && it.x - (ln.items[i - 1].x + ln.items[i - 1].w) > (ln.baseSize || 10) * 0.16) b.s += ' ';
            b.s += it.str || '';
          }
          return b.s.trim();
        }).filter(Boolean).join('\n');

        if (rawTxt) {
          const numVal = detectNums && !rawTxt.includes('\n') ? parseNumFn(rawTxt) : null;
          grid[cell.r][cell.c] = numVal != null ? numVal : rawTxt;
          if (numVal != null && rawTxt.trim().endsWith('%')) pctMarks.push([baseR + cell.r, cell.c]);
          cellCount++;
        }
        if (cell.rowSpan > 1 || cell.colSpan > 1) {
          merges.push({
            s: { r: baseR + cell.r, c: cell.c },
            e: { r: baseR + cell.r + cell.rowSpan - 1, c: cell.c + cell.colSpan - 1 },
          });
        }
      }
    }
    rows.push(...grid);
    extraSubs.forEach(appendTable);
  };

  for (const blk of pageAnalysis.blocks) {
    if (blk.type === 'table') {
      appendTable(blk);
    } else if (blk.type === 'line') {
      const ln = blk.line;
      let txt = '';
      for (let i = 0; i < ln.items.length; i++) {
        const it = ln.items[i];
        if (i > 0 && it.x - (ln.items[i - 1].x + ln.items[i - 1].w) > (ln.baseSize || 10) * 0.18) txt += ' ';
        txt += it.kind === 'math' ? '[Công thức]' : (it.str || '');
      }
      txt = txt.trim();
      if (txt) {
        rows.push([txt]);
        cellCount++;
      }
    }
  }
  return { rows, merges, pctMarks, cellCount };
}
