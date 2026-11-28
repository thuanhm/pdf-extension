# PDF Toolkit (Bộ công cụ PDF) — v2.2

A Chrome and Edge extension (Manifest V3) that packages nineteen PDF utilities into a single
offline workspace. Every operation — parsing, rendering, recompression, OCR, encryption — runs
locally in the browser through WebAssembly and Web Workers. No file is ever uploaded to a server.
The extension requests only the `storage` permission, works without an internet connection, and
sends no telemetry.

## Capabilities

- **Basic operations** — merge, split, rotate, rename, edit metadata, remove blank pages, and
  compress files while keeping text selectable instead of flattening pages to images.
- **Editing** — visual page manager, in-place text correction, annotations, watermarks.
- **Scan handling** — automatic deskew/dewarp of photographed or crooked documents, background
  cleanup, and Vietnamese OCR to make scans searchable.
- **Security** — password protection and removal, plus permanent redaction (content is stripped
  from the file, not hidden behind a black rectangle) with pattern detection that pre-flags bank
  and card numbers, national ID numbers, phone numbers, emails, and monetary amounts for review.
- **Signing** — place a signature image or drawn mark anywhere on a page.
- **Conversion** — PDF to images, PDF to editable Word/Excel, and images back into PDF.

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
