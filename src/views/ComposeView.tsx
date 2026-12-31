import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RecipientAutocompleteInput } from '../components/RecipientAutocompleteInput';
import { formatBytes, mailService } from '../services/mailService';
import {
  ComposePrefill,
  ConnectedAccount,
  ContactItem,
  DraftItem,
  EmailAttachment,
  InlineImageAttachment,
  LlmProfile,
  ScheduledEmailItem,
  UserProfile,
} from '../types/mail';
import { polishEmailDraftWithAi } from '../utils/aiClient';
import {
  buildDataUrlFromInlineImage,
  compressInlineImageFile,
  extractPlainTextFromEditorHtml,
  extractReferencedCidsFromHtml,
  formatInlineBytes,
  hydrateDraftHtmlForEditor,
  normalizeUserLinkHref,
  restoreInlineImagesAfterAiPolish,
  serializeEditorHtmlForSend,
  serializeHtmlForAiPolish,
} from '../utils/composeRichText';
import {
  renderSignatureToReactNodes,
  resolveSignatureForAccount,
} from '../utils/signatureMarkdown';

function getAttachmentSubjectTitle(fileName: string): string {
  const trimmed = fileName.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx > 0 && trimmed.length - dotIdx <= 10) {
    return trimmed.slice(0, dotIdx).trim() || trimmed;
  }
  return trimmed;
}

function appendAttachmentTitlesToSubject(
  currentSubject: string,
  added: EmailAttachment[],
  wasAutoSubject: boolean
): string {
  const existingLower = currentSubject.toLowerCase();
  const titles: string[] = [];
  for (const att of added) {
    const title = getAttachmentSubjectTitle(att.name);
    if (!title) continue;
    const lower = title.toLowerCase();
    if (
      !existingLower.includes(lower) &&
      !titles.some((t) => t.toLowerCase() === lower)
    ) {
      titles.push(title);
    }
  }
  if (titles.length === 0) return currentSubject;
  const joined = titles.join('、');
  const trimmedCurrent = currentSubject.trim();
  if (!trimmedCurrent) {
    return joined;
  }
  return wasAutoSubject ? `${trimmedCurrent}、${joined}` : `${trimmedCurrent} - ${joined}`;
}

interface ComposeViewProps {
  profile: UserProfile;
  senderEmail: string;
  accounts?: ConnectedAccount[];
  initialAccountId?: string;
  activeLlm: LlmProfile | null;
  contacts: ContactItem[];
  prefill: ComposePrefill | null;
  onBackToInbox: () => void;
  onSentSuccess?: (info: {
    recipientCount: number;
    scheduledLabel?: string;
    backgroundFlush?: boolean;
  }) => void;
  onSendError?: (errorMessage: string) => void;
  onSendEmail: (payload: {
    accountId?: string;
    recipients: string[];
    cc: string;
    subject: string;
    body: string;
    bodyHtml?: string | null;
    attachments: EmailAttachment[];
    inlineImages?: InlineImageAttachment[];
    inReplyTo?: string | null;
    references?: string[];
  }) => Promise<{ ok: boolean; sentId?: string; error?: string }>;
  onScheduleEmail: (item: ScheduledEmailItem) => Promise<void>;
  onSaveDraft: (draft: DraftItem) => Promise<void>;
  onDeleteDraft?: (id: string) => Promise<void> | void;
}

