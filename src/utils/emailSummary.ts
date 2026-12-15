import { mailService } from '../services/mailService';
import { EmailItem, EmailSummaryRecord, LlmProfile } from '../types/mail';
import { isLlmProfileConfigured } from './aiClient';
import { formatEmailFullTime } from './dateFormat';
import { EmailThreadGroup } from './emailThreading';
import {
  cleanMailText,
  getCleanEmailParagraphs,
  stripHtmlToCleanParagraphs,
} from './textClean';

export type EmailSummaryErrorCode = 'NO_AI_KEY' | 'TOO_SHORT' | 'SUMMARY_FAILED';

export class EmailSummaryError extends Error {
  code: EmailSummaryErrorCode;
  constructor(message: string, code: EmailSummaryErrorCode = 'SUMMARY_FAILED') {
    super(message);
    this.name = 'EmailSummaryError';
    this.code = code;
  }
}

export interface EmailSummaryDescriptor {
  cacheKey: string;
  emailId: string;
  scope: 'single' | 'thread';
  contentHash: string;
  isLong: boolean;
  isTooShort: boolean;
}

const SINGLE_BODY_MAX_CHARS = 6000;
const SINGLE_HEAD_CHARS = 4800;
const SINGLE_TAIL_CHARS = 1000;
const THREAD_BODY_MAX_CHARS = 8000;
const LONG_EMAIL_CHAR_THRESHOLD = 320;
const LONG_EMAIL_LINE_THRESHOLD = 6;
const MIN_EFFECTIVE_CHARS = 12;

const EMPTY_DEADLINE_RE =
  /^(?:无|暂无|没有|未提及|未说明|未明确|不明确|无截止时间|暂无截止时间|未提及明确截止时间|无明确截止时间|待定|n\/a|na|none|null|nil|unknown|-|—|–)$/i;

const EMPTY_ACTION_RE =
  /^(?:无|暂无|没有|无需跟进|无明确待办|暂无明确待办|暂无待办|无需处理|无需操作|n\/a|na|none|null|-|—|–)$/i;

const INLINE_DATA_URI_RE = /data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi;

const SINGLE_SYSTEM_PROMPT = `你是一位高效的中文商务邮件助理。请将给定的单封邮件严格提炼为结构化 3 行要点（无论原文是中文还是外文，均使用简洁自然的简体中文输出）。
必须仅返回合法 JSON，禁止输出任何 Markdown 代码块、解释、前缀或寒暄：
{"conclusion":"一句话核心结论（不超过80字）","actionItems":["具体待办1","具体待办2"],"deadline":"原文提及的明确截止时间，未提及则填null"}

严格遵守以下防幻觉规则：
1. 严禁编造原文中未出现的日期、截止时间、人名、金额或待办事项；
2. 若原文未提及明确的时间节点或截止日期，deadline 必须严格填 null（不要填“无”或“未提及”）；
3. actionItems 最多提炼 3 条最关键的可执行行动项，每条不超过 40 字；若无明确待办，返回空数组 []；
4. 若原文出现“明天”“本周五”等相对时间，可结合邮件发送时间直接保留原文表述或标注清晰时间点。`;

const THREAD_SYSTEM_PROMPT = `你是一位高效的中文商务邮件助理。以下是一组按时间从旧到新排列的往来邮件会话串，请通读上下文并重点关注最新回复中的拍板、变更或反转决策，将其严格提炼为简体中文结构化 3 行要点。
必须仅返回合法 JSON，禁止输出任何 Markdown 代码块、解释、前缀或寒暄：
{"conclusion":"整串讨论的最终结论或当前最新状态（不超过80字）","actionItems":["当前仍需跟进的具体待办1","具体待办2"],"deadline":"当前有效的明确截止时间，未提及则填null"}

严格遵守以下防幻觉规则：
1. 严禁编造原文中未出现的日期、人名、结论或待办；已被后续回复取消或已完成的旧事项不要再列入待办；
2. 若原文未提及明确的时间节点或截止日期，deadline 必须严格填 null；
3. actionItems 最多提炼 3 条当前最关键待办，每条不超过 40 字；若无明确待办，返回空数组 []。`;

/** Deterministic 32-bit FNV-1a hash encoded as 8-char lowercase hex. */
export function computeFnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function stripResidualNoise(text: string): string {
  return cleanMailText(text.replace(INLINE_DATA_URI_RE, ' '));
}

