// MIT License - Copyright (c) 2026 vitapmate contributors
// Preprocessing & zune-jpeg 0.5-compatible baseline JPEG decoder ported from vitap-mate (captcha.rs).
import {
  CAPTCHA_HEIGHT,
  CAPTCHA_INPUTS,
  CAPTCHA_WIDTH,
  decodeBase64Bytes,
} from './model';

export interface RgbImage {
  readonly width: number;
  readonly height: number;
  readonly rgb: Uint8Array;
}

interface HuffmanTable {
  // Per code length 1..=16: [firstCode, endCodeExclusive, valueOffset].
  lengths: Array<[number, number, number]>;
  values: Uint8Array;
}

interface JpegComponent {
  id: number;
  h: number;
  v: number;
  quant: number;
  dc: number;
  ac: number;
  pred: number;
  plane: Int16Array;
  stride: number;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40,
  48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29,
  22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54,
  47, 55, 62, 63,
] as const;

function createEmptyHuffman(): HuffmanTable {
  const lengths: Array<[number, number, number]> = [];
  for (let i = 0; i <= 16; i += 1) {
    lengths.push([0, 0, 0]);
  }
  return { lengths, values: new Uint8Array(0) };
}

class BitReader {
  readonly data: Uint8Array;
  pos: number;
  private acc = 0;
  count = 0;

  constructor(data: Uint8Array, pos: number) {
    this.data = data;
    this.pos = pos;
  }

  bit(): number {
    if (this.count === 0) {
      let byte = 0;
      if (this.pos + 2 <= this.data.length) {
        const current = this.data[this.pos] ?? 0;
        if (current === 0xff && (this.data[this.pos + 1] ?? 0) === 0x00) {
          this.pos += 2;
          byte = 0xff;
        } else if (current !== 0xff) {
          this.pos += 1;
          byte = current;
        }
      }
      this.acc = byte;
      this.count = 8;
    }
    this.count -= 1;
    return (this.acc >>> this.count) & 1;
  }

  receiveExtend(size: number): number {
    let value = 0;
    for (let i = 0; i < size; i += 1) {
      value = (value << 1) | this.bit();
    }
    if (size > 0 && value < 1 << (size - 1)) {
      return (value - (1 << size) + 1) | 0;
    }
    return value | 0;
  }

  decode(table: HuffmanTable): number {
    let code = 0;
    for (let len = 1; len <= 16; len += 1) {
      code = (code << 1) | this.bit();
      const entry = table.lengths[len];
      if (!entry) {
        throw new Error('bad Huffman table');
      }
      const [first, end, index] = entry;
      if (code < end) {
        const offset = index + (code - first);
        const value = table.values[offset];
        if (value === undefined) {
          throw new Error('bad Huffman code');
        }
        return value;
      }
    }
    throw new Error('bad Huffman code');
  }
}

function u16At(data: Uint8Array, pos: number): number {
  if (pos + 2 > data.length) {
    throw new Error('truncated');
  }
  return ((data[pos] ?? 0) << 8) | (data[pos + 1] ?? 0);
}

function clampByte(value: number): number {
  if (value < 0) return 0;
  if (value > 255) return 255;
  return value;
}

/**
 * zune-jpeg's scalar integer IDCT (columns bias 512 >> 10, rows bias >> 17),
 * matching 32-bit wrapping arithmetic so thresholded CAPTCHA features never drift.
 */
