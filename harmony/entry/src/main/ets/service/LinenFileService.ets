import { picker, fileIo } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';

const MAX_BACKUP_BYTES: number = 16 * 1024 * 1024;
const MAX_CONTACTS_BYTES: number = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES: number = 25 * 1024 * 1024;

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

function extractFileNameFromUri(uri: string, fallback: string): string {
  const decoded: string = decodeURIComponent(uri);
  const slashIdx: number = decoded.lastIndexOf('/');
  if (slashIdx >= 0 && slashIdx + 1 < decoded.length) {
    return decoded.substring(slashIdx + 1);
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
    selectOptions.fileSuffixFilters = suffixFilters;

    const uris: string[] = await documentPicker.select(selectOptions);
    if (uris.length === 0) {
      return null;
    }

    const uri: string = uris[0];
    const file: fileIo.File = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
    try {
      const stat: fileIo.Stat = fileIo.statSync(file.fd);
      if (stat.size <= 0) {
        throw new Error('所选文件为空');
      }
      if (stat.size > maxBytes) {
        throw new Error(`文件体积超过限制（最大 ${formatBytesReadable(maxBytes)}）`);
      }
      const buffer: ArrayBuffer = new ArrayBuffer(stat.size);
      const readLen: number = fileIo.readSync(file.fd, buffer);
      const decoderOpts: util.TextDecoderOptions = { ignoreBOM: true };
      const decoder: util.TextDecoder = util.TextDecoder.create('utf-8', decoderOpts);
      const content: string = decoder.decodeToString(new Uint8Array(buffer, 0, readLen));
      const result: PickedTextFile = {
        fileName: extractFileNameFromUri(uri, fallbackName),
        content: content,
        sizeBytes: readLen
      };
      return result;
    } finally {
      fileIo.closeSync(file);
    }
  }

  static async pickBackupFile(context: common.Context): Promise<PickedTextFile | null> {
    return await LinenFileService.pickTextFile(
      context,
      ['.linenbackup', '.json', '.txt'],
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
    const file: fileIo.File = fileIo.openSync(
      uri,
      fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC
    );
    try {
      fileIo.writeSync(file.fd, content);
      return extractFileNameFromUri(uri, suggestedFileName);
    } finally {
      fileIo.closeSync(file);
    }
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

    const helper: util.Base64Helper = new util.Base64Helper();
    const bytes: Uint8Array = helper.decodeSync(base64Content);
    const uri: string = uris[0];
    const file: fileIo.File = fileIo.openSync(
      uri,
      fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC
    );
    try {
      fileIo.writeSync(file.fd, bytes.buffer);
      return extractFileNameFromUri(uri, suggestedFileName);
    } finally {
      fileIo.closeSync(file);
    }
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
    const file: fileIo.File = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
    try {
      const stat: fileIo.Stat = fileIo.statSync(file.fd);
      if (stat.size <= 0) {
        throw new Error('所选附件为空');
      }
      if (stat.size > MAX_ATTACHMENT_BYTES) {
        throw new Error(`附件体积超出 25 MB 上限（当前 ${formatBytesReadable(stat.size)}）`);
      }
      const buffer: ArrayBuffer = new ArrayBuffer(stat.size);
      const readLen: number = fileIo.readSync(file.fd, buffer);
      const helper: util.Base64Helper = new util.Base64Helper();
      const base64: string = helper.encodeToStringSync(new Uint8Array(buffer, 0, readLen));
      const fileName: string = extractFileNameFromUri(uri, 'attachment.bin');
      const result: PickedBinaryFile = {
        fileName: fileName,
        sizeBytes: readLen,
        sizeText: formatBytesReadable(readLen),
        mimeType: inferMimeType(fileName),
        base64: base64
      };
      return result;
    } finally {
      fileIo.closeSync(file);
    }
  }
}
