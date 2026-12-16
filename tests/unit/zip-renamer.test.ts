import { describe, expect, it } from 'vitest';
import {
  listZipEntryPaths,
  renameZipEntries,
} from '../../src/features/course-materials/zip-renamer';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

interface SyntheticZipEntryInput {
  name: string;
  payload: Uint8Array;
  compressionMethod?: number;
  crc32?: number;
  dosTime?: number;
  dosDate?: number;
  extra?: Uint8Array;
  comment?: string;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, part) => acc + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildSyntheticZip(
  entries: SyntheticZipEntryInput[],
  options: { bit3Streaming?: boolean; zip64Sentinel?: boolean } = {},
): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const nameBytes = enc.encode(entry.name);
    const lfhExtra = entry.extra ?? new Uint8Array(0);
    const cdExtra = entry.extra ?? new Uint8Array(0);
    const commentBytes = entry.comment ? enc.encode(entry.comment) : new Uint8Array(0);
    const crc32 = entry.crc32 ?? (0x10000000 + i) >>> 0;
    const compSize = entry.payload.length;
    const uncompSize = entry.payload.length + 10;
    const method = entry.compressionMethod ?? 8;
    const dosTime = entry.dosTime ?? 0x4321;
    const dosDate = entry.dosDate ?? 0x5990;
    const flags = options.bit3Streaming ? 0x0008 : 0x0800;

    const lfh = new Uint8Array(30 + nameBytes.length + lfhExtra.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(6, flags, true);
    lfhView.setUint16(8, method, true);
    lfhView.setUint16(10, dosTime, true);
    lfhView.setUint16(12, dosDate, true);
    lfhView.setUint32(14, options.bit3Streaming ? 0 : crc32, true);
    lfhView.setUint32(18, options.bit3Streaming ? 0 : compSize, true);
    lfhView.setUint32(22, options.bit3Streaming ? 0 : uncompSize, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, lfhExtra.length, true);
    lfh.set(nameBytes, 30);
    lfh.set(lfhExtra, 30 + nameBytes.length);

    localParts.push(lfh, entry.payload);

    let dataDescriptor = new Uint8Array(0);
    if (options.bit3Streaming) {
      // Java ZipOutputStream writes 16-byte PK\x07\x08 descriptor after compressed payload
      dataDescriptor = new Uint8Array(16);
      const ddView = new DataView(dataDescriptor.buffer);
      ddView.setUint32(0, 0x08074b50, true);
      ddView.setUint32(4, crc32, true);
      ddView.setUint32(8, compSize, true);
      ddView.setUint32(12, uncompSize, true);
      localParts.push(dataDescriptor);
    }

    const cdh = new Uint8Array(46 + nameBytes.length + cdExtra.length + commentBytes.length);
    const cdView = new DataView(cdh.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, flags, true);
    cdView.setUint16(10, method, true);
    cdView.setUint16(12, dosTime, true);
    cdView.setUint16(14, dosDate, true);
    cdView.setUint32(16, crc32, true);
    cdView.setUint32(20, compSize, true);
    cdView.setUint32(24, uncompSize, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, cdExtra.length, true);
    cdView.setUint16(32, commentBytes.length, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    cdh.set(cdExtra, 46 + nameBytes.length);
    cdh.set(commentBytes, 46 + nameBytes.length + cdExtra.length);
    cdParts.push(cdh);

    offset += lfh.length + entry.payload.length + dataDescriptor.length;
  }

  const cdBytes = concatBytes(cdParts);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, options.zip64Sentinel ? 0xffff : entries.length, true);
  eocdView.setUint16(10, options.zip64Sentinel ? 0xffff : entries.length, true);
  eocdView.setUint32(12, cdBytes.length, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  return concatBytes([...localParts, cdBytes, eocd]);
}

function parseZipForVerification(bytes: Uint8Array): Array<{
  name: string;
  lfhName: string;
  lfhFlags: number;
  cdFlags: number;
  lfhCrc: number;
  cdCrc: number;
  lfhCompSize: number;
  cdCompSize: number;
  lfhUncompSize: number;
  cdUncompSize: number;
  comment: string;
  payload: Uint8Array;
}> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThanOrEqual(0);

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  expect(cdOffset + cdSize).toBe(eocdOffset);

  const parsed = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const cdFlags = view.getUint16(cursor + 8, true);
    const cdCrc = view.getUint32(cursor + 16, true);
    const cdCompSize = view.getUint32(cursor + 20, true);
    const cdUncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = dec.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const comment = dec.decode(
      bytes.subarray(cursor + 46 + nameLen + extraLen, cursor + 46 + nameLen + extraLen + commentLen),
    );

    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const lfhFlags = view.getUint16(localOffset + 6, true);
    const lfhCrc = view.getUint32(localOffset + 14, true);
    const lfhCompSize = view.getUint32(localOffset + 18, true);
    const lfhUncompSize = view.getUint32(localOffset + 22, true);
    const lfhNameLen = view.getUint16(localOffset + 26, true);
    const lfhExtraLen = view.getUint16(localOffset + 28, true);
    const lfhName = dec.decode(bytes.subarray(localOffset + 30, localOffset + 30 + lfhNameLen));
    const payloadStart = localOffset + 30 + lfhNameLen + lfhExtraLen;
    const payload = bytes.subarray(payloadStart, payloadStart + cdCompSize);

    parsed.push({
      name,
      lfhName,
      lfhFlags,
      cdFlags,
      lfhCrc,
      cdCrc,
      lfhCompSize,
      cdCompSize,
      lfhUncompSize,
      cdUncompSize,
      comment,
      payload,
    });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  expect(cursor).toBe(cdOffset + cdSize);
  return parsed;
}

