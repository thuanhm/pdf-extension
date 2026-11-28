// Nạp pdf.js 6 (ES module) rồi tải song song và thực thi theo đúng thứ tự các script của ứng dụng
import * as pdfjsLib from '../lib/pdfjs/pdf.min.mjs';
window.pdfjsLib = pdfjsLib;
const files = ['js/core.js', 'js/engines.js', 'js/tools-basic.js', 'js/tools-office.js', 'js/tools-auto.js', 'js/tools-protect.js', 'js/tools-edit.js',
  'js/tools-redact.js', 'js/tools-sign.js', 'js/office-layout.js', 'js/tools-convert.js', 'js/tools-ocr.js', 'js/tools-compare.js', 'js/app.js'];
await Promise.all(files.map((f) => new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = f;
  s.async = false; // tải song song nhưng thực thi đúng thứ tự chèn
  s.onload = res;
  s.onerror = () => rej(new Error('Không nạp được ' + f));
  document.body.append(s);
})));
