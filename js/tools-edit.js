'use strict';
/* ===== Nhóm 2: Chỉnh sửa ===== */

/* ---------- Đổi tên PDF ---------- */
TOOLS.push({
  id: 'rename', group: 'edit', icon: 'rename', name: 'Đổi tên tệp',
  desc: 'Đổi tên tệp hàng loạt theo mẫu và sửa metadata',
  accept: 'pdf', multiple: true, runLabel: 'Đổi tên tệp',
  init(ctx) {
    const apply = () => {
      const pat = ctx.val('pattern') || '{ten}';
      const d = new Date();
      const ngay = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const pad = String(ctx.files.length).length;
      $$('.rn-row input', ctx.work).forEach((inp, i) => {
        inp.value = pat.replace(/\{ten\}/g, baseName(ctx.files[i].name))
          .replace(/\{stt\}/g, String(i + 1).padStart(Math.max(2, pad), '0'))
          .replace(/\{ngay\}/g, ngay);
      });
    };
    const meta = h('div', { id: 'rn-meta', hidden: true },
      ui.row(ui.field('Tiêu đề (Title)', ui.text('mTitle')), ui.field('Tác giả (Author)', ui.text('mAuthor', 'VietinBank'))),
      ui.row(ui.field('Chủ đề (Subject)', ui.text('mSubject')), ui.field('Từ khoá (Keywords)', ui.text('mKeywords', '', 'cách nhau bằng dấu phẩy'))));
    ctx.opts.append(
      ui.row(ui.field('Mẫu đặt tên', ui.text('pattern', '{ten}', '{ten}_{ngay}'), 'Biến: {ten} tên gốc · {stt} số thứ tự · {ngay} ngày hôm nay (yyyymmdd)'),
        h('div', { class: 'field field-btn' }, h('button', { class: 'btn ghost', onclick: apply }, 'Áp dụng mẫu cho tất cả'))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'meta', onchange: (e) => (meta.hidden = !e.target.checked) }),
        h('span', null, 'Cập nhật thông tin tài liệu (metadata) trong tệp')),
      meta,
    );
  },
  async onFiles(ctx) {
    ctx.work.className = 'rn-list';
    ctx.work.innerHTML = '';
    ctx.files.forEach((f) => ctx.work.append(h('div', { class: 'rn-row' },
      h('span', { class: 'rn-old', title: f.name }, f.name), h('span', { class: 'rn-arrow' }, '→'),
      h('input', { type: 'text', value: baseName(f.name) }), h('span', { class: 'muted' }, '.pdf'))));
  },
  async run(ctx) {
    const names = $$('.rn-row input', ctx.work).map((i) => safeName(i.value));
    const outs = [];
    for (let i = 0; i < ctx.files.length; i++) {
      ctx.progress(i, ctx.files.length, 'Đang xử lý ' + ctx.files[i].name);
      let blob = ctx.files[i];
      if (ctx.val('meta')) {
        const d = await loadFilePdf(ctx.files[i]);
        const t = ctx.val('mTitle'), a = ctx.val('mAuthor'), s = ctx.val('mSubject'), k = ctx.val('mKeywords');
        if (t) d.setTitle(t);
        if (a) d.setAuthor(a);
        if (s) d.setSubject(s);
        if (k) d.setKeywords(k.split(',').map((x) => x.trim()).filter(Boolean));
        d.setModificationDate(new Date());
        blob = pdfBlob(await d.save());
      } else blob = new Blob([await ctx.files[i].arrayBuffer()], { type: 'application/pdf' });
      outs.push({ name: names[i] + '.pdf', blob });
    }
    return outs;
  },
});

