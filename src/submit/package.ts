// Reads a submission package that is already built, for `submit`: the structure of the archive,
// the manifest, the checksum of the bank. It does not open the bank.
import { sha256Hex } from "./pack.ts";
import { BANK_ENTRY, MANIFEST_FILE, Manifest } from "./manifest.ts";
import { readZip, ZipError } from "./zip.ts";

/** The most a bank file may have after unpacking, until the server says otherwise. */
const MAX_UNPACKED = 4 * 1024 * 1024 * 1024;

export class PackageError extends Error {}

export interface ReadPackage {
  readonly manifest: Manifest;
  readonly sha256: string;
  readonly size: number;
  /** The bank file, checked against the manifest. */
  readonly bank: Uint8Array;
}

/** Checks the archive and returns its manifest and the checksum of the whole file. */
export function readPackage(bytes: Uint8Array): ReadPackage {
  let files;
  try {
    files = readZip(bytes, { maxFileBytes: MAX_UNPACKED });
  } catch (error) {
    throw new PackageError(error instanceof ZipError ? error.message : "not a zip archive");
  }
  const names = files.map((file) => file.name).toSorted();
  if (names.length !== 2 || names[0] !== BANK_ENTRY || names[1] !== MANIFEST_FILE) {
    throw new PackageError(`the package must hold exactly ${MANIFEST_FILE} and ${BANK_ENTRY}`);
  }
  const manifestFile = files.find((file) => file.name === MANIFEST_FILE);
  const bank = files.find((file) => file.name === BANK_ENTRY);
  if (manifestFile === undefined || bank === undefined)
    throw new PackageError("the package is damaged");
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(manifestFile.data));
  } catch {
    throw new PackageError(`${MANIFEST_FILE} is not JSON`);
  }
  const manifest = Manifest.safeParse(json);
  if (!manifest.success)
    throw new PackageError(`${MANIFEST_FILE} does not follow the package contract`);
  if (
    manifest.data.bank.size !== bank.data.length ||
    manifest.data.bank.sha256 !== sha256Hex(bank.data)
  ) {
    throw new PackageError(`${BANK_ENTRY} does not match the size or checksum in the manifest`);
  }
  return { manifest: manifest.data, sha256: sha256Hex(bytes), size: bytes.length, bank: bank.data };
}
