import { mailService } from '../services/mailService';
import {
  EmailItem,
  EmailTranslationRecord,
  LlmProfile,
  TranslationEngine,
  TranslationTargetLang,
  TranslationTargetPreference,
} from '../types/mail';

export interface TranslationLangOption {
  id: TranslationTargetLang;
  label: string;
  promptName: string;
}

export const TRANSLATION_LANG_OPTIONS: TranslationLangOption[] = [
  { id: 'zh-CN', label: '简体中文', promptName: 'natural, fluent Simplified Chinese (简体中文)' },
  { id: 'en', label: 'English', promptName: 'natural, professional English' },
  { id: 'ja', label: '日本語', promptName: 'natural, polite Japanese (日本語)' },
];

export function getLangLabel(lang: TranslationTargetLang | string): string {
  return TRANSLATION_LANG_OPTIONS.find((l) => l.id === lang)?.label || lang;
}

export function detectDefaultTargetLang(
  email: EmailItem,
  preference?: TranslationTargetPreference | string
): TranslationTargetLang {
  if (
    preference &&
    preference !== 'auto' &&
    TRANSLATION_LANG_OPTIONS.some((opt) => opt.id === preference)
  ) {
    return preference as TranslationTargetLang;
  }
  const sample = `${email.subject} ${email.paragraphs.slice(0, 5).join(' ')}`;
  const cjkCount = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
  const nonSpaceCount = sample.replace(/\s+/g, '').length;
  if (nonSpaceCount > 0 && cjkCount / nonSpaceCount >= 0.22) {
    return 'en';
  }
  return 'zh-CN';
}

export function isLlmProfileConfigured(cfg?: LlmProfile | null): boolean {
  if (!cfg || !cfg.baseUrl?.trim()) return false;
  if (cfg.apiKey?.trim() || cfg.hasApiKey) return true;
  // Local Ollama / localhost gateways do not require an API key
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(cfg.baseUrl.trim());
}

export class TranslationError extends Error {
  code: 'NO_AI_KEY' | 'TRANSLATE_FAILED';
  constructor(message: string, code: 'NO_AI_KEY' | 'TRANSLATE_FAILED' = 'TRANSLATE_FAILED') {
    super(message);
    this.name = 'TranslationError';
    this.code = code;
  }
}

export async function getCachedEmailTranslation(
  emailId: string,
  targetLang?: TranslationTargetLang,
  engine?: TranslationEngine
): Promise<EmailTranslationRecord | null> {
  return mailService.getEmailTranslation(emailId, targetLang, engine);
}

