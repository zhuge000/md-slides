/**
 * 最小 PDF 写入器：每页用一张 JPEG 图像铺满整页，不依赖第三方库。
 * 页面尺寸默认 960×540 pt（16:9，13.33×7.5 英寸）。
 */

export interface PdfPageImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

export interface RasterPdfOptions {
  pageWidth?: number;
  pageHeight?: number;
}

const encoder = new TextEncoder();

function ascii(text: string): Uint8Array {
  return encoder.encode(text);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

export function buildRasterPdf(pages: PdfPageImage[], options: RasterPdfOptions = {}): Uint8Array {
  if (pages.length === 0) throw new Error('没有可写入 PDF 的页面');
  const pageWidth = options.pageWidth ?? 960;
  const pageHeight = options.pageHeight ?? 540;
  const B = (n: number) => `${n.toFixed(3)}`;

  const objects: Uint8Array[] = [];
  // 1: Catalog
  objects[1] = ascii('<< /Type /Catalog /Pages 2 0 R >>');
  // 2: Pages
  const pageIds = pages.map((_, index) => 3 + index * 3);
  objects[2] = ascii(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );

  pages.forEach((page, index) => {
    const pageId = 3 + index * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;

    objects[pageId] = ascii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${B(pageWidth)} ${B(pageHeight)}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );

    const content = `q ${B(pageWidth)} 0 0 ${B(pageHeight)} 0 0 cm /Im0 Do Q`;
    objects[contentId] = ascii(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );

    objects[imageId] = concat([
      ascii(
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      ),
      page.jpeg,
      ascii('\nendstream'),
    ]);
  });

  const totalObjects = 2 + pages.length * 3;
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  const offsets: number[] = [];
  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a])); // %PDF-1.4\n
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  for (let id = 1; id <= totalObjects; id += 1) {
    offsets[id] = byteOffset;
    push(ascii(`${id} 0 obj\n`));
    push(objects[id]);
    push(ascii('\nendobj\n'));
  }

  const xrefOffset = byteOffset;
  push(ascii(`xref\n0 ${totalObjects + 1}\n`));
  push(ascii('0000000000 65535 f \n'));
  for (let id = 1; id <= totalObjects; id += 1) {
    push(ascii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`));
  }
  push(
    ascii(
      `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    ),
  );

  return concat(chunks);
}
