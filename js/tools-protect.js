'use strict';
/* ===== Mật khẩu PDF (qpdf – AES-256) và tự mở khoá khi nạp tệp ===== */

/** Hộp thoại nhập mật khẩu. Trả về chuỗi hoặc null nếu huỷ. */
function askPassword(fileName, retry) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'password', placeholder: 'Mật khẩu mở tệp', autocomplete: 'off' });
    const done = (v) => { bg.remove(); resolve(v); };
    const bg = h('div', { class: 'modal-bg' }, h('div', { class: 'modal sm' },
      h('div', { class: 'modal-head' }, h('h3', null, icon('lock'), ' Tệp có mật khẩu'), iconBtn('x', 'Đóng', () => done(null))),
      h('div', { class: 'modal-body' },
        h('p', null, h('b', null, fileName), ' được bảo vệ. Nhập mật khẩu để mở – mật khẩu chỉ dùng trên máy này, không lưu lại.'),
        retry ? ui.note('Mật khẩu chưa đúng, vui lòng thử lại.', 'warn') : null, inp),
      h('div', { class: 'modal-foot' },
        h('button', { class: 'btn ghost', onclick: () => done(null) }, 'Bỏ qua tệp này'),
        h('button', { class: 'btn primary', onclick: () => done(inp.value) }, 'Mở khoá'))));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value); if (e.key === 'Escape') done(null); });
    document.body.append(bg);
    setTimeout(() => inp.focus(), 30);
  });
}

/** Phát hiện nhanh tệp mã hoá bằng cách dò khoá /Encrypt ở đầu và cuối tệp */
async function looksEncrypted(file) {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 131072)).arrayBuffer());
  const dec = new TextDecoder('latin1');
  return /\/Encrypt\s*\d/.test(dec.decode(head)) || /\/Encrypt\s*\d/.test(dec.decode(tail)) || /\/Encrypt\s*<</.test(dec.decode(tail));
}

/**
 * Chuẩn bị tệp PDF trước khi đưa vào công cụ: nếu bị mã hoá → hỏi mật khẩu, giải mã bằng qpdf.
 * Trả về File (bản đã mở khoá) hoặc null nếu người dùng bỏ qua.
 */
async function preparePdf(file) {
  if (!(await looksEncrypted(file))) return file;
  const q = await qpdf();
  const bytes = await readBytes(file);
  if (!(await q.isEncrypted(bytes))) return file;
  if (!(await q.requiresPassword(bytes))) {
    const out = await q.unlock(bytes, { password: '' });
    toast(`Đã gỡ giới hạn quyền của “${file.name}” (tệp không có mật khẩu mở).`);
    return new File([out], file.name, { type: 'application/pdf' });
  }
  for (let attempt = 0; ; attempt++) {
    const pw = await askPassword(file.name, attempt > 0);
    if (pw == null) return null;
    try {
      const out = await q.unlock(bytes, { password: pw });
      toast(`Đã mở khoá “${file.name}”.`);
      return new File([out], file.name, { type: 'application/pdf' });
    } catch (e) {
      if (e.name !== 'PdfPasswordError' && !/password/i.test(e.message)) throw e;
    }
  }
}

