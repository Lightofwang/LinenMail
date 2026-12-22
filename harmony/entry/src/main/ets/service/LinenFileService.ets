import { picker, fileIo } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';

const LOG_DOMAIN: number = 0x4C4D;
const LOG_TAG: string = 'LinenFileService';

const MAX_BACKUP_BYTES: number = 16 * 1024 * 1024;
const MAX_CONTACTS_BYTES: number = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES: number = 25 * 1024 * 1024;
const READ_CHUNK_BYTES: number = 64 * 1024;

export interface PickedTextFile {
  fileName: string;
  content: string;
  sizeBytes: number;
}

export interface PickedBinaryFile {
  fileName: string;
  sizeBytes: number;
  sizeText: string;
  mimeType: string;
  base64: string;
}

function safeDecodeUri(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch (_err) {
    return uri;
  }
}

function extractFileNameFromUri(uri: string, fallback: string): string {
  const decoded: string = safeDecodeUri(uri);
  const slashIdx: number = decoded.lastIndexOf('/');
  if (slashIdx >= 0 && slashIdx + 1 < decoded.length) {
    const candidate: string = decoded.substring(slashIdx + 1).trim();
    if (candidate.length > 0) {
      return candidate;
    }
  }
  return fallback;
}

export function formatBytesReadable(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function inferMimeType(fileName: string): string {
  const lower: string = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return 'application/pdf';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif';
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.log')) {
    return 'text/plain';
  }
  if (lower.endsWith('.csv')) {
    return 'text/csv';
  }
  if (lower.endsWith('.vcf')) {
    return 'text/vcard';
  }
  if (lower.endsWith('.zip')) {
    return 'application/zip';
  }
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return 'application/octet-stream';
}

function closeFileQuietly(file: fileIo.File | null): void {
  if (file === null) {
    return;
  }
  try {
    fileIo.closeSync(file);
  } catch (err) {
    hilog.warn(LOG_DOMAIN, LOG_TAG, 'closeSync ignored: %{public}s', String(err));
  }
}

