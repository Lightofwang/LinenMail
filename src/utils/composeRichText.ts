import { InlineImageAttachment } from '../types/mail';
import {
  hasSignatureMarkdownSyntax,
  renderSignatureToInlineHtml,
  renderSignatureToPlainText,
} from './signatureMarkdown';

export const INLINE_IMAGE_ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const MAX_SINGLE_INLINE_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_TOTAL_INLINE_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_INLINE_IMAGE_DIMENSION = 1600;
const DIRECT_KEEP_THRESHOLD_BYTES = 800 * 1024;
const PNG_KEEP_THRESHOLD_BYTES = 1.2 * 1024 * 1024;

const VALID_CID_RE = /^[A-Za-z0-9._@-]{1,200}$/;
const DROP_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'meta',
  'link',
  'head',
  'title',
  'noscript',
]);

export function isValidCid(cid: string): boolean {
  return VALID_CID_RE.test(cid.trim());
}

export function isAllowedInlineImageMime(mime: string): boolean {
  return INLINE_IMAGE_ALLOWED_MIMES.has(mime.trim().toLowerCase());
}

export function isSafeLinkHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:')
  );
}

export function normalizeUserLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isSafeLinkHref(trimmed)) return trimmed;
  // Reject explicit disallowed schemes such as javascript:, data:, vbscript:, file:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }
  const withHttps = `https://${trimmed}`;
  return isSafeLinkHref(withHttps) ? withHttps : null;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateInlineImageCid(): string {
  const rand = Math.random().toString(36).slice(2, 6) + Math.random().toString(36).slice(2, 6);
  return `img-${Date.now()}-${rand}@linenmail.local`;
}