TOOLS.push({
  id: 'protect', noUploadPreview: true, group: 'secure', icon: 'lock', name: 'Đặt mật khẩu & quyền',
  desc: 'Đặt, đổi hoặc gỡ mật khẩu và quyền in, sao chép nội dung',
  accept: 'pdf', multiple: true, rawPdf: true, runLabel: 'Áp dụng thiết lập',
  init(ctx) {
    const upd = () => {
      const m = ctx.val('mode');
      $('#pr-lock', ctx.opts).hidden = m !== 'lock';
      $('#pr-unlock', ctx.opts).hidden = m !== 'unlock';
    };
    ctx.opts.append(
      ui.field('Thao tác', ui.radios('mode', [['lock', 'Đặt mật khẩu'], ['unlock', 'Gỡ mật khẩu']], 'lock', upd)),
      h('div', { id: 'pr-lock' },
        ui.row(
          ui.field('Mật khẩu mở tệp', h('input', { type: 'password', name: 'upw', autocomplete: 'new-password', placeholder: 'Bỏ trống nếu chỉ hạn chế quyền' })),
          ui.field('Nhập lại', h('input', { type: 'password', name: 'upw2', autocomplete: 'new-password' }))),
        ui.field('Mật khẩu quản trị (toàn quyền)', h('input', { type: 'password', name: 'opw', autocomplete: 'new-password', placeholder: 'Bỏ trống = giống mật khẩu mở tệp' }),
          'Người có mật khẩu quản trị được in, sửa, sao chép không giới hạn.'),
        ui.row(
          ui.field('Cho phép in', ui.select('print', [['full', 'In chất lượng cao'], ['low', 'Chỉ in chất lượng thấp'], ['none', 'Không cho in']], 'full')),
          ui.field('Cho phép chỉnh sửa', ui.select('modify', [['all', 'Mọi chỉnh sửa'], ['annotate', 'Chỉ ghi chú, điền biểu mẫu'], ['form', 'Chỉ điền biểu mẫu'], ['assembly', 'Chỉ sắp xếp trang'], ['none', 'Không cho sửa']], 'none'))),
        ui.check('extract', 'Cho phép sao chép chữ và hình ảnh', false),
        ui.note('Mã hoá AES-256 (chuẩn PDF 2.0), mở được bằng Adobe Reader, trình duyệt Chrome/Edge, Foxit… Hãy lưu mật khẩu cẩn thận – không có cách khôi phục nếu quên.', 'warn')),
      h('div', { id: 'pr-unlock', hidden: true },
        ui.field('Mật khẩu hiện tại', h('input', { type: 'password', name: 'cpw', autocomplete: 'off', placeholder: 'Bỏ trống nếu tệp chỉ bị hạn chế quyền' }),
          'Dùng chung cho tất cả tệp đã chọn. Tệp nào sai mật khẩu sẽ được hỏi lại.')),
    );
  },
  async run(ctx) {
    const q = await qpdf();
    const mode = ctx.val('mode');
    const outs = [];
    if (mode === 'lock') {
      const u = ctx.val('upw'), u2 = ctx.val('upw2'), o = ctx.val('opw') || u;
      if (u !== u2) throw new Error('Hai lần nhập mật khẩu mở tệp không khớp.');
      if (!u && !o) throw new Error('Hãy nhập mật khẩu mở tệp hoặc mật khẩu quản trị.');
      if (!u && ctx.val('print') === 'full' && ctx.val('modify') === 'all' && ctx.val('extract')) throw new Error('Không đặt mật khẩu mở tệp thì cần chọn ít nhất một hạn chế quyền.');
      for (let i = 0; i < ctx.files.length; i++) {
        const f = ctx.files[i];
        ctx.progress(i, ctx.files.length, 'Đang mã hoá ' + f.name);
        let bytes = await readBytes(f);
        if (await q.isEncrypted(bytes)) throw new Error(`“${f.name}” đã có mật khẩu. Hãy gỡ mật khẩu trước khi đặt mật khẩu mới.`);
        const out = await q.lock(bytes, { userPassword: u, ownerPassword: o || u, keyLength: 256,
          permissions: { print: ctx.val('print'), modify: ctx.val('modify'), extract: ctx.val('extract') } });
        outs.push({ name: `${baseName(f.name)}_bao_ve.pdf`, blob: pdfBlob(out) });
      }
      outs[0].note = `Đã đặt mật khẩu AES-256 cho ${outs.length} tệp. Phần xem trước cần mật khẩu nên không hiển thị.`;
      outs.forEach((x) => (x.noPreview = true));
    } else {
      for (let i = 0; i < ctx.files.length; i++) {
        const f = ctx.files[i];
        ctx.progress(i, ctx.files.length, 'Đang gỡ mật khẩu ' + f.name);
        const bytes = await readBytes(f);
        if (!(await q.isEncrypted(bytes))) { outs.push({ name: f.name, blob: pdfBlob(bytes) }); continue; }
        let pw = ctx.val('cpw') || '', out = null;
        for (let attempt = 0; !out; attempt++) {
          try { out = await q.unlock(bytes, { password: pw }); }
          catch (e) {
            if (e.name !== 'PdfPasswordError' && !/password/i.test(e.message)) throw e;
            pw = await askPassword(f.name, attempt > 0 || !!ctx.val('cpw'));
            if (pw == null) break;
          }
        }
        if (out) outs.push({ name: `${baseName(f.name)}_mo_khoa.pdf`, blob: pdfBlob(out) });
      }
      if (!outs.length) throw new Error('Chưa mở khoá được tệp nào.');
      outs[0].note = `Đã gỡ mật khẩu và giới hạn quyền cho ${outs.length} tệp.`;
    }
    return outs;
  },
});