function idctBlock(
  v: Int32Array,
  out: Int16Array,
  outOffset: number,
  stride: number,
): void {
  let allAcZero = true;
  for (let i = 1; i < 64; i += 1) {
    if ((v[i] ?? 0) !== 0) {
      allAcZero = false;
      break;
    }
  }
  if (allAcZero) {
    const dc = clampByte(((v[0] ?? 0) + 1028) >> 3);
    for (let row = 0; row < 8; row += 1) {
      const base = outOffset + row * stride;
      if (base + 8 <= out.length) {
        out.fill(dc, base, base + 8);
      }
    }
    return;
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (let line = 0; line < 8; line += 1) {
      const base = pass === 0 ? line : line * 8;
      const step = pass === 0 ? 8 : 1;
      const bias = pass === 0 ? 512 : 512 + 65536 + (128 << 17);

      const s0 = v[base] ?? 0;
      const s1 = v[base + step] ?? 0;
      const s2 = v[base + 2 * step] ?? 0;
      const s3 = v[base + 3 * step] ?? 0;
      const s4 = v[base + 4 * step] ?? 0;
      const s5 = v[base + 5 * step] ?? 0;
      const s6 = v[base + 6 * step] ?? 0;
      const s7 = v[base + 7 * step] ?? 0;

      const p1Even = Math.imul((s2 + s6) | 0, 2217);
      const t2Even = (p1Even + Math.imul(s6, -7567)) | 0;
      const t3Even = (p1Even + Math.imul(s2, 3135)) | 0;
      const t0Even = ((s0 + s4) | 0) << 12;
      const t1Even = ((s0 - s4) | 0) << 12;
      const x0 = (((t0Even + t3Even) | 0) + bias) | 0;
      const x3 = (((t0Even - t3Even) | 0) + bias) | 0;
      const x1 = (((t1Even + t2Even) | 0) + bias) | 0;
      const x2 = (((t1Even - t2Even) | 0) + bias) | 0;

      const p3Odd = (s7 + s3) | 0;
      const p4Odd = (s5 + s1) | 0;
      const p5Odd = Math.imul((p3Odd + p4Odd) | 0, 4816);
      const p1Odd = (p5Odd + Math.imul((s7 + s1) | 0, -3685)) | 0;
      const p2Odd = (p5Odd + Math.imul((s5 + s3) | 0, -10497)) | 0;
      const p3Scaled = Math.imul(p3Odd, -8034);
      const p4Scaled = Math.imul(p4Odd, -1597);
      const t3Odd = (Math.imul(s1, 6149) + ((p1Odd + p4Scaled) | 0)) | 0;
      const t2Odd = (Math.imul(s3, 12586) + ((p2Odd + p3Scaled) | 0)) | 0;
      const t1Odd = (Math.imul(s5, 8410) + ((p2Odd + p4Scaled) | 0)) | 0;
      const t0Odd = (Math.imul(s7, 1223) + ((p1Odd + p3Scaled) | 0)) | 0;

      const r0 = (x0 + t3Odd) | 0;
      const r1 = (x1 + t2Odd) | 0;
      const r2 = (x2 + t1Odd) | 0;
      const r3 = (x3 + t0Odd) | 0;
      const r4 = (x3 - t0Odd) | 0;
      const r5 = (x2 - t1Odd) | 0;
      const r6 = (x1 - t2Odd) | 0;
      const r7 = (x0 - t3Odd) | 0;

      if (pass === 0) {
        v[base] = r0 >> 10;
        v[base + 8] = r1 >> 10;
        v[base + 16] = r2 >> 10;
        v[base + 24] = r3 >> 10;
        v[base + 32] = r4 >> 10;
        v[base + 40] = r5 >> 10;
        v[base + 48] = r6 >> 10;
        v[base + 56] = r7 >> 10;
      } else {
        const rowBase = outOffset + line * stride;
        if (rowBase + 8 <= out.length) {
          out[rowBase] = clampByte(r0 >> 17);
          out[rowBase + 1] = clampByte(r1 >> 17);
          out[rowBase + 2] = clampByte(r2 >> 17);
          out[rowBase + 3] = clampByte(r3 >> 17);
          out[rowBase + 4] = clampByte(r4 >> 17);
          out[rowBase + 5] = clampByte(r5 >> 17);
          out[rowBase + 6] = clampByte(r6 >> 17);
          out[rowBase + 7] = clampByte(r7 >> 17);
        }
      }
    }
  }
}

