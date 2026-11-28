'use strict';
/* ===== Khung ứng dụng: trang chủ, điều hướng, quy trình 5 bước ===== */
const VERSION = '2.2';
const APP_NAME = 'Bộ công cụ PDF';
const STEPS = ['Chọn tệp', 'Thiết lập', 'Xử lý', 'Kiểm tra', 'Tải về'];
const app = $('#app');
const groupOf = (t) => GROUPS.find((g) => g.id === t.group) || { name: '' };

/* ---------- Menu điều hướng: mở được từ mọi trang, có ô tìm công cụ ---------- */
function renderNav() {
  const host = $('#nav');
  if (!host) return;
  host.innerHTML = '';
  const items = [];
  const list = h('div', { class: 'menu-scroll' },
    GROUPS.map((g) => {
      const links = TOOLS.filter((t) => t.group === g.id).map((t) => {
        const a = h('a', { class: 'menu-item', role: 'menuitem', href: '#' + t.id, 'data-find': t.name.toLowerCase() },
          h('span', { class: 'menu-ico' }, icon(t.icon)),
          h('span', null, h('span', { class: 'menu-item-name' }, t.name), h('span', { class: 'menu-item-desc' }, t.desc)));
        items.push(a);
        return a;
      });
      return h('div', { class: 'menu-group', role: 'group', 'aria-label': g.name },
        h('p', { class: 'menu-group-title' }, g.name), links);
    }));
  const empty = h('p', { class: 'menu-empty', hidden: true }, 'Không có công cụ nào khớp từ khoá.');
  const search = h('input', {
    type: 'search', class: 'menu-search', placeholder: 'Tìm công cụ', 'aria-label': 'Tìm công cụ',
    oninput: (e) => {
      const q = e.target.value.trim().toLowerCase();
      items.forEach((a) => (a.hidden = !!q && !a.dataset.find.includes(q)));
      $$('.menu-group', list).forEach((gr) => (gr.hidden = !$$('.menu-item:not([hidden])', gr).length));
      empty.hidden = !!$$('.menu-item:not([hidden])', list).length;
    },
  });
  const panel = h('div', { class: 'menu', id: 'toolmenu', role: 'menu', hidden: true },
    h('div', { class: 'menu-head' }, search), list, empty);
  const btn = h('button', {
    class: 'navbtn', type: 'button', id: 'navbtn', 'aria-haspopup': 'true',
    'aria-expanded': 'false', 'aria-controls': 'toolmenu',
    onclick: () => (panel.hidden ? open() : close()),
  }, icon('pages'), h('span', null, 'Công cụ'), icon('chevron', 'ico chev'));

  function open() {
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  }
  function close(focusBtn) {
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (focusBtn) btn.focus();
  }
  host.append(btn, panel);
  host.addEventListener('keydown', (e) => {
    if (panel.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const vis = items.filter((a) => !a.hidden);
    if (!vis.length) return;
    const cur = vis.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? vis.length - 1
      : e.key === 'ArrowDown' ? (cur + 1) % vis.length : (cur <= 0 ? vis.length - 1 : cur - 1);
    vis[next].focus();
  });
  document.addEventListener('click', (e) => { if (!panel.hidden && !host.contains(e.target)) close(); });
  window.addEventListener('hashchange', () => close());
  renderNav.mark = () => {
    const id = location.hash.slice(1);
    items.forEach((a) => (a.getAttribute('href') === '#' + id
      ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  };
}

function renderHome() {
  document.title = APP_NAME;
  app.innerHTML = '';
  app.append(
    h('section', { class: 'home' },
      h('div', { class: 'hero' },
        h('div', null,
          h('span', { class: 'pill' }, `Phiên bản ${VERSION}`),
          h('h1', null, 'Xử lý tài liệu PDF khép kín trên thiết bị'),
          h('p', { class: 'lead' }, `${TOOLS.length} công cụ, cùng một trình tự: chọn tệp, thiết lập tuỳ chọn, xử lý, kiểm tra kết quả rồi tải về.`)),
        h('div', { class: 'safe' }, icon('shield'),
          h('div', null, h('strong', null, 'Dữ liệu không rời khỏi thiết bị'),
            h('p', null, 'Tệp được đọc và xử lý trong bộ nhớ trình duyệt, không gửi tới máy chủ nào. Dùng được cho chứng từ và hồ sơ khách hàng.')))),
      ...GROUPS.map((g) => h('section', { class: 'group' },
        h('div', { class: 'group-head' },
          h('h2', { class: 'group-title' }, g.name),
          g.desc ? h('p', { class: 'group-desc' }, g.desc) : null),
        h('div', { class: 'grid' }, TOOLS.filter((t) => t.group === g.id).map((t) =>
          h('a', { class: 'card tool-card', href: '#' + t.id, id: 'card-' + t.id },
            h('span', { class: 'tile' }, icon(t.icon)),
            h('span', { class: 'tc-body' },
              h('span', { class: 'tc-title' }, t.name),
              h('span', { class: 'tc-desc' }, t.desc)),
            icon('chevron', 'ico chev'))))))));
}

function renderTool(tool) {
  document.title = `${tool.name} · ${APP_NAME}`;
  app.innerHTML = '';
  const ctx = {
    tool, files: [], state: {},
    val: (n) => formVal(sec, n),
    progress: (i, n, label) => {
      prog.hidden = false;
      $('.bar > i', prog).style.width = (n ? Math.round((i / n) * 100) : 0) + '%';
      $('.prog-label', prog).textContent = label || 'Đang xử lý…';
    },
  };
  const stepper = h('ol', { class: 'stepper' }, STEPS.map((s, i) => h('li', null, h('b', null, i + 1), h('span', null, s))));
  const setStep = (n) => $$('li', stepper).forEach((li, i) => { li.classList.toggle('done', i < n); li.classList.toggle('cur', i === n); });
  const accept = tool.accept === 'image' ? 'image/*' : 'application/pdf,.pdf';
  const fileInput = h('input', { type: 'file', accept, multiple: !!tool.multiple, hidden: true, onchange: (e) => { addFiles([...e.target.files]); e.target.value = ''; } });
  const drop = h('div', { class: 'drop', tabindex: 0, onclick: () => fileInput.click() },
    icon('upload', 'ico big'),
    h('strong', null, tool.multiple ? 'Kéo thả các tệp vào đây' : 'Kéo thả tệp vào đây'),
    h('span', null, 'hoặc ', h('u', null, 'bấm để chọn từ máy'), tool.accept === 'image' ? ' — JPG, PNG, WEBP' : ' — định dạng PDF'),
    fileInput);
  const fileList = h('div', { class: 'files' });
  ctx.opts = h('div', { class: 'opts-body' });
  ctx.work = h('div', { class: 'work' });
  const fileSel = h('select', { class: 'side-file', hidden: true, onchange: () => showSideFile(+fileSel.value) });
  const side = h('aside', { class: 'side', hidden: true },
    h('div', { class: 'side-head' },
      h('div', { class: 'side-title' }, icon('pages'), h('strong', null, 'Trang'), h('span', { class: 'side-count' })),
      fileSel,
      h('div', { class: 'side-legend' })),
    h('div', { class: 'side-body' }));
  const optCard = h('div', { class: 'card panel', hidden: true }, h('h3', null, h('b', { class: 'n' }, '2'), 'Thiết lập'), ctx.opts, ctx.work);
  const workCard = h('div', { class: 'card panel work-card', hidden: true }, h('h3', null, icon('pages'), ' Kiểm tra và điều chỉnh từng trang'));
  const prog = h('div', { class: 'prog', hidden: true }, h('div', { class: 'bar' }, h('i')), h('span', { class: 'prog-label' }));
  const runBtn = h('button', { class: 'btn primary lg', disabled: true, onclick: () => run() }, tool.runLabel || 'Xử lý');
  const actions = h('div', { class: 'actions', hidden: true }, runBtn, prog);
  const result = h('div', { class: 'card panel result', hidden: true });

  const sec = h('section', { class: 'tool' + (tool.wide ? ' wide' : '') }, side,
    h('div', { class: 'tool-main' },
      h('div', { class: 'tool-head' },
        h('nav', { class: 'crumbs', 'aria-label': 'Đường dẫn' },
          h('a', { href: '#' }, icon('back', 'ico crumb-ico'), 'Trang chủ'),
          h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'),
          h('span', null, groupOf(tool).name),
          h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'),
          h('span', { 'aria-current': 'page' }, tool.name)),
        h('div', { class: 'th-title' }, h('span', { class: 'tile' }, icon(tool.icon)),
          h('div', null, h('h1', null, tool.name), h('p', null, tool.desc)))),
      stepper,
      h('div', { class: 'card panel' }, h('h3', null, h('b', { class: 'n' }, '1'), 'Chọn tệp'), drop, fileList),
      optCard, actions, result, workCard));
  app.append(sec);
  setStep(0);
  tool.init && tool.init(ctx);
  /* Nút xử lý luôn nằm TRÊN vùng xem trước và bám đầu màn hình khi cuộn (tài liệu hàng nghìn trang). */
  const stickyBar = $('.toolbar.sticky, .sig-bar.sticky', ctx.opts);
  if (stickyBar) {
    // công cụ thao tác trên trang: gắn nút xử lý vào thanh công cụ bám đầu trang; kết quả hiện phía trên
    const holder = stickyBar.classList.contains('sig-bar') ? $('.sig-bar-top', stickyBar) : stickyBar;
    runBtn.classList.remove('lg');
    holder.append(h('span', { class: 'run-slot' }, runBtn, prog));
    actions.remove();
    optCard.before(result);
  } else {
    // công cụ thường: vùng xem trước tách thành thẻ riêng nằm dưới nút xử lý và kết quả
    workCard.append(ctx.work);
    actions.classList.add('sticky-actions');
  }

  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));

  function okType(f) {
    return tool.accept === 'image' ? /^image\//.test(f.type) : (f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  }
  async function addFiles(list) {
    let good = list.filter(okType);
    if (good.length < list.length) toast(`Bỏ qua ${list.length - good.length} tệp không đúng định dạng.`, 'warn');
    if (!tool.multiple) good = good.slice(0, 1);
    if (tool.accept !== 'image' && !tool.rawPdf) {
      const ready = [];
      for (const f of good) {
        try { const g = await preparePdf(f); if (g) ready.push(g); }
        catch (e) { console.error(e); toast(`Không mở được “${f.name}”: ${e.message}`, 'error'); }
      }
      good = ready;
    }
    if (!good.length) return;
    ctx.files = tool.multiple ? ctx.files.concat(good) : [good[0]];
    filesChanged();
  }
  function paintFiles() {
    fileList.innerHTML = '';
    let drag = null;
    ctx.files.forEach((f, i) => {
      const thumb = /^image\//.test(f.type) ? h('img', { class: 'f-thumb', src: URL.createObjectURL(f) }) : h('span', { class: 'f-ico' }, icon('file'));
      const row = h('div', { class: 'file', draggable: !!tool.multiple },
        tool.multiple ? h('span', { class: 'f-idx' }, i + 1) : null, thumb,
        h('span', { class: 'f-name', title: f.name }, f.name), h('span', { class: 'f-size' }, fmtSize(f.size)),
        tool.multiple ? iconBtn('up', 'Lên', () => move(i, -1)) : null,
        tool.multiple ? iconBtn('down', 'Xuống', () => move(i, 1)) : null,
        iconBtn('x', 'Bỏ tệp', () => { ctx.files.splice(i, 1); filesChanged(); }, 'danger'));
      if (tool.multiple) {
        row.addEventListener('dragstart', () => (drag = i));
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-target'); });
        row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
        row.addEventListener('drop', (e) => {
          e.preventDefault(); e.stopPropagation();
          if (drag == null || drag === i) return;
          const [m] = ctx.files.splice(drag, 1); ctx.files.splice(i, 0, m); drag = null; filesChanged();
        });
      }
      fileList.append(row);
    });
    if (tool.multiple && ctx.files.length) fileList.append(h('button', { class: 'btn ghost sm', onclick: () => fileInput.click() }, icon('plus'), 'Thêm tệp'));
  }
  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= ctx.files.length) return;
    [ctx.files[i], ctx.files[j]] = [ctx.files[j], ctx.files[i]];
    filesChanged();
  }
  async function filesChanged() {
    paintFiles();
    result.hidden = true;
    const has = ctx.files.length > 0;
    drop.classList.toggle('compact', has && !tool.multiple);
    optCard.hidden = actions.hidden = !has;
    workCard.hidden = !has;
    runBtn.disabled = !has || ctx.files.length < (tool.minFiles || 1);
    runBtn.title = runBtn.disabled && has ? `Cần ít nhất ${tool.minFiles} tệp` : '';
    setStep(has ? 1 : 0);
    if (!has) { ctx.work.innerHTML = ''; side.hidden = true; sec.classList.remove('has-side'); return; }
    const wantSide = tool.accept !== 'image' && !tool.noUploadPreview;
    if (wantSide) { side.hidden = false; sec.classList.add('has-side'); await nextFrame(); }
    if (tool.onFiles) {
      try { await tool.onFiles(ctx); } catch (e) { console.error(e); toast(e.message || String(e), 'error'); }
    }
    buildUploadPreview();
  }

  /* ---- Thanh trang bên trái (kiểu Acrobat/ABBYY): xem trước, chọn trang, điều hướng ---- */
  const pv = { cells: [], totals: [], fi: 0 };
  ctx.pv = pv;
  const sideBody = $('.side-body', side);
  const pickMode = () => ctx.files.length === 1 && !!$('[name=pages]', ctx.opts) && !tool.previewMark;
  async function buildUploadPreview() {
    if (tool.accept === 'image' || tool.noUploadPreview) return;
    side.hidden = false;
    sec.classList.add('has-side');
    pv.totals = [];
    fileSel.innerHTML = '';
    fileSel.hidden = ctx.files.length < 2;
    ctx.files.forEach((f, i) => fileSel.append(h('option', { value: i }, `${i + 1}. ${f.name}`)));
    await showSideFile(Math.min(pv.fi, ctx.files.length - 1));
    watchActivePage();
  }
  async function showSideFile(fi) {
    pv.fi = fi; fileSel.value = fi;
    sideBody.innerHTML = ''; sideBody.scrollTop = 0;
    pv.cells = [];
    const f = ctx.files[fi];
    try {
      const doc = await getPdfjs(f);
      pv.totals[fi] = doc.numPages;
      $('.side-count', side).textContent = `${doc.numPages}`;
      const { cells } = await buildThumbs(sideBody, f, { width: 160 });
      cells.forEach((c, i) => {
        c.append(h('div', { class: 'th-badge' }));
        c.classList.add('clickable');
        c.addEventListener('click', () => (pickMode() ? togglePage(i) : gotoPage(i)));
        pv.cells.push(c);
      });
    } catch (e) { sideBody.append(h('p', { class: 'muted' }, 'Không xem trước được: ' + e.message)); }
    markPreview();
  }
  /** Bấm trang ở thanh bên → cuộn vùng làm việc tới đúng trang đó */
  function gotoPage(i) {
    const w = ctx.work;
    const target = $$('.pg', w)[i] || $(`.th[data-i="${i}"]`, w) || ($(`img[data-src="${i}"]`, w) || {}).closest?.('.th');
    if (!target) return;
    const bar = $('.toolbar.sticky, .sig-bar.sticky', ctx.opts);
    const off = 80 + (bar ? bar.offsetHeight + 10 : 0);
    window.scrollTo({ top: target.getBoundingClientRect().top + scrollY - off, behavior: 'smooth' });
    target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash');
    setActive(i);
  }
  function setActive(i) {
    pv.cells.forEach((c, k) => c.classList.toggle('active', k === i));
    const c = pv.cells[i];
    if (!c) return;
    const top = c.offsetTop - sideBody.offsetTop, bottom = top + c.offsetHeight;
    if (top < sideBody.scrollTop || bottom > sideBody.scrollTop + sideBody.clientHeight) sideBody.scrollTo({ top: top - 40, behavior: 'smooth' });
  }
  /** Trang đang xem ở vùng làm việc được tô sáng ở thanh bên */
  let pageIO = null;
  function watchActivePage() {
    if (pageIO) pageIO.disconnect();
    const pgs = $$('.pg', ctx.work);
    if (!pgs.length || pv.fi !== 0) return;
    const vis = new Map();
    pageIO = new IntersectionObserver((ents) => {
      ents.forEach((e) => vis.set(e.target, e.intersectionRatio));
      let best = -1, bv = 0;
      pgs.forEach((p, i) => { const v = vis.get(p) || 0; if (v > bv) { bv = v; best = i; } });
      if (best >= 0) setActive(best);
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    pgs.forEach((p) => pageIO.observe(p));
  }
  function compactRanges(arr) {
    const a = [...arr].sort((x, y) => x - y), out = [];
    for (let i = 0; i < a.length;) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(i === j ? `${a[i] + 1}` : `${a[i] + 1}-${a[j] + 1}`); i = j + 1; }
    return out.join(', ');
  }
  function togglePage(i) {
    const inp = $('[name=pages]', ctx.opts);
    const total = pv.totals[0];
    let set;
    try { set = String(inp.value).trim() ? pageSet(inp.value, total) : new Set(); } catch { set = new Set(); }
    set.has(i) ? set.delete(i) : set.add(i);
    inp.value = set.size === total ? '' : compactRanges(set);
    markPreview();
  }
  function markPreview() {
    if (side.hidden || !pv.cells.length) return;
    const legend = $('.side-legend', side);
    const total = pv.totals[pv.fi];
    pv.cells.forEach((c) => { c.className = c.className.replace(/\b(pv-\S+|grp\d)\b/g, '').trim(); $('.th-badge', c).textContent = ''; });
    if (ctx.files.length > 1) { legend.textContent = `Tệp ${pv.fi + 1}/${ctx.files.length} · chọn tệp khác ở danh sách trên.`; return; }
    if (tool.previewMark) { legend.textContent = tool.previewMark(ctx, pv.cells, total) || ''; return; }
    const inp = $('[name=pages]', ctx.opts);
    if (inp) {
      let set = null;
      try { set = String(inp.value).trim() ? pageSet(inp.value, total) : null; } catch { legend.textContent = 'Phạm vi trang chưa hợp lệ.'; return; }
      pv.cells.forEach((c, i) => { const on = !set || set.has(i); c.classList.add(on ? 'pv-on' : 'pv-off'); if (set && on) $('.th-badge', c).textContent = 'Chọn'; });
      legend.textContent = set ? `Đang chọn ${set.size}/${total} trang. Bấm trang để chọn/bỏ chọn.` : `Áp dụng cả ${total} trang. Bấm trang để chỉ chọn một số trang.`;
    } else legend.textContent = $$('.pg, .th[data-i]', ctx.work).length ? 'Bấm vào trang để chuyển tới trang đó.' : '';
  }
  ctx.opts.addEventListener('input', () => markPreview());
  ctx.opts.addEventListener('change', () => markPreview());
  async function run() {
    if (runBtn.disabled) return;
    runBtn.disabled = true;
    setStep(2);
    ctx.progress(0, 1, 'Đang xử lý…');
    try {
      await nextFrame();
      const outs = await tool.run(ctx);
      ctx.progress(1, 1, 'Hoàn tất');
      await showResult(outs);
      setStep(3);
    } catch (e) {
      console.error(e);
      toast(e.message || String(e), 'error');
      setStep(1);
    } finally {
      runBtn.disabled = false;
      setTimeout(() => (prog.hidden = true), 900);
    }
  }
  async function showResult(outs) {
    result.innerHTML = '';
    result.hidden = false;
    const zipName = `${tool.id}-ket-qua.zip`;
    const preview = h('div', { class: 'preview' });
    const markDone = () => setStep(5);
    result.append(...[
      h('h3', null, h('b', { class: 'n' }, '3'), 'Kiểm tra và tải về'),
      ...outs.filter((o) => o.note).slice(0, 1).map((o) => ui.note(o.note, 'ok')),
      h('div', { class: 'out-list' }, outs.slice(0, 200).map((o, i) => h('div', { class: 'out' + (i === 0 ? ' on' : '') },
        h('span', { class: 'f-ico' }, icon('file')),
        h('span', { class: 'f-name', title: o.name }, o.name), h('span', { class: 'f-size' }, fmtSize(o.blob.size)),
        h('button', { class: 'btn ghost sm', onclick: (e) => { $$('.out', result).forEach((x) => x.classList.remove('on')); e.target.closest('.out').classList.add('on'); previewOut(preview, o); } }, 'Xem'),
        h('button', { class: 'btn sm', onclick: () => { download(o.blob, o.name); markDone(); } }, icon('download'), 'Tải về')))),
      outs.length > 200 ? h('p', { class: 'muted' }, `… và ${outs.length - 200} tệp khác (có trong tệp .zip).`) : null,
      h('div', { class: 'dl-bar' },
        outs.length > 1
          ? h('button', { class: 'btn primary lg', onclick: async () => { download(await zipOutputs(outs), zipName); markDone(); } }, icon('download'), `Tải tất cả ${outs.length} tệp (.zip)`)
          : h('button', { class: 'btn primary lg', onclick: () => { download(outs[0].blob, outs[0].name); markDone(); } }, icon('download'), 'Tải về'),
        h('button', { class: 'btn ghost', onclick: () => { location.hash = ''; location.hash = '#' + tool.id; } }, 'Xử lý tệp khác')),
      preview].filter(Boolean));
    await previewOut(preview, outs[0]);
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function previewOut(box, o) {
  box.innerHTML = '';
  if (o.noPreview) { box.append(h('p', { class: 'muted' }, 'Tệp đã được bảo vệ bằng mật khẩu – không hiển thị xem trước.')); return; }
  const ext = (o.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
  if (ext === 'pdf') {
    const doc = await pdfjsFromBytes(new Uint8Array(await o.blob.arrayBuffer()));
    const max = Math.min(doc.numPages, 12);
    const grid = h('div', { class: 'thumbs' });
    box.append(h('p', { class: 'muted' }, `${o.name} · ${doc.numPages} trang`), grid);
    for (let i = 1; i <= max; i++) {
      const c = await renderPage(doc, i, { maxWidth: 170 * DPR });
      c.style.width = '100%';
      grid.append(h('div', { class: 'th' }, h('div', { class: 'th-img' }, c), h('div', { class: 'th-cap' }, `Trang ${i}`)));
    }
    if (doc.numPages > max) box.append(h('p', { class: 'muted' }, `… còn ${doc.numPages - max} trang nữa.`));
  } else if (['png', 'jpg', 'jpeg'].includes(ext)) {
    box.append(h('img', { class: 'img-prev', src: URL.createObjectURL(o.blob) }));
  } else if (ext === 'docx') {
    box.append(h('p', { class: 'muted' }, 'Nội dung trích xuất (xem trước dạng văn bản):'), h('pre', { class: 'text-prev' }, o.previewText || ''));
  } else if (ext === 'xlsx' && o.previewRows) {
    const cols = Math.max(1, ...o.previewRows.map((r) => r.length));
    box.append(h('p', { class: 'muted' }, 'Xem trước 40 dòng đầu:'),
      h('div', { class: 'xl-wrap' }, h('table', { class: 'xl' },
        h('tr', null, h('th'), [...Array(cols)].map((_, i) => h('th', null, XLSX.utils.encode_col(i)))),
        o.previewRows.map((r, ri) => h('tr', null, h('th', null, ri + 1), [...Array(cols)].map((_, i) => {
          const v = r[i];
          return h('td', { class: typeof v === 'number' ? 'num' : '' }, typeof v === 'number' ? v.toLocaleString('vi-VN') : (v ?? ''));
        }))))));
  }
}

function route() {
  const id = location.hash.slice(1);
  const tool = TOOLS.find((t) => t.id === id);
  window.scrollTo(0, 0);
  tool ? renderTool(tool) : renderHome();
  renderNav.mark && renderNav.mark();
}
window.addEventListener('hashchange', route);
renderNav();
route();