function readAllBytesSync(uri: string, maxBytes: number): Uint8Array {
  let file: fileIo.File | null = null;
  try {
    file = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
    const stat: fileIo.Stat = fileIo.statSync(file.fd);
    const expectedSize: number = stat.size;
    if (expectedSize > maxBytes) {
      throw new Error(`文件体积超过限制（最大 ${formatBytesReadable(maxBytes)}）`);
    }

    const chunks: Uint8Array[] = [];
    let totalRead: number = 0;
    const chunkSize: number = expectedSize > 0 && expectedSize < READ_CHUNK_BYTES
      ? expectedSize
      : READ_CHUNK_BYTES;

    while (true) {
      const remainingLimit: number = maxBytes - totalRead + 1;
      const toRead: number = remainingLimit < chunkSize ? remainingLimit : chunkSize;
      const chunkBuffer: ArrayBuffer = new ArrayBuffer(toRead);
      const readLen: number = fileIo.readSync(file.fd, chunkBuffer);
      if (readLen <= 0) {
        break;
      }
      totalRead += readLen;
      if (totalRead > maxBytes) {
        throw new Error(`文件体积超过限制（最大 ${formatBytesReadable(maxBytes)}）`);
      }
      chunks.push(new Uint8Array(chunkBuffer, 0, readLen));
      if (expectedSize > 0 && totalRead >= expectedSize) {
        break;
      }
    }

    if (totalRead <= 0) {
      throw new Error('所选文件为空');
    }

    const combined: Uint8Array = new Uint8Array(totalRead);
    let offset: number = 0;
    for (let i = 0; i < chunks.length; i++) {
      combined.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return combined;
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(`读取所选文件失败：${String(err)}`);
  } finally {
    closeFileQuietly(file);
  }
}

function writeAllTextSync(uri: string, content: string): void {
  let file: fileIo.File | null = null;
  try {
    file = fileIo.openSync(uri, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
    fileIo.writeSync(file.fd, content);
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(`写入文本文件失败：${String(err)}`);
  } finally {
    closeFileQuietly(file);
  }
}

function writeAllBytesSync(uri: string, bytes: Uint8Array): void {
  let file: fileIo.File | null = null;
  try {
    file = fileIo.openSync(uri, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
    const exactBuffer: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    fileIo.writeSync(file.fd, exactBuffer);
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(`写入二进制文件失败：${String(err)}`);
  } finally {
    closeFileQuietly(file);
  }
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  try {
    const decoderOpts: util.TextDecoderOptions = { ignoreBOM: true };
    const decoder: util.TextDecoder = util.TextDecoder.create('utf-8', decoderOpts);
    return decoder.decodeToString(bytes);
  } catch (err) {
    throw new Error(`解码 UTF-8 文本失败：${String(err)}`);
  }
}

function decodeBase64ToBytes(base64Content: string): Uint8Array {
  try {
    const helper: util.Base64Helper = new util.Base64Helper();
    return helper.decodeSync(base64Content);
  } catch (err) {
    throw new Error(`解码 Base64 附件数据失败：${String(err)}`);
  }
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  try {
    const helper: util.Base64Helper = new util.Base64Helper();
    return helper.encodeToStringSync(bytes);
  } catch (err) {
    throw new Error(`编码 Base64 附件数据失败：${String(err)}`);
  }
}

export class LinenFileService {
  static async pickTextFile(
    context: common.Context,
    suffixFilters: string[],
    maxBytes: number,
    fallbackName: string
  ): Promise<PickedTextFile | null> {
    const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(context);
    const selectOptions: picker.DocumentSelectOptions = new picker.DocumentSelectOptions();
    selectOptions.maxSelectNumber = 1;
    if (suffixFilters.length > 0) {
      selectOptions.fileSuffixFilters = suffixFilters;
    }

    const uris: string[] = await documentPicker.select(selectOptions);
    if (uris.length === 0) {
      return null;
    }

    const uri: string = uris[0];
    const bytes: Uint8Array = readAllBytesSync(uri, maxBytes);
    const content: string = decodeUtf8Bytes(bytes);
    const result: PickedTextFile = {
      fileName: extractFileNameFromUri(uri, fallbackName),
      content: content,
      sizeBytes: bytes.byteLength
    };
    return result;
  }

  static async pickBackupFile(context: common.Context): Promise<PickedTextFile | null> {
    // Do not set fileSuffixFilters for custom .linenbackup extension so all HarmonyOS
    // document providers display it reliably; Rust inspectEncryptedBackup validates format.
    return await LinenFileService.pickTextFile(
      context,
      [],
      MAX_BACKUP_BYTES,
      'linenmail-backup.linenbackup'
    );
  }

  static async pickContactsFile(context: common.Context): Promise<PickedTextFile | null> {
    return await LinenFileService.pickTextFile(
      context,
      ['.vcf', '.csv', '.txt'],
      MAX_CONTACTS_BYTES,
      'contacts.vcf'
    );
  }

  static async saveTextFile(
    context: common.Context,
    suggestedFileName: string,
    content: string
  ): Promise<string | null> {
    const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(context);
    const saveOptions: picker.DocumentSaveOptions = new picker.DocumentSaveOptions();
    saveOptions.newFileNames = [suggestedFileName];

    const uris: string[] = await documentPicker.save(saveOptions);
    if (uris.length === 0) {
      return null;
    }

    const uri: string = uris[0];
    writeAllTextSync(uri, content);
    return extractFileNameFromUri(uri, suggestedFileName);
  }

  static async saveBase64File(
    context: common.Context,
    suggestedFileName: string,
    base64Content: string
  ): Promise<string | null> {
    const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(context);
    const saveOptions: picker.DocumentSaveOptions = new picker.DocumentSaveOptions();
    saveOptions.newFileNames = [suggestedFileName];

    const uris: string[] = await documentPicker.save(saveOptions);
    if (uris.length === 0) {
      return null;
    }

    const bytes: Uint8Array = decodeBase64ToBytes(base64Content);
    const uri: string = uris[0];
    writeAllBytesSync(uri, bytes);
    return extractFileNameFromUri(uri, suggestedFileName);
  }

  static async pickBinaryAttachment(context: common.Context): Promise<PickedBinaryFile | null> {
    const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(context);
    const selectOptions: picker.DocumentSelectOptions = new picker.DocumentSelectOptions();
    selectOptions.maxSelectNumber = 1;

    const uris: string[] = await documentPicker.select(selectOptions);
    if (uris.length === 0) {
      return null;
    }

    const uri: string = uris[0];
    const bytes: Uint8Array = readAllBytesSync(uri, MAX_ATTACHMENT_BYTES);
    const base64: string = encodeBytesToBase64(bytes);
    const fileName: string = extractFileNameFromUri(uri, 'attachment.bin');
    const result: PickedBinaryFile = {
      fileName: fileName,
      sizeBytes: bytes.byteLength,
      sizeText: formatBytesReadable(bytes.byteLength),
      mimeType: inferMimeType(fileName),
      base64: base64
    };
    return result;
  }
}
