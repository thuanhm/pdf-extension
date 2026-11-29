# PDF Toolkit (Bộ công cụ PDF) — v2.2

A Chrome and Edge extension (Manifest V3) that packages twenty-three PDF utilities into a single
offline workspace. Every operation — parsing, rendering, recompression, OCR, encryption — runs
locally in the browser through WebAssembly and Web Workers. No file is ever uploaded to a server.
The extension requests only the `storage` permission, works without an internet connection, and
sends no telemetry.

## Capabilities

The tools are organised into four groups, each following the same five-step flow: choose files,
configure, process, review, download.

**Tác vụ cơ bản — core document tasks (7)**
Merge documents, split documents, manage pages (delete, reorder, extract), rotate pages, reduce
file size by recompressing embedded images while leaving the text layer searchable, interleave
odd/even scans from a duplex pass, and compare two documents page by page.

**Chuyển đổi định dạng — format conversion (4)**
Export to image (PNG/JPG at a chosen resolution), export to Word/Excel (.docx/.xlsx), build a PDF
from loose or photographed images, and Vietnamese OCR that adds a searchable text layer to scans.

**Chỉnh sửa nội dung — content editing (8)**
Edit existing text in place, annotate and highlight, apply text or image watermarks, normalise
scans (auto-rotate, deskew, drop empty pages), remove blank pages, add page numbers/Bates
numbering with headers and footers, normalise page size and margins to A4, and batch-rename files.

**Bảo mật & chữ ký — security and signing (4)**
Set, change, or remove passwords and print/copy permissions; permanently redact sensitive data —
content is stripped from the file, not hidden behind a black rectangle — with pattern detection
that pre-flags bank and card numbers, national ID numbers, phone numbers, emails, and monetary
amounts for review; flatten forms and signatures while stripping hidden data; and place a drawn
or uploaded signature on a page.

## Interface

The UI is a dense, utility-first layout built on a three-layer token system (brand primitives →
semantic tokens → spacing/radius/shadow scales) defined in `css/app.css`. A grouped tool menu with
a keyword filter is available from the header on every screen, tool pages carry a breadcrumb, and
all text colours meet WCAG AA contrast (4.5:1). Keyboard focus is visible throughout, the tool menu
is operable with arrow keys and Escape, and `prefers-reduced-motion` is respected. Because the
extension must run with no network access, the interface uses a system font stack rather than a
web font.

## Architecture

Vanilla JavaScript with ES modules — no bundler, no build step, no framework. A thin boot module
loads tool modules on demand, and heavy work is pushed to dedicated workers so the interface stays
responsive on large files.

Processing rests on mature open-source engines, all permissively licensed (Apache-2.0 or MIT):

| Engine | Role |
| --- | --- |
| pdf.js 6.5 | rendering |
| @cantoo/pdf-lib 2.11 + @cantoo/fontkit | document authoring |
| qpdf 11 (pdfstudio) | encryption, structural repair |
| @embedpdf/pdfium | rasterisation |
| jSquash / MozJPEG | image recompression |
| Tesseract.js 7 + Vietnamese data | OCR |
| docx, SheetJS CE, JSZip | export |
| DejaVu Sans | embedded font |

## Installation

1. Unpack this folder to a permanent location and do not move it afterwards.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the folder containing `manifest.json`.
5. Pin the PDF Toolkit icon; clicking it opens the tools in a new tab.

See `HUONG_DAN_CAI_DAT.txt` for the Vietnamese version of these steps.

## Notes

The interface is in Vietnamese. Developed for internal use at the VietinBank Bac Nghe An branch.
