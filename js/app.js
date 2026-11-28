'use strict';
/* ===== Khung ứng dụng: trang chủ, điều hướng, quy trình 5 bước ===== */
const VERSION = '2.2';
const APP_NAME = 'Bộ công cụ PDF';
const STEPS = ['Chọn tệp', 'Thiết lập', 'Xử lý', 'Kiểm tra', 'Tải về'];
const app = $('#app');
const groupOf = (t) => GROUPS.find((g) => g.id === t.group) || { name: '' };
const FAV_KEY = 'pdfkit_favorites';
const DEFAULT_FAVS = ['merge', 'split', 'compress', 'autofix'];
let _favIds = [...DEFAULT_FAVS];
let _handoffFiles = null;
const toolSearchKey = (t) => vnNorm(`${t.name} ${t.desc} ${t.keywords || ''} ${groupOf(t).name}`);
let _activeCleanups = [];
function _runCleanups() {
  for (const fn of _activeCleanups) { try { fn(); } catch {} }
  _activeCleanups = [];
}
function _colName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/* ---------- Menu điều hướng: mở được từ mọi trang, có ô tìm công cụ ---------- */
function renderNav() {
  const host = $('#nav');
  if (!host) return;
  host.innerHTML = '';
  const items = [];
  const list = h('div', { class: 'menu-scroll' },
    GROUPS.map((g) => {
      const links = TOOLS.filter((t) => t.group === g.id).map((t) => {
        const a = h('a', { class: 'menu-item', role: 'menuitem', href: '#' + t.id, 'data-find': toolSearchKey(t) },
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
    type: 'search', class: 'menu-search', placeholder: 'Tìm công cụ (hỗ trợ gõ không dấu · Ctrl+K)', 'aria-label': 'Tìm công cụ',
    oninput: (e) => {
      const q = vnNorm(e.target.value);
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
    if (e.key === 'Enter' && document.activeElement === search) {
      const first = items.find((a) => !a.hidden);
      if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); close(); }
      return;
    }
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
  renderNav.open = open;
  renderNav.mark = () => {
    const id = location.hash.slice(1);
    items.forEach((a) => (a.getAttribute('href') === '#' + id
      ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  };
}

function makeToolCard(t, onPinChange) {
  const pinned = _favIds.includes(t.id);
  const pinBtn = h('button', {
    type: 'button',
    class: 'pin-btn' + (pinned ? ' is-pinned' : ''),
    'data-pin': t.id,
    title: pinned ? 'Bỏ ghim khỏi mục Hay dùng' : 'Ghim vào mục Hay dùng',
    'aria-label': (pinned ? 'Bỏ ghim ' : 'Ghim ') + t.name,
    'aria-pressed': String(pinned),
    onclick: async (e) => {
      e.stopPropagation();
      const idx = _favIds.indexOf(t.id);
      if (idx >= 0) _favIds.splice(idx, 1); else _favIds.push(t.id);
      await store.set(FAV_KEY, _favIds);
      onPinChange && onPinChange();
    },
  }, icon('star'));
  return h('div', { class: 'card tool-card', 'data-id': t.id, 'data-find': toolSearchKey(t) },
    h('a', { class: 'tc-main', href: '#' + t.id },
      h('span', { class: 'tile' }, icon(t.icon)),
      h('span', { class: 'tc-body' },
        h('span', { class: 'tc-title' }, t.name),
        h('span', { class: 'tc-desc' }, t.desc)),
      icon('chevron', 'ico chev')),
    pinBtn);
}

function renderHome() {
  document.title = APP_NAME;
  app.innerHTML = '';
  const favGrid = h('div', { class: 'grid' });
  const favSec = h('section', { class: 'group fav-group', id: 'fav-group' },
    h('div', { class: 'group-head' },
      h('h2', { class: 'group-title' }, 'Hay dùng'),
      h('p', { class: 'group-desc' }, 'Ghim các công cụ thường xuyên thao tác bằng biểu tượng ngôi sao trên từng ô')),
    favGrid);

  const mainCards = [];
  const mainSecs = GROUPS.map((g) => {
    const cards = TOOLS.filter((t) => t.group === g.id).map((t) => {
      const c = makeToolCard(t, syncFavs);
      mainCards.push(c);
      return c;
    });
    return h('section', { class: 'group main-group' },
      h('div', { class: 'group-head' },
        h('h2', { class: 'group-title' }, g.name),
        g.desc ? h('p', { class: 'group-desc' }, g.desc) : null),
      h('div', { class: 'grid' }, cards));
  });

  const emptyMsg = h('p', { class: 'home-empty', hidden: true }, 'Không tìm thấy công cụ nào phù hợp. Hãy thử từ khoá khác (VD: gộp, nén, chữ ký, bút lục).');
  const searchInp = h('input', {
    type: 'search', id: 'home-search', class: 'home-search',
    placeholder: 'Tìm nhanh công cụ — gõ có dấu hoặc không dấu (VD: nen, gop, scan 2 mat, but luc)…',
    'aria-label': 'Tìm nhanh công cụ trên trang chủ',
    oninput: () => filterHome(),
    onkeydown: (e) => {
      if (e.key === 'Escape' && searchInp.value) { e.preventDefault(); searchInp.value = ''; filterHome(); }
      else if (e.key === 'Enter') {
        const first = mainCards.find((c) => !c.hidden);
        const link = first && $('.tc-main', first);
        if (link) { e.preventDefault(); location.hash = link.getAttribute('href'); }
      }
    },
  });

  function syncFavs() {
    const favTools = _favIds.map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean);
    favGrid.innerHTML = '';
    favTools.forEach((t) => favGrid.append(makeToolCard(t, syncFavs)));
    $$('[data-pin]', app).forEach((btn) => {
      const on = _favIds.includes(btn.dataset.pin);
      btn.classList.toggle('is-pinned', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on ? 'Bỏ ghim khỏi mục Hay dùng' : 'Ghim vào mục Hay dùng';
    });
    filterHome();
  }
  function filterHome() {
    const q = vnNorm(searchInp.value);
    favSec.hidden = !!q || !_favIds.length;
    let vis = 0;
    mainCards.forEach((c) => {
      const ok = !q || c.dataset.find.includes(q);
      c.hidden = !ok;
      if (ok) vis++;
    });
    mainSecs.forEach((sec) => { sec.hidden = !$$('.tool-card:not([hidden])', sec).length; });
    emptyMsg.hidden = vis > 0;
  }

  app.append(
    h('section', { class: 'home' },
      h('div', { class: 'hero' },
        h('div', null,
          h('span', { class: 'pill' }, `Phiên bản ${VERSION}`),
          h('h1', null, 'Xử lý tài liệu PDF khép kín trên thiết bị'),
          h('p', { class: 'lead' }, `${TOOLS.length} công cụ chuẩn hoá theo quy trình 5 bước: Chọn tệp · Thiết lập · Xử lý · Kiểm tra · Tải về.`)),
        h('div', { class: 'safe' }, icon('shield'),
          h('div', null, h('strong', null, 'Bảo mật cục bộ tuyệt đối'),
            h('p', null, 'Toàn bộ quá trình xử lý diễn ra trực tiếp trên trình duyệt, không truyền dữ liệu ra ngoài. Đáp ứng yêu cầu bảo mật hồ sơ, chứng từ nghiệp vụ.')))),
      h('div', { class: 'home-bar' },
        h('div', { class: 'home-search-wrap' },
          icon('search', 'ico hs-ico'),
          searchInp,
          h('kbd', { class: 'kbd', title: 'Phím tắt mở tìm kiếm nhanh' }, 'Ctrl + K'))),
      favSec,
      ...mainSecs,
      emptyMsg));
  syncFavs();
}

function renderTool(tool) {
  document.title = `${tool.name} · ${APP_NAME}`;
  app.innerHTML = '';
  const ctx = {
    tool, files: [], state: {},
    val: (n) => formVal(sec, n),
    onCleanup: (fn) => _activeCleanups.push(fn),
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
  let fileThumbUrls = [];
  function revokeFileThumbs() {
    for (const u of fileThumbUrls) URL.revokeObjectURL(u);
    fileThumbUrls = [];
  }
  ctx.onCleanup(revokeFileThumbs);
  function paintFiles() {
    revokeFileThumbs();
    fileList.innerHTML = '';
    let drag = null;
    ctx.files.forEach((f, i) => {
      let thumb;
      if (/^image\//.test(f.type)) {
        const u = URL.createObjectURL(f);
        fileThumbUrls.push(u);
        thumb = h('img', { class: 'f-thumb', src: u });
      } else thumb = h('span', { class: 'f-ico' }, icon('file'));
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
      const { cells } = await buildThumbs(sideBody, f, { width: 160, root: sideBody });
      cells.forEach((c, i) => {
        c.append(h('div', { class: 'th-badge' }));
        c.classList.add('clickable');
        c.addEventListener('click', (e) => (pickMode() ? togglePage(i, e.shiftKey) : gotoPage(i)));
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
  function togglePage(i, shiftKey) {
    const inp = $('[name=pages]', ctx.opts);
    const total = pv.totals[0];
    let set;
    try { set = String(inp.value).trim() ? pageSet(inp.value, total) : new Set(); } catch { set = new Set(); }
    const turnOn = !set.has(i);
    if (shiftKey && pv.lastPick != null && pv.lastPick < total) {
      const [a, b] = [Math.min(pv.lastPick, i), Math.max(pv.lastPick, i)];
      for (let k = a; k <= b; k++) turnOn ? set.add(k) : set.delete(k);
    } else {
      turnOn ? set.add(i) : set.delete(i);
    }
    pv.lastPick = i;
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
  const markPreviewRaf = rafThrottle(() => markPreview());
  ctx.opts.addEventListener('input', markPreviewRaf);
  ctx.opts.addEventListener('change', () => markPreview());
  ctx.onCleanup(() => {
    if (pageIO) { pageIO.disconnect(); pageIO = null; }
    if (sideBody._lazyIO) { sideBody._lazyIO.disconnect(); sideBody._lazyIO = null; }
    if (ctx.work._lazyIO) { ctx.work._lazyIO.disconnect(); ctx.work._lazyIO = null; }
    _cleanupPreview(result);
  });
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
    let activeOut = outs[0];
    const pdfOuts = outs.filter((o) => /\.pdf$/i.test(o.name));
    let handoffBar = null;
    if (pdfOuts.length) {
      const nextSel = h('select', { class: 'handoff-sel', 'aria-label': 'Chọn công cụ xử lý tiếp theo' },
        GROUPS.map((g) => {
          const opts = TOOLS.filter((t) => t.group === g.id && t.accept !== 'image' && t.id !== tool.id)
            .map((t) => h('option', { value: t.id }, t.name));
          return opts.length ? h('optgroup', { label: g.name }, opts) : null;
        }));
      handoffBar = h('div', { class: 'handoff-bar' },
        h('span', { class: 'handoff-lbl' }, 'Chuyển tiếp kết quả sang:'),
        nextSel,
        h('button', {
          type: 'button', class: 'btn ghost sm',
          onclick: () => {
            const nextTool = TOOLS.find((t) => t.id === nextSel.value);
            if (!nextTool) return;
            const picked = nextTool.multiple ? pdfOuts : [/\.pdf$/i.test(activeOut.name) ? activeOut : pdfOuts[0]];
            _handoffFiles = picked.map((o) => new File([o.blob], o.name, { type: 'application/pdf' }));
            location.hash = '#' + nextTool.id;
          },
        }, icon('forward'), 'Mở công cụ tiếp theo'));
    }
    result.append(...[
      h('h3', null, h('b', { class: 'n' }, '3'), 'Kiểm tra và tải về'),
      ...outs.filter((o) => o.note).slice(0, 1).map((o) => ui.note(o.note, 'ok')),
      h('div', { class: 'out-list' }, outs.slice(0, 200).map((o, i) => h('div', { class: 'out' + (i === 0 ? ' on' : '') },
        h('span', { class: 'f-ico' }, icon('file')),
        h('span', { class: 'f-name', title: o.name }, o.name), h('span', { class: 'f-size' }, fmtSize(o.blob.size)),
        h('button', { class: 'btn ghost sm', onclick: (e) => { activeOut = o; $$('.out', result).forEach((x) => x.classList.remove('on')); e.target.closest('.out').classList.add('on'); previewOut(preview, o); } }, 'Xem'),
        h('button', { class: 'btn sm', onclick: () => { download(o.blob, o.name); markDone(); } }, icon('download'), 'Tải về')))),
      outs.length > 200 ? h('p', { class: 'muted' }, `… và ${outs.length - 200} tệp khác (có trong tệp .zip).`) : null,
      h('div', { class: 'dl-bar' },
        outs.length > 1
          ? h('button', { class: 'btn primary lg', onclick: async () => { download(await zipOutputs(outs), zipName); markDone(); } }, icon('download'), `Tải tất cả ${outs.length} tệp (.zip)`)
          : h('button', { class: 'btn primary lg', onclick: () => { download(outs[0].blob, outs[0].name); markDone(); } }, icon('download'), 'Tải về'),
        h('button', { class: 'btn ghost', onclick: () => { location.hash = ''; location.hash = '#' + tool.id; } }, 'Xử lý tệp khác')),
      handoffBar,
      preview].filter(Boolean));
    await previewOut(preview, outs[0]);
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (_handoffFiles && _handoffFiles.length) {
    const incoming = _handoffFiles;
    _handoffFiles = null;
    addFiles(incoming).then(() => toast(`Đã chuyển ${incoming.length} tệp sang “${tool.name}”.`));
  }
}

function _cleanupPreview(root) {
  if (!root) return;
  if (root._prevDoc) { try { root._prevDoc.destroy(); } catch {} root._prevDoc = null; }
  if (root._prevUrls) { for (const u of root._prevUrls) URL.revokeObjectURL(u); root._prevUrls = []; }
}

async function previewOut(box, o) {
  _cleanupPreview(box);
  const resHost = box.closest('.result');
  if (resHost && resHost !== box) _cleanupPreview(resHost);
  box.innerHTML = '';
  box._prevUrls = [];
  if (o.noPreview) { box.append(h('p', { class: 'muted' }, 'Tệp đã được bảo vệ bằng mật khẩu – không hiển thị xem trước.')); return; }
  const ext = (o.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
  if (ext === 'pdf') {
    const doc = await pdfjsFromBytes(new Uint8Array(await o.blob.arrayBuffer()));
    box._prevDoc = doc;
    if (resHost) resHost._prevDoc = doc;
    const max = Math.min(doc.numPages, 12);
    const grid = h('div', { class: 'thumbs' });
    box.append(h('p', { class: 'muted' }, `${o.name} · ${doc.numPages} trang`), grid);
    for (let i = 1; i <= max; i++) {
      if (box._prevDoc !== doc) return;
      const c = await renderPage(doc, i, { maxWidth: 170 * DPR });
      c.style.width = '100%';
      grid.append(h('div', { class: 'th' }, h('div', { class: 'th-img' }, c), h('div', { class: 'th-cap' }, `Trang ${i}`)));
    }
    if (doc.numPages > max) box.append(h('p', { class: 'muted' }, `… còn ${doc.numPages - max} trang nữa.`));
  } else if (['png', 'jpg', 'jpeg'].includes(ext)) {
    const u = URL.createObjectURL(o.blob);
    box._prevUrls.push(u);
    if (resHost) (resHost._prevUrls ||= []).push(u);
    box.append(h('img', { class: 'img-prev', src: u }));
  } else if (ext === 'docx') {
    box.append(h('p', { class: 'muted' }, 'Nội dung trích xuất (xem trước dạng văn bản):'), h('pre', { class: 'text-prev' }, o.previewText || ''));
  } else if (ext === 'xlsx' && o.previewRows) {
    const cols = Math.max(1, ...o.previewRows.map((r) => r.length));
    box.append(h('p', { class: 'muted' }, 'Xem trước 40 dòng đầu:'),
      h('div', { class: 'xl-wrap' }, h('table', { class: 'xl' },
        h('tr', null, h('th'), [...Array(cols)].map((_, i) => h('th', null, _colName(i)))),
        o.previewRows.map((r, ri) => h('tr', null, h('th', null, ri + 1), [...Array(cols)].map((_, i) => {
          const v = r[i];
          return h('td', { class: typeof v === 'number' ? 'num' : '' }, typeof v === 'number' ? v.toLocaleString('vi-VN') : (v ?? ''));
        }))))));
  }
}

function route() {
  _runCleanups();
  const id = location.hash.slice(1);
  const tool = TOOLS.find((t) => t.id === id);
  window.scrollTo(0, 0);
  tool ? renderTool(tool) : renderHome();
  renderNav.mark && renderNav.mark();
}
window.addEventListener('hashchange', route);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    const hs = $('#home-search');
    if (hs) { hs.focus(); hs.select(); }
    else if (renderNav.open) renderNav.open();
  }
});
store.get(FAV_KEY, null).then((saved) => {
  if (Array.isArray(saved)) {
    _favIds = saved.filter((id) => TOOLS.some((t) => t.id === id));
    if (!location.hash.slice(1)) renderHome();
  }
});
renderNav();
route();