/* ---------- Thêm hình mờ ---------- */
TOOLS.push({
  id: 'watermark', group: 'edit', icon: 'watermark', name: 'Chèn hình mờ',
  desc: 'Đóng dấu mờ bảo mật dạng văn bản hoặc biểu trưng',
  accept: 'pdf', runLabel: 'Chèn hình mờ',
  init(ctx) {
    const upd = () => {
      $('#wm-text', ctx.opts).hidden = ctx.val('kind') !== 'text';
      $('#wm-img', ctx.opts).hidden = ctx.val('kind') !== 'image';
    };
    ctx.state.img = null;
    ctx.opts.append(
      ui.field('Loại hình mờ', ui.radios('kind', [['text', 'Chữ'], ['image', 'Ảnh / logo']], 'text', upd)),
      h('div', { id: 'wm-text' },
        ui.field('Nội dung', ui.text('text', 'VIETINBANK - TÀI LIỆU NỘI BỘ')),
        ui.row(ui.field('Cỡ chữ (pt)', ui.num('size', 48, 6, 300)), ui.field('Màu', ui.color('color', '#d71249')))),
      h('div', { id: 'wm-img', hidden: true },
        ui.field('Ảnh (PNG/JPG)', h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: async (e) => {
          const f = e.target.files[0];
          if (f) ctx.state.img = { bytes: await readBytes(f), png: f.type === 'image/png' };
        } })),
        ui.field('Chiều rộng ảnh (% bề rộng trang)', ui.range('imgw', 40, 5, 100, 1, (v) => v + '%'))),
      ui.row(
        ui.field('Độ trong suốt', ui.range('opacity', 0.2, 0.05, 1, 0.05, (v) => Math.round(v * 100) + '%')),
        ui.field('Góc xoay', ui.range('angle', 45, -90, 90, 5, (v) => v + '°'))),
      ui.row(
        ui.field('Bố cục', ui.radios('layout', [['center', 'Giữa trang'], ['tile', 'Lặp kín trang']], 'center')),
        ui.field('Áp dụng cho trang', ui.text('pages', '', 'Bỏ trống = tất cả; VD: 1-3, 5'))),
    );
  },
  async run(ctx) {
    const f = ctx.files[0];
    const d = await loadFilePdf(f);
    const pages = d.getPages();
    const sel = pageSet(ctx.val('pages'), pages.length);
    const kind = ctx.val('kind'), opacity = ctx.val('opacity'), ang = ctx.val('angle'), tile = ctx.val('layout') === 'tile';
    let font, img, text, size, color;
    if (kind === 'text') {
      text = (ctx.val('text') || '').trim();
      if (!text) throw new Error('Hãy nhập nội dung hình mờ.');
      font = await embedVNFont(d);
      size = ctx.val('size') || 48;
      color = hexToRgb(ctx.val('color'));
    } else {
      if (!ctx.state.img) throw new Error('Hãy chọn ảnh làm hình mờ.');
      img = ctx.state.img.png ? await d.embedPng(ctx.state.img.bytes) : await d.embedJpg(ctx.state.img.bytes);
    }
    pages.forEach((page, i) => {
      if (!sel.has(i)) return;
      const g = pageGeom(page);
      const th = ((ang + g.R) * Math.PI) / 180;
      let w, hh;
      if (kind === 'text') { w = font.widthOfTextAtSize(text, size); hh = size * 0.72; }
      else { w = g.vw * ctx.val('imgw') / 100; hh = w * img.height / img.width; }
      const drawAt = (cx, cy) => { // cx,cy: tâm theo toạ độ PDF
        const x = cx - (w / 2) * Math.cos(th) + (hh / 2) * Math.sin(th);
        const y = cy - (w / 2) * Math.sin(th) - (hh / 2) * Math.cos(th);
        if (kind === 'text') page.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(ang + g.R) });
        else page.drawImage(img, { x, y, width: w, height: hh, opacity, rotate: degrees(ang + g.R) });
      };
      const cx = g.box.x + g.W / 2, cy = g.box.y + g.H / 2;
      if (!tile) drawAt(cx, cy);
      else {
        const sx = w * 0.9 + 80, sy = Math.max(hh * 3, 120);
        const span = Math.hypot(g.W, g.H);
        let row = 0;
        for (let y = -span / 2; y <= span / 2; y += sy, row++) {
          for (let x = -span / 2 + (row % 2 ? sx / 2 : 0); x <= span / 2; x += sx) {
            const px = cx + x * Math.cos(th) - y * Math.sin(th);
            const py = cy + x * Math.sin(th) + y * Math.cos(th);
            if (px < g.box.x - w || px > g.box.x + g.W + w || py < g.box.y - w || py > g.box.y + g.H + w) continue;
            drawAt(px, py);
          }
        }
      }
    });
    return [{ name: `${baseName(f.name)}_hinh_mo.pdf`, blob: pdfBlob(await d.save()) }];
  },
});