function upsamplePlane(
  plane: Int16Array,
  width: number,
  h: number,
  v: number,
): Int16Array {
  if (h === 1 && v === 1) {
    return plane;
  }

  const tri = (near: number, far: number) => (3 * near + far + 2) >> 2;

  if ((h === 1 || h === 2) && (v === 1 || v === 2)) {
    let current = plane;
    const rowsCount = Math.floor(plane.length / width);

    if (v === 2) {
      const next = new Int16Array(current.length * 2);
      for (let r = 0; r < rowsCount; r += 1) {
        const upRow = r > 0 ? r - 1 : r;
        const downRow = r + 1 < rowsCount ? r + 1 : r;
        const rowOffset = r * width;
        const upOffset = upRow * width;
        const downOffset = downRow * width;
        const outTop = r * 2 * width;
        const outBot = (r * 2 + 1) * width;
        for (let x = 0; x < width; x += 1) {
          const val = current[rowOffset + x] ?? 0;
          next[outTop + x] = tri(val, current[upOffset + x] ?? val);
          next[outBot + x] = tri(val, current[downOffset + x] ?? val);
        }
      }
      current = next;
    }

    if (h === 2) {
      const heightNow = Math.floor(current.length / width);
      const next = new Int16Array(current.length * 2);
      for (let r = 0; r < heightNow; r += 1) {
        const srcRow = r * width;
        const dstRow = r * width * 2;
        for (let x = 0; x < width; x += 1) {
          const here = current[srcRow + x] ?? 0;
          const left = x > 0 ? (current[srcRow + x - 1] ?? here) : here;
          const right =
            x + 1 < width ? (current[srcRow + x + 1] ?? here) : here;
          next[dstRow + x * 2] = tri(here, left);
          next[dstRow + x * 2 + 1] = tri(here, right);
        }
      }
      current = next;
    }

    return current;
  }

  const rowsCount = Math.floor(plane.length / width);
  const outWidth = width * h;
  const out = new Int16Array(plane.length * h * v);
  for (let r = 0; r < rowsCount; r += 1) {
    const srcRow = r * width;
    for (let copyY = 0; copyY < v; copyY += 1) {
      const dstRow = (r * v + copyY) * outWidth;
      for (let x = 0; x < width; x += 1) {
        const val = plane[srcRow + x] ?? 0;
        for (let copyX = 0; copyX < h; copyX += 1) {
          out[dstRow + x * h + copyX] = val;
        }
      }
    }
  }
  return out;
}

function decodeScan(
  components: JpegComponent[],
  quant: Int32Array[],
  dcTables: HuffmanTable[],
  acTables: HuffmanTable[],
  width: number,
  height: number,
  restart: number,
  bits: BitReader,
): void {
  let hMax = 1;
  let vMax = 1;
  for (const c of components) {
    if (c.h > hMax) hMax = c.h;
    if (c.v > vMax) vMax = c.v;
  }
  for (const c of components) {
    if (hMax % c.h !== 0 || vMax % c.v !== 0) {
      throw new Error('unsupported sampling factors');
    }
  }

  const mcuX = Math.ceil(width / (8 * hMax));
  const mcuY = Math.ceil(height / (8 * vMax));
  for (const c of components) {
    c.stride = mcuX * c.h * 8;
    c.plane = new Int16Array(c.stride * mcuY * c.v * 8);
  }

  const block = new Int32Array(64);
  const totalMcus = mcuX * mcuY;

  for (let mcu = 0; mcu < totalMcus; mcu += 1) {
    if (restart > 0 && mcu > 0 && mcu % restart === 0) {
      bits.count = 0;
      const b0 = bits.data[bits.pos] ?? 0;
      const b1 = bits.data[bits.pos + 1] ?? 0;
      if (bits.pos + 2 <= bits.data.length && b0 === 0xff && b1 >= 0xd0 && b1 <= 0xd7) {
        bits.pos += 2;
      }
      for (const c of components) {
        c.pred = 0;
      }
    }

    const mx = mcu % mcuX;
    const my = Math.floor(mcu / mcuX);

    for (const c of components) {
      const q = quant[c.quant];
      const dcTable = dcTables[c.dc];
      const acTable = acTables[c.ac];
      if (!q || !dcTable || !acTable) {
        throw new Error('bad Huffman or quantisation table');
      }

      for (let by = 0; by < c.v; by += 1) {
        for (let bx = 0; bx < c.h; bx += 1) {
          block.fill(0);
          const dcSize = bits.decode(dcTable);
          if (dcSize > 11) {
            throw new Error('bad DC size');
          }
          c.pred = (c.pred + bits.receiveExtend(dcSize)) | 0;
          block[0] = Math.imul(c.pred, q[0] ?? 0);

          let k = 1;
          while (k < 64) {
            const rs = bits.decode(acTable);
            const run = rs >> 4;
            const acSize = rs & 15;
            if (acSize === 0) {
              if (run !== 15) {
                break;
              }
              k += 16;
              continue;
            }
            k += run;
            const natural = ZIGZAG[k];
            if (natural === undefined) {
              throw new Error('bad AC run');
            }
            const value = bits.receiveExtend(acSize);
            block[natural] = Math.imul(value, q[natural] ?? 0);
            k += 1;
          }

          const x = (mx * c.h + bx) * 8;
          const y = (my * c.v + by) * 8;
          const offset = y * c.stride + x;
          if (offset < 0 || offset >= c.plane.length) {
            throw new Error('bad block position');
          }
          idctBlock(block, c.plane, offset, c.stride);
        }
      }
    }
  }
}