export async function translateEmailUnified(params: {
  email: EmailItem;
  targetLang: TranslationTargetLang;
  llmProfile?: LlmProfile | null;
  forceRefresh?: boolean;
}): Promise<{ record: EmailTranslationRecord; fromCache: boolean }> {
  const { email, targetLang, llmProfile, forceRefresh = false } = params;

  // 1. Check local cache first unless forceRefresh is requested
  if (!forceRefresh) {
    const cached = await mailService.getEmailTranslation(email.id, targetLang, 'ai');
    if (cached && cached.paragraphs.length > 0) {
      return { record: cached, fromCache: true };
    }
  }

  const sourceParagraphs = [...email.paragraphs, email.signoff]
    .map((p) => p.trim())
    .filter(Boolean);

  // 2. Custom OpenAI-compatible AI LLM channel
  if (!llmProfile || !isLlmProfileConfigured(llmProfile)) {
    throw new TranslationError(
      '尚未配置可用的自定义 AI 大模型，请前往「系统设置 → 邮件翻译与 AI 大模型配置」填写 API Key 或本地模型地址。',
      'NO_AI_KEY'
    );
  }

  const modelName = llmProfile.model || 'gpt-4o-mini';
  const langOpt =
    TRANSLATION_LANG_OPTIONS.find((l) => l.id === targetLang) || TRANSLATION_LANG_OPTIONS[0];

  try {
    const content = await mailService.invokeLlmChat({
      profileId: llmProfile.id,
      baseUrl: llmProfile.baseUrl,
      apiKey: llmProfile.apiKey,
      model: modelName,
      temperature: llmProfile.temperature ?? 0.3,
      apiFormat: llmProfile.apiFormat,
      messages: [
        {
          role: 'system',
          content: `You are a professional email translator. Translate the given email subject and paragraphs into ${langOpt.promptName}. Preserve business tone, names, URLs, numbers, and exact paragraph order. Return ONLY valid JSON without markdown code fences: {"subject":"...","paragraphs":["..."]}`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            subject: email.subject,
            paragraphs: sourceParagraphs,
          }),
        },
      ],
    });

    const cleaned = content
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    let translatedSubject = email.subject;
    let translatedParagraphs: string[] = [];

    try {
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
      if (typeof parsed.subject === 'string' && parsed.subject.trim()) {
        translatedSubject = parsed.subject.trim();
      }
      if (Array.isArray(parsed.paragraphs)) {
        translatedParagraphs = parsed.paragraphs
          .map((p: unknown) => (typeof p === 'string' ? p.trim() : ''))
          .filter(Boolean);
      }
    } catch {
      // Fallback for smaller local models that reply in plain text instead of strict JSON
      const lines = cleaned
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length > 0) {
        translatedParagraphs = lines;
      }
    }

    if (translatedParagraphs.length === 0) {
      throw new Error('AI 返回的译文内容为空');
    }

    const record: EmailTranslationRecord = {
      emailId: email.id,
      targetLang,
      engine: 'ai',
      subject: translatedSubject,
      paragraphs: translatedParagraphs,
      providerLabel: `AI · ${modelName}`,
      updatedAt: new Date().toISOString(),
    };

    await mailService.saveEmailTranslation(record);
    return { record, fromCache: false };
  } catch (err) {
    if (err instanceof TranslationError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new TranslationError(`AI 翻译调用失败：${msg}`, 'TRANSLATE_FAILED');
  }
}

export class AiPolishError extends Error {
  code: 'NO_AI_KEY' | 'POLISH_FAILED';
  constructor(message: string, code: 'NO_AI_KEY' | 'POLISH_FAILED' = 'POLISH_FAILED') {
    super(message);
    this.name = 'AiPolishError';
    this.code = code;
  }
}

export async function polishEmailDraftWithAi(
  currentText: string,
  cfg?: LlmProfile | null
): Promise<{ text: string; model: string }> {
  if (!cfg || !isLlmProfileConfigured(cfg)) {
    throw new AiPolishError(
      '尚未配置可用的 AI 大模型，请前往「系统设置 → 邮件翻译与 AI 大模型配置」填写 API Key 或本地模型地址后再使用 AI 美化。',
      'NO_AI_KEY'
    );
  }

  const modelName = cfg.model?.trim() || 'gpt-4o-mini';

  try {
    const polished = (
      await mailService.invokeLlmChat({
        profileId: cfg.id,
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: modelName,
        temperature: cfg.temperature ?? 0.3,
        apiFormat: cfg.apiFormat,
        messages: [
          {
            role: 'system',
            content:
              '你是一位专业的商务邮件编辑。请在不改变原意的前提下，优化以下邮件正文的措辞、结构与礼貌度，使段落更清晰自然。严格遵守以下规则：1. 直接返回润色后的正文，不要添加任何解释、说明或 Markdown 代码块；2. 严禁虚构、猜测或擅自追加任何未在原文中出现的发件人姓名、收件人姓名、公司名或落款签名（如果原文末尾没有落款署名，输出中也绝对不要添加落款姓名）；3. 若原文中包含形如 [[IMG:...]] 的图片占位标记，必须原样保留在其所在语义位置，绝对不要修改、翻译或删除这些标记。',
          },
          { role: 'user', content: currentText },
        ],
      })
    ).trim();

    if (!polished) {
      throw new Error('AI 返回的润色内容为空');
    }

    return { text: polished, model: modelName };
  } catch (err) {
    if (err instanceof AiPolishError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new AiPolishError(`AI 美化失败：${msg}`, 'POLISH_FAILED');
  }
}
