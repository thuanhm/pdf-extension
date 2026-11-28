'use strict';
/* ===== Nhóm 3: Ký tài liệu ===== */
const SIG_KEY = 'pdfkit_signatures';

TOOLS.push({
  id: 'sign', group: 'secure', icon: 'sign', name: 'Ký tài liệu',
  desc: 'Chèn chữ ký tay, chữ ký ảnh hoặc dấu vào trang',
  accept: 'pdf', runLabel: 'Ký và lưu tệp', wide: true,
  init(ctx) {
    const st = ctx.state;
    st.sigs = []; st.active = null; st.placed = []; st.temp = new Set();
    const list = h('div', { class: 'sig-list' });
    st.listEl = list;
    ctx.opts.append(
      h('div', { class: 'sig-bar sticky' },
        h('div', { class: 'sig-bar-top' },
          h('strong', null, 'Chữ ký của bạn'),
          h('button', { class: 'btn primary sm', onclick: () => this.openPad(ctx) }, icon('plus'), 'Tạo chữ ký'),
          h('button', { class: 'btn ghost sm', onclick: () => this.addDate(ctx) }, icon('calendar'), 'Chèn ngày ký'),
          h('span', { class: 'muted', id: 'sg-hint' }, 'Chọn chữ ký rồi bấm vào vị trí cần đặt trên trang. Kéo để di chuyển, kéo góc để thay đổi kích thước.')),
        list));
    store.get(SIG_KEY, []).then((s) => { st.sigs = s; this.paintSigs(ctx); });
  },
  paintSigs(ctx) {
    const st = ctx.state;
    st.listEl.innerHTML = '';
    if (!st.sigs.length) st.listEl.append(h('span', { class: 'muted' }, 'Chưa có chữ ký nào được lưu. Bấm “Tạo chữ ký”.'));
    st.sigs.forEach((s, i) => st.listEl.append(h('div', { class: 'sig-item' + (st.active === s ? ' on' : ''), title: 'Chọn để đặt lên trang', onclick: () => {
      st.active = s; this.paintSigs(ctx);
      $('#sg-hint', ctx.opts).textContent = 'Bấm vào vị trí cần ký trên trang PDF.';
    } }, h('img', { src: s }),
      iconBtn('x', 'Xoá chữ ký đã lưu', (e) => {
        e.stopPropagation();
        st.sigs.splice(i, 1);
        if (st.active === s) st.active = null;
        store.set(SIG_KEY, st.sigs.filter((x) => !st.temp.has(x)).slice(0, 8));
        this.paintSigs(ctx);
      }, 'sig-del'))));
  },
  addSig(ctx, dataUrl, save = true) {
    const st = ctx.state;
    st.sigs.unshift(dataUrl);
    st.active = dataUrl;
    if (!save) st.temp.add(dataUrl);
    store.set(SIG_KEY, st.sigs.filter((x) => !st.temp.has(x)).slice(0, 8));
    this.paintSigs(ctx);
    $('#sg-hint', ctx.opts).textContent = 'Bấm vào vị trí cần ký trên trang PDF.';
  },
  addDate(ctx) {
    const d = new Date();
    const txt = `Ngày ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const c = h('canvas', { width: 600, height: 120 });
    const g = c.getContext('2d');
    g.font = '56px "Times New Roman", serif';
    g.fillStyle = '#0b2a6f';
    g.textBaseline = 'middle';
    g.fillText(txt, 10, 60);
    const t = trimCanvas(c, 4);
    const u = t.toDataURL('image/png');
    ctx.state.temp.add(u);
    ctx.state.sigs.unshift(u);
    ctx.state.active = ctx.state.sigs[0];
    this.paintSigs(ctx);
  },
  openPad(ctx) {
    let tab = 'draw', color = '#0b2a6f', uploaded = null;
    const pad = h('canvas', { class: 'sig-pad', width: 900, height: 300 });
    const g = pad.getContext('2d');
    let drawing = false, last = null, dirty = false;
    const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
    pad.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); pad.setPointerCapture(e.pointerId); dirty = true; });
    pad.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      g.strokeStyle = color; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(last[0], last[1]);
      const mx = (last[0] + p[0]) / 2, my = (last[1] + p[1]) / 2;
      g.quadraticCurveTo(last[0], last[1], mx, my); g.lineTo(p[0], p[1]); g.stroke();
      last = p;
    });
    pad.addEventListener('pointerup', () => (drawing = false));
    const typed = h('input', { type: 'text', class: 'sig-typed', placeholder: 'Nhập họ tên…', value: '' });
    const fontSel = ui.select('sigfont', [
      ['italic 600 90px "Times New Roman", serif', 'Nghiêng cổ điển'],
      ['italic 90px "Segoe Script", "Brush Script MT", cursive', 'Viết tay'],
      ['700 80px Arial, sans-serif', 'In đậm'],
    ], 'italic 600 90px "Times New Roman", serif');
    const typedPrev = h('canvas', { class: 'sig-pad', width: 900, height: 200 });
    const renderTyped = () => {
      const tg = typedPrev.getContext('2d');
      tg.clearRect(0, 0, 900, 200);
      tg.font = fontSel.value; tg.fillStyle = color; tg.textBaseline = 'middle';
      tg.fillText(typed.value || '', 20, 100, 860);
    };
    typed.addEventListener('input', renderTyped);
    fontSel.addEventListener('change', renderTyped);
    const imgPrev = h('div', { class: 'sig-imgprev muted' }, 'Chưa chọn ảnh');
    const rmBg = h('input', { type: 'checkbox', checked: true });
    const imgInput = h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      uploaded = await loadImage(await readDataURL(f));
      imgPrev.innerHTML = '';
      imgPrev.append(h('img', { src: uploaded.src }));
    } });
    const panes = {
      draw: h('div', null, pad, h('div', { class: 'toolbar' }, h('button', { class: 'btn ghost sm', onclick: () => { g.clearRect(0, 0, pad.width, pad.height); dirty = false; } }, 'Xoá vẽ lại'), h('span', { class: 'muted' }, 'Ký bằng chuột, bút cảm ứng hoặc ngón tay.'))),
      type: h('div', { hidden: true }, ui.row(ui.field('Họ tên', typed), ui.field('Kiểu chữ', fontSel)), typedPrev),
      image: h('div', { hidden: true }, ui.field('Ảnh chữ ký / con dấu (PNG, JPG)', imgInput), h('label', { class: 'check' }, rmBg, h('span', null, 'Tự xoá nền trắng')), imgPrev),
    };
    const tabs = h('div', { class: 'tabs' }, ...[['draw', 'Vẽ'], ['type', 'Gõ tên'], ['image', 'Tải ảnh']].map(([k, l]) =>
      h('button', { class: 'tab' + (k === 'draw' ? ' on' : ''), 'data-k': k, onclick: () => {
        tab = k;
        $$('.tab', tabs).forEach((b) => b.classList.toggle('on', b.dataset.k === k));
        Object.entries(panes).forEach(([pk, el]) => (el.hidden = pk !== k));
      } }, l)));
    const colors = h('div', { class: 'swatches' }, ...['#0b2a6f', '#000000', '#c00018'].map((c) =>
      h('button', { class: 'swatch' + (c === color ? ' on' : ''), style: { background: c }, title: c, onclick: (e) => {
        color = c; $$('.swatch', colors).forEach((s) => s.classList.toggle('on', s === e.currentTarget)); renderTyped();
      } })));
    const saveChk = h('input', { type: 'checkbox', checked: true });
    const close = () => modal.remove();
    const modal = h('div', { class: 'modal-bg', onclick: (e) => e.target === modal && close() },
      h('div', { class: 'modal' },
        h('div', { class: 'modal-head' }, h('h3', null, 'Tạo chữ ký'), iconBtn('x', 'Đóng', close)),
        tabs, h('div', { class: 'modal-body' }, panes.draw, panes.type, panes.image,
          h('div', { class: 'row' }, h('div', null, h('span', { class: 'field-label' }, 'Màu mực'), colors),
            h('label', { class: 'check' }, saveChk, h('span', null, 'Lưu chữ ký trên máy này để dùng lại')))),
        h('div', { class: 'modal-foot' },
          h('button', { class: 'btn ghost', onclick: close }, 'Huỷ'),
          h('button', { class: 'btn primary', onclick: () => {
            let src;
            if (tab === 'draw') { if (!dirty) return toast('Hãy ký vào khung.', 'warn'); src = trimCanvas(pad); }
            else if (tab === 'type') { if (!typed.value.trim()) return toast('Hãy nhập họ tên.', 'warn'); renderTyped(); src = trimCanvas(typedPrev); }
            else {
              if (!uploaded) return toast('Hãy chọn ảnh.', 'warn');
              const k = Math.min(1, 1200 / uploaded.width);
              const c = h('canvas', { width: Math.round(uploaded.width * k), height: Math.round(uploaded.height * k) });
              const cg = c.getContext('2d');
              cg.drawImage(uploaded, 0, 0, c.width, c.height);
              if (rmBg.checked) {
                const id = cg.getImageData(0, 0, c.width, c.height), d = id.data;
                for (let i = 0; i < d.length; i += 4) {
                  const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
                  if (lum > 225) d[i + 3] = 0; else if (lum > 185) d[i + 3] = Math.round(d[i + 3] * (225 - lum) / 40);
                }
                cg.putImageData(id, 0, 0);
              }
              src = rmBg.checked ? trimCanvas(c) : c;
            }
            if (!src) return toast('Chữ ký trống.', 'warn');
            this.addSig(ctx, src.toDataURL('image/png'), saveChk.checked);
            close();
          } }, 'Dùng chữ ký này'))));
    document.body.append(modal);
  },
  async onFiles(ctx) {
    const st = ctx.state;
    st.placed = [];
    ctx.work.className = 'stack';
    const { pages } = await buildPageStack(ctx.work, ctx.files[0], {
      onPage: (p) => {
        const layer = h('div', { class: 'sig-layer' });
        p.wrap.append(layer);
        layer.addEventListener('click', async (e) => {
          if (e.target !== layer) return;
          if (!st.active) return toast('Hãy tạo hoặc chọn một chữ ký trước.', 'warn');
          const r = layer.getBoundingClientRect();
          const img = await loadImage(st.active);
          const w = Math.min(p.w * 0.3, 180), hh = w * img.height / img.width;
          this.place(ctx, p, layer, st.active, e.clientX - r.left - w / 2, e.clientY - r.top - hh / 2, w, hh);
        });
      },
    });
    st.pages = pages;
  },
  place(ctx, p, layer, src, x, y, w, hh) {
    const st = ctx.state;
    const rec = { page: p.index, src, p };
    const el = h('div', { class: 'placed' }, h('img', { src, draggable: false }), h('span', { class: 'rs' }),
      h('button', { class: 'placed-x', title: 'Xoá', onclick: (e) => { e.stopPropagation(); el.remove(); st.placed.splice(st.placed.indexOf(rec), 1); } }, '×'));
    const set = () => Object.assign(el.style, { left: rec.x + 'px', top: rec.y + 'px', width: rec.w + 'px', height: rec.h + 'px' });
    Object.assign(rec, { x: Math.max(0, Math.min(p.w - w, x)), y: Math.max(0, Math.min(p.h - hh, y)), w, h: hh });
    set();
    layer.append(el);
    st.placed.push(rec);
    let mode = null, sx, sy, o;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('placed-x')) return;
      mode = e.target.classList.contains('rs') ? 'resize' : 'move';
      sx = e.clientX; sy = e.clientY; o = { ...rec };
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!mode) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (mode === 'move') {
        rec.x = Math.max(0, Math.min(p.w - rec.w, o.x + dx));
        rec.y = Math.max(0, Math.min(p.h - rec.h, o.y + dy));
      } else {
        const ratio = o.h / o.w;
        rec.w = Math.max(24, Math.min(p.w - rec.x, o.w + dx));
        rec.h = rec.w * ratio;
      }
      set();
    });
    el.addEventListener('pointerup', () => (mode = null));
  },
  async run(ctx) {
    const st = ctx.state;
    if (!st.placed.length) throw new Error('Chưa đặt chữ ký nào lên trang.');
    const d = await loadFilePdf(ctx.files[0]);
    const cache = new Map();
    const pages = d.getPages();
    for (const r of st.placed) {
      if (!cache.has(r.src)) cache.set(r.src, await d.embedPng(dataURLToBytes(r.src)));
      const page = pages[r.page];
      const g = pageGeom(page);
      const k = r.p.scale;
      const vx = r.x / k, vy = r.y / k, vw = r.w / k, vh = r.h / k;
      const q = v2p(g, vx, vy + vh);
      page.drawImage(cache.get(r.src), { x: q.x, y: q.y, width: vw, height: vh, rotate: degrees(g.R) });
    }
    return [{ name: `${baseName(ctx.files[0].name)}_da_ky.pdf`, blob: pdfBlob(await d.save()),
      note: `Đã đặt ${st.placed.length} chữ ký. Lưu ý: đây là chữ ký hình ảnh, không phải chữ ký số có giá trị xác thực.` }];
  },
});