function convertComponentsToRgb(
  components: JpegComponent[],
  width: number,
  height: number,
): RgbImage {
  let hMax = 1;
  let vMax = 1;
  for (const c of components) {
    if (c.h > hMax) hMax = c.h;
    if (c.v > vMax) vMax = c.v;
  }

  const planes: Int16Array[] = [];
  let stride = 0;
  for (const c of components) {
    const upsampled = upsamplePlane(
      c.plane,
      c.stride,
      Math.floor(hMax / c.h),
      Math.floor(vMax / c.v),
    );
    planes.push(upsampled);
    stride = Math.max(stride, c.stride * Math.floor(hMax / c.h));
  }

  const rgb = new Uint8Array(width * height * 3);
  let outIdx = 0;
  const p0 = planes[0];
  const p1 = planes[1];
  const p2 = planes[2];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * stride + x;
      if (planes.length === 1 && p0) {
        const lum = (p0[at] ?? 0) & 0xff;
        rgb[outIdx++] = lum;
        rgb[outIdx++] = lum;
        rgb[outIdx++] = lum;
      } else if (p0 && p1 && p2) {
        const yVal = p0[at] ?? 0;
        const cbVal = p1[at] ?? 0;
        const crVal = p2[at] ?? 0;
        // BT.601 full range, 14-bit fixed point matching zune-jpeg.
        const y0 = (yVal * 16384 + (1 << 13) - 1) | 0;
        const cb = cbVal - 128;
        const cr = crVal - 128;
        rgb[outIdx++] = clampByte((y0 + Math.imul(cr, 22970)) >> 14);
        rgb[outIdx++] = clampByte(
          (y0 + Math.imul(cr, -11700) + Math.imul(cb, -5638)) >> 14,
        );
        rgb[outIdx++] = clampByte((y0 + Math.imul(cb, 29032)) >> 14);
      }
    }
  }

  return { width, height, rgb };
}

/**
 * Decode an 8-bit baseline sequential JPEG into interleaved RGB matching zune-jpeg 0.5.
 */