/* ---------- Ghi chú PDF ---------- */
TOOLS.push({
  id: 'annotate', group: 'edit', icon: 'note', name: 'Chú thích & đánh dấu',
  desc: 'Vẽ tay, tô sáng nội dung và gắn ghi chú trên trang',
  accept: 'pdf', runLabel: 'Lưu chú thích', wide: true,
  init(ctx) {
    const st = ctx.state;
    st.tool = 'pen';
    st.sizes = { pen: 2, marker: 14, type: 14, square: 2 };
    const sizeInp = ui.num('asize', 2, 1, 72);
    sizeInp.addEventListener('input', () => (st.sizes[st.tool] = +sizeInp.value || 1));
    const tb = h('div', { class: 'toolbar sticky' },
      ...[['pen', 'Bút vẽ'], ['marker', 'Tô sáng'], ['type', 'Chữ'], ['square', 'Khung']].map(([t, l]) =>
        h('button', { class: 'btn tool-btn' + (t === 'pen' ? ' on' : ''), 'data-t': t, onclick: (e) => {
          st.tool = t;
          $$('.tool-btn', tb).forEach((b) => b.classList.toggle('on', b.dataset.t === t));
          sizeInp.value = st.sizes[t];
          if (t === 'marker' && ctx.val('acolor') === '#d71249') $('[name=acolor]', tb).value = '#ffd400';
        } }, icon(t), l)),
      h('span', { class: 'sep' }),
      h('label', { class: 'mini' }, 'Màu', ui.color('acolor', '#d71249')),
      h('label', { class: 'mini' }, 'Cỡ', sizeInp),
      h('span', { class: 'sep' }),
      h('button', { class: 'btn ghost', onclick: () => {
        const last = st.history.pop();
        if (last) { st.ops[last].pop(); this.redraw(ctx, last); }
      } }, icon('undo'), 'Hoàn tác'),
      h('button', { class: 'btn ghost', onclick: () => {
        if (!confirmClear()) return;
        Object.keys(st.ops).forEach((k) => { st.ops[k] = []; this.redraw(ctx, +k); });
        st.history = [];
      } }, icon('trash'), 'Xoá hết'));
    ctx.opts.append(tb);
    function confirmClear() { return st.history.length ? window.confirm('Xoá toàn bộ ghi chú đã vẽ?') : false; }
  },
  redraw(ctx, idx) {
    const p = ctx.state.pages[idx];
    const c = p.overlay, g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    const k = p.scale * DPR;
    g.setTransform(k, 0, 0, k, 0, 0);
    for (const op of ctx.state.ops[idx]) drawOp(g, op);
    function drawOp(g, op) {
      g.save();
      g.strokeStyle = g.fillStyle = op.color;
      g.lineWidth = op.size; g.lineCap = 'round'; g.lineJoin = 'round';
      if (op.t === 'pen' || op.t === 'marker') {
        if (op.t === 'marker') { g.globalAlpha = 0.4; g.globalCompositeOperation = 'multiply'; g.lineCap = 'butt'; }
        g.beginPath();
        op.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        if (op.pts.length === 1) g.lineTo(op.pts[0][0] + 0.1, op.pts[0][1]);
        g.stroke();
      } else if (op.t === 'square') {
        g.strokeRect(op.x, op.y, op.w, op.h);
      } else if (op.t === 'type') {
        g.font = `${op.size}px "DejaVu Sans", Arial, sans-serif`;
        g.textBaseline = 'alphabetic';
        op.text.split('\n').forEach((ln, i) => g.fillText(ln, op.x, op.y + op.size * (0.85 + i * 1.25)));
      }
      g.restore();
    }
  },
  async onFiles(ctx) {
    const st = ctx.state;
    st.ops = {}; st.history = [];
    ctx.work.className = 'stack';
    const { pages } = await buildPageStack(ctx.work, ctx.files[0], {
      onPage: (p) => {
        st.ops[p.index] = [];
        const ov = h('canvas', { class: 'pg-overlay', width: Math.ceil(p.w * DPR), height: Math.ceil(p.h * DPR) });
        p.overlay = ov;
        p.wrap.append(ov);
        const pt = (e) => { const r = ov.getBoundingClientRect(); return [(e.clientX - r.left) / p.scale, (e.clientY - r.top) / p.scale]; };
        let cur = null;
        ov.addEventListener('pointerdown', (e) => {
          if (st.editing) return;
          const [x, y] = pt(e);
          const color = ctx.val('acolor'), size = st.sizes[st.tool];
          if (st.tool === 'type') { e.preventDefault(); this.textBox(ctx, p, x, y, color, size); return; }
          ov.setPointerCapture(e.pointerId);
          cur = st.tool === 'square' ? { t: 'square', x, y, w: 0, h: 0, x0: x, y0: y, color, size }
            : { t: st.tool, pts: [[x, y]], color, size };
          st.ops[p.index].push(cur);
          this.redraw(ctx, p.index);
        });
        ov.addEventListener('pointermove', (e) => {
          if (!cur) return;
          const [x, y] = pt(e);
          if (cur.t === 'square') { cur.x = Math.min(x, cur.x0); cur.y = Math.min(y, cur.y0); cur.w = Math.abs(x - cur.x0); cur.h = Math.abs(y - cur.y0); }
          else cur.pts.push([x, y]);
          this.redraw(ctx, p.index);
        });
        const end = () => {
          if (!cur) return;
          if (cur.t === 'square' && (cur.w < 2 || cur.h < 2)) st.ops[p.index].pop();
          else st.history.push(p.index);
          cur = null;
          this.redraw(ctx, p.index);
        };
        ov.addEventListener('pointerup', end);
        ov.addEventListener('pointercancel', end);
      },
    });
    st.pages = pages;
  },
  textBox(ctx, p, x, y, color, size) {
    const st = ctx.state;
    st.editing = true;
    const ta = h('textarea', { class: 'float-text', rows: 1, placeholder: 'Nhập ghi chú…', style: {
      left: x * p.scale + 'px', top: y * p.scale + 'px', color, fontSize: size * p.scale + 'px', lineHeight: 1.25,
    } });
    p.wrap.append(ta);
    setTimeout(() => ta.focus(), 0);
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; });
    ta.addEventListener('blur', () => {
      const text = ta.value.replace(/\s+$/, '');
      ta.remove();
      st.editing = false;
      if (text) { st.ops[p.index].push({ t: 'type', x, y, text, color, size }); st.history.push(p.index); this.redraw(ctx, p.index); }
    });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ta.value = ''; ta.blur(); } });
  },
  async run(ctx) {
    const st = ctx.state;
    if (st.editing) document.activeElement.blur();
    const total = Object.values(st.ops).reduce((s, a) => s + a.length, 0);
    if (!total) throw new Error('Chưa có ghi chú nào. Hãy vẽ hoặc thêm chữ lên trang.');
    const d = await loadFilePdf(ctx.files[0]);
    const needFont = Object.values(st.ops).some((a) => a.some((o) => o.t === 'type'));
    const font = needFont ? await embedVNFont(d) : null;
    d.getPages().forEach((page, i) => {
      const ops = st.ops[i];
      if (!ops || !ops.length) return;
      const g = pageGeom(page);
      const path = (pts, close) => pts.map(([x, y], k) => { const q = v2p(g, x, y); return `${k ? 'L' : 'M'}${q.x.toFixed(2)} ${(-q.y).toFixed(2)}`; }).join(' ') + (close ? ' Z' : '');
      for (const op of ops) {
        const color = hexToRgb(op.color);
        if (op.t === 'pen' || op.t === 'marker') {
          const pts = op.pts.length === 1 ? [op.pts[0], [op.pts[0][0] + 0.1, op.pts[0][1]]] : op.pts;
          page.drawSvgPath(path(pts), {
            x: 0, y: 0, borderColor: color, borderWidth: op.size,
            borderLineCap: op.t === 'pen' ? LineCapStyle.Round : LineCapStyle.Butt,
            ...(op.t === 'marker' ? { borderOpacity: 0.4, blendMode: BlendMode.Multiply } : {}),
          });
        } else if (op.t === 'square') {
          page.drawSvgPath(path([[op.x, op.y], [op.x + op.w, op.y], [op.x + op.w, op.y + op.h], [op.x, op.y + op.h]], true),
            { x: 0, y: 0, borderColor: color, borderWidth: op.size });
        } else if (op.t === 'type') {
          op.text.split('\n').forEach((ln, k) => {
            if (!ln) return;
            const q = v2p(g, op.x, op.y + op.size * (0.85 + k * 1.25));
            page.drawText(ln, { x: q.x, y: q.y, size: op.size, font, color, rotate: degrees(g.R) });
          });
        }
      }
    });
    return [{ name: `${baseName(ctx.files[0].name)}_ghi_chu.pdf`, blob: pdfBlob(await d.save()) }];
  },
});