export function formatInlineBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildDataUrlFromInlineImage(img: InlineImageAttachment): string | null {
  const mime = img.mimeType.trim().toLowerCase();
  if (!isAllowedInlineImageMime(mime)) return null;
  const b64 = img.contentBase64.replace(/\s+/g, '');
  if (!b64) return null;
  return `data:${mime};base64,${b64}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('图片编码失败'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

function loadImageDimensions(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法解析该图片文件'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

export async function compressInlineImageFile(
  file: File,
  currentTotalBytes: number
): Promise<InlineImageAttachment> {
  const rawMime = (file.type || '').trim().toLowerCase();
  if (!rawMime.startsWith('image/')) {
    throw new Error('仅支持插入图片文件（PNG / JPEG / WebP / GIF）');
  }
  if (rawMime === 'image/svg+xml') {
    throw new Error('暂不支持 SVG 作为内联图片，请转换为 PNG/JPEG 或作为常规附件发送');
  }

  const baseName =
    file.name && file.name.trim()
      ? file.name.trim()
      : `screenshot-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`;

  // Preserve animated GIFs directly if within size limits
  if (rawMime === 'image/gif') {
    if (file.size > MAX_SINGLE_INLINE_IMAGE_BYTES) {
      throw new Error('GIF 动图超过 2 MB 上限，请压缩后再插入或改用常规附件');
    }
    if (currentTotalBytes + file.size > MAX_TOTAL_INLINE_IMAGE_BYTES) {
      throw new Error('内联图片总大小超过 6 MB 上限，请删减部分图片或改用常规附件');
    }
    const contentBase64 = await blobToBase64(file);
    return {
      cid: generateInlineImageCid(),
      name: baseName,
      mimeType: 'image/gif',
      sizeBytes: file.size,
      contentBase64,
    };
  }

  const imgEl = await loadImageDimensions(file);
  const srcW = imgEl.naturalWidth || imgEl.width;
  const srcH = imgEl.naturalHeight || imgEl.height;
  if (!srcW || !srcH) {
    throw new Error('无法读取图片尺寸');
  }

  const longest = Math.max(srcW, srcH);
  const needsResize = longest > MAX_INLINE_IMAGE_DIMENSION;
  const scale = needsResize ? MAX_INLINE_IMAGE_DIMENSION / longest : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  // Keep small, already-allowed screenshots untouched for crispness
  if (
    !needsResize &&
    isAllowedInlineImageMime(rawMime) &&
    file.size <= DIRECT_KEEP_THRESHOLD_BYTES
  ) {
    if (currentTotalBytes + file.size > MAX_TOTAL_INLINE_IMAGE_BYTES) {
      throw new Error('内联图片总大小超过 6 MB 上限，请删减部分图片或改用常规附件');
    }
    const contentBase64 = await blobToBase64(file);
    return {
      cid: generateInlineImageCid(),
      name: baseName,
      mimeType: rawMime,
      sizeBytes: file.size,
      contentBase64,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器画布初始化失败，无法压缩图片');
  }

  let outputBlob: Blob | null = null;
  let outputMime = 'image/jpeg';

  // Try preserving PNG if original was PNG and not huge
  if (rawMime === 'image/png' && file.size <= PNG_KEEP_THRESHOLD_BYTES) {
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(imgEl, 0, 0, targetW, targetH);
    const pngBlob = await canvasToBlob(canvas, 'image/png');
    if (pngBlob && pngBlob.size <= PNG_KEEP_THRESHOLD_BYTES) {
      outputBlob = pngBlob;
      outputMime = 'image/png';
    }
  }

  if (!outputBlob) {
    // Composite over warm white so transparent screenshots never turn black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(imgEl, 0, 0, targetW, targetH);

    const qualities = [0.86, 0.8, 0.72];
    for (const q of qualities) {
      const candidate = await canvasToBlob(canvas, 'image/jpeg', q);
      if (candidate) {
        outputBlob = candidate;
        outputMime = 'image/jpeg';
        if (candidate.size <= MAX_SINGLE_INLINE_IMAGE_BYTES) {
          break;
        }
      }
    }
  }

  if (!outputBlob || outputBlob.size === 0) {
    throw new Error('图片压缩失败，请重试');
  }
  if (outputBlob.size > MAX_SINGLE_INLINE_IMAGE_BYTES) {
    throw new Error('压缩后单张图片仍超过 2 MB 上限，请裁切或改用常规附件发送');
  }
  if (currentTotalBytes + outputBlob.size > MAX_TOTAL_INLINE_IMAGE_BYTES) {
    throw new Error('内联图片总大小超过 6 MB 上限，请删减部分图片或改用常规附件');
  }

  const finalName =
    outputMime === 'image/jpeg' && !/\.(jpe?g)$/i.test(baseName)
      ? `${baseName.replace(/\.[^.]+$/, '')}.jpg`
      : baseName;

  const contentBase64 = await blobToBase64(outputBlob);
  return {
    cid: generateInlineImageCid(),
    name: finalName,
    mimeType: outputMime,
    sizeBytes: outputBlob.size,
    contentBase64,
  };
}

export function plainTextToEditorHtml(text: string): string {
  if (!text) return '';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return lines
    .map((line) => (line.length === 0 ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('');
}

function buildInlineImageLookup(
  inlineImages: InlineImageAttachment[]
): Map<string, InlineImageAttachment> {
  const map = new Map<string, InlineImageAttachment>();
  for (const img of inlineImages) {
    const cid = img.cid.trim();
    if (isValidCid(cid) && isAllowedInlineImageMime(img.mimeType)) {
      map.set(cid.toLowerCase(), img);
    }
  }
  return map;
}

function extractCidFromImageElement(el: Element): string | null {
  const dataCid = el.getAttribute('data-cid')?.trim();
  if (dataCid && isValidCid(dataCid)) return dataCid;
  const src = el.getAttribute('src')?.trim() || '';
  if (/^cid:/i.test(src)) {
    const raw = src.slice(4).replace(/^<|>$/g, '').trim();
    if (isValidCid(raw)) return raw;
  }
  return null;
}

interface SanitizeContext {
  mode: 'editor' | 'send' | 'preview';
  imageMap: Map<string, InlineImageAttachment>;
  usedCids: Set<string>;
  hasRichFormatting: boolean;
}

function sanitizeNode(node: Node, ctx: SanitizeContext): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP_SUBTREE_TAGS.has(tag)) {
    return '';
  }

  if (tag === 'br') {
    return '<br>';
  }

  if (tag === 'img') {
    const cid = extractCidFromImageElement(el);
    if (cid) {
      const matched = ctx.imageMap.get(cid.toLowerCase());
      if (!matched) {
        return '';
      }
      ctx.usedCids.add(matched.cid.toLowerCase());
      ctx.hasRichFormatting = true;

      if (ctx.mode === 'send') {
        return `<img src="cid:${escapeHtml(matched.cid)}" alt="图片" style="max-width:100%;height:auto;border-radius:8px;margin:8px 0;display:block;">`;
      }
      const dataUrl = buildDataUrlFromInlineImage(matched);
      if (!dataUrl) return '';
      if (ctx.mode === 'editor') {
        return `<img data-cid="${escapeHtml(matched.cid)}" src="${dataUrl}" alt="${escapeHtml(matched.name || '图片')}" class="linen-inline-img" />`;
      }
      return `<img src="${dataUrl}" alt="${escapeHtml(matched.name || '图片')}" style="max-width:100%;height:auto;border-radius:8px;margin:8px 0;display:block;">`;
    }

    // In preview mode (e.g. synced remote drafts), allow safe data:image/* already resolved by backend
    if (ctx.mode === 'preview') {
      const src = el.getAttribute('src')?.trim() || '';
      if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(src)) {
        return `<img src="${src}" alt="图片" style="max-width:100%;height:auto;border-radius:8px;margin:8px 0;display:block;">`;
      }
    }
    return '';
  }

  const childrenHtml = Array.from(el.childNodes)
    .map((child) => sanitizeNode(child, ctx))
    .join('');

  switch (tag) {
    case 'strong':
    case 'b':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      return `<strong>${childrenHtml}</strong>`;

    case 'em':
    case 'i':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      return `<em>${childrenHtml}</em>`;

    case 'u':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      return `<u>${childrenHtml}</u>`;

    case 'a': {
      const href = el.getAttribute('href')?.trim() || '';
      if (!isSafeLinkHref(href)) {
        return childrenHtml;
      }
      ctx.hasRichFormatting = true;
      const label = childrenHtml || escapeHtml(href);
      if (ctx.mode === 'editor') {
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="color:#903F00;text-decoration:underline;">${label}</a>`;
    }

    case 'blockquote':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      if (ctx.mode === 'editor') {
        return `<blockquote>${childrenHtml}</blockquote>`;
      }
      return `<blockquote style="margin:8px 0 12px 0;padding:6px 12px;border-left:3px solid #903F00;color:#5A4B42;background:#FAF6F2;">${childrenHtml}</blockquote>`;

    case 'ul':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      if (ctx.mode === 'editor') {
        return `<ul>${childrenHtml}</ul>`;
      }
      return `<ul style="margin:6px 0 10px 0;padding-left:22px;">${childrenHtml}</ul>`;

    case 'ol':
      if (!childrenHtml) return '';
      ctx.hasRichFormatting = true;
      if (ctx.mode === 'editor') {
        return `<ol>${childrenHtml}</ol>`;
      }
      return `<ol style="margin:6px 0 10px 0;padding-left:22px;">${childrenHtml}</ol>`;

    case 'li':
      ctx.hasRichFormatting = true;
      if (ctx.mode === 'editor') {
        return `<li>${childrenHtml}</li>`;
      }
      return `<li style="margin:2px 0;">${childrenHtml}</li>`;

    case 'p':
    case 'div':
      if (!childrenHtml) return '';
      if (ctx.mode === 'editor') {
        return `<p>${childrenHtml}</p>`;
      }
      return `<p style="margin:0 0 10px 0;">${childrenHtml}</p>`;

    default:
      // Unwrap unknown inline/container tags while keeping their sanitized text/children
      return childrenHtml;
  }
}