export function extractCleanEmailContent(email: EmailItem): {
  subject: string;
  bodyText: string;
  lineCount: number;
  attachmentNames: string[];
} {
  const subject = stripResidualNoise(email.subject || '');
  let paragraphs = getCleanEmailParagraphs(email.paragraphs, email.bodyHtml, false)
    .map(stripResidualNoise)
    .filter((p) => p.length > 0);

  if (paragraphs.length === 0 && email.bodyHtml) {
    paragraphs = stripHtmlToCleanParagraphs(email.bodyHtml)
      .map(stripResidualNoise)
      .filter((p) => p.length > 0);
  }

  const signoff = stripResidualNoise(email.signoff || '');
  const joinedBody = paragraphs.join('\n');
  const bodyText =
    signoff && !joinedBody.includes(signoff)
      ? joinedBody
        ? `${joinedBody}\n${signoff}`
        : signoff
      : joinedBody;

  const lineCount = bodyText
    ? bodyText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean).length
    : 0;

  const attRaw =
    email.attachments && email.attachments.length > 0
      ? email.attachments
      : email.attachment
      ? [email.attachment]
      : [];
  const attachmentNames = attRaw
    .map((a) => cleanMailText(a.name || ''))
    .filter(Boolean);

  return { subject, bodyText, lineCount, attachmentNames };
}

export function isLongEmailForSummary(email: EmailItem): boolean {
  const { bodyText, lineCount } = extractCleanEmailContent(email);
  return bodyText.length >= LONG_EMAIL_CHAR_THRESHOLD || lineCount >= LONG_EMAIL_LINE_THRESHOLD;
}

export function buildSingleSummaryDescriptor(email: EmailItem): EmailSummaryDescriptor {
  const { subject, bodyText, lineCount, attachmentNames } = extractCleanEmailContent(email);
  const effectiveChars = `${subject}${bodyText}`.replace(/\s+/g, '').length;
  const contentHash = computeFnv1aHex(
    JSON.stringify({
      v: 1,
      s: subject,
      b: bodyText,
      a: attachmentNames,
    })
  );
  return {
    cacheKey: `single:${email.id}`,
    emailId: email.id,
    scope: 'single',
    contentHash,
    isLong:
      bodyText.length >= LONG_EMAIL_CHAR_THRESHOLD || lineCount >= LONG_EMAIL_LINE_THRESHOLD,
    isTooShort: effectiveChars < MIN_EFFECTIVE_CHARS,
  };
}

export function buildThreadSummaryDescriptor(thread: EmailThreadGroup): EmailSummaryDescriptor {
  const msgFingerprints = thread.messages.map((m) => {
    const { subject, bodyText, attachmentNames } = extractCleanEmailContent(m);
    return {
      id: m.id,
      ts: m.timestampMs,
      len: bodyText.length,
      h: computeFnv1aHex(`${subject}|${bodyText}|${attachmentNames.join(',')}`),
    };
  });
  const totalEffectiveChars = thread.messages.reduce((acc, m) => {
    const { subject, bodyText } = extractCleanEmailContent(m);
    return acc + `${subject}${bodyText}`.replace(/\s+/g, '').length;
  }, 0);

  const contentHash = computeFnv1aHex(
    JSON.stringify({
      v: 1,
      latestTs: thread.latestMessage.timestampMs,
      msgs: msgFingerprints,
    })
  );

  return {
    cacheKey: `thread:${thread.threadId}`,
    emailId: thread.latestMessage.id,
    scope: 'thread',
    contentHash,
    isLong: thread.messageCount >= 2,
    isTooShort: totalEffectiveChars < MIN_EFFECTIVE_CHARS,
  };
}

function truncateSingleBody(bodyText: string): string {
  if (bodyText.length <= SINGLE_BODY_MAX_CHARS) {
    return bodyText;
  }
  const head = bodyText.slice(0, SINGLE_HEAD_CHARS).trimEnd();
  const tail = bodyText.slice(-SINGLE_TAIL_CHARS).trimStart();
  return `${head}\n...[中间内容已省略]...\n${tail}`;
}