/* ---------- Sửa chữ PDF ---------- */
TOOLS.push({
  id: 'edittext', group: 'edit', icon: 'edit', name: 'Sửa nội dung văn bản',
  desc: 'Chỉnh sửa trực tiếp văn bản hoặc thêm chữ mới',
  accept: 'pdf', runLabel: 'Lưu nội dung', wide: true,
  init(ctx) {
    const st = ctx.state;
    st.mode = 'edit';
    st.erases = [];
    const tb = h('div', { class: 'toolbar sticky' },
      ...[['edit', 'Sửa chữ có sẵn', 'edit'], ['add', 'Thêm chữ mới', 'plus'], ['erase', 'Xoá vùng', 'trash']].map(([m, l, ic]) =>
        h('button', { class: 'btn tool-btn' + (m === 'edit' ? ' on' : ''), 'data-m': m, onclick: () => {
          st.mode = m;
          $$('.tool-btn', tb).forEach((b) => b.classList.toggle('on', b.dataset.m === m));
          ctx.work.classList.toggle('mode-add', m === 'add');
          ctx.work.classList.toggle('mode-erase', m === 'erase');
        } }, icon(ic), l)),
      h('span', { class: 'sep' }),
      h('label', { class: 'mini' }, 'Màu chữ', ui.color('tcolor', '#000000')),
      h('label', { class: 'mini' }, ui.check('cover', 'Phủ màu nền', false), ui.color('bgcolor', '#ffffff')),
      h('label', { class: 'mini' }, 'Cỡ chữ mới', ui.num('nsize', 12, 4, 96)),
      h('span', { class: 'muted', id: 'et-count' }, ''));
    ctx.opts.append(tb, ui.note('• Sửa chữ có sẵn: bấm khung nét đứt để sửa trực tiếp trên nền gốc.\n• Xoá vùng: kéo chuột quét vùng chữ hoặc ảnh cần xoá (xoá vĩnh viễn nội dung bằng PDFium và phủ màu nền đã chọn).\n• Thêm chữ mới: bấm vào vị trí bất kỳ (kể cả ngay trên vùng vừa xoá) để viết nội dung mới.'));
  },
  count(ctx) {
    const st = ctx.state;
    const n = Object.keys(st.edits || {}).length + (st.adds || []).filter((a) => a.text).length + (st.erases || []).length;
    $('#et-count', ctx.opts).textContent = n ? `${n} thay đổi` : '';
  },
  addEraseBox(ctx, p, layer, x, y, w, hh) {
    const st = ctx.state;
    if (w < 2 || hh < 2) return;
    const color = ctx.val('bgcolor') || '#ffffff';
    const rec = { page: p.index, x, y, w, h: hh, color };
    const el = h('div', {
      class: 'ebox',
      title: 'Vùng sẽ bị xoá',
      style: {
        left: x * p.scale + 'px', top: y * p.scale + 'px',
        width: w * p.scale + 'px', height: hh * p.scale + 'px',
        background: color,
      },
    }, h('button', {
      type: 'button', class: 'placed-x', title: 'Huỷ vùng xoá này', 'aria-label': 'Huỷ vùng xoá này',
      onclick: (e) => { e.stopPropagation(); el.remove(); const idx = st.erases.indexOf(rec); if (idx >= 0) st.erases.splice(idx, 1); this.count(ctx); },
    }, '×'));
    rec.el = el;
    layer.append(el);
    st.erases.push(rec);
    this.count(ctx);
  },
  async onFiles(ctx) {
    const st = ctx.state;
    st.edits = {}; st.adds = []; st.erases = [];
    this.count(ctx);
    ctx.work.className = 'stack' + (st.mode === 'add' ? ' mode-add' : '') + (st.mode === 'erase' ? ' mode-erase' : '');
    let textless = 0;
    const { pages } = await buildPageStack(ctx.work, ctx.files[0], {
      onPage: (p) => {
        const layer = h('div', { class: 'txt-layer' });
        p.wrap.append(layer);
        const pt = (e) => { const r = layer.getBoundingClientRect(); return [(e.clientX - r.left) / p.scale, (e.clientY - r.top) / p.scale]; };
        let start = null, ghost = null;
        layer.addEventListener('pointerdown', (e) => {
          if (st.mode !== 'erase' || e.target !== layer) return;
          start = pt(e);
          layer.setPointerCapture(e.pointerId);
          ghost = h('div', { class: 'ebox ghost' });
          layer.append(ghost);
        });
        layer.addEventListener('pointermove', (e) => {
          if (!start || !ghost) return;
          const [x, y] = pt(e);
          Object.assign(ghost.style, {
            left: Math.min(x, start[0]) * p.scale + 'px',
            top: Math.min(y, start[1]) * p.scale + 'px',
            width: Math.abs(x - start[0]) * p.scale + 'px',
            height: Math.abs(y - start[1]) * p.scale + 'px',
          });
        });
        const finishErase = (e) => {
          if (!start) return;
          const [x, y] = pt(e);
          if (ghost) { ghost.remove(); ghost = null; }
          this.addEraseBox(ctx, p, layer, Math.min(x, start[0]), Math.min(y, start[1]), Math.abs(x - start[0]), Math.abs(y - start[1]));
          start = null;
        };
        layer.addEventListener('pointerup', finishErase);
        layer.addEventListener('pointercancel', () => { if (ghost) { ghost.remove(); ghost = null; } start = null; });
        layer.addEventListener('click', (e) => {
          if (st.mode !== 'add' || e.target !== layer) return;
          const [x, y] = pt(e);
          this.addBox(ctx, p, layer, x, y);
        });
        p.page.getTextContent().then((tc) => {
          let n = 0;
          tc.items.forEach((it, k) => {
            if (!it.str || !it.str.trim()) return;
            const tx = pdfjsLib.Util.transform(p.vp.transform, it.transform);
            if (Math.abs(tx[1]) > 0.01 || Math.abs(tx[2]) > 0.01 || tx[0] <= 0) return; // chỉ chữ nằm ngang
            const fh = Math.hypot(tx[2], tx[3]);
            n++;
            const key = `${p.index}:${k}`;
            const box = h('span', { class: 'txt-item', contenteditable: 'plaintext-only', spellcheck: false, style: {
              left: tx[4] + 'px', top: tx[5] - fh * 0.92 + 'px', minWidth: it.width * p.scale + 'px',
              height: fh * 1.15 + 'px', fontSize: fh + 'px', lineHeight: fh * 1.15 + 'px',
            } }, it.str);
            box.addEventListener('focus', () => box.classList.add('editing'));
            box.addEventListener('blur', () => {
              box.classList.remove('editing');
              const v = box.textContent;
              if (v !== it.str) { st.edits[key] = { page: p.index, item: it, text: v }; box.classList.add('changed'); }
              else { delete st.edits[key]; box.classList.remove('changed'); }
              this.count(ctx);
            });
            box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); box.blur(); } });
            layer.append(box);
          });
          if (!n) { textless++; if (textless === 1) toast('Trang không có lớp chữ (bản scan) — dùng “Xoá vùng” để xoá nội dung cũ và “Thêm chữ mới” để viết đè.', 'warn'); }
        });
      },
    });
    st.pages = pages;
  },
  addBox(ctx, p, layer, x, y) {
    const st = ctx.state;
    const size = ctx.val('nsize') || 12, color = ctx.val('tcolor');
    const rec = { page: p.index, x, y, size, color, text: '' };
    st.adds.push(rec);
    const box = h('span', { class: 'txt-item new editing', contenteditable: 'plaintext-only', spellcheck: false, style: {
      left: x * p.scale + 'px', top: y * p.scale + 'px', fontSize: size * p.scale + 'px', color,
      lineHeight: size * p.scale * 1.15 + 'px', minWidth: '40px',
    } });
    layer.append(box);
    setTimeout(() => box.focus(), 0);
    box.addEventListener('blur', () => {
      rec.text = box.textContent;
      if (!rec.text.trim()) { box.remove(); st.adds.splice(st.adds.indexOf(rec), 1); }
      this.count(ctx);
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); box.blur(); } });
  },
  async run(ctx) {
    const st = ctx.state;
    document.activeElement?.blur?.();
    const edits = Object.values(st.edits || {});
    const adds = (st.adds || []).filter((a) => a.text.trim());
    const erases = st.erases || [];
    if (!edits.length && !adds.length && !erases.length) throw new Error('Chưa có thay đổi nào.');

    let bytes = await readBytes(ctx.files[0]);

    // 1) Xoá vĩnh viễn vùng ảnh / chữ đã quét bằng PDFium (mode 'all')
    const erasePdfRects = [];
    if (erases.length) {
      const geoDoc = await loadPdfLib(bytes);
      const gpages = geoDoc.getPages();
      const byPage = new Map();
      for (const b of erases) {
        const g = pageGeom(gpages[b.page]);
        const c = [v2p(g, b.x, b.y), v2p(g, b.x + b.w, b.y + b.h)];
        const l = Math.min(c[0].x, c[1].x), r = Math.max(c[0].x, c[1].x);
        const bt = Math.min(c[0].y, c[1].y), t = Math.max(c[0].y, c[1].y);
        if (!byPage.has(b.page)) byPage.set(b.page, []);
        byPage.get(b.page).push([l, t, r, bt]);
        erasePdfRects.push({ page: b.page, l, bt, w: r - l, h: t - bt, color: b.color });
      }
      try {
        ctx.progress(0, 3, 'Đang xoá vùng nội dung đã chọn (PDFium)…');
        const res = await pdfiumRedact(bytes, [...byPage].map(([page, rects]) => ({ page, rects })), 'all');
        bytes = res.bytes;
      } catch (err) {
        console.warn(err);
        toast('Không xoá được vùng bằng PDFium, chuyển sang phủ màu nền.', 'warn');
      }
    }

    // 2) Xoá hẳn chữ cũ bằng PDFium (chỉ xoá chữ, giữ nền/hình)
    const regions = new Map();
    for (const e of edits) {
      const [a, b, c, dd, ex, fy] = e.item.transform;
      const fs = Math.hypot(c, dd) || Math.hypot(a, b);
      if (Math.abs(b) > 0.01) continue;
      const r = [ex + 0.3, fy + fs * 0.62, ex + Math.max(1, e.item.width) - 0.3, fy - fs * 0.12];
      if (!regions.has(e.page)) regions.set(e.page, []);
      regions.get(e.page).push(r);
    }
    let removed = 0;
    if (regions.size) {
      try {
        ctx.progress(1, 3, 'Đang xoá chữ cũ (PDFium)…');
        const r = await pdfiumRedact(bytes, [...regions].map(([page, rects]) => ({ page, rects })), 'text');
        bytes = r.bytes; removed = r.changed;
      } catch (err) { console.warn(err); toast('Không xoá được chữ cũ bằng PDFium, chuyển sang phủ màu nền.', 'warn'); }
    }

    ctx.progress(2, 3, 'Đang hoàn thiện tệp…');
    const d = await loadPdfLib(bytes);
    const needFont = edits.some((e) => e.text) || adds.length > 0;
    const font = needFont ? await embedVNFont(d) : null;
    const color = hexToRgb(ctx.val('tcolor')), bg = hexToRgb(ctx.val('bgcolor'));
    const cover = ctx.val('cover') || (regions.size && !removed);
    const pages = d.getPages();

    // Phủ nền sạch cho các vùng xoá trước khi vẽ chữ mới lên trên
    for (const r of erasePdfRects) {
      pages[r.page].drawRectangle({ x: r.l, y: r.bt, width: r.w, height: r.h, color: hexToRgb(r.color) });
    }
    for (const e of edits) {
      const page = pages[e.page];
      const [a, b, c, dd, ex, fy] = e.item.transform;
      const fs = Math.hypot(c, dd) || Math.hypot(a, b);
      const th = Math.atan2(b, a);
      if (cover) {
        const ux = Math.cos(th), uy = Math.sin(th), vx = -Math.sin(th), vy = Math.cos(th);
        const ox = ex - 1 * ux - 0.28 * fs * vx, oy = fy - 1 * uy - 0.28 * fs * vy;
        page.drawRectangle({ x: ox, y: oy, width: Math.max(e.item.width, 0) + 2, height: fs * 1.25, color: bg, rotate: degrees((th * 180) / Math.PI) });
      }
      if (e.text) page.drawText(e.text, { x: ex, y: fy, size: fs, font, color, rotate: degrees((th * 180) / Math.PI) });
    }
    for (const t of adds) {
      const page = pages[t.page];
      const g = pageGeom(page);
      const q = v2p(g, t.x, t.y + t.size * 0.88);
      page.drawText(t.text, { x: q.x, y: q.y, size: t.size, font, color: hexToRgb(t.color), rotate: degrees(g.R) });
    }
    const parts = [
      erases.length ? `${erases.length} vùng xoá` : '',
      edits.length ? `${edits.length} chỗ sửa` : '',
      adds.length ? `${adds.length} chữ thêm mới` : '',
    ].filter(Boolean).join(', ');
    return [{
      name: `${baseName(ctx.files[0].name)}_da_sua.pdf`,
      blob: pdfBlob(await d.save({ useObjectStreams: true })),
      note: `Đã áp dụng ${parts}.`,
    }];
  },
});