function parseHtmlDocument(html: string): Document {
  const parser = new DOMParser();
  return parser.parseFromString(html, 'text/html');
}

function extractPlainTextFromNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP_SUBTREE_TAGS.has(tag)) return '';
  if (tag === 'br') return '\n';
  if (tag === 'img') return '[图片]';

  if (tag === 'li') {
    const inner = Array.from(el.childNodes).map(extractPlainTextFromNode).join('').trim();
    return inner ? `- ${inner}\n` : '';
  }
  if (tag === 'blockquote') {
    const inner = Array.from(el.childNodes).map(extractPlainTextFromNode).join('').trim();
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    return `${quoted}\n`;
  }
  if (tag === 'p' || tag === 'div') {
    const inner = Array.from(el.childNodes).map(extractPlainTextFromNode).join('');
    // Collapse a lone <br> placeholder paragraph into a single newline
    if (inner === '\n') return '\n';
    return `${inner}\n`;
  }
  if (tag === 'ul' || tag === 'ol') {
    return Array.from(el.childNodes).map(extractPlainTextFromNode).join('');
  }
  return Array.from(el.childNodes).map(extractPlainTextFromNode).join('');
}

export function extractPlainTextFromEditorHtml(editorHtml: string): string {
  if (!editorHtml.trim()) return '';
  const doc = parseHtmlDocument(editorHtml);
  const raw = Array.from(doc.body.childNodes)
    .map(extractPlainTextFromNode)
    .join('')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n');
  return raw.replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '');
}