export function decodeBaselineJpeg(data: Uint8Array): RgbImage {
  if (data.length < 2 || (data[0] ?? 0) !== 0xff || (data[1] ?? 0) !== 0xd8) {
    throw new Error('Unable to decode CAPTCHA image: not a JPEG');
  }

  const quant = [
    new Int32Array(64),
    new Int32Array(64),
    new Int32Array(64),
    new Int32Array(64),
  ];
  const dcTables = [
    createEmptyHuffman(),
    createEmptyHuffman(),
    createEmptyHuffman(),
    createEmptyHuffman(),
  ];
  const acTables = [
    createEmptyHuffman(),
    createEmptyHuffman(),
    createEmptyHuffman(),
    createEmptyHuffman(),
  ];
  const components: JpegComponent[] = [];
  let width = 0;
  let height = 0;
  let restart = 0;
  let pos = 2;

  while (true) {
    while (
      pos + 1 < data.length &&
      (data[pos] ?? 0) === 0xff &&
      (data[pos + 1] ?? 0) === 0xff
    ) {
      pos += 1;
    }
    if (pos + 2 > data.length || (data[pos] ?? 0) !== 0xff) {
      throw new Error('Unable to decode CAPTCHA image: expected a marker');
    }
    const marker = data[pos + 1] ?? 0;
    if (marker === 0xd9) {
      throw new Error('Unable to decode CAPTCHA image: no image data');
    }
    const length = u16At(data, pos + 2);
    const segmentStart = pos + 4;
    const segmentEnd = pos + 2 + length;
    if (length < 2 || segmentEnd > data.length) {
      throw new Error('Unable to decode CAPTCHA image: truncated');
    }
    const segment = data.subarray(segmentStart, segmentEnd);

    if (marker === 0xc0 || marker === 0xc1) {
      if ((segment[0] ?? -1) !== 8) {
        throw new Error('only 8-bit JPEG is supported');
      }
      height = u16At(segment, 1);
      width = u16At(segment, 3);
      if (segment.length < 6) {
        throw new Error('truncated');
      }
      const count = segment[5] ?? 0;
      if ((count !== 1 && count !== 3) || width === 0 || height === 0) {
        throw new Error('unsupported frame');
      }
      if (segment.length < 6 + 3 * count) {
        throw new Error('truncated');
      }
      for (let i = 0; i < count; i += 1) {
        const id = segment[6 + i * 3] ?? 0;
        const sampling = segment[6 + i * 3 + 1] ?? 0;
        const qIndex = segment[6 + i * 3 + 2] ?? 0;
        const rawH = sampling >> 4;
        const rawV = sampling & 15;
        if (rawH < 1 || rawH > 4 || rawV < 1 || rawV > 4 || qIndex > 3) {
          throw new Error('bad component');
        }
        components.push({
          id,
          h: count === 1 ? 1 : rawH,
          v: count === 1 ? 1 : rawV,
          quant: qIndex,
          dc: 0,
          ac: 0,
          pred: 0,
          plane: new Int16Array(0),
          stride: 0,
        });
      }
    } else if (
      marker === 0xc2 ||
      marker === 0xc3 ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      throw new Error(
        'Unable to decode CAPTCHA image: only baseline Huffman JPEG is supported',
      );
    } else if (marker === 0xc4) {
      let offset = 0;
      while (offset < segment.length) {
        const classId = segment[offset] ?? 0;
        if (offset + 17 > segment.length) {
          throw new Error('truncated');
        }
        const counts = segment.subarray(offset + 1, offset + 17);
        let total = 0;
        for (let i = 0; i < 16; i += 1) {
          total += counts[i] ?? 0;
        }
        if (offset + 17 + total > segment.length) {
          throw new Error('truncated');
        }
        const table = createEmptyHuffman();
        table.values = segment.slice(offset + 17, offset + 17 + total);
        let code = 0;
        let index = 0;
        for (let len = 1; len <= 16; len += 1) {
          const n = counts[len - 1] ?? 0;
          table.lengths[len] = [code, code + n, index];
          code = (code + n) << 1;
          index += n;
        }
        const tableClass = classId >> 4;
        const tableSlot = classId & 15;
        if (tableSlot > 3 || (tableClass !== 0 && tableClass !== 1)) {
          throw new Error('bad Huffman table');
        }
        if (tableClass === 0) {
          dcTables[tableSlot] = table;
        } else {
          acTables[tableSlot] = table;
        }
        offset += 17 + total;
      }
    } else if (marker === 0xdb) {
      let offset = 0;
      while (offset < segment.length) {
        const precisionId = segment[offset] ?? 0;
        const wide = precisionId >> 4 === 1;
        const size = wide ? 128 : 64;
        if (offset + 1 + size > segment.length) {
          throw new Error('truncated');
        }
        const slot = precisionId & 15;
        const table = quant[slot];
        if (!table) {
          throw new Error('bad quantisation table');
        }
        for (let i = 0; i < 64; i += 1) {
          const val = wide
            ? ((segment[offset + 1 + i * 2] ?? 0) << 8) |
              (segment[offset + 1 + i * 2 + 1] ?? 0)
            : (segment[offset + 1 + i] ?? 0);
          const targetIdx = ZIGZAG[i];
          if (targetIdx !== undefined) {
            table[targetIdx] = val;
          }
        }
        offset += 1 + size;
      }
    } else if (marker === 0xdd) {
      restart = u16At(segment, 0);
    } else if (marker === 0xda) {
      if (segment.length < 1) {
        throw new Error('truncated');
      }
      const count = segment[0] ?? 0;
      if (components.length === 0 || count !== components.length) {
        throw new Error('only single-scan JPEG is supported');
      }
      if (segment.length < 1 + 2 * count) {
        throw new Error('truncated');
      }
      for (let i = 0; i < count; i += 1) {
        const id = segment[1 + i * 2] ?? 0;
        const tables = segment[1 + i * 2 + 1] ?? 0;
        const component = components.find((c) => c.id === id);
        if (!component) {
          throw new Error('scan names an unknown component');
        }
        component.dc = Math.min(tables >> 4, 3);
        component.ac = Math.min(tables & 15, 3);
      }
      const bits = new BitReader(data, pos + 2 + length);
      decodeScan(
        components,
        quant,
        dcTables,
        acTables,
        width,
        height,
        restart,
        bits,
      );
      return convertComponentsToRgb(components, width, height);
    }

    pos += 2 + length;
  }
}

