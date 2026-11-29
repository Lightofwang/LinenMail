const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
};

function decodeEntitiesOnce(text: string): string {
  return text.replace(
    /&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);?/g,
    (match, entity: string) => {
      const hasSemicolon = match.endsWith(';');
      const lower = entity.toLowerCase();
      // Only decode without trailing semicolon for known whitespace entity &nbsp
      if (!hasSemicolon && lower !== 'nbsp') {
        return match;
      }
      if (lower in NAMED_ENTITIES) {
        return NAMED_ENTITIES[lower];
      }
      if (lower.startsWith('#x')) {
        const code = parseInt(lower.slice(2), 16);
        if (code === 0xa0) return ' ';
        if (code >= 32 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return match;
          }
        }
      } else if (lower.startsWith('#')) {
        const code = parseInt(lower.slice(1), 10);
        if (code === 160) return ' ';
        if (code >= 32 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return match;
          }
        }
      }
      return match;
    }
  );
}

/**
 * Safely decodes single- or double-encoded HTML entities in plain-text email
 * previews & bodies (e.g. WeCom / QQ Mail &nbsp; or &amp;nbsp;) without ever
 * parsing or injecting HTML into the DOM.
 */
export function cleanMailText(raw: string): string {
  if (!raw) return '';
  let result = raw;

  // Run up to 3 passes to unwind double-encoded entities like &amp;nbsp;
  for (let pass = 0; pass < 3; pass++) {
    if (!result.includes('&')) break;
    const next = decodeEntitiesOnce(result);
    if (next === result) break;
    result = next;
  }

  return result
    .replace(/[\u00a0\u2002\u2003\u2009]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Detects raw CSS rules/selectors (e.g. NetEase EDM `.fix_media, .netease_mail_readhtml ...`)
 * or raw HTML markup that may have leaked into legacy stored previews/paragraphs.
 */
export function looksLikeCssOrHtmlText(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();

  if (
    lower.startsWith('@media') ||
    lower.startsWith('@import') ||
    lower.startsWith('@font-face') ||
    lower.startsWith('@keyframes') ||
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.startsWith('<style') ||
    lower.startsWith('<head') ||
    lower.startsWith('<!--') ||
    lower.startsWith('/*')
  ) {
    return true;
  }

  if (
    (lower.includes('{') || lower.includes('}')) &&
    /(display|font-size|font-family|margin|padding|width|height|background|line-height|text-align)\s*:|!important|-webkit-|-ms-/.test(
      lower
    )
  ) {
    return true;
  }

  if (/^[.#][a-z_-][a-z0-9_-]*/i.test(lower)) {
    const hasCjk = /[\u4e00-\u9fff]/.test(trimmed);
    const hasCssClue =
      lower.includes(', .') ||
      lower.includes(' .') ||
      lower.includes('{') ||
      lower.includes('}') ||
      /netease|readhtml|edm|media|wrapper|container|!important/.test(lower);
    if (hasCssClue && !hasCjk) {
      return true;
    }
  }

  return false;
}

const INLINE_CSS_RULE_RE =
  /(?:^|[\s}])(?:@[a-z-]+\s*[^{]*\{|\s*[.#a-zA-Z0-9_*,\s>+~:\[\]="'()-]+\{)[^{}]*(?:display|font-size|font-family|margin|padding|width|height|background|line-height|text-align|!important|-webkit-|-ms-)[^{}]*\}/gi;

/**
 * Removes inline CSS rule blocks that occasionally precede real text on the same line
 * (e.g. `.fix_media { display: block !important; } 网易邮箱账号安全通知`).
 */
export function stripInlineCssRules(raw: string): string {
  if (!raw || !raw.includes('{')) return cleanMailText(raw);
  let next = raw;
  for (let pass = 0; pass < 3; pass++) {
    const replaced = next.replace(INLINE_CSS_RULE_RE, ' ');
    if (replaced === next) break;
    next = replaced;
  }
  return cleanMailText(next);
}

/**
 * Strips `<style>`, `<script>`, `<head>`, `<title>`, `<svg>`, HTML comments, and tags
 * into clean, non-empty plain-text paragraphs.
 */
export function stripHtmlToCleanParagraphs(html?: string | null): string[] {
  if (!html || !html.trim()) return [];
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|title|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|td|th|h[1-6]|blockquote|section|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return stripped
    .split(/\r?\n/)
    .map((line) => stripInlineCssRules(line))
    .filter((line) => line.length > 0 && !looksLikeCssOrHtmlText(line));
}

/**
 * Strips `<style>`, `<script>`, `<head>`, `<title>`, `<svg>`, HTML comments, and tags
 * to obtain readable preview prose from an email HTML body.
 */
export function stripHtmlToCleanPreview(html?: string | null): string {
  const lines = stripHtmlToCleanParagraphs(html);
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Returns clean paragraphs for the plain-text reading view, automatically stripping
 * leaked `<style>` CSS selectors from legacy stored emails while preserving real prose.
 */
export function getCleanEmailParagraphs(
  paragraphs: string[],
  bodyHtml?: string | null,
  isTranslated = false
): string[] {
  const list = Array.isArray(paragraphs) ? paragraphs : [];
  const hasCssNoise = list.some((p) => looksLikeCssOrHtmlText(p));
  if (!hasCssNoise) {
    return list;
  }

  if (!isTranslated && bodyHtml && bodyHtml.trim()) {
    const fromHtml = stripHtmlToCleanParagraphs(bodyHtml);
    if (fromHtml.length > 0) {
      return fromHtml;
    }
  }

  const cleaned = list
    .map((p) => (looksLikeCssOrHtmlText(p) ? stripInlineCssRules(p) : cleanMailText(p)))
    .filter((p) => p.length > 0 && !looksLikeCssOrHtmlText(p));

  return cleaned.length > 0 ? cleaned : list;
}

/**
 * Returns a clean, human-readable list preview for an email, automatically
 * falling back to stripped `bodyHtml` or clean paragraphs if a legacy stored
 * `preview` contains raw CSS/HTML noise.
 */
export function getCleanEmailPreview(mail: {
  preview?: string;
  paragraphs?: string[];
  bodyHtml?: string | null;
}): string {
  const cleanedPreview = cleanMailText(mail.preview || '');
  if (cleanedPreview && !looksLikeCssOrHtmlText(cleanedPreview)) {
    return cleanedPreview;
  }

  const fromHtml = stripHtmlToCleanPreview(mail.bodyHtml);
  if (fromHtml) {
    return fromHtml.slice(0, 120);
  }

  const cleanParas = (mail.paragraphs || [])
    .map((p) => (looksLikeCssOrHtmlText(p) ? stripInlineCssRules(p) : cleanMailText(p)))
    .filter((p) => p.length > 0 && !looksLikeCssOrHtmlText(p));
  if (cleanParas.length > 0) {
    return cleanParas.join(' ').slice(0, 120);
  }

  return cleanedPreview;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}