export function hydrateDraftHtmlForEditor(
  bodyHtml: string | null | undefined,
  bodyText: string,
  inlineImages: InlineImageAttachment[] = []
): string {
  if (bodyHtml && bodyHtml.trim()) {
    const doc = parseHtmlDocument(bodyHtml);
    const ctx: SanitizeContext = {
      mode: 'editor',
      imageMap: buildInlineImageLookup(inlineImages),
      usedCids: new Set(),
      hasRichFormatting: false,
    };
    const sanitized = Array.from(doc.body.childNodes)
      .map((n) => sanitizeNode(n, ctx))
      .join('')
      .trim();
    if (sanitized) return sanitized;
  }
  return plainTextToEditorHtml(bodyText);
}

export function hydrateCidHtmlForPreview(
  bodyHtml: string,
  inlineImages: InlineImageAttachment[] = []
): string {
  if (!bodyHtml.trim()) return '';
  const doc = parseHtmlDocument(bodyHtml);
  const ctx: SanitizeContext = {
    mode: 'preview',
    imageMap: buildInlineImageLookup(inlineImages),
    usedCids: new Set(),
    hasRichFormatting: false,
  };
  return Array.from(doc.body.childNodes)
    .map((n) => sanitizeNode(n, ctx))
    .join('')
    .trim();
}

export interface SerializedComposeResult {
  plainText: string;
  bodyHtml: string | null;
  draftHtml: string | null;
  activeInlineImages: InlineImageAttachment[];
  hasRichFormatting: boolean;
}

export function serializeEditorHtmlForSend(
  editorHtml: string,
  inlineImages: InlineImageAttachment[],
  signature?: string | null
): SerializedComposeResult {
  const doc = parseHtmlDocument(editorHtml);
  const imageMap = buildInlineImageLookup(inlineImages);
  const ctx: SanitizeContext = {
    mode: 'send',
    imageMap,
    usedCids: new Set(),
    hasRichFormatting: false,
  };

  let sanitizedHtml = Array.from(doc.body.childNodes)
    .map((n) => sanitizeNode(n, ctx))
    .join('')
    .trim();

  const activeInlineImages = inlineImages.filter((img) =>
    ctx.usedCids.has(img.cid.trim().toLowerCase())
  );

  const bodyPlainText = extractPlainTextFromEditorHtml(editorHtml);
  let plainText = bodyPlainText;

  const trimmedSig = signature?.trim() || '';
  const sigHasRich = trimmedSig ? hasSignatureMarkdownSyntax(trimmedSig) : false;
  const finalHasRich = ctx.hasRichFormatting || sigHasRich;

  if (trimmedSig) {
    const plainSig = renderSignatureToPlainText(trimmedSig);
    plainText = plainText ? `${plainText}\n\n--\n${plainSig}` : `--\n${plainSig}`;
    if (finalHasRich) {
      if (!sanitizedHtml && bodyPlainText) {
        sanitizedHtml = bodyPlainText
          .replace(/\r\n/g, '\n')
          .split(/\n{2,}/)
          .map(
            (para) =>
              `<p style="margin:0 0 10px 0;">${para
                .split('\n')
                .map((line) => escapeHtml(line))
                .join('<br />')}</p>`
          )
          .join('');
      }
      const sigHtml = renderSignatureToInlineHtml(trimmedSig);
      sanitizedHtml = `${sanitizedHtml}<div style="margin-top:16px;padding-top:10px;border-top:1px dashed #DFD4CB;color:#6E5D53;font-size:13px;line-height:1.6;">${sigHtml}</div>`;
    }
  }

  return {
    plainText,
    bodyHtml: finalHasRich ? sanitizedHtml : null,
    draftHtml: finalHasRich ? sanitizedHtml : null,
    activeInlineImages,
    hasRichFormatting: finalHasRich,
  };
}