/* ---------- Quản lý trang ---------- */
TOOLS.push({
  id: 'pages', group: 'basic', icon: 'pages', name: 'Quản lý trang',
  desc: 'Sắp xếp, xoay, nhân bản hoặc trích xuất trang',
  accept: 'pdf', runLabel: 'Xuất tài liệu',
  init(ctx) {
    const st = ctx.state;
    st.lastIdx = null;
    ctx.opts.append(
      h('div', { class: 'toolbar sticky' },
        h('button', { class: 'btn ghost', onclick: () => { st.items.push({ src: -1, rot: 0, sel: false }); this.paint(ctx); } }, icon('plus'), 'Chèn trang trắng'),
        h('button', { class: 'btn ghost', onclick: () => {
          if (!st.items.some((i) => i.sel)) return toast('Chưa chọn trang nào.', 'warn');
          st.items = st.items.filter((i) => !i.sel); st.lastIdx = null; this.paint(ctx);
        } }, icon('trash'), 'Xoá trang đã chọn'),
        h('button', { class: 'btn ghost', onclick: () => { const all = !st.items.every((i) => i.sel); st.items.forEach((i) => (i.sel = all)); this.paint(ctx); } }, 'Chọn/bỏ chọn tất cả'),
        h('button', { class: 'btn ghost', onclick: () => { st.items = st.orig.map((i) => ({ ...i })); st.lastIdx = null; this.paint(ctx); } }, 'Khôi phục'),
        h('span', { class: 'info', id: 'pg-sel-info' }, '')),
      ui.check('onlySel', 'Chỉ xuất các trang đã chọn (trích xuất trang)', false),
      ui.note('Bấm vào trang để chọn, giữ Shift + bấm để chọn nhanh cả dải trang. Kéo thả để đổi vị trí; di chuột lên trang để xoay, nhân bản hoặc xoá.'),
    );
  },
  updateCount(ctx) {
    const st = ctx.state;
    const el = $('#pg-sel-info', ctx.opts);
    if (!el || !st.items) return;
    const n = st.items.filter((i) => i.sel).length;
    el.textContent = n ? `Đang chọn ${n}/${st.items.length} trang` : '';
  },
  async onFiles(ctx) {
    const st = ctx.state;
    const token = (st.token = {});
    ctx.onCleanup(() => { st.token = null; });
    const doc = await getPdfjs(ctx.files[0]);
    if (st.token !== token) return;
    st.thumbs = [];
    st.lastIdx = null;
    st.items = [...Array(doc.numPages).keys()].map((i) => ({ src: i, rot: 0, sel: false }));
    st.orig = st.items.map((i) => ({ ...i }));
    ctx.work.className = 'thumbs';
    this.paint(ctx);
    await pMap([...Array(doc.numPages).keys()], async (k) => {
      if (st.token !== token) return;
      const c = await renderPage(doc, k + 1, { maxWidth: 150 * DPR });
      const url = c.toDataURL('image/jpeg', 0.8);
      c.width = c.height = 0;
      if (st.token !== token) return;
      st.thumbs[k] = url;
      $$(`img[data-src="${k}"]`, ctx.work).forEach((im) => (im.src = url));
    }, Math.min(4, CORES));
  },
  paint(ctx) {
    const st = ctx.state;
    ctx.work.innerHTML = '';
    let drag = null;
    const cells = [];
    const syncRange = (idx, nextVal, shiftKey) => {
      if (shiftKey && st.lastIdx != null && st.lastIdx < st.items.length) {
        const [a, b] = [Math.min(st.lastIdx, idx), Math.max(st.lastIdx, idx)];
        for (let k = a; k <= b; k++) {
          st.items[k].sel = nextVal;
          cells[k]?.classList.toggle('sel', nextVal);
          const chk = cells[k] && $('.th-check', cells[k]);
          if (chk) chk.checked = nextVal;
        }
      } else {
        st.items[idx].sel = nextVal;
        cells[idx]?.classList.toggle('sel', nextVal);
        const chk = cells[idx] && $('.th-check', cells[idx]);
        if (chk) chk.checked = nextVal;
      }
      st.lastIdx = idx;
      this.updateCount(ctx);
    };
    st.items.forEach((it, idx) => {
      const img = it.src >= 0 ? h('img', { 'data-src': it.src, src: st.thumbs[it.src] || '', draggable: false, style: { transform: `rotate(${it.rot}deg)` + (it.rot % 180 ? ' scale(0.72)' : '') } })
        : h('div', { class: 'blank-page' }, 'Trang trắng');
      const cell = h('div', { class: 'th draggable clickable' + (it.sel ? ' sel' : ''), draggable: true },
        h('div', { class: 'th-img' }, img),
        h('div', { class: 'th-cap' }, `${idx + 1}`, it.src >= 0 ? h('span', { class: 'muted' }, ` · gốc tr.${it.src + 1}`) : ''),
        h('input', { type: 'checkbox', class: 'th-check', checked: it.sel, 'aria-label': `Chọn trang ${idx + 1}`, onclick: (e) => { e.stopPropagation(); syncRange(idx, e.target.checked, e.shiftKey); } }),
        h('div', { class: 'th-tools' },
          iconBtn('rotr', 'Xoay phải', (e) => { e.stopPropagation(); it.rot = (it.rot + 90) % 360; img.style.transform = `rotate(${it.rot}deg)` + (it.rot % 180 ? ' scale(0.72)' : ''); }),
          iconBtn('copy', 'Nhân bản', (e) => { e.stopPropagation(); st.items.splice(idx + 1, 0, { ...it, sel: false }); this.paint(ctx); }),
          iconBtn('trash', 'Xoá trang', (e) => { e.stopPropagation(); st.items.splice(idx, 1); this.paint(ctx); }, 'danger')));
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.th-tools') || e.target.classList.contains('th-check')) return;
        syncRange(idx, !it.sel, e.shiftKey);
      });
      cell.addEventListener('dragstart', (e) => { drag = idx; e.dataTransfer.effectAllowed = 'move'; cell.classList.add('dragging'); });
      cell.addEventListener('dragend', () => cell.classList.remove('dragging'));
      cell.addEventListener('dragover', (e) => { e.preventDefault(); cell.classList.add('drop-target'); });
      cell.addEventListener('dragleave', () => cell.classList.remove('drop-target'));
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        if (drag == null || drag === idx) return;
        const [m] = st.items.splice(drag, 1);
        st.items.splice(idx, 0, m);
        drag = null;
        this.paint(ctx);
      });
      cells.push(cell);
      ctx.work.append(cell);
    });
    this.updateCount(ctx);
  },
  async run(ctx) {
    const st = ctx.state;
    let items = st.items;
    if (ctx.val('onlySel')) items = items.filter((i) => i.sel);
    if (!items.length) throw new Error(ctx.val('onlySel') ? 'Chưa chọn trang nào để trích xuất.' : 'Tài liệu không còn trang nào.');
    const src = await loadFilePdf(ctx.files[0]);
    const out = await PDFDocument.create();
    let lastSize = src.getPage(0).getSize();
    for (const it of items) {
      if (it.src < 0) { out.addPage([lastSize.width, lastSize.height]); continue; }
      const [p] = await out.copyPages(src, [it.src]);
      lastSize = p.getSize();
      if (it.rot) p.setRotation(degrees((p.getRotation().angle + it.rot) % 360));
      out.addPage(p);
    }
    const suffix = ctx.val('onlySel') ? '_trich_trang' : '_sap_xep';
    return [{ name: `${baseName(ctx.files[0].name)}${suffix}.pdf`, blob: pdfBlob(await out.save()), note: `Tệp kết quả có ${items.length} trang.` }];
  },
});