function buildThreadPromptText(thread: EmailThreadGroup): string {
  const formattedEntries = thread.messages.map((msg, idx) => {
    const { bodyText, attachmentNames } = extractCleanEmailContent(msg);
    const senderLabel = cleanMailText(msg.sender || msg.email || '未知发件人');
    const timeLabel = formatEmailFullTime(msg.timestampMs, msg.fullTime || msg.time);
    const attSuffix =
      attachmentNames.length > 0 ? `\n[附件名：${attachmentNames.join('、')}]` : '';
    const trimmedBody = bodyText || cleanMailText(msg.preview || '') || '（无纯文本正文）';
    return `[第 ${idx + 1} 封 | ${senderLabel} | ${timeLabel}]\n${trimmedBody}${attSuffix}`;
  });

  const fullJoined = formattedEntries.join('\n\n---\n\n');
  if (fullJoined.length <= THREAD_BODY_MAX_CHARS) {
    return fullJoined;
  }

  // Keep root message opening + latest 3 messages intact so latest decision reversals are preserved
  const totalCount = formattedEntries.length;
  if (totalCount <= 4) {
    const perBudget = Math.floor((THREAD_BODY_MAX_CHARS - 200) / totalCount);
    return formattedEntries
      .map((entry, idx) => {
        if (idx === totalCount - 1) {
          return entry.length > perBudget + 800
            ? `${entry.slice(0, perBudget + 400)}\n...[已裁剪]...\n${entry.slice(-360)}`
            : entry;
        }
        return entry.length > perBudget ? `${entry.slice(0, perBudget)}...[已裁剪]` : entry;
      })
      .join('\n\n---\n\n')
      .slice(0, THREAD_BODY_MAX_CHARS);
  }

  const rootBudget = 1200;
  const rootPart =
    formattedEntries[0].length > rootBudget
      ? `${formattedEntries[0].slice(0, rootBudget).trimEnd()}...[首封后续已省略]`
      : formattedEntries[0];

  const skippedCount = totalCount - 4;
  const omissionBanner = `...[已省略中间 ${skippedCount} 封历史往来]...`;
  const recentEntries = formattedEntries.slice(-3);
  const remainingBudget = Math.max(
    2400,
    THREAD_BODY_MAX_CHARS - rootPart.length - omissionBanner.length - 80
  );

  // Allocate budget favoring the newest message most heavily
  const weights = [0.24, 0.31, 0.45];
  const recentText = recentEntries
    .map((entry, i) => {
      const limit = Math.floor(remainingBudget * (weights[i] ?? 0.33));
      if (entry.length <= limit) return entry;
      const headLen = Math.floor(limit * 0.72);
      const tailLen = Math.max(200, limit - headLen - 24);
      return `${entry.slice(0, headLen).trimEnd()}\n...[已省略]...\n${entry.slice(-tailLen).trimStart()}`;
    })
    .join('\n\n---\n\n');

  return `${rootPart}\n\n${omissionBanner}\n\n${recentText}`;
}

