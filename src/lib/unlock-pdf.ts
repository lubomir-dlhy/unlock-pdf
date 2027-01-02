import { PDFDocument } from '@cantoo/pdf-lib';
import { File, Paths } from 'expo-file-system';

export class NotEncryptedError extends Error {
  constructor() {
    super('This PDF has no password.');
    this.name = 'NotEncryptedError';
  }
}

export class WrongPasswordError extends Error {
  constructor(message = 'Incorrect password. Please try again.') {
    super(message);
    this.name = 'WrongPasswordError';
  }
}

export class OwnerPasswordError extends WrongPasswordError {
  constructor() {
    super('Incorrect owner password. This PDF already opens without a password.');
    this.name = 'OwnerPasswordError';
  }
}

export class UnreadableFileError extends Error {
  constructor() {
    super('This file cannot be read. It may be damaged.');
    this.name = 'UnreadableFileError';
  }
}

export class UnsupportedProtectionError extends Error {
  constructor() {
    super('This PDF has a type of protection that the app cannot remove.');
    this.name = 'UnsupportedProtectionError';
  }
}

export class SaveFailedError extends Error {
  constructor() {
    super('The PDF could not be saved. Please try again.');
    this.name = 'SaveFailedError';
  }
}

export interface UnlockResult {
  uri: string;
  name: string;
}

/**
 * Decrypts a password-protected PDF and writes an unlocked copy to the app's
 * cache directory. Fully offline — the file never leaves the device.
 */
export async function unlockPdf(
  sourceUri: string,
  sourceName: string,
  password: string,
): Promise<UnlockResult> {
  // First pass: detect whether the document is encrypted at all.
  let bytes: Uint8Array;
  let probe: PDFDocument;
  try {
    bytes = await new File(sourceUri).bytes();
    probe = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    throw new UnreadableFileError();
  }
  if (!probe.isEncrypted) {
    throw new NotEncryptedError();
  }

  // Second pass: decrypt with the user's password.
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { ignoreEncryption: true, password });
  } catch (error) {
    // pdf-lib reports password problems only through the message text.
    if (!/password/i.test(String(error))) throw new UnsupportedProtectionError();
    throw (await opensWithoutPassword(bytes)) ? new OwnerPasswordError() : new WrongPasswordError();
  }

  // Re-saving the decrypted document produces an unencrypted copy.
  const unlockedBytes = await document.save();

  const baseName = sourceName.replace(/\.pdf$/i, '') || 'document';
  try {
    const output = uniqueOutputFile(baseName);
    output.create();
    await output.write(unlockedBytes);
    return { uri: output.uri, name: output.name };
  } catch {
    throw new SaveFailedError();
  }
}

async function opensWithoutPassword(bytes: Uint8Array): Promise<boolean> {
  try {
    await PDFDocument.load(bytes, { ignoreEncryption: true, password: '' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Always writes a new copy named "<name> (unlocked).pdf" — never the source
 * file itself. If that name is already taken, appends a counter instead of
 * overwriting: "<name> (unlocked 2).pdf", "<name> (unlocked 3).pdf", …
 */
function uniqueOutputFile(baseName: string): File {
  let candidate = new File(Paths.cache, `${baseName} (unlocked).pdf`);
  for (let counter = 2; candidate.exists; counter++) {
    candidate = new File(Paths.cache, `${baseName} (unlocked ${counter}).pdf`);
  }
  return candidate;
}
