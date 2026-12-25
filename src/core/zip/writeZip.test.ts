import { describe, expect, it } from 'vitest';
import { buildZip, crc32 } from './writeZip';

const encoder = new TextEncoder();

describe('writeZip', () => {
  it('计算标准 CRC32 值', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('生成合法的 ZIP 结构与大小', () => {
    const a = encoder.encode('# 演示\n');
    const b = new Uint8Array([1, 2, 3, 4]);
    const zip = buildZip(
      [
        { name: 'demo.md', data: a },
        { name: 'demo_assets/pic.png', data: b },
      ],
      new Date(2026, 0, 2, 3, 4, 6),
    );
    // 起始签名 PK\x03\x04
    expect(Array.from(zip.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain('demo.md');
    expect(text).toContain('demo_assets/pic.png');
    // EOCD 签名
    const eocd = [0x50, 0x4b, 0x05, 0x06];
    let eocdIndex = -1;
    for (let i = zip.length - 22; i >= 0; i -= 1) {
      if (eocd.every((value, offset) => zip[i + offset] === value)) {
        eocdIndex = i;
        break;
      }
    }
    expect(eocdIndex).toBeGreaterThan(0);
    const view = new DataView(zip.buffer, zip.byteOffset + eocdIndex, 22);
    expect(view.getUint16(8, true)).toBe(2);
    expect(view.getUint16(10, true)).toBe(2);
  });
});