/** Decode a `data:image/...;base64,...` URL containing a baseline JPEG into RGB pixels. */
export function decodeDataUrlToRgb(dataUrl: string): RgbImage {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Unsupported CAPTCHA image data URL');
  }
  const header = dataUrl.slice(0, commaIdx);
  if (!header.startsWith('data:image/') || !header.includes(';base64')) {
    throw new Error('Unsupported CAPTCHA image data URL');
  }
  const raw = decodeBase64Bytes(dataUrl.slice(commaIdx + 1));
  if (!raw) {
    throw new Error('CAPTCHA image is not valid base64');
  }
  return decodeBaselineJpeg(raw);
}

/** Draw a loaded HTMLImageElement onto an offscreen 2D canvas and strip alpha to RGB. */
export function extractRgbFromImageElement(img: HTMLImageElement): RgbImage {
  if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    throw new Error('CAPTCHA image has not finished loading');
  }
  const doc = img.ownerDocument;
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context for CAPTCHA extraction');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const { data: rgba } = ctx.getImageData(0, 0, width, height);
  const pixelCount = width * height;
  const rgb = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i += 1) {
    rgb[i * 3] = rgba[i * 4] ?? 0;
    rgb[i * 3 + 1] = rgba[i * 4 + 1] ?? 0;
    rgb[i * 3 + 2] = rgba[i * 4 + 2] ?? 0;
  }
  return { width, height, rgb };
}

/**
 * Compute per-pixel HSV-like saturation (`round((max - min) * 255 / max)`) and slice
 * the 6 fixed 22x24 character blocks matching vitap-mate's `saturation()`.
 */
export function saturationBlocks(
  rgb: Uint8Array,
  width: number,
  height: number,
): Float32Array[] {
  if (width !== CAPTCHA_WIDTH || height !== CAPTCHA_HEIGHT) {
    throw new Error(
      `CAPTCHA image must be ${CAPTCHA_WIDTH}x${CAPTCHA_HEIGHT} pixels`,
    );
  }
  const expectedLength = CAPTCHA_WIDTH * CAPTCHA_HEIGHT * 3;
  if (rgb.length < expectedLength) {
    throw new Error(
      `CAPTCHA RGB buffer too short: expected ${expectedLength} bytes, got ${rgb.length}`,
    );
  }

  const pixelCount = CAPTCHA_WIDTH * CAPTCHA_HEIGHT;
  const pixels = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const r = rgb[i * 3] ?? 0;
    const g = rgb[i * 3 + 1] ?? 0;
    const b = rgb[i * 3 + 2] ?? 0;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    pixels[i] =
      max === 0
        ? 0
        : Math.round(Math.fround(Math.fround((max - min) * 255) / max));
  }

  const blocks: Float32Array[] = [];
  for (let index = 0; index < 6; index += 1) {
    const rowStart = 7 + 5 * (index % 2) + 1;
    const rowEnd = 35 - 5 * ((index + 1) % 2);
    const columnStart = (index + 1) * 25 + 2;
    const columnEnd = (index + 2) * 25 + 1;
    const block = new Float32Array(CAPTCHA_INPUTS);
    let cursor = 0;
    for (let row = rowStart; row < rowEnd; row += 1) {
      const base = row * CAPTCHA_WIDTH;
      for (let col = columnStart; col < columnEnd; col += 1) {
        block[cursor++] = pixels[base + col] ?? 0;
      }
    }
    blocks.push(block);
  }
  return blocks;
}

/** Adaptive per-block mean threshold returning binary 0/1 activation bits. */
export function thresholdBlock(block: Float32Array): Uint8Array {
  let sum = 0;
  for (let i = 0; i < block.length; i += 1) {
    const val = block[i] ?? 0;
    if (Number.isFinite(val)) {
      sum = Math.fround(sum + val);
    }
  }
  const average = block.length > 0 ? Math.fround(sum / block.length) : 0;
  const bits = new Uint8Array(block.length);
  for (let i = 0; i < block.length; i += 1) {
    const val = block[i] ?? 0;
    bits[i] = Number.isFinite(val) && val > average ? 1 : 0;
  }
  return bits;
}