export function serializeHtmlForAiPolish(
  editorHtml: string,
  inlineImages: InlineImageAttachment[]
): { textWithAnchors: string; preservedImages: InlineImageAttachment[] } {
  const doc = parseHtmlDocument(editorHtml);
  const imageMap = buildInlineImageLookup(inlineImages);
  const usedOrder: InlineImageAttachment[] = [];
  const seen = new Set<string>();

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP_SUBTREE_TAGS.has(tag)) return '';
    if (tag === 'br') return '\n';
    if (tag === 'img') {
      const cid = extractCidFromImageElement(el);
      if (cid) {
        const matched = imageMap.get(cid.toLowerCase());
        if (matched) {
          if (!seen.has(matched.cid.toLowerCase())) {
            seen.add(matched.cid.toLowerCase());
            usedOrder.push(matched);
          }
          return `\n[[IMG:${matched.cid}]]\n`;
        }
      }
      return '';
    }
    const inner = Array.from(el.childNodes).map(walk).join('');
    if (tag === 'li') {
      const trimmed = inner.trim();
      return trimmed ? `- ${trimmed}\n` : '';
    }
    if (tag === 'blockquote') {
      const trimmed = inner.trim();
      if (!trimmed) return '';
      return `${trimmed
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')}\n`;
    }
    if (tag === 'p' || tag === 'div') {
      if (inner === '\n') return '\n';
      return `${inner}\n`;
    }
    return inner;
  };

  const textWithAnchors = Array.from(doc.body.childNodes)
    .map(walk)
    .join('')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { textWithAnchors, preservedImages: usedOrder };
}

export function restoreInlineImagesAfterAiPolish(
  polishedText: string,
  preservedImages: InlineImageAttachment[]
): string {
  const imageMap = buildInlineImageLookup(preservedImages);
  const restoredCids = new Set<string>();
  const anchorRe = /\[\[IMG:([A-Za-z0-9._@-]{1,200})\]\]/g;

  const lines = polishedText.replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];

  for (const line of lines) {
    if (!line.trim()) {
      htmlParts.push('<p><br></p>');
      continue;
    }

    let lastIdx = 0;
    let match: RegExpExecArray | null;
    let chunkHtml = '';
    anchorRe.lastIndex = 0;

    while ((match = anchorRe.exec(line)) !== null) {
      const before = line.slice(lastIdx, match.index);
      if (before) {
        chunkHtml += escapeHtml(before);
      }
      const cid = match[1];
      const img = imageMap.get(cid.toLowerCase());
      if (img) {
        const dataUrl = buildDataUrlFromInlineImage(img);
        if (dataUrl) {
          restoredCids.add(img.cid.toLowerCase());
          if (chunkHtml.trim()) {
            htmlParts.push(`<p>${chunkHtml}</p>`);
            chunkHtml = '';
          }
          htmlParts.push(
            `<p><img data-cid="${escapeHtml(img.cid)}" src="${dataUrl}" alt="${escapeHtml(img.name || '图片')}" class="linen-inline-img" /></p>`
          );
        }
      }
      lastIdx = match.index + match[0].length;
    }

    const tail = line.slice(lastIdx);
    if (tail) {
      chunkHtml += escapeHtml(tail);
    }
    if (chunkHtml) {
      htmlParts.push(`<p>${chunkHtml}</p>`);
    }
  }

  // Safety net: if AI accidentally removed any [[IMG:cid]] anchor, append those images at the bottom
  for (const img of preservedImages) {
    if (!restoredCids.has(img.cid.toLowerCase())) {
      const dataUrl = buildDataUrlFromInlineImage(img);
      if (dataUrl) {
        htmlParts.push(
          `<p><img data-cid="${escapeHtml(img.cid)}" src="${dataUrl}" alt="${escapeHtml(img.name || '图片')}" class="linen-inline-img" /></p>`
        );
      }
    }
  }

  return htmlParts.join('');
}

export function extractReferencedCidsFromHtml(editorHtml: string): Set<string> {
  const cids = new Set<string>();
  if (!editorHtml.trim()) return cids;
  const doc = parseHtmlDocument(editorHtml);
  doc.body.querySelectorAll('img').forEach((img) => {
    const cid = extractCidFromImageElement(img);
    if (cid) cids.add(cid.toLowerCase());
  });
  return cids;
}