describe('Zero-dependency ZIP entry renamer', () => {
  it('renames standard ZIP entries, sets UTF-8 bit 11, preserves payloads, and deduplicates case-insensitively', () => {
    const p1 = enc.encode('pdf-binary-payload-1');
    const p2 = enc.encode('pdf-binary-payload-2');
    const p3 = enc.encode('pdf-binary-payload-3');
    const zipBytes = buildSyntheticZip([
      { name: '2026-12-16_a.pdf', payload: p1, comment: 'note-1' },
      { name: '2026-12-16_b.pdf', payload: p2 },
      { name: '2026-12-16_c.pdf', payload: p3 },
    ]);

    expect(listZipEntryPaths(zipBytes)).toEqual([
      '2026-12-16_a.pdf',
      '2026-12-16_b.pdf',
      '2026-12-16_c.pdf',
    ]);

    const renamed = renameZipEntries(zipBytes, (path) => {
      if (path.endsWith('_a.pdf')) return 'Course/Relational — Topic.pdf';
      if (path.endsWith('_b.pdf')) return 'course/Relational — Topic.pdf';
      return 'Course/Relational — Topic.pdf';
    });

    const entries = parseZipForVerification(renamed);
    expect(entries.map((e) => e.name)).toEqual([
      'Course/Relational — Topic.pdf',
      'course/Relational — Topic (2).pdf',
      'Course/Relational — Topic (3).pdf',
    ]);
    expect(entries.map((e) => e.lfhName)).toEqual(entries.map((e) => e.name));
    expect(entries[0]?.comment).toBe('note-1');
    expect(Array.from(entries[0]!.payload)).toEqual(Array.from(p1));
    expect(Array.from(entries[1]!.payload)).toEqual(Array.from(p2));
    expect(Array.from(entries[2]!.payload)).toEqual(Array.from(p3));
    for (const e of entries) {
      expect(e.lfhFlags & 0x0800).toBe(0x0800);
      expect(e.cdFlags & 0x0800).toBe(0x0800);
      expect(e.lfhCrc).toBe(e.cdCrc);
      expect(e.lfhCompSize).toBe(e.cdCompSize);
      expect(e.lfhUncompSize).toBe(e.cdUncompSize);
    }
  });

  it('handles Java ZipOutputStream bit-3 data-descriptor ZIPs cleanly by promoting authoritative CD sizes and clearing bit 3', () => {
    const p1 = enc.encode('streaming-entry-1-bytes');
    const p2 = enc.encode('streaming-entry-2-bytes-longer');
    const streamingZip = buildSyntheticZip(
      [
        {
          name: 'AP2026_2026-12-16_Reference-Material-I.pdf',
          payload: p1,
          crc32: 0xdeadbeef,
          extra: new Uint8Array([0x55, 0x54, 0x01, 0x00, 0x01]),
        },
        {
          name: 'Syllabus.pdf',
          payload: p2,
          crc32: 0xcafebabe,
        },
      ],
      { bit3Streaming: true },
    );

    const out = renameZipEntries(streamingZip, (entryPath) =>
      entryPath.includes('2026-12-16') ? 'Normalization BCNF.pdf' : entryPath,
    );

    const entries = parseZipForVerification(out);
    expect(entries.map((e) => e.name)).toEqual(['Normalization BCNF.pdf', 'Syllabus.pdf']);
    expect(Array.from(entries[0]!.payload)).toEqual(Array.from(p1));
    expect(Array.from(entries[1]!.payload)).toEqual(Array.from(p2));
    expect(entries[0]?.lfhCrc).toBe(0xdeadbeef);
    expect(entries[1]?.lfhCrc).toBe(0xcafebabe);
    for (const e of entries) {
      expect(e.lfhFlags & 0x0008).toBe(0);
      expect(e.cdFlags & 0x0008).toBe(0);
      expect(e.lfhFlags & 0x0800).toBe(0x0800);
      expect(e.lfhCompSize).toBe(e.cdCompSize);
      expect(e.lfhUncompSize).toBe(e.cdUncompSize);
    }
  });

  it('returns original bytes unchanged on invalid inputs or ZIP64 sentinels', () => {
    const junk = enc.encode('not-a-zip-archive');
    expect(renameZipEntries(junk, () => 'x.pdf')).toBe(junk);
    expect(listZipEntryPaths(junk)).toEqual([]);

    const zip64Bytes = buildSyntheticZip(
      [{ name: 'a.pdf', payload: enc.encode('hello') }],
      { zip64Sentinel: true },
    );
    expect(renameZipEntries(zip64Bytes, () => 'renamed.pdf')).toBe(zip64Bytes);
  });
});