export const ComposeView: React.FC<ComposeViewProps> = ({
  profile,
  senderEmail,
  accounts = [],
  initialAccountId,
  activeLlm,
  contacts,
  prefill,
  onBackToInbox,
  onSentSuccess,
  onSendError,
  onSendEmail,
  onScheduleEmail,
  onSaveDraft,
  onDeleteDraft,
}) => {
  const [selectedSenderAccountId, setSelectedSenderAccountId] = useState<string>(
    () =>
      initialAccountId ||
      (accounts.find((a) => a.isDefault) || accounts[0])?.id ||
      ''
  );
  const [draftId] = useState<string>(prefill?.draftId || `draft-${Date.now()}`);
  const [recipients, setRecipients] = useState<string[]>(prefill?.recipients ?? []);
  const [recipientInput, setRecipientInput] = useState('');
  const [showCc, setShowCc] = useState(Boolean(prefill?.cc));
  const [ccList, setCcList] = useState<string[]>(() =>
    (prefill?.cc || '')
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const [ccInput, setCcInput] = useState('');
  const [subject, setSubject] = useState(prefill?.subject ?? '');
  const [body, setBody] = useState(prefill?.body ?? '');
  const [inlineImages, setInlineImages] = useState<InlineImageAttachment[]>(
    () => prefill?.inlineImages ?? []
  );
  const [inReplyTo, setInReplyTo] = useState<string | null>(prefill?.inReplyTo ?? null);
  const [references, setReferences] = useState<string[]>(() => prefill?.references ?? []);
  const [selectedImageCid, setSelectedImageCid] = useState<string | null>(null);
  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const initialSenderAcc =
    accounts.find(
      (a) =>
        a.id ===
        (initialAccountId || (accounts.find((acc) => acc.isDefault) || accounts[0])?.id || '')
    ) || (senderEmail ? { id: '', email: senderEmail } : null);
  const initialResolvedSignature = resolveSignatureForAccount(profile, initialSenderAcc);

  const [signatureText, setSignatureText] = useState(initialResolvedSignature.text);
  const [includeSignature, setIncludeSignature] = useState(
    initialResolvedSignature.text.trim().length > 0
  );
  const [signatureIsAccountOverride, setSignatureIsAccountOverride] = useState(
    initialResolvedSignature.isAccountOverride
  );
  const [signatureDirty, setSignatureDirty] = useState(false);
  const [editingSignature, setEditingSignature] = useState(false);

  useEffect(() => {
    if (signatureDirty) return;
    const activeSenderAcc =
      accounts.find((a) => a.id === selectedSenderAccountId) ||
      (senderEmail ? { id: '', email: senderEmail } : null);
    const resolved = resolveSignatureForAccount(profile, activeSenderAcc);
    setSignatureText(resolved.text);
    setIncludeSignature(resolved.text.trim().length > 0);
    setSignatureIsAccountOverride(resolved.isAccountOverride);
  }, [selectedSenderAccountId, accounts, profile, senderEmail, signatureDirty]);
  const [attachments, setAttachments] = useState<EmailAttachment[]>(
    prefill?.attachments && prefill.attachments.length > 0
      ? prefill.attachments
      : prefill?.attachment
      ? [prefill.attachment]
      : []
  );

  const [saveStatus, setSaveStatus] = useState('新邮件草稿');
  const [sendingNow, setSendingNow] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentBannerInfo, setSentBannerInfo] = useState<{
    count: number;
    pendingUndo: boolean;
    secondsLeft: number;
  } | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [mobileEnvelopeCollapsed, setMobileEnvelopeCollapsed] = useState(false);

  const [polishing, setPolishing] = useState(false);
  const [polishModel, setPolishModel] = useState<string | null>(null);
  const [originalDraftBeforePolish, setOriginalDraftBeforePolish] = useState<{
    html: string;
    plainText: string;
    inlineImages: InlineImageAttachment[];
  } | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const isMobileNative = mailService.isMobileNative();

  const contactNameByEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of contacts) {
      if (c.email && c.name) {
        map.set(c.email.trim().toLowerCase(), c.name.trim());
      }
    }
    return map;
  }, [contacts]);

  const totalRecipientCount = recipients.length + ccList.length;
  const canCollapseMobileEnvelope = totalRecipientCount >= 3;
  const isMobileEnvelopeCollapsed = mobileEnvelopeCollapsed && canCollapseMobileEnvelope;

  const mobileEnvelopeSummary = useMemo(() => {
    const toShortName = (email: string) => {
      const trimmed = email.trim();
      const name = contactNameByEmail.get(trimmed.toLowerCase());
      if (name) return name;
      const atIdx = trimmed.indexOf('@');
      return atIdx > 0 ? trimmed.slice(0, atIdx) : trimmed;
    };
    const parts: string[] = [];
    if (recipients.length > 0) {
      const preview = recipients.slice(0, 2).map(toShortName).join('、');
      parts.push(recipients.length > 2 ? `${preview} 等 ${recipients.length} 人` : preview);
    }
    if (ccList.length > 0) {
      parts.push(`抄送 ${ccList.length} 人`);
    }
    return parts.join(' · ') || '未填写收件人';
  }, [recipients, ccList, contactNameByEmail]);

  const mobileShortSaveStatus = useMemo(() => {
    if (sendingNow) return '发送中';
    if (sentBannerInfo?.pendingUndo) return '待发送';
    if (polishing) return '美化中';
    if (saveStatus.includes('定时')) return '定时已设';
    if (saveStatus.includes('失败') || saveStatus.includes('请先') || saveStatus.includes('未')) return '待检查';
    if (saveStatus.includes('保存中') || saveStatus.includes('正在')) return '保存中';
    if (saveStatus.includes('已保存') || saveStatus.includes('自动保存')) return '已保存';
    if (saveStatus.includes('清空')) return '已清空';
    if (saveStatus.includes('新邮件')) return '新草稿';
    return '已保存';
  }, [saveStatus, sendingNow, sentBannerInfo, polishing]);

  const scheduleOptions = [
    {
      label: '1 小时后',
      time: new Date(Date.now() + 60 * 60 * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      getDate: () => new Date(Date.now() + 60 * 60 * 1000),
    },
    {
      label: '明早工作时间',
      time: '09:00',
      getDate: () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        return d;
      },
    },
  ];

  const editorRef = useRef<HTMLDivElement>(null);
  const editorHtmlRef = useRef<string>(
    hydrateDraftHtmlForEditor(prefill?.bodyHtml, prefill?.body ?? '', prefill?.inlineImages ?? [])
  );
  const savedRangeRef = useRef<Range | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const subjectAutoFilledRef = useRef(!(prefill?.subject && prefill.subject.trim().length > 0));
  const pendingSendTimerRef = useRef<number | null>(null);
  const pendingCountdownRef = useRef<number | null>(null);
  const pendingPayloadRef = useRef<{
    accountId?: string;
    recipients: string[];
    cc: string;
    subject: string;
    body: string;
    bodyHtml?: string | null;
    attachments: EmailAttachment[];
    inlineImages?: InlineImageAttachment[];
    inReplyTo?: string | null;
    references?: string[];
  } | null>(null);
  const pendingDraftSnapshotRef = useRef<DraftItem | null>(null);
  const isMountedRef = useRef(true);

  const addAttachmentsAndSyncSubject = useCallback((incoming: EmailAttachment[]) => {
    if (incoming.length === 0) return;

    setAttachments((prev) => {
      const merged = [...prev];
      for (const item of incoming) {
        const isDup = merged.some(
          (a) =>
            (item.localPath && a.localPath && a.localPath === item.localPath) ||
            (a.name === item.name && a.sizeBytes === item.sizeBytes)
        );
        if (!isDup) {
          merged.push(item);
        }
      }
      return merged;
    });

    setSubject((prev) => {
      const next = appendAttachmentTitlesToSubject(prev, incoming, subjectAutoFilledRef.current);
      if (!prev.trim() && next.trim()) {
        subjectAutoFilledRef.current = true;
      }
      return next;
    });

    setSaveStatus(
      incoming.length === 1
        ? `已添加附件「${incoming[0].name}」，并已添加到邮件主题`
        : `已添加 ${incoming.length} 个附件，并已添加到邮件主题`
    );
  }, []);

  // Subscribe to native Tauri v2 OS file drag-and-drop events (Windows Explorer / Desktop -> Compose)
  useEffect(() => {
    if (!mailService.isDesktop() || mailService.isMobileNative()) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void mailService
      .subscribeDragDrop((ev) => {
        if (!active) return;
        if (ev.type === 'enter' || ev.type === 'over') {
          setIsDraggingFiles(true);
        } else if (ev.type === 'leave') {
          setIsDraggingFiles(false);
        } else if (ev.type === 'drop') {
          setIsDraggingFiles(false);
          const droppedPaths = ev.paths || [];
          if (droppedPaths.length === 0) return;
          void mailService
            .readAttachmentPaths(droppedPaths)
            .then((items) => {
              if (!active) return;
              if (items.length > 0) {
                addAttachmentsAndSyncSubject(items);
              } else {
                setSaveStatus('未识别到可添加的文件（不支持直接拖入文件夹）');
              }
            })
            .catch(() => {
              if (active) setSaveStatus('读取拖拽文件失败，请尝试点击「添加附件」选择');
            });
        }
      })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [addAttachmentsAndSyncSubject]);

  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;
  const onSendEmailRef = useRef(onSendEmail);
  onSendEmailRef.current = onSendEmail;
  const onSentSuccessRef = useRef(onSentSuccess);
  onSentSuccessRef.current = onSentSuccess;
  const onSendErrorRef = useRef(onSendError);
  onSendErrorRef.current = onSendError;
  const onBackToInboxRef = useRef(onBackToInbox);
  onBackToInboxRef.current = onBackToInbox;
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;
  const onDeleteDraftRef = useRef(onDeleteDraft);
  onDeleteDraftRef.current = onDeleteDraft;

  const syncFromEditorDom = useCallback((markSaved = false) => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    editorHtmlRef.current = html;
    const plain = extractPlainTextFromEditorHtml(html);
    setBody(plain);
    const activeCids = extractReferencedCidsFromHtml(html);
    setSelectedImageCid((prev) => (prev && activeCids.has(prev.toLowerCase()) ? prev : null));
    if (markSaved) {
      setSaveStatus('草稿已自动保存 · 刚刚');
    }
  }, []);

  const updateSelectedImageHighlight = useCallback((cid: string | null) => {
    const el = editorRef.current;
    if (!el) return;
    el.querySelectorAll('img.linen-inline-img').forEach((node) => {
      const img = node as HTMLImageElement;
      if (cid && img.dataset.cid === cid) {
        img.setAttribute('data-selected', 'true');
      } else {
        img.removeAttribute('data-selected');
      }
    });
  }, []);

  useEffect(() => {
    updateSelectedImageHighlight(selectedImageCid);
  }, [selectedImageCid, updateSelectedImageHighlight]);

  // Hydrate initial sanitized HTML into the WYSIWYG editor and place cursor cleanly above reply quotes
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = editorHtmlRef.current;
    const plain = extractPlainTextFromEditorHtml(editorHtmlRef.current);
    setBody(plain);

    const initialBody = prefill?.body || '';
    const quoteIdx = initialBody.indexOf('\n\n---------- ');
    if (quoteIdx >= 0 && !prefill?.bodyHtml) {
      const hasPrefilledRecipients = Boolean(prefill?.recipients && prefill.recipients.length > 0);
      const frame = window.requestAnimationFrame(() => {
        if (!editorRef.current) return;
        if (hasPrefilledRecipients) {
          editorRef.current.focus();
        }
        const range = document.createRange();
        const firstChild = editorRef.current.firstChild;
        if (firstChild) {
          range.setStart(firstChild, 0);
        } else {
          range.setStart(editorRef.current, 0);
        }
        range.collapse(true);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        editorRef.current.scrollTop = 0;
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, []);

  // Clean up timers strictly on actual unmount (flush pending send if user navigates away)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pendingCountdownRef.current !== null) {
        window.clearInterval(pendingCountdownRef.current);
        pendingCountdownRef.current = null;
      }
      if (pendingSendTimerRef.current !== null) {
        window.clearTimeout(pendingSendTimerRef.current);
        pendingSendTimerRef.current = null;
      }
      if (pendingPayloadRef.current) {
        const payload = pendingPayloadRef.current;
        const draftSnapshot = pendingDraftSnapshotRef.current;
        pendingPayloadRef.current = null;
        pendingDraftSnapshotRef.current = null;
        const pendingDraftId = draftIdRef.current;
        void onSendEmailRef
          .current(payload)
          .then((res) => {
            if (res.ok) {
              void onDeleteDraftRef.current?.(pendingDraftId);
              onSentSuccessRef.current?.({
                recipientCount: payload.recipients.length,
                backgroundFlush: true,
              });
            } else {
              if (draftSnapshot) {
                void onSaveDraftRef.current(draftSnapshot);
              }
              onSendErrorRef.current?.(res.error || '请检查 SMTP 账户配置');
            }
          })
          .catch((err) => {
            if (draftSnapshot) {
              void onSaveDraftRef.current(draftSnapshot);
            }
            const errMsg = err instanceof Error ? err.message : String(err);
            onSendErrorRef.current?.(errMsg || '请检查 SMTP 账户配置');
          });
      }
    };
  }, []);

  const charCount = body.replace(/\s+/g, '').length;
  const activeInlineCount = extractReferencedCidsFromHtml(editorHtmlRef.current).size;
  const isEditorEmpty = body.trim().length === 0 && activeInlineCount === 0;

  const resolveFinalCcString = () => {
    const extra = ccInput.trim();
    const list =
      extra && !ccList.some((c) => c.toLowerCase() === extra.toLowerCase())
        ? [...ccList, extra]
        : ccList;
    return list.join(', ');
  };

  const captureSelectionIfInsideEditor = () => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelectionOrFocusEnd = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
      return;
    }
    if (sel.rangeCount === 0 || !el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const insertPlainTextAtSelection = (text: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const normalized = text.replace(/\r\n/g, '\n');
    const inserted = document.execCommand('insertText', false, normalized);
    if (!inserted) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(normalized);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        el.appendChild(document.createTextNode(normalized));
      }
    }
    syncFromEditorDom(true);
  };

  const insertInlineImageElement = (imgMeta: InlineImageAttachment) => {
    const el = editorRef.current;
    if (!el) return;
    const dataUrl = buildDataUrlFromInlineImage(imgMeta);
    if (!dataUrl) return;

    restoreSelectionOrFocusEnd();
    const sel = window.getSelection();
    const imgEl = document.createElement('img');
    imgEl.src = dataUrl;
    imgEl.alt = imgMeta.name || '图片';
    imgEl.dataset.cid = imgMeta.cid;
    imgEl.className = 'linen-inline-img';

    const trailingBreak = document.createElement('br');

    if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const frag = document.createDocumentFragment();
      frag.appendChild(imgEl);
      frag.appendChild(trailingBreak);
      range.insertNode(frag);
      const nextRange = document.createRange();
      nextRange.setStartAfter(trailingBreak);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
    } else {
      const p = document.createElement('p');
      p.appendChild(imgEl);
      el.appendChild(p);
      const afterP = document.createElement('p');
      afterP.appendChild(trailingBreak);
      el.appendChild(afterP);
    }
    syncFromEditorDom(true);
  };

  const handleInsertInlineImages = useCallback(
    async (files: File[], sourceLabel: 'paste' | 'picker' = 'picker') => {
      const imageFiles = files.filter((f) => (f.type || '').toLowerCase().startsWith('image/'));
      if (imageFiles.length === 0) return;

      setSendError(null);
      const activeCids = extractReferencedCidsFromHtml(editorHtmlRef.current);
      let runningBytes = inlineImages
        .filter((item) => activeCids.has(item.cid.toLowerCase()))
        .reduce((acc, item) => acc + item.sizeBytes, 0);

      const added: InlineImageAttachment[] = [];
      for (const file of imageFiles) {
        try {
          const compressed = await compressInlineImageFile(file, runningBytes);
          runningBytes += compressed.sizeBytes;
          added.push(compressed);
          insertInlineImageElement(compressed);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setSendError(msg || '插入内联图片失败');
        }
      }

      if (added.length > 0) {
        setInlineImages((prev) => {
          const liveCids = extractReferencedCidsFromHtml(editorHtmlRef.current);
          const kept = prev.filter((item) => liveCids.has(item.cid.toLowerCase()));
          return [...kept, ...added];
        });
        const totalNewBytes = added.reduce((sum, item) => sum + item.sizeBytes, 0);
        setSaveStatus(
          sourceLabel === 'paste'
            ? `已粘贴内联截图（${formatInlineBytes(totalNewBytes)}）`
            : added.length === 1
            ? `已插入内联图片（${formatInlineBytes(totalNewBytes)}）`
            : `已插入 ${added.length} 张内联图片（共 ${formatInlineBytes(totalNewBytes)}）`
        );
      }
    },
    [inlineImages, syncFromEditorDom]
  );

  const removeInlineImageByCid = (cid: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.querySelectorAll('img.linen-inline-img').forEach((node) => {
      const img = node as HTMLImageElement;
      if (img.dataset.cid === cid) {
        img.remove();
      }
    });
    setInlineImages((prev) => prev.filter((item) => item.cid !== cid));
    setSelectedImageCid(null);
    syncFromEditorDom(true);
    setSaveStatus('已移除内联图片');
  };

  const handleFormat = (type: 'bold' | 'italic' | 'list' | 'quote' | 'link' | 'clear') => {
    const el = editorRef.current;
    if (!el) return;

    if (type === 'link') {
      captureSelectionIfInsideEditor();
      const selectedText = window.getSelection()?.toString().trim() || '';
      setLinkLabelInput(selectedText);
      setLinkUrlInput('');
      setLinkError(null);
      setLinkBarOpen((prev) => !prev);
      return;
    }

    el.focus();
    if (type === 'bold') {
      document.execCommand('bold', false);
    } else if (type === 'italic') {
      document.execCommand('italic', false);
    } else if (type === 'list') {
      document.execCommand('insertUnorderedList', false);
    } else if (type === 'quote') {
      const currentBlock = String(document.queryCommandValue('formatBlock') || '').toLowerCase();
      if (currentBlock === 'blockquote') {
        document.execCommand('formatBlock', false, 'p');
      } else {
        document.execCommand('formatBlock', false, 'blockquote');
      }
    } else if (type === 'clear') {
      document.execCommand('removeFormat', false);
      const currentBlock = String(document.queryCommandValue('formatBlock') || '').toLowerCase();
      if (currentBlock === 'blockquote') {
        document.execCommand('formatBlock', false, 'p');
      }
      if (document.queryCommandState('insertUnorderedList')) {
        document.execCommand('insertUnorderedList', false);
      }
    }
    syncFromEditorDom(true);
  };

  const handleConfirmInsertLink = () => {
    const safeUrl = normalizeUserLinkHref(linkUrlInput);
    if (!safeUrl) {
      setLinkError('请输入有效的 https://、http:// 或 mailto: 链接地址');
      return;
    }
    const label = linkLabelInput.trim() || safeUrl;
    restoreSelectionOrFocusEnd();
    const el = editorRef.current;
    const sel = window.getSelection();
    if (el && sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const anchor = document.createElement('a');
      anchor.href = safeUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = label;
      range.insertNode(anchor);
      const space = document.createTextNode(' ');
      range.setStartAfter(anchor);
      range.insertNode(space);
      range.setStartAfter(space);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      savedRangeRef.current = range.cloneRange();
    }
    setLinkBarOpen(false);
    setLinkUrlInput('');
    setLinkLabelInput('');
    setLinkError(null);
    syncFromEditorDom(true);
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const clipboard = e.clipboardData;
    if (!clipboard) return;

    const imageFiles: File[] = [];
    if (clipboard.items && clipboard.items.length > 0) {
      for (let i = 0; i < clipboard.items.length; i += 1) {
        const item = clipboard.items[i];
        if (item.kind === 'file' && item.type.toLowerCase().startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
    }
    if (imageFiles.length === 0 && clipboard.files && clipboard.files.length > 0) {
      for (let i = 0; i < clipboard.files.length; i += 1) {
        const f = clipboard.files[i];
        if ((f.type || '').toLowerCase().startsWith('image/')) {
          imageFiles.push(f);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleInsertInlineImages(imageFiles, 'paste');
      return;
    }

    // Strip foreign HTML styles/scripts on paste; keep clean plain text with line breaks
    e.preventDefault();
    const plain = clipboard.getData('text/plain');
    if (plain) {
      insertPlainTextAtSelection(plain);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      handleFormat('bold');
      return;
    }
    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      handleFormat('italic');
      return;
    }
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      handleSend();
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && selectedImageCid) {
      e.preventDefault();
      removeInlineImageByCid(selectedImageCid);
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG' && target.classList.contains('linen-inline-img')) {
      const cid = target.dataset.cid || null;
      setSelectedImageCid(cid);
    } else if (selectedImageCid) {
      setSelectedImageCid(null);
    }
  };

  const handleInlineImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      void handleInsertInlineImages(files, 'picker');
    }
    e.target.value = '';
  };

  const readBrowserFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const loaded = await Promise.all(
        files.map(
          (file) =>
            new Promise<EmailAttachment>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => {
                const result = typeof reader.result === 'string' ? reader.result : '';
                const base64 = result.includes(',') ? result.split(',')[1] : '';
                resolve({
                  id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name: file.name,
                  size: formatBytes(file.size),
                  sizeBytes: file.size,
                  mimeType: file.type || 'application/octet-stream',
                  contentBase64: base64 || null,
                  cached: true,
                });
              };
              reader.onerror = () => {
                resolve({
                  id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name: file.name,
                  size: formatBytes(file.size),
                  sizeBytes: file.size,
                  mimeType: file.type || 'application/octet-stream',
                  contentBase64: null,
                  cached: true,
                });
              };
              reader.readAsDataURL(file);
            })
        )
      );
      addAttachmentsAndSyncSubject(loaded);
    },
    [addAttachmentsAndSyncSubject]
  );

  const handleAddAttachmentClick = async () => {
    if (mailService.isDesktop() && !mailService.isMobileNative()) {
      try {
        const picked = await mailService.pickAttachmentFiles();
        if (picked && picked.length > 0) {
          addAttachmentsAndSyncSubject(picked);
        }
        return;
      } catch {
        // fallback to input
      }
    }
    fileInputRef.current?.click();
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      void readBrowserFiles(files);
    }
    e.target.value = '';
  };

  // HTML5 drag-and-drop fallback (for web preview or non-native drops)
  const handleHtmlDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleHtmlDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleHtmlDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleHtmlDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    if (mailService.isDesktop()) {
      // Desktop native drop is already handled by Tauri onDragDropEvent with full OS paths
      return;
    }
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      void readBrowserFiles(files);
    }
  };

  const handlePolish = async () => {
    const currentHtml = editorRef.current?.innerHTML ?? editorHtmlRef.current;
    const { textWithAnchors, preservedImages } = serializeHtmlForAiPolish(
      currentHtml,
      inlineImages
    );
    const textWithoutAnchors = textWithAnchors.replace(/\[\[IMG:[^\]]+\]\]/g, '').trim();
    if (!textWithoutAnchors || polishing) {
      if (!textWithoutAnchors && !polishing) {
        setSaveStatus('请先输入正文文字后再使用 AI 美化');
      }
      return;
    }

    const snapshot = {
      html: currentHtml,
      plainText: body,
      inlineImages: [...inlineImages],
    };
    setSendError(null);
    setPolishing(true);
    try {
      const res = await polishEmailDraftWithAi(textWithAnchors, activeLlm);
      if (originalDraftBeforePolish === null) {
        setOriginalDraftBeforePolish(snapshot);
      }
      const restoredHtml = restoreInlineImagesAfterAiPolish(res.text, preservedImages);
      editorHtmlRef.current = restoredHtml;
      if (editorRef.current) {
        editorRef.current.innerHTML = restoredHtml;
      }
      setBody(extractPlainTextFromEditorHtml(restoredHtml));
      setPolishModel(res.model);
      setSaveStatus(
        preservedImages.length > 0
          ? 'AI 润色完成 · 已保留全部内联图片'
          : 'AI 润色完成 · 草稿已更新'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSendError(msg || 'AI 美化失败，请检查 AI 大模型配置');
      setSaveStatus('AI 美化未完成');
    } finally {
      setPolishing(false);
    }
  };

  const handleUndoPolish = () => {
    if (originalDraftBeforePolish !== null) {
      editorHtmlRef.current = originalDraftBeforePolish.html;
      if (editorRef.current) {
        editorRef.current.innerHTML = originalDraftBeforePolish.html;
      }
      setBody(originalDraftBeforePolish.plainText);
      setInlineImages(originalDraftBeforePolish.inlineImages);
      setOriginalDraftBeforePolish(null);
      setSelectedImageCid(null);
    }
    setPolishModel(null);
  };

  const dispatchRealSend = async (
    payload: {
      accountId?: string;
      recipients: string[];
      cc: string;
      subject: string;
      body: string;
      bodyHtml?: string | null;
      attachments: EmailAttachment[];
      inlineImages?: InlineImageAttachment[];
      inReplyTo?: string | null;
      references?: string[];
    },
    draftSnapshot?: DraftItem | null
  ) => {
    const currentDraftId = draftIdRef.current;
    if (isMountedRef.current) {
      setSendingNow(true);
      setSendError(null);
      setSentBannerInfo({
        count: payload.recipients.length,
        pendingUndo: false,
        secondsLeft: 0,
      });
      setSaveStatus('正在通过 SMTP 投递...');
    }

    let res: { ok: boolean; sentId?: string; error?: string };
    try {
      res = await onSendEmailRef.current(payload);
    } catch (err) {
      res = {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    if (!res.ok) {
      if (draftSnapshot) {
        void onSaveDraftRef.current(draftSnapshot);
      }
      const errMessage = res.error || '邮件发送失败，请检查 SMTP 账户配置';
      if (isMountedRef.current) {
        setSendingNow(false);
        setSendError(errMessage);
        setSentBannerInfo(null);
        setSaveStatus('发送失败，内容已保留在草稿中');
      } else {
        onSendErrorRef.current?.(errMessage);
      }
      return;
    }

    void onDeleteDraftRef.current?.(currentDraftId);
    if (isMountedRef.current) {
      setSendingNow(false);
    }
    if (onSentSuccessRef.current) {
      onSentSuccessRef.current({
        recipientCount: payload.recipients.length,
        backgroundFlush: !isMountedRef.current,
      });
    } else if (isMountedRef.current) {
      onBackToInboxRef.current();
    }
  };

  const buildSerializedPayload = useCallback(
    (withSignature: boolean) => {
      const currentHtml = editorRef.current?.innerHTML ?? editorHtmlRef.current;
      const sig = withSignature && includeSignature && signatureText.trim() ? signatureText : null;
      return serializeEditorHtmlForSend(currentHtml, inlineImages, sig);
    },
    [includeSignature, signatureText, inlineImages]
  );

  const handleSend = () => {
    if (sendingNow || pendingPayloadRef.current) return;

    const finalRecipients =
      recipientInput.trim() && !recipients.includes(recipientInput.trim())
        ? [...recipients, recipientInput.trim()]
        : recipients;

    if (finalRecipients.length === 0) {
      setSaveStatus('请至少填写一位收件人');
      return;
    }

    if (pendingSendTimerRef.current !== null) {
      window.clearTimeout(pendingSendTimerRef.current);
      pendingSendTimerRef.current = null;
    }
    if (pendingCountdownRef.current !== null) {
      window.clearInterval(pendingCountdownRef.current);
      pendingCountdownRef.current = null;
    }

    const finalCc = resolveFinalCcString();
    const serialized = buildSerializedPayload(true);
    const draftSerialized = buildSerializedPayload(false);
    const payload = {
      accountId: selectedSenderAccountId || undefined,
      recipients: finalRecipients,
      cc: finalCc,
      subject: subject.trim() || '（无主题）',
      body: serialized.plainText,
      bodyHtml: serialized.bodyHtml,
      attachments,
      inlineImages: serialized.activeInlineImages,
      inReplyTo,
      references,
    };
    const draftSnapshot: DraftItem = {
      id: draftId,
      recipients: finalRecipients,
      cc: finalCc,
      subject,
      body: draftSerialized.plainText,
      bodyHtml: draftSerialized.draftHtml,
      attachments,
      inlineImages: draftSerialized.activeInlineImages,
      inReplyTo,
      references,
      updatedAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    };
    setSendError(null);

    const delaySec = (profile.undoSeconds ?? 5) > 0 ? 5 : 0;
    if (delaySec <= 0) {
      pendingPayloadRef.current = null;
      pendingDraftSnapshotRef.current = null;
      void dispatchRealSend(payload, draftSnapshot);
      return;
    }

    // Persist draft snapshot before countdown so navigating away + SMTP failure never loses content
    void onSaveDraftRef.current(draftSnapshot);
    pendingPayloadRef.current = payload;
    pendingDraftSnapshotRef.current = draftSnapshot;

    const deadlineMs = Date.now() + delaySec * 1000;
    setSentBannerInfo({
      count: finalRecipients.length,
      pendingUndo: true,
      secondsLeft: delaySec,
    });
    setSaveStatus(`发信缓冲中（${delaySec} 秒内可随时撤回）`);

    pendingCountdownRef.current = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setSentBannerInfo((prev) => {
        if (!prev || !prev.pendingUndo) return prev;
        if (prev.secondsLeft === remaining) return prev;
        return { ...prev, secondsLeft: remaining };
      });
    }, 250);

    pendingSendTimerRef.current = window.setTimeout(() => {
      if (pendingCountdownRef.current !== null) {
        window.clearInterval(pendingCountdownRef.current);
        pendingCountdownRef.current = null;
      }
      pendingSendTimerRef.current = null;
      const toSend = pendingPayloadRef.current;
      const snapshot = pendingDraftSnapshotRef.current;
      pendingPayloadRef.current = null;
      pendingDraftSnapshotRef.current = null;
      if (toSend) {
        void dispatchRealSend(toSend, snapshot);
      }
    }, delaySec * 1000);
  };

  const handleUndoPendingSend = () => {
    if (pendingSendTimerRef.current !== null) {
      window.clearTimeout(pendingSendTimerRef.current);
      pendingSendTimerRef.current = null;
    }
    if (pendingCountdownRef.current !== null) {
      window.clearInterval(pendingCountdownRef.current);
      pendingCountdownRef.current = null;
    }
    pendingPayloadRef.current = null;
    pendingDraftSnapshotRef.current = null;
    setSentBannerInfo(null);
    setSaveStatus('已成功拦截发送并恢复为草稿');
  };

  const handleManualSaveDraft = async () => {
    const finalRecipients =
      recipientInput.trim() && !recipients.includes(recipientInput.trim())
        ? [...recipients, recipientInput.trim()]
        : recipients;
    if (recipientInput.trim()) {
      setRecipients(finalRecipients);
      setRecipientInput('');
    }
    const finalCc = resolveFinalCcString();
    if (ccInput.trim()) {
      setCcList(finalCc.split(/[,;]+/).map((s) => s.trim()).filter(Boolean));
      setCcInput('');
    }
    const serialized = buildSerializedPayload(false);
    await onSaveDraft({
      id: draftId,
      recipients: finalRecipients,
      cc: finalCc,
      subject,
      body: serialized.plainText,
      bodyHtml: serialized.draftHtml,
      attachments,
      inlineImages: serialized.activeInlineImages,
      inReplyTo,
      references,
      updatedAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    });
    setSaveStatus('已保存至草稿箱 · 刚刚');
  };

  const handleScheduleOption = async (label: string, targetDate: Date) => {
    const finalRecipients =
      recipientInput.trim() && !recipients.includes(recipientInput.trim())
        ? [...recipients, recipientInput.trim()]
        : recipients;
    if (finalRecipients.length === 0) {
      setScheduleOpen(false);
      setSaveStatus('请先填写收件人后再设定定时发送');
      return;
    }
    setScheduleOpen(false);
    const timeStr = targetDate.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const serialized = buildSerializedPayload(true);
    await onScheduleEmail({
      id: `sched-${Date.now()}`,
      accountId: selectedSenderAccountId || null,
      recipients: finalRecipients,
      cc: resolveFinalCcString(),
      subject: subject.trim() || '（无主题）',
      body: serialized.plainText,
      bodyHtml: serialized.bodyHtml,
      attachments,
      inlineImages: serialized.activeInlineImages,
      inReplyTo,
      references,
      scheduledAtMs: targetDate.getTime(),
      scheduledLabel: `${label} ${timeStr}`,
      status: 'pending',
    });
    void onDeleteDraft?.(draftId);
    if (onSentSuccess) {
      onSentSuccess({
        recipientCount: finalRecipients.length,
        scheduledLabel: `${label} ${timeStr}`,
      });
    } else {
      onBackToInbox();
    }
  };

  const handleDiscard = () => {
    if (sendingNow) return;
    handleUndoPendingSend();
    void onDeleteDraft?.(draftId);
    setRecipients([]);
    setRecipientInput('');
    setCcList([]);
    setCcInput('');
    setSubject('');
    subjectAutoFilledRef.current = true;
    setBody('');
    setInlineImages([]);
    setSelectedImageCid(null);
    editorHtmlRef.current = '';
    if (editorRef.current) {
      editorRef.current.innerHTML = '';
    }
    setAttachments([]);
    setInReplyTo(null);
    setReferences([]);
    setOriginalDraftBeforePolish(null);
    setPolishModel(null);
    setSentBannerInfo(null);
    setSendError(null);
    setSaveStatus('草稿已清空并删除');
  };

  return (
    <div
      onDragEnter={handleHtmlDragEnter}
      onDragOver={handleHtmlDragOver}
      onDragLeave={handleHtmlDragLeave}
      onDrop={handleHtmlDrop}
      className="relative h-full w-full overflow-hidden bg-light-surface-container-lowest sm:bg-light-surface flex flex-col px-0 pt-[env(safe-area-inset-top,0px)] pb-0 sm:px-6 sm:py-4 gap-0 sm:gap-4"
    >
      {/* Full-View External File Drag-and-Drop Overlay */}
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-light-surface/75 backdrop-blur-[2px] flex items-center justify-center p-8">
          <div className="w-full max-w-2xl rounded-2xl border-2 border-dashed border-light-primary bg-light-surface-container-lowest/95 px-10 py-14 shadow-[0_24px_64px_-12px_rgba(35,25,20,0.2)] flex flex-col items-center gap-3 text-center">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-light-primary/12 text-light-primary">
              <span className="material-symbols-outlined text-display-md" aria-hidden="true">
                upload_file
              </span>
            </span>
            <p className="font-headline text-headline-md text-light-on-surface">
              松开鼠标，立即添加为邮件附件
            </p>
            <p className="font-body text-body-md text-light-on-surface-variant">
              附件名称将自动添加到邮件主题中（支持同时拖入多个文件）
            </p>
          </div>
        </div>
      )}
      {/* Contextual Task Flow Header */}
      <header className="shrink-0 w-full sm:max-w-[980px] sm:mx-auto h-12 sm:h-auto bg-light-surface-container-lowest sm:bg-transparent rounded-none px-2.5 sm:px-0 py-1.5 sm:py-1 border-b border-light-outline-variant/25 sm:border-b-0 shadow-none flex items-center justify-between gap-2 sm:gap-4 z-40">
        <div className="flex items-center gap-1.5 sm:gap-gutter-md min-w-0">
          <button
            type="button"
            onClick={onBackToInbox}
            aria-label="返回收件箱"
            className="linen-touch-compact inline-flex items-center justify-center gap-gutter-xs w-9 h-9 sm:w-auto sm:min-h-[36px] sm:px-3 sm:py-1 rounded-lg bg-transparent sm:bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              arrow_back
            </span>
            <span className="hidden sm:inline">返回收件箱</span>
          </button>

          <span className="hidden sm:inline-block h-5 w-px bg-light-outline-variant/45 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1.5 sm:gap-gutter-sm min-w-0">
            <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-light-secondary shrink-0" aria-hidden="true" />
            <span className="sm:hidden font-label text-[12.5px] text-light-on-surface-variant whitespace-nowrap">
              {mobileShortSaveStatus}
            </span>
            <span className="hidden sm:inline font-label text-label-md text-light-on-surface-variant truncate">
              {saveStatus}
            </span>
          </div>
        </div>

        <div className="relative flex items-center gap-0.5 sm:gap-gutter-sm shrink-0">
          <button
            type="button"
            disabled={sendingNow}
            onClick={() => setScheduleOpen((o) => !o)}
            aria-label="定时发送"
            title="定时发送"
            className={`linen-touch-compact sm:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-50 ${
              scheduleOpen
                ? 'bg-light-surface-container-low text-light-primary'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              schedule_send
            </span>
          </button>
          <button
            type="button"
            disabled={sendingNow}
            onClick={handleDiscard}
            aria-label="丢弃草稿"
            title="丢弃草稿"
            className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-lg text-light-on-surface-variant transition-colors duration-state-change hover:bg-light-error-container hover:text-light-on-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[20px] sm:text-title-lg" aria-hidden="true">
              delete_outline
            </span>
          </button>
          <button
            type="button"
            disabled={sendingNow || Boolean(sentBannerInfo?.pendingUndo)}
            onClick={handleSend}
            aria-label="发送邮件"
            className="linen-touch-compact sm:hidden inline-flex items-center gap-1 h-9 px-2.5 rounded-lg text-light-primary font-label text-[14.5px] font-semibold active:bg-light-surface-container-low transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              send
            </span>
            <span>{sendingNow ? '发送中' : sentBannerInfo?.pendingUndo ? '待发' : '发送'}</span>
          </button>

          {/* Mobile Schedule Popover (anchored under top-bar icon to stay clear of soft keyboard) */}
          {scheduleOpen && (
            <>
              <div
                className="sm:hidden fixed inset-0 z-30"
                onClick={() => setScheduleOpen(false)}
                aria-hidden="true"
              />
              <div className="sm:hidden absolute right-0 top-11 w-64 bg-light-surface-container-lowest rounded-xl p-gutter-sm shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/45 flex flex-col gap-gutter-xs z-40">
                <span className="px-gutter-sm py-gutter-xs font-label text-label-md text-light-on-surface-variant">
                  选择定时发送时间
                </span>
                {scheduleOptions.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => handleScheduleOption(opt.label, opt.getDate())}
                    className="linen-touch-compact text-left px-gutter-sm py-2.5 rounded-lg hover:bg-light-surface-container-low active:bg-light-surface-container font-body text-body-md text-light-on-surface flex items-center justify-between cursor-pointer"
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      {opt.time}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Focused Single-Column Stationery Sheet */}
      <main className="w-full max-w-[980px] mx-auto flex-1 min-h-0 flex flex-col gap-0 sm:gap-3 overflow-hidden">
        {/* Error Banner */}
        {sendError && (
          <div className="shrink-0 flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md rounded-xl bg-light-error-container text-light-on-error-container">
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                error_outline
              </span>
              <span className="font-body text-body-md">{sendError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSendError(null)}
              className="font-label text-label-md underline cursor-pointer"
            >
              关闭
            </button>
          </div>
        )}

        {/* Sent / Undo-Buffer Confirmation Banner */}
        {sentBannerInfo && (
          <div className="shrink-0 flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md rounded-xl bg-light-secondary-container text-light-on-secondary-container">
            <div className="flex items-center gap-gutter-sm">
              <span
                className={`material-symbols-outlined text-title-lg ${
                  !sentBannerInfo.pendingUndo && sendingNow ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                {sentBannerInfo.pendingUndo
                  ? 'schedule_send'
                  : sendingNow
                  ? 'progress_activity'
                  : 'check_circle'}
              </span>
              <span className="font-body text-body-md tabular-nums">
                {sentBannerInfo.pendingUndo
                  ? `准备投递至 ${sentBannerInfo.count} 位收件人（${sentBannerInfo.secondsLeft} 秒后发出）`
                  : sendingNow
                  ? '正在通过 SMTP 加密投递...'
                  : `邮件已发送至 ${sentBannerInfo.count} 位收件人。`}
              </span>
            </div>
            <div className="flex items-center gap-gutter-md">
              {sentBannerInfo.pendingUndo && (
                <button
                  type="button"
                  onClick={handleUndoPendingSend}
                  className="font-label text-label-md underline cursor-pointer"
                >
                  撤回发送
                </button>
              )}
              <button
                type="button"
                onClick={onBackToInbox}
                className="font-label text-label-md underline cursor-pointer"
              >
                回到收件箱
              </button>
            </div>
          </div>
        )}

        <section
          aria-label="邮件撰写纸面"
          className="bg-light-surface-container-lowest rounded-none sm:rounded-2xl sm:border sm:border-light-outline-variant/35 px-3.5 py-2.5 sm:px-7 sm:py-5 shadow-none sm:shadow-[0_12px_36px_-8px_rgba(35,25,20,0.06)] flex flex-col gap-2.5 sm:gap-4 flex-1 min-h-0 overflow-hidden"
        >
          {/* Unified scrollable flow on mobile (< sm) to prevent clipping signature; desktop keeps independent body scroll */}
          <div className="flex-1 min-h-0 overflow-y-auto sm:overflow-hidden flex flex-col gap-2.5 sm:gap-4 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] sm:pb-0 linen-scroll">
          {/* Envelope Metadata: To, Cc/Bcc, From */}
          <div className="shrink-0 flex flex-col gap-1.5 relative z-30">
            {/* Mobile Collapsed Envelope Summary Row (< sm, 38px) */}
            {isMobileEnvelopeCollapsed && (
              <button
                type="button"
                onClick={() => setMobileEnvelopeCollapsed(false)}
                className="linen-touch-compact flex sm:hidden items-center justify-between gap-2 min-h-[38px] py-1 text-left w-full rounded-lg active:bg-light-surface-container-low/75 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="font-label text-label-md text-light-on-surface-variant w-11 shrink-0">
                    收件人
                  </span>
                  <span className="font-body text-[13.5px] text-light-on-surface truncate">
                    {mobileEnvelopeSummary}
                  </span>
                </div>
                <span className="inline-flex items-center gap-0.5 font-label text-[12px] text-light-primary shrink-0 whitespace-nowrap">
                  <span>展开</span>
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    expand_more
                  </span>
                </span>
              </button>
            )}

            <div className={isMobileEnvelopeCollapsed ? 'hidden sm:flex flex-col gap-1.5' : 'flex flex-col gap-1.5'}>
              {/* To Row */}
              <div className="relative flex items-start justify-between gap-2 sm:gap-gutter-md py-0.5 min-h-[36px]">
                <div className="flex items-start gap-2 sm:gap-gutter-sm flex-1 min-w-0">
                  <span className="font-label text-label-md text-light-on-surface-variant w-11 sm:w-12 shrink-0 pt-1.5">
                    收件人
                  </span>
                  <RecipientAutocompleteInput
                    values={recipients}
                    onChange={(next) => {
                      setRecipients(next);
                      setSaveStatus('草稿已自动保存 · 刚刚');
                    }}
                    inputValue={recipientInput}
                    onInputValueChange={setRecipientInput}
                    contacts={contacts}
                    ariaLabel="添加收件人邮箱"
                    placeholder="输入姓名、拼音或邮箱..."
                    fullWidthDropdown={true}
                  />
                </div>

                <div className="flex items-center gap-0.5 shrink-0 mt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowCc((s) => !s)}
                    className="linen-touch-compact inline-flex items-center min-h-[30px] sm:min-h-[32px] font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface px-2 sm:px-2.5 py-1 rounded-lg hover:bg-light-surface-container-low transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <span className="sm:hidden">抄送</span>
                    <span className="hidden sm:inline">抄送 / 密送</span>
                  </button>
                  {canCollapseMobileEnvelope && (
                    <button
                      type="button"
                      onClick={() => setMobileEnvelopeCollapsed(true)}
                      aria-label="收起收件人详情"
                      title="收起收件人详情"
                      className="linen-touch-compact sm:hidden inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors cursor-pointer shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        expand_less
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Cc Row */}
              {showCc && (
                <div className="relative flex items-start gap-2 sm:gap-gutter-sm py-0.5 min-h-[36px]">
                  <span className="font-label text-label-md text-light-on-surface-variant w-11 sm:w-12 shrink-0 pt-1.5">
                    抄送
                  </span>
                  <RecipientAutocompleteInput
                    values={ccList}
                    onChange={(next) => {
                      setCcList(next);
                      setSaveStatus('草稿已自动保存 · 刚刚');
                    }}
                    inputValue={ccInput}
                    onInputValueChange={setCcInput}
                    contacts={contacts}
                    ariaLabel="抄送邮箱"
                    placeholder="输入姓名、拼音或邮箱..."
                    fullWidthDropdown={true}
                  />
                </div>
              )}

              {/* From Row */}
              <div className="flex items-center gap-2 sm:gap-gutter-md py-0.5 min-h-[32px] min-w-0">
                <label
                  htmlFor="compose-from-account"
                  className="font-label text-label-md text-light-on-surface-variant w-11 sm:w-12 shrink-0"
                >
                  发件人
                </label>
                {accounts.length > 1 ? (
                  <select
                    id="compose-from-account"
                    aria-label="选择发件邮箱"
                    value={selectedSenderAccountId}
                    onChange={(e) => setSelectedSenderAccountId(e.target.value)}
                    className="linen-touch-compact h-8 sm:h-auto sm:min-h-[34px] min-w-0 flex-1 sm:flex-none max-w-full truncate bg-light-surface-container-low hover:bg-light-surface-container rounded-lg px-2.5 py-0.5 sm:py-1 font-body text-body-md text-light-on-surface border-0 focus:ring-1 focus:ring-light-primary focus:outline-none cursor-pointer"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {profile.name} &lt;{acc.email}&gt;
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="font-body text-body-md text-light-on-surface truncate min-w-0 flex-1">
                    {profile.name} &lt;{senderEmail}&gt;
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 h-px bg-light-surface-container-high" aria-hidden="true" />

          {/* Editorial Subject Line */}
          <div className="shrink-0">
            <label htmlFor="compose-subject" className="sr-only">
              邮件主题
            </label>
            <input
              id="compose-subject"
              type="text"
              value={subject}
              onFocus={() => {
                if (canCollapseMobileEnvelope) {
                  setMobileEnvelopeCollapsed(true);
                }
              }}
              onChange={(e) => {
                setSubject(e.target.value);
                subjectAutoFilledRef.current = e.target.value.trim().length === 0;
                setSaveStatus('草稿已自动保存 · 刚刚');
              }}
              placeholder="填写邮件主题..."
              className="w-full bg-transparent border-0 p-0 font-title font-semibold sm:font-headline sm:font-normal text-[17px] sm:text-headline-lg text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none"
            />
          </div>

          {/* Minimalist Inline Formatting Strip */}
          <div className="shrink-0 flex flex-col gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleInlineImagePick}
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleFilePick}
            />

            {/* Mobile Single-Row Compact Toolbar (< sm, 40px) */}
            <div className="flex sm:hidden items-center gap-1 overflow-x-auto linen-scroll-x bg-light-surface-container-low/80 rounded-xl px-2 py-1 min-h-[40px]">
              <button
                type="button"
                onClick={handleAddAttachmentClick}
                className="linen-touch-compact inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-light-surface-container-lowest text-light-on-surface ring-1 ring-light-outline-variant/35 font-label text-[12px] cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                  attach_file
                </span>
                <span>附件</span>
                {attachments.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-light-primary">
                    {attachments.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-label="插入图片"
                onMouseDown={(e) => {
                  e.preventDefault();
                  captureSelectionIfInsideEditor();
                }}
                onClick={() => imageInputRef.current?.click()}
                className="linen-touch-compact inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-light-surface-container-lowest text-light-on-surface ring-1 ring-light-outline-variant/35 font-label text-[12px] cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] text-light-on-surface-variant" aria-hidden="true">
                  image
                </span>
                <span>插图</span>
              </button>

              <button
                type="button"
                onClick={handlePolish}
                disabled={polishing}
                className="linen-touch-compact inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#E6F5F2] text-light-secondary border border-light-secondary/20 font-label text-[12px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  auto_awesome
                </span>
                <span>{polishing ? '美化中...' : '美化'}</span>
              </button>

              {originalDraftBeforePolish !== null && (
                <button
                  type="button"
                  onClick={handleUndoPolish}
                  className="linen-touch-compact h-8 px-2 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container font-label text-[12px] cursor-pointer whitespace-nowrap shrink-0"
                >
                  还原
                </button>
              )}

              {selectedImageCid && (
                <button
                  type="button"
                  onClick={() => removeInlineImageByCid(selectedImageCid)}
                  className="linen-touch-compact inline-flex items-center gap-0.5 h-8 px-2 rounded-lg bg-light-error-container text-light-on-error-container font-label text-[11.5px] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    delete_outline
                  </span>
                  <span>删图</span>
                </button>
              )}

              <span className="h-4 w-px bg-light-outline-variant/50 mx-0.5 shrink-0" aria-hidden="true" />

              <button
                type="button"
                aria-label="加粗"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('bold')}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  format_bold
                </span>
              </button>
              <button
                type="button"
                aria-label="斜体"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('italic')}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  format_italic
                </span>
              </button>
              <button
                type="button"
                aria-label="项目列表"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('list')}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  format_list_bulleted
                </span>
              </button>
              <button
                type="button"
                aria-label="引用块"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('quote')}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  format_quote
                </span>
              </button>
              <button
                type="button"
                aria-label="插入链接"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('link')}
                className={`linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0 ${
                  linkBarOpen
                    ? 'bg-light-primary/15 text-light-primary'
                    : 'text-light-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  link
                </span>
              </button>
              <button
                type="button"
                aria-label="清除格式"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleFormat('clear')}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  format_clear
                </span>
              </button>
              <button
                type="button"
                aria-label="存为草稿"
                title="存为草稿"
                onClick={handleManualSaveDraft}
                className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  save
                </span>
              </button>
              <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums px-1.5 shrink-0 whitespace-nowrap">
                {charCount} 字
              </span>
            </div>

            {/* Desktop Full Formatting Toolbar (>= sm) */}
            <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-low/85 border border-light-outline-variant/25 rounded-xl px-2.5 py-1.5">
              <div className="flex items-center justify-start gap-gutter-xs min-w-0">
                <div className="flex items-center gap-gutter-xs overflow-x-auto linen-scroll-x min-w-0">
                  <button
                    type="button"
                    aria-label="加粗"
                    title="加粗 (Ctrl+B)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('bold')}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      format_bold
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="斜体"
                    title="斜体 (Ctrl+I)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('italic')}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      format_italic
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="项目列表"
                    title="项目列表"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('list')}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      format_list_bulleted
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="引用块"
                    title="引用块"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('quote')}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      format_quote
                    </span>
                  </button>
                  <span className="h-4 w-px bg-light-outline-variant/50 mx-gutter-xs shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    aria-label="插入链接"
                    title="插入链接"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('link')}
                    className={`linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors duration-state-change cursor-pointer shrink-0 ${
                      linkBarOpen
                        ? 'bg-light-primary/15 text-light-primary'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      link
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="插入图片"
                    title="插入图片（支持 Ctrl+V 直接粘贴截图）"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      captureSelectionIfInsideEditor();
                    }}
                    onClick={() => imageInputRef.current?.click()}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      image
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="清除格式"
                    title="清除格式"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleFormat('clear')}
                    className="linen-touch-compact w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      format_clear
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddAttachmentClick}
                  className="inline-flex items-center gap-gutter-xs px-3 py-1 rounded-lg bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant/40 hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">
                    attach_file
                  </span>
                  <span>添加附件</span>
                  {attachments.length > 0 && (
                    <span className="font-mono text-mono-sm tabular-nums text-light-primary">
                      {attachments.length}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-gutter-sm">
                {selectedImageCid && (
                  <button
                    type="button"
                    onClick={() => removeInlineImageByCid(selectedImageCid)}
                    className="linen-touch-compact inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-error-container text-light-on-error-container hover:opacity-90 font-label text-label-sm transition-opacity cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      delete_outline
                    </span>
                    <span>移除选中图片</span>
                  </button>
                )}
                {polishModel && (
                  <span className="font-label text-label-sm text-light-secondary">
                    已润色 · {polishModel}
                  </span>
                )}
                {originalDraftBeforePolish !== null && (
                  <button
                    type="button"
                    onClick={handleUndoPolish}
                    className="linen-touch-compact px-2.5 py-1 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change cursor-pointer whitespace-nowrap shrink-0"
                  >
                    还原原文
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePolish}
                  disabled={polishing}
                  className="linen-touch-compact inline-flex items-center gap-gutter-xs px-3 py-1 rounded-lg bg-light-secondary-container text-light-on-secondary-container hover:opacity-90 font-label text-label-md transition-opacity duration-state-change cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{polishing ? '正在美化...' : 'AI 一键美化'}</span>
                </button>
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums px-1.5 whitespace-nowrap">
                  {charCount} 字
                  {activeInlineCount > 0 ? ` · ${activeInlineCount} 图` : ''}
                </span>
              </div>
            </div>

            {/* Inline Safe Link Input Bar */}
            {linkBarOpen && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2 rounded-xl bg-light-surface-container-low/90 border border-light-outline-variant/45">
                <input
                  type="url"
                  value={linkUrlInput}
                  onChange={(e) => {
                    setLinkUrlInput(e.target.value);
                    if (linkError) setLinkError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmInsertLink();
                    } else if (e.key === 'Escape') {
                      setLinkBarOpen(false);
                    }
                  }}
                  placeholder="输入链接地址（如 https://example.com）"
                  autoFocus
                  className="flex-1 min-w-0 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/40 px-2.5 py-1.5 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
                <input
                  type="text"
                  value={linkLabelInput}
                  onChange={(e) => setLinkLabelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmInsertLink();
                    } else if (e.key === 'Escape') {
                      setLinkBarOpen(false);
                    }
                  }}
                  placeholder="显示文字（可选）"
                  className="sm:w-44 min-w-0 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/40 px-2.5 py-1.5 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleConfirmInsertLink}
                    className="linen-touch-compact min-h-[34px] px-3 py-1 rounded-xl bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container transition-colors cursor-pointer whitespace-nowrap"
                  >
                    插入链接
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkBarOpen(false);
                      setLinkError(null);
                    }}
                    className="linen-touch-compact min-h-[34px] px-2.5 py-1 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    取消
                  </button>
                </div>
                {linkError && (
                  <p className="w-full sm:w-auto font-label text-label-sm text-light-error">
                    {linkError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Spacious Writing Canvas + Separated Stationery Signature Block */}
          <div className="shrink-0 sm:shrink sm:flex-1 sm:min-h-0 flex flex-col gap-3 sm:overflow-hidden">
            <div className="relative min-h-[150px] sm:flex-1 sm:min-h-[140px] flex flex-col sm:overflow-hidden">
              {isEditorEmpty && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-x-0 top-0 font-body text-body-lg text-light-on-surface-variant/75 leading-relaxed"
                >
                  {isMobileNative
                    ? '从这里开始书写，可点击上方插图按钮插入相册照片…'
                    : '从这里开始书写，支持 Ctrl+V 直接粘贴截图…'}
                </div>
              )}
              <div
                ref={editorRef}
                id="compose-body"
                role="textbox"
                aria-multiline="true"
                aria-label="邮件正文"
                contentEditable
                suppressContentEditableWarning
                onFocus={() => {
                  if (canCollapseMobileEnvelope) {
                    setMobileEnvelopeCollapsed(true);
                  }
                }}
                onInput={() => syncFromEditorDom(true)}
                onPaste={handleEditorPaste}
                onKeyDown={handleEditorKeyDown}
                onClick={handleEditorClick}
                onBlur={captureSelectionIfInsideEditor}
                className="linen-compose-editor w-full min-h-[150px] sm:min-h-[140px] sm:flex-1 sm:overflow-y-auto linen-scroll pr-2 bg-transparent border-0 p-0 font-body text-body-lg text-light-on-surface focus:outline-none leading-relaxed break-words"
              />
            </div>

            {/* Visually Separated Signature Zone — flows inside mobile scroll so it is never clipped */}
            <div className="shrink-0 pt-2.5 pb-1 sm:pb-0 border-t border-dashed border-light-outline-variant/65">
              {includeSignature ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-light-on-surface-variant/80 select-none min-w-0">
                      <span
                        className="material-symbols-outlined text-[14px]! text-light-primary/75 shrink-0"
                        aria-hidden="true"
                      >
                        draw
                      </span>
                      <span className="font-label text-[11px] tracking-[0.06em] truncate">
                        落款签名<span className="hidden sm:inline">（发信时将自动与正文分隔）</span>
                      </span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded-md font-label text-[10.5px] leading-none ${
                          signatureDirty
                            ? 'bg-light-surface-container text-light-on-surface-variant'
                            : signatureIsAccountOverride
                            ? 'bg-light-secondary-container/80 text-light-on-secondary-container font-medium'
                            : 'bg-light-surface-container-low text-light-on-surface-variant'
                        }`}
                      >
                        {signatureDirty
                          ? '已微调'
                          : signatureIsAccountOverride
                          ? '专属签名'
                          : '默认签名'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingSignature((prev) => !prev)}
                        className="linen-touch-compact min-h-[28px] sm:min-h-[30px] px-2.5 py-0.5 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {editingSignature ? '完成' : '编辑'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSignatureDirty(true);
                          setIncludeSignature(false);
                          setEditingSignature(false);
                        }}
                        className="linen-touch-compact min-h-[28px] sm:min-h-[30px] px-2.5 py-0.5 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="hidden sm:inline">本次</span>隐藏
                      </button>
                    </div>
                  </div>

                  {editingSignature ? (
                    <div className="flex flex-col gap-1">
                      <textarea
                        rows={3}
                        aria-label="编辑本次落款签名"
                        value={signatureText}
                        onChange={(e) => {
                          setSignatureDirty(true);
                          setSignatureText(e.target.value);
                        }}
                        placeholder="例如：&#10;**林墨** · *产品设计*&#10;---&#10;[官网](https://example.com)"
                        className="w-full rounded-xl bg-light-surface-container-low/75 border border-light-outline-variant/35 border-l-[3px] border-l-light-primary/60 px-3.5 py-2.5 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:ring-1 focus:ring-light-primary focus:outline-none resize-none leading-relaxed"
                      />
                      <span className="font-body text-[11px] text-light-on-surface-variant/75 px-0.5">
                        支持 **加粗**、*斜体*、[文字](链接)、--- 分割线
                      </span>
                    </div>
                  ) : (
                    <div
                      onClick={(e) => {
                        if ((e.target as HTMLElement | null)?.closest('a')) return;
                        setEditingSignature(true);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEditingSignature(true);
                        }
                      }}
                      title="点击修改本次发信签名"
                      className="rounded-xl bg-light-surface-container-low/55 border border-light-outline-variant/25 border-l-[3px] border-l-light-primary/50 px-3.5 py-2.5 max-h-28 overflow-y-auto linen-scroll font-body text-body-sm text-light-on-surface-variant leading-relaxed hover:bg-light-surface-container-low/80 transition-colors cursor-pointer"
                    >
                      {signatureText.trim() ? (
                        renderSignatureToReactNodes(signatureText)
                      ) : (
                        <span className="italic text-light-on-surface-variant/70">
                          点击填写本次发信的落款签名…
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSignatureDirty(true);
                    setIncludeSignature(true);
                    if (!signatureText.trim()) {
                      setEditingSignature(true);
                    }
                  }}
                  className="linen-touch-compact min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-light-on-surface-variant/80 hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]! shrink-0" aria-hidden="true">
                    draw
                  </span>
                  <span>+ 附加落款签名</span>
                </button>
              )}
            </div>
          </div>

          {/* Attached File Strip */}
          {attachments.length > 0 && (
            <div className="shrink-0 sm:max-h-24 sm:overflow-y-auto linen-scroll flex flex-wrap items-center gap-gutter-sm pb-1 sm:pb-0">
              {attachments.map((att, index) => (
                <div
                  key={`${att.name}-${index}`}
                  className="inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low text-light-on-surface"
                >
                  <span
                    className="material-symbols-outlined text-title-lg text-light-primary"
                    aria-hidden="true"
                  >
                    description
                  </span>
                  <div className="flex flex-col">
                    <span className="font-label text-label-md text-light-on-surface">
                      {att.name}
                    </span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      {att.size}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="移除附件"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, idx) => idx !== index))
                    }
                    className="linen-touch-compact ml-gutter-sm w-7 h-7 sm:w-6 sm:h-6 rounded-full sm:rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      close
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
          </div>

          {/* Bottom Action & Schedule Bar (Desktop >= sm only; mobile uses single top bar) */}
          <div className="hidden sm:flex shrink-0 border-t border-light-outline-variant/30 pt-2.5 flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <button
                type="button"
                onClick={handleAddAttachmentClick}
                className="inline-flex items-center justify-center gap-gutter-xs px-3.5 py-2 rounded-lg bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">
                  attach_file
                </span>
                <span className="font-label text-label-md">
                  {attachments.length > 0 ? `添加附件 (${attachments.length})` : '添加附件'}
                </span>
              </button>
              {!isMobileNative && (
                <span className="hidden md:inline font-label text-label-sm text-light-on-surface-variant truncate">
                  支持从外部直接拖入文件，自动添加文件名到主题
                </span>
              )}
            </div>

            <div className="relative flex items-center justify-end gap-gutter-sm w-auto">
              <div className="flex items-center gap-gutter-sm">
                <button
                  type="button"
                  onClick={handleManualSaveDraft}
                  className="linen-touch-compact inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="font-label text-label-md">存为草稿</span>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleOpen((o) => !o)}
                  className="linen-touch-compact inline-flex items-center justify-center gap-gutter-xs min-h-[40px] px-4 py-2 rounded-xl bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    schedule_send
                  </span>
                  <span className="font-label text-label-md">定时发送</span>
                </button>
              </div>

              <button
                type="button"
                disabled={sendingNow || Boolean(sentBannerInfo?.pendingUndo)}
                onClick={handleSend}
                className="linen-touch-compact inline-flex items-center justify-center gap-gutter-sm min-h-[40px] px-5 py-2 rounded-xl bg-light-primary text-light-on-primary transition-colors duration-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  send
                </span>
                <span className="font-label text-label-md">
                  {sendingNow
                    ? '发送中...'
                    : sentBannerInfo?.pendingUndo
                    ? '等待发送...'
                    : '发送邮件'}
                </span>
              </button>

              {/* Desktop Schedule Popover */}
              {scheduleOpen && (
                <div className="absolute right-0 bottom-12 w-64 bg-light-surface-container-lowest rounded-xl p-gutter-sm shadow-[0_16px_40px_-8px_rgba(35,25,20,0.16)] ring-1 ring-light-outline-variant/40 flex flex-col gap-gutter-xs z-30">
                  <span className="px-gutter-sm py-gutter-xs font-label text-label-md text-light-on-surface-variant">
                    选择发送时间
                  </span>
                  {scheduleOptions.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => handleScheduleOption(opt.label, opt.getDate())}
                      className="text-left px-gutter-sm py-gutter-sm rounded-md hover:bg-light-surface-container-low font-body text-body-md text-light-on-surface flex items-center justify-between cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                        {opt.time}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