function normalizeDeadline(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw)
    .replace(/^[*•\-–—\s]+/, '')
    .replace(/[*`"']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || EMPTY_DEADLINE_RE.test(text)) {
    return null;
  }
  return text.slice(0, 80);
}

function normalizeActionItems(raw: unknown): string[] {
  const candidates: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        candidates.push(item);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const text = obj.text ?? obj.task ?? obj.item ?? obj.title ?? obj.content;
        if (typeof text === 'string') candidates.push(text);
      }
    }
  } else if (typeof raw === 'string') {
    const split = raw.split(/[;\n；]+/);
    candidates.push(...split);
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const rawItem of candidates) {
    const cleaned = rawItem
      .replace(/^\s*(?:[-*•·]|\d+[.、)\）])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || EMPTY_ACTION_RE.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(cleaned.slice(0, 60));
    if (normalized.length >= 3) break;
  }
  return normalized;
}

function stripReasoningAndFences(raw: string): string {
  let cleaned = (raw || '').trim();
  // Strip DeepSeek-R1 / QwQ / reasoning model <think>...</think> blocks
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // Guard against stray closing </think> if opening tag was truncated or omitted
  const strayCloseIdx = cleaned.toLowerCase().lastIndexOf('</think>');
  if (strayCloseIdx !== -1) {
    cleaned = cleaned.slice(strayCloseIdx + '</think>'.length).trim();
  }
  // Remove fenced markdown wrappers
  cleaned = cleaned
    .replace(/^```(?:json|JSON)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  return cleaned;
}

export function parseEmailSummaryResponse(raw: string): {
  conclusion: string;
  actionItems: string[];
  deadline: string | null;
} {
  const cleaned = stripReasoningAndFences(raw);

  // 1. Primary path: strict or embedded JSON object
  try {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as Record<string, unknown>;
    const rawConclusion =
      typeof parsed.conclusion === 'string'
        ? parsed.conclusion
        : typeof parsed.summary === 'string'
        ? parsed.summary
        : typeof parsed.core === 'string'
        ? parsed.core
        : '';
    const conclusion = rawConclusion.replace(/\s+/g, ' ').trim();
    const actionItems = normalizeActionItems(
      parsed.actionItems ?? parsed.action_items ?? parsed.todos ?? parsed.todo ?? parsed.actions
    );
    const deadline = normalizeDeadline(
      parsed.deadline ?? parsed.dueDate ?? parsed.due_date ?? parsed.due
    );

    if (conclusion) {
      return {
        conclusion: conclusion.slice(0, 140),
        actionItems,
        deadline,
      };
    }
  } catch {
    // Fall through to structured plain-text line parsing
  }

  // 2. Fallback path: line-by-line labels (结论：/ 待办：/ 截止时间：)
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.、)\）])\s*/, '').replace(/\*\*/g, '').trim())
    .filter(Boolean);

  let conclusion = '';
  const actionRaw: string[] = [];
  let deadlineRaw: string | null = null;
  let activeField: 'conclusion' | 'action' | 'deadline' | null = null;

  for (const line of lines) {
    const cMatch = line.match(/^(?:核心)?结论\s*[:：]\s*(.*)$/);
    if (cMatch) {
      activeField = 'conclusion';
      if (cMatch[1].trim()) conclusion = cMatch[1].trim();
      continue;
    }
    const aMatch = line.match(/^(?:待办(?:事项)?|行动项|需要跟进)\s*[:：]\s*(.*)$/);
    if (aMatch) {
      activeField = 'action';
      if (aMatch[1].trim()) actionRaw.push(aMatch[1].trim());
      continue;
    }
    const dMatch = line.match(/^(?:截止(?:时间|日期)?|时间节点|DDL)\s*[:：]\s*(.*)$/i);
    if (dMatch) {
      activeField = 'deadline';
      if (dMatch[1].trim()) deadlineRaw = dMatch[1].trim();
      continue;
    }
    if (activeField === 'action') {
      actionRaw.push(line);
    } else if (activeField === 'conclusion' && !conclusion) {
      conclusion = line;
    } else if (activeField === 'deadline' && !deadlineRaw) {
      deadlineRaw = line;
    }
  }

  if (conclusion) {
    return {
      conclusion: conclusion.replace(/\s+/g, ' ').trim().slice(0, 140),
      actionItems: normalizeActionItems(actionRaw.join('; ')),
      deadline: normalizeDeadline(deadlineRaw),
    };
  }

  // 3. Last-resort fallback: first 1-2 clean sentences so UI never crashes
  const prose = cleaned
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = prose
    .split(/(?<=[。！？.!?])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const fallbackConclusion = (sentences.slice(0, 2).join(' ') || prose).slice(0, 120).trim();

  if (!fallbackConclusion) {
    throw new EmailSummaryError('AI 返回的提炼结果为空，请重试。', 'SUMMARY_FAILED');
  }

  return {
    conclusion: fallbackConclusion,
    actionItems: [],
    deadline: null,
  };
}

export function formatSummaryForCopy(record: EmailSummaryRecord): string {
  const actionText =
    record.actionItems.length > 0 ? record.actionItems.join('；') : '暂无明确待办';
  const deadlineText = record.deadline || '未提及明确截止时间';
  return `结论：${record.conclusion}\n待办：${actionText}\n截止时间：${deadlineText}`;
}

export async function getCachedEmailSummary(
  cacheKey: string,
  expectedContentHash: string
): Promise<EmailSummaryRecord | null> {
  const cached = await mailService.getEmailSummary(cacheKey);
  if (
    cached &&
    cached.contentHash === expectedContentHash &&
    cached.conclusion.trim().length > 0
  ) {
    return cached;
  }
  return null;
}

