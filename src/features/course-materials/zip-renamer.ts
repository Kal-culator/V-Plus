const LFH_SIGNATURE = 0x04034b50;
const CDH_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;

const LFH_FIXED_SIZE = 30;
const CDH_FIXED_SIZE = 46;
const EOCD_MIN_SIZE = 22;
const MAX_ZIP_COMMENT_LENGTH = 0xffff;
const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;

const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;
const INFOZIP_UNICODE_PATH_ID = 0x7075;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

interface ParsedZipEntry {
  name: string;
  versionMadeBy: number;
  versionNeeded: number;
  lfhVersionNeeded: number;
  generalPurposeBitFlag: number;
  compressionMethod: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  internalAttrs: number;
  externalAttrs: number;
  lfhExtra: Uint8Array;
  cdExtra: Uint8Array;
  comment: Uint8Array;
  payload: Uint8Array;
}

interface ParsedZipArchive {
  entries: ParsedZipEntry[];
  eocdComment: Uint8Array;
}

function stripUnicodePathExtra(extra: Uint8Array): Uint8Array {
  if (extra.length < 4) {
    return extra;
  }

  let hasUnicodeExtra = false;
  let offset = 0;
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);

  while (offset + 4 <= extra.length) {
    const headerId = view.getUint16(offset, true);
    const dataSize = view.getUint16(offset + 2, true);
    const blockEnd = offset + 4 + dataSize;
    if (blockEnd > extra.length) {
      return extra;
    }
    if (headerId === INFOZIP_UNICODE_PATH_ID) {
      hasUnicodeExtra = true;
    }
    offset = blockEnd;
  }

  if (!hasUnicodeExtra) {
    return extra;
  }

  const kept: Uint8Array[] = [];
  let totalKept = 0;
  offset = 0;
  while (offset + 4 <= extra.length) {
    const headerId = view.getUint16(offset, true);
    const dataSize = view.getUint16(offset + 2, true);
    const blockEnd = offset + 4 + dataSize;
    if (headerId !== INFOZIP_UNICODE_PATH_ID) {
      const slice = extra.subarray(offset, blockEnd);
      kept.push(slice);
      totalKept += slice.length;
    }
    offset = blockEnd;
  }

  const out = new Uint8Array(totalKept);
  let writePos = 0;
  for (const slice of kept) {
    out.set(slice, writePos);
    writePos += slice.length;
  }
  return out;
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  if (bytes.length < EOCD_MIN_SIZE) {
    return -1;
  }
  const minStart = Math.max(0, bytes.length - (EOCD_MIN_SIZE + MAX_ZIP_COMMENT_LENGTH));
  for (let i = bytes.length - EOCD_MIN_SIZE; i >= minStart; i -= 1) {
    if (view.getUint32(i, true) !== EOCD_SIGNATURE) {
      continue;
    }
    const commentLen = view.getUint16(i + 20, true);
    if (i + EOCD_MIN_SIZE + commentLen === bytes.length) {
      return i;
    }
  }
  return -1;
}

