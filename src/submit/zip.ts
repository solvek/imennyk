// A small ZIP writer and reader for the submission package (docs/changes/contracts/submission-package.md):
// a flat archive of a few files, `deflate` or stored, no encryption, no ZIP64, one volume. Only
// what the package needs; the reader refuses everything else instead of guessing.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipFile {
  readonly name: string;
  readonly data: Uint8Array;
}

/** What a package that is not a package looks like to the reader. */
export class ZipError extends Error {}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800;
const VERSION = 20;

/** MS-DOS date and time of a moment (UTC; years before 1980 become 1980). */
function dosTime(at: Date): { time: number; date: number } {
  const year = Math.max(at.getUTCFullYear(), 1980);
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

/**
 * The archive as bytes. The bytes depend only on the files and `at`, so the same input gives the
 * same archive. A file is deflated when that makes it smaller.
 */
export function writeZip(files: readonly ZipFile[], at: Date): Uint8Array {
  const { time, date } = dosTime(at);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);
    const packed = deflateRawSync(raw, { level: 9 });
    const deflated = packed.length < raw.length;
    const body = deflated ? packed : raw;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOCAL, 0);
    header.writeUInt16LE(VERSION, 4);
    header.writeUInt16LE(UTF8, 6);
    header.writeUInt16LE(deflated ? 8 : 0, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc32(raw), 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    parts.push(header, name, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(CENTRAL, 0);
    entry.writeUInt16LE(VERSION, 4);
    entry.writeUInt16LE(VERSION, 6);
    entry.writeUInt16LE(UTF8, 8);
    entry.writeUInt16LE(deflated ? 8 : 0, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += header.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

export interface ZipLimits {
  /** The most bytes any one file may have after unpacking. */
  readonly maxFileBytes: number;
}

/**
 * Reads every file of the archive. Refuses an archive that has an encrypted or ZIP64 entry,
 * several volumes, a comment, a file name with `/`, `\` or `..`, a size that does not match what
 * unpacking gives, or a wrong checksum.
 */
export function readZip(bytes: Uint8Array, limits: ZipLimits): ZipFile[] {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buffer.length < 22) throw new ZipError("not a zip archive: the file is too small");
  const endAt = buffer.length - 22;
  if (buffer.readUInt32LE(endAt) !== END) {
    throw new ZipError("not a zip archive: no end record without a comment");
  }
  const disk = buffer.readUInt16LE(endAt + 4);
  const directoryDisk = buffer.readUInt16LE(endAt + 6);
  const count = buffer.readUInt16LE(endAt + 10);
  if (disk !== 0 || directoryDisk !== 0 || buffer.readUInt16LE(endAt + 8) !== count) {
    throw new ZipError("a multi-volume archive is not accepted");
  }
  let cursor = buffer.readUInt32LE(endAt + 16);
  const files: ZipFile[] = [];
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > endAt || buffer.readUInt32LE(cursor) !== CENTRAL) {
      throw new ZipError("the directory of the archive is damaged");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const packedSize = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    cursor += 46 + nameLength + extraLength + commentLength;
    if ((flags & 1) !== 0) throw new ZipError(`"${name}" is encrypted`);
    if (packedSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) {
      throw new ZipError("ZIP64 is not accepted");
    }
    if (name === "" || /[\\/]/u.test(name) || name.includes("..")) {
      throw new ZipError(`a forbidden entry name: "${name}"`);
    }
    if (size > limits.maxFileBytes) throw new ZipError(`"${name}" is too large when unpacked`);
    if (local + 30 > endAt || buffer.readUInt32LE(local) !== LOCAL) {
      throw new ZipError(`the entry "${name}" is damaged`);
    }
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (dataAt + packedSize > endAt) throw new ZipError(`the entry "${name}" is damaged`);
    const body = buffer.subarray(dataAt, dataAt + packedSize);
    let data: Buffer;
    if (method === 0) {
      data = body;
    } else if (method === 8) {
      try {
        data = inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
      } catch {
        throw new ZipError(`"${name}" does not unpack to the declared size`);
      }
    } else {
      throw new ZipError(`"${name}": compression method ${String(method)} is not accepted`);
    }
    if (data.length !== size)
      throw new ZipError(`"${name}": the size does not match the declared one`);
    if (crc32(data) !== crc) throw new ZipError(`"${name}": the checksum does not match`);
    files.push({ name, data: new Uint8Array(data) });
  }
  return files;
}