export async function summarizeEmailUnified(params: {
  email: EmailItem;
  llmProfile?: LlmProfile | null;
  forceRefresh?: boolean;
}): Promise<{ record: EmailSummaryRecord; fromCache: boolean }> {
  const { email, llmProfile, forceRefresh = false } = params;
  const descriptor = buildSingleSummaryDescriptor(email);

  if (descriptor.isTooShort) {
    throw new EmailSummaryError('邮件正文过短或仅含图片，无需提炼', 'TOO_SHORT');
  }

  if (!forceRefresh) {
    const cached = await getCachedEmailSummary(descriptor.cacheKey, descriptor.contentHash);
    if (cached) {
      return { record: cached, fromCache: true };
    }
  }

  if (!llmProfile || !isLlmProfileConfigured(llmProfile)) {
    throw new EmailSummaryError(
      '尚未配置可用的 AI 大模型，请前往「系统设置 → AI 大模型配置」填写 API Key 或本地模型地址后再使用 3 行提炼。',
      'NO_AI_KEY'
    );
  }

  const { subject, bodyText, attachmentNames } = extractCleanEmailContent(email);
  const sentAt = formatEmailFullTime(email.timestampMs, email.fullTime || email.time);
  const senderLabel = cleanMailText(email.sender || email.email || '未知发件人');
  const modelName = llmProfile.model?.trim() || 'gpt-4o-mini';

  const userPayload = JSON.stringify({
    subject: subject || '（无主题）',
    sender: senderLabel,
    sentAt,
    attachments: attachmentNames,
    body: truncateSingleBody(bodyText),
  });

  try {
    const raw = await mailService.invokeLlmChat({
      profileId: llmProfile.id,
      baseUrl: llmProfile.baseUrl,
      apiKey: llmProfile.apiKey,
      model: modelName,
      temperature: Math.min(llmProfile.temperature ?? 0.2, 0.3),
      apiFormat: llmProfile.apiFormat,
      messages: [
        { role: 'system', content: SINGLE_SYSTEM_PROMPT },
        { role: 'user', content: userPayload },
      ],
    });

    const parsed = parseEmailSummaryResponse(raw);
    const record: EmailSummaryRecord = {
      cacheKey: descriptor.cacheKey,
      emailId: email.id,
      scope: 'single',
      contentHash: descriptor.contentHash,
      conclusion: parsed.conclusion,
      actionItems: parsed.actionItems,
      deadline: parsed.deadline,
      providerLabel: `AI · ${modelName}`,
      updatedAt: new Date().toISOString(),
    };

    await mailService.saveEmailSummary(record);
    return { record, fromCache: false };
  } catch (err) {
    if (err instanceof EmailSummaryError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new EmailSummaryError(`AI 提炼调用失败：${msg}`, 'SUMMARY_FAILED');
  }
}

export async function summarizeThreadUnified(params: {
  thread: EmailThreadGroup;
  llmProfile?: LlmProfile | null;
  forceRefresh?: boolean;
}): Promise<{ record: EmailSummaryRecord; fromCache: boolean }> {
  const { thread, llmProfile, forceRefresh = false } = params;
  const descriptor = buildThreadSummaryDescriptor(thread);

  if (descriptor.isTooShort) {
    throw new EmailSummaryError('会话正文过短或仅含图片，无需提炼', 'TOO_SHORT');
  }

  if (!forceRefresh) {
    const cached = await getCachedEmailSummary(descriptor.cacheKey, descriptor.contentHash);
    if (cached) {
      return { record: cached, fromCache: true };
    }
  }

  if (!llmProfile || !isLlmProfileConfigured(llmProfile)) {
    throw new EmailSummaryError(
      '尚未配置可用的 AI 大模型，请前往「系统设置 → AI 大模型配置」填写 API Key 或本地模型地址后再使用整串提炼。',
      'NO_AI_KEY'
    );
  }

  const modelName = llmProfile.model?.trim() || 'gpt-4o-mini';
  const subject = cleanMailText(thread.subject || '') || '（无主题）';
  const threadText = buildThreadPromptText(thread);
  const latestTime = formatEmailFullTime(
    thread.latestMessage.timestampMs,
    thread.latestMessage.fullTime || thread.latestMessage.time
  );

  const userPayload = `会话主题：${subject}\n往来封数：共 ${thread.messageCount} 封\n最新消息时间：${latestTime}\n\n${threadText}`;

  try {
    const raw = await mailService.invokeLlmChat({
      profileId: llmProfile.id,
      baseUrl: llmProfile.baseUrl,
      apiKey: llmProfile.apiKey,
      model: modelName,
      temperature: Math.min(llmProfile.temperature ?? 0.2, 0.3),
      apiFormat: llmProfile.apiFormat,
      messages: [
        { role: 'system', content: THREAD_SYSTEM_PROMPT },
        { role: 'user', content: userPayload },
      ],
    });

    const parsed = parseEmailSummaryResponse(raw);
    const record: EmailSummaryRecord = {
      cacheKey: descriptor.cacheKey,
      emailId: thread.latestMessage.id,
      scope: 'thread',
      contentHash: descriptor.contentHash,
      conclusion: parsed.conclusion,
      actionItems: parsed.actionItems,
      deadline: parsed.deadline,
      providerLabel: `AI · ${modelName}`,
      updatedAt: new Date().toISOString(),
    };

    await mailService.saveEmailSummary(record);
    return { record, fromCache: false };
  } catch (err) {
    if (err instanceof EmailSummaryError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new EmailSummaryError(`AI 整串提炼调用失败：${msg}`, 'SUMMARY_FAILED');
  }
}