function parseZipArchive(zipBytes: Uint8Array): ParsedZipArchive | null {
  if (zipBytes.length < EOCD_MIN_SIZE || zipBytes.length > UINT32_MAX) {
    return null;
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEocdOffset(zipBytes, view);
  if (eocdOffset < 0) {
    return null;
  }

  // Reject ZIP64 archives signaled by a ZIP64 EOCD Locator immediately before EOCD.
  if (
    eocdOffset >= 20 &&
    view.getUint32(eocdOffset - 20, true) === ZIP64_LOCATOR_SIGNATURE
  ) {
    return null;
  }

  const diskNum = view.getUint16(eocdOffset + 4, true);
  const cdStartDisk = view.getUint16(eocdOffset + 6, true);
  const diskEntries = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const eocdCommentLen = view.getUint16(eocdOffset + 20, true);

  if (
    diskNum === UINT16_MAX ||
    cdStartDisk === UINT16_MAX ||
    diskEntries === UINT16_MAX ||
    totalEntries === UINT16_MAX ||
    cdSize === UINT32_MAX ||
    cdOffset === UINT32_MAX
  ) {
    return null;
  }

  if (diskNum !== 0 || cdStartDisk !== 0 || diskEntries !== totalEntries) {
    return null;
  }

  if (cdOffset > eocdOffset || cdOffset + cdSize > eocdOffset) {
    return null;
  }

  const cdEnd = cdOffset + cdSize;
  const entries: ParsedZipEntry[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + CDH_FIXED_SIZE > cdEnd) {
      return null;
    }
    if (view.getUint32(cursor, true) !== CDH_SIGNATURE) {
      return null;
    }

    const versionMadeBy = view.getUint16(cursor + 4, true);
    const versionNeeded = view.getUint16(cursor + 6, true);
    const generalPurposeBitFlag = view.getUint16(cursor + 8, true);
    const compressionMethod = view.getUint16(cursor + 10, true);
    const dosTime = view.getUint16(cursor + 12, true);
    const dosDate = view.getUint16(cursor + 14, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const diskNumberStart = view.getUint16(cursor + 34, true);
    const internalAttrs = view.getUint16(cursor + 36, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (
      compressedSize === UINT32_MAX ||
      uncompressedSize === UINT32_MAX ||
      localHeaderOffset === UINT32_MAX ||
      diskNumberStart === UINT16_MAX ||
      diskNumberStart !== 0
    ) {
      return null;
    }

    const cdhTotalLen = CDH_FIXED_SIZE + nameLen + extraLen + commentLen;
    if (cursor + cdhTotalLen > cdEnd) {
      return null;
    }

    const nameBytes = zipBytes.subarray(cursor + CDH_FIXED_SIZE, cursor + CDH_FIXED_SIZE + nameLen);
    const cdExtraRaw = zipBytes.subarray(
      cursor + CDH_FIXED_SIZE + nameLen,
      cursor + CDH_FIXED_SIZE + nameLen + extraLen,
    );
    const comment = zipBytes.subarray(
      cursor + CDH_FIXED_SIZE + nameLen + extraLen,
      cursor + cdhTotalLen,
    );

    if (localHeaderOffset + LFH_FIXED_SIZE > cdOffset) {
      return null;
    }
    if (view.getUint32(localHeaderOffset, true) !== LFH_SIGNATURE) {
      return null;
    }

    const lfhVersionNeeded = view.getUint16(localHeaderOffset + 4, true);
    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const payloadStart = localHeaderOffset + LFH_FIXED_SIZE + lfhNameLen + lfhExtraLen;

    if (payloadStart > cdOffset || payloadStart + compressedSize > cdOffset) {
      return null;
    }

    const lfhExtraRaw = zipBytes.subarray(
      localHeaderOffset + LFH_FIXED_SIZE + lfhNameLen,
      payloadStart,
    );
    const payload = zipBytes.subarray(payloadStart, payloadStart + compressedSize);

    entries.push({
      name: utf8Decoder.decode(nameBytes),
      versionMadeBy,
      versionNeeded,
      lfhVersionNeeded,
      generalPurposeBitFlag,
      compressionMethod,
      dosTime,
      dosDate,
      crc32,
      compressedSize,
      uncompressedSize,
      internalAttrs,
      externalAttrs,
      lfhExtra: stripUnicodePathExtra(lfhExtraRaw),
      cdExtra: stripUnicodePathExtra(cdExtraRaw),
      comment,
      payload,
    });

    cursor += cdhTotalLen;
  }

  if (cursor !== cdEnd) {
    return null;
  }

  const eocdComment = zipBytes.subarray(
    eocdOffset + EOCD_MIN_SIZE,
    eocdOffset + EOCD_MIN_SIZE + eocdCommentLen,
  );
  return { entries, eocdComment };
}

function deduplicateZipPath(rawPath: string, usedLowerPaths: Set<string>): string {
  const candidate = rawPath.trim() || 'file';
  if (!usedLowerPaths.has(candidate.toLowerCase())) {
    usedLowerPaths.add(candidate.toLowerCase());
    return candidate;
  }

  if (candidate.endsWith('/')) {
    const withoutSlash = candidate.slice(0, -1);
    let n = 2;
    while (true) {
      const next = `${withoutSlash} (${n})/`;
      if (!usedLowerPaths.has(next.toLowerCase())) {
        usedLowerPaths.add(next.toLowerCase());
        return next;
      }
      n += 1;
    }
  }

  const lastSlash = candidate.lastIndexOf('/');
  const dir = lastSlash >= 0 ? candidate.slice(0, lastSlash + 1) : '';
  const base = lastSlash >= 0 ? candidate.slice(lastSlash + 1) : candidate;
  const lastDot = base.lastIndexOf('.');
  const stem = lastDot > 0 ? base.slice(0, lastDot) : base;
  const ext = lastDot > 0 ? base.slice(lastDot) : '';

  let suffix = 2;
  while (true) {
    const next = `${dir}${stem} (${suffix})${ext}`;
    if (!usedLowerPaths.has(next.toLowerCase())) {
      usedLowerPaths.add(next.toLowerCase());
      return next;
    }
    suffix += 1;
  }
}

/**
 * List all UTF-8 entry paths from an uncompressed/compressed PKZIP buffer, or [] if invalid/ZIP64.
 */
export function listZipEntryPaths(zipBytes: Uint8Array): string[] {
  const archive = parseZipArchive(zipBytes);
  return archive ? archive.entries.map((entry) => entry.name) : [];
}

/**
 * Rewrite ZIP entry filenames in-place without decompressing payloads, promoting authoritative
 * Central Directory CRC/sizes to Local File Headers so bit-3 streaming ZIPs remain valid.
 */
export function renameZipEntries(
  zipBytes: Uint8Array,
  renameFn: (entryPath: string) => string,
): Uint8Array {
  const archive = parseZipArchive(zipBytes);
  if (!archive) {
    return zipBytes;
  }

  const usedLowerPaths = new Set<string>();
  const prepared: Array<{
    entry: ParsedZipEntry;
    nameBytes: Uint8Array;
    flags: number;
  }> = [];

  let localTotalSize = 0;
  let cdTotalSize = 0;

  for (const entry of archive.entries) {
    const proposed = renameFn(entry.name) || entry.name;
    const uniquePath = deduplicateZipPath(proposed, usedLowerPaths);
    let nameBytes = utf8Encoder.encode(uniquePath);
    if (nameBytes.length > UINT16_MAX) {
      // Fall back to unique original entry name if renamed path overflows 16-bit header field.
      const fallbackPath = deduplicateZipPath(entry.name, usedLowerPaths);
      nameBytes = utf8Encoder.encode(fallbackPath);
      if (nameBytes.length > UINT16_MAX) {
        return zipBytes;
      }
    }

    const flags = (entry.generalPurposeBitFlag & ~FLAG_DATA_DESCRIPTOR) | FLAG_UTF8;
    prepared.push({ entry, nameBytes, flags });

    localTotalSize += LFH_FIXED_SIZE + nameBytes.length + entry.lfhExtra.length + entry.payload.length;
    cdTotalSize += CDH_FIXED_SIZE + nameBytes.length + entry.cdExtra.length + entry.comment.length;
  }

  const totalOutSize = localTotalSize + cdTotalSize + EOCD_MIN_SIZE + archive.eocdComment.length;
  if (localTotalSize >= UINT32_MAX || cdTotalSize >= UINT32_MAX || totalOutSize > UINT32_MAX) {
    return zipBytes;
  }

  const out = new Uint8Array(totalOutSize);
  const view = new DataView(out.buffer);
  const newOffsets: number[] = [];
  let writeOffset = 0;

  for (const item of prepared) {
    const { entry, nameBytes, flags } = item;
    newOffsets.push(writeOffset);

    view.setUint32(writeOffset, LFH_SIGNATURE, true);
    view.setUint16(writeOffset + 4, entry.lfhVersionNeeded, true);
    view.setUint16(writeOffset + 6, flags, true);
    view.setUint16(writeOffset + 8, entry.compressionMethod, true);
    view.setUint16(writeOffset + 10, entry.dosTime, true);
    view.setUint16(writeOffset + 12, entry.dosDate, true);
    view.setUint32(writeOffset + 14, entry.crc32, true);
    view.setUint32(writeOffset + 18, entry.compressedSize, true);
    view.setUint32(writeOffset + 22, entry.uncompressedSize, true);
    view.setUint16(writeOffset + 26, nameBytes.length, true);
    view.setUint16(writeOffset + 28, entry.lfhExtra.length, true);
    writeOffset += LFH_FIXED_SIZE;

    out.set(nameBytes, writeOffset);
    writeOffset += nameBytes.length;

    if (entry.lfhExtra.length > 0) {
      out.set(entry.lfhExtra, writeOffset);
      writeOffset += entry.lfhExtra.length;
    }

    if (entry.payload.length > 0) {
      out.set(entry.payload, writeOffset);
      writeOffset += entry.payload.length;
    }
  }

  const newCdOffset = writeOffset;
  for (let i = 0; i < prepared.length; i += 1) {
    const { entry, nameBytes, flags } = prepared[i]!;
    const lfhOffset = newOffsets[i]!;

    view.setUint32(writeOffset, CDH_SIGNATURE, true);
    view.setUint16(writeOffset + 4, entry.versionMadeBy, true);
    view.setUint16(writeOffset + 6, entry.versionNeeded, true);
    view.setUint16(writeOffset + 8, flags, true);
    view.setUint16(writeOffset + 10, entry.compressionMethod, true);
    view.setUint16(writeOffset + 12, entry.dosTime, true);
    view.setUint16(writeOffset + 14, entry.dosDate, true);
    view.setUint32(writeOffset + 16, entry.crc32, true);
    view.setUint32(writeOffset + 20, entry.compressedSize, true);
    view.setUint32(writeOffset + 24, entry.uncompressedSize, true);
    view.setUint16(writeOffset + 28, nameBytes.length, true);
    view.setUint16(writeOffset + 30, entry.cdExtra.length, true);
    view.setUint16(writeOffset + 32, entry.comment.length, true);
    view.setUint16(writeOffset + 34, 0, true);
    view.setUint16(writeOffset + 36, entry.internalAttrs, true);
    view.setUint32(writeOffset + 38, entry.externalAttrs, true);
    view.setUint32(writeOffset + 42, lfhOffset, true);
    writeOffset += CDH_FIXED_SIZE;

    out.set(nameBytes, writeOffset);
    writeOffset += nameBytes.length;

    if (entry.cdExtra.length > 0) {
      out.set(entry.cdExtra, writeOffset);
      writeOffset += entry.cdExtra.length;
    }

    if (entry.comment.length > 0) {
      out.set(entry.comment, writeOffset);
      writeOffset += entry.comment.length;
    }
  }

  const newCdSize = writeOffset - newCdOffset;
  view.setUint32(writeOffset, EOCD_SIGNATURE, true);
  view.setUint16(writeOffset + 4, 0, true);
  view.setUint16(writeOffset + 6, 0, true);
  view.setUint16(writeOffset + 8, prepared.length, true);
  view.setUint16(writeOffset + 10, prepared.length, true);
  view.setUint32(writeOffset + 12, newCdSize, true);
  view.setUint32(writeOffset + 16, newCdOffset, true);
  view.setUint16(writeOffset + 20, archive.eocdComment.length, true);
  writeOffset += EOCD_MIN_SIZE;

  if (archive.eocdComment.length > 0) {
    out.set(archive.eocdComment, writeOffset);
  }

  return out;
}
