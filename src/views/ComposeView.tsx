import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RecipientAutocompleteInput } from '../components/RecipientAutocompleteInput';
import { formatBytes, mailService } from '../services/mailService';
import {
  ComposePrefill,
  ConnectedAccount,
  ContactItem,
  DraftItem,
  EmailAttachment,
  LlmProfile,
  ScheduledEmailItem,
  UserProfile,
} from '../types/mail';
import { polishEmailDraftWithAi } from '../utils/aiClient';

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
  onSentSuccess?: (info: { recipientCount: number; scheduledLabel?: string }) => void;
  onSendEmail: (payload: {
    accountId?: string;
    recipients: string[];
    cc: string;
    subject: string;
    body: string;
    attachments: EmailAttachment[];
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
  const [signatureText, setSignatureText] = useState(profile.signature || '');
  const [includeSignature, setIncludeSignature] = useState(
    Boolean(profile.signature && profile.signature.trim().length > 0)
  );
  const [editingSignature, setEditingSignature] = useState(false);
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

  const [polishing, setPolishing] = useState(false);
  const [polishModel, setPolishModel] = useState<string | null>(null);
  const [originalDraftBeforePolish, setOriginalDraftBeforePolish] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const isMobileNative = mailService.isMobileNative();

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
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
    attachments: EmailAttachment[];
  } | null>(null);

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
  const onDeleteDraftRef = useRef(onDeleteDraft);
  onDeleteDraftRef.current = onDeleteDraft;

  // When opening a reply with a quoted original message, place the cursor cleanly at the top
  // (index 0 for fresh reply, or right at the end of carried-over quick-reply draft above the quote)
  useEffect(() => {
    const initialBody = prefill?.body;
    if (!initialBody) return;
    const quoteIdx = initialBody.indexOf('\n\n---------- ');
    if (quoteIdx < 0) return;
    const hasPrefilledRecipients = Boolean(prefill?.recipients && prefill.recipients.length > 0);
    const frame = window.requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (!el) return;
      if (hasPrefilledRecipients) {
        el.focus();
      }
      el.setSelectionRange(quoteIdx, quoteIdx);
      el.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Clean up timers on unmount (flush pending send if user navigates away)
  useEffect(() => {
    return () => {
      if (pendingCountdownRef.current) window.clearInterval(pendingCountdownRef.current);
      if (pendingSendTimerRef.current) {
        window.clearTimeout(pendingSendTimerRef.current);
        if (pendingPayloadRef.current) {
          const payload = pendingPayloadRef.current;
          pendingPayloadRef.current = null;
          const pendingDraftId = draftIdRef.current;
          void onSendEmail(payload).then((res) => {
            if (res.ok) {
              void onDeleteDraftRef.current?.(pendingDraftId);
            }
          });
        }
      }
    };
  }, [onSendEmail]);

  const charCount = body.replace(/\s+/g, '').length;

  const resolveFinalCcString = () => {
    const extra = ccInput.trim();
    const list =
      extra && !ccList.some((c) => c.toLowerCase() === extra.toLowerCase())
        ? [...ccList, extra]
        : ccList;
    return list.join(', ');
  };

  const handleFormat = (type: 'bold' | 'italic' | 'list' | 'quote' | 'link') => {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = body.slice(start, end);

    let replacement = '';
    if (type === 'bold') replacement = `**${selected || '重点内容'}**`;
    if (type === 'italic') replacement = `*${selected || '斜体文字'}*`;
    if (type === 'list') replacement = `\n- ${selected || '列表项'}`;
    if (type === 'quote') replacement = `\n> ${selected || '引用内容'}`;
    if (type === 'link') replacement = `[${selected || '链接文字'}](https://linenmail.cn)`;

    const next = body.slice(0, start) + replacement + body.slice(end);
    setBody(next);
    setSaveStatus('草稿已自动保存 · 刚刚');
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + replacement.length, start + replacement.length);
    }, 0);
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
    if (!body.trim() || polishing) return;
    const snapshot = body;
    setSendError(null);
    setPolishing(true);
    try {
      const res = await polishEmailDraftWithAi(snapshot, activeLlm);
      if (originalDraftBeforePolish === null) {
        setOriginalDraftBeforePolish(snapshot);
      }
      setBody(res.text);
      setPolishModel(res.model);
      setSaveStatus('AI 润色完成 · 草稿已更新');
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
      setBody(originalDraftBeforePolish);
      setOriginalDraftBeforePolish(null);
    }
    setPolishModel(null);
  };

  const dispatchRealSend = async (payload: {
    accountId?: string;
    recipients: string[];
    cc: string;
    subject: string;
    body: string;
    attachments: EmailAttachment[];
  }) => {
    setSendingNow(true);
    setSendError(null);
    const res = await onSendEmail(payload);
    setSendingNow(false);
    if (!res.ok) {
      setSendError(res.error || '邮件发送失败，请检查 SMTP 账户配置');
      setSentBannerInfo(null);
      setSaveStatus('发送失败，内容已保留在草稿中');
    } else {
      void onDeleteDraft?.(draftId);
      if (onSentSuccess) {
        onSentSuccess({ recipientCount: payload.recipients.length });
      } else {
        onBackToInbox();
      }
    }
  };

  const composeOutgoingBody = useCallback(() => {
    const trimmedBody = body.trimEnd();
    const trimmedSig = signatureText.trim();
    if (!includeSignature || !trimmedSig) {
      return body;
    }
    if (trimmedBody.endsWith(trimmedSig)) {
      return trimmedBody;
    }
    return trimmedBody ? `${trimmedBody}\n\n--\n${trimmedSig}` : `--\n${trimmedSig}`;
  }, [body, includeSignature, signatureText]);

  const handleSend = () => {
    const finalRecipients =
      recipientInput.trim() && !recipients.includes(recipientInput.trim())
        ? [...recipients, recipientInput.trim()]
        : recipients;

    if (finalRecipients.length === 0) {
      setSaveStatus('请至少填写一位收件人');
      return;
    }

    if (pendingSendTimerRef.current) window.clearTimeout(pendingSendTimerRef.current);
    if (pendingCountdownRef.current) window.clearInterval(pendingCountdownRef.current);

    const payload = {
      accountId: selectedSenderAccountId || undefined,
      recipients: finalRecipients,
      cc: resolveFinalCcString(),
      subject: subject.trim() || '（无主题）',
      body: composeOutgoingBody(),
      attachments,
    };
    setSendError(null);

    const delaySec = profile.undoSeconds || 5;
    pendingPayloadRef.current = payload;
    setSentBannerInfo({
      count: finalRecipients.length,
      pendingUndo: true,
      secondsLeft: delaySec,
    });
    setSaveStatus(`发信缓冲中（${delaySec} 秒内可随时撤回）`);

    pendingCountdownRef.current = window.setInterval(() => {
      setSentBannerInfo((prev) => {
        if (!prev || !prev.pendingUndo) return prev;
        const next = Math.max(0, prev.secondsLeft - 1);
        return { ...prev, secondsLeft: next };
      });
    }, 1000);

    pendingSendTimerRef.current = window.setTimeout(() => {
      if (pendingCountdownRef.current) window.clearInterval(pendingCountdownRef.current);
      pendingSendTimerRef.current = null;
      const toSend = pendingPayloadRef.current;
      pendingPayloadRef.current = null;
      if (toSend) {
        void dispatchRealSend(toSend);
      }
    }, delaySec * 1000);
  };

  const handleUndoPendingSend = () => {
    if (pendingSendTimerRef.current) {
      window.clearTimeout(pendingSendTimerRef.current);
      pendingSendTimerRef.current = null;
    }
    if (pendingCountdownRef.current) {
      window.clearInterval(pendingCountdownRef.current);
      pendingCountdownRef.current = null;
    }
    pendingPayloadRef.current = null;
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
    await onSaveDraft({
      id: draftId,
      recipients: finalRecipients,
      cc: finalCc,
      subject,
      body,
      attachments,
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
    await onScheduleEmail({
      id: `sched-${Date.now()}`,
      accountId: selectedSenderAccountId || null,
      recipients: finalRecipients,
      cc: resolveFinalCcString(),
      subject: subject.trim() || '（无主题）',
      body: composeOutgoingBody(),
      attachments,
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
    handleUndoPendingSend();
    void onDeleteDraft?.(draftId);
    setRecipients([]);
    setRecipientInput('');
    setCcList([]);
    setCcInput('');
    setSubject('');
    subjectAutoFilledRef.current = true;
    setBody('');
    setAttachments([]);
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
      className="relative h-full w-full overflow-hidden bg-light-surface flex flex-col px-3 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-4 gap-2.5 sm:gap-4"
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
      <header className="shrink-0 w-full bg-light-surface-container-lowest rounded-xl px-3 sm:px-6 py-2 sm:py-3 shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)] flex items-center justify-between gap-2 sm:gap-4 z-20">
        <div className="flex items-center gap-2 sm:gap-gutter-md min-w-0">
          <button
            type="button"
            onClick={onBackToInbox}
            className="inline-flex items-center gap-gutter-xs min-h-[40px] px-3 sm:px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              arrow_back
            </span>
            <span className="hidden sm:inline">返回收件箱</span>
            <span className="sm:hidden">返回</span>
          </button>

          <span className="h-5 w-px bg-light-outline-variant/50 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="w-2 h-2 rounded-full bg-light-secondary shrink-0" aria-hidden="true" />
            <span className="font-label text-label-md text-light-on-surface-variant truncate">
              {saveStatus}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={handleDiscard}
            aria-label="丢弃草稿"
            title="丢弃草稿"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant transition-colors duration-state-change hover:bg-light-error-container hover:text-light-on-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              delete_outline
            </span>
          </button>
        </div>
      </header>

      {/* Focused Single-Column Stationery Sheet */}
      <main className="w-full max-w-5xl mx-auto flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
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
              <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                {sentBannerInfo.pendingUndo ? 'schedule_send' : 'check_circle'}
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
          className="bg-light-surface-container-lowest rounded-xl px-3.5 py-3.5 sm:px-7 sm:py-5 shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-2.5 sm:gap-4 flex-1 min-h-0 overflow-hidden"
        >
          {/* Envelope Metadata: To, Cc/Bcc, From */}
          <div className="shrink-0 flex flex-col gap-1.5 relative z-30">
            {/* To Row */}
            <div className="flex items-center justify-between gap-2 sm:gap-gutter-md py-0.5 min-h-[36px]">
              <div className="flex items-center gap-2 sm:gap-gutter-sm flex-1 min-w-0">
                <span className="font-label text-label-md text-light-on-surface-variant w-11 sm:w-12 shrink-0">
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
                />
              </div>

              <button
                type="button"
                onClick={() => setShowCc((s) => !s)}
                className="linen-touch-compact inline-flex items-center min-h-[32px] font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface px-2 sm:px-gutter-sm py-1 rounded-full hover:bg-light-surface-container-low transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer"
              >
                抄送 / 密送
              </button>
            </div>

            {/* Optional Cc Row */}
            {showCc && (
              <div className="flex items-center gap-2 sm:gap-gutter-sm py-0.5 min-h-[36px]">
                <span className="font-label text-label-md text-light-on-surface-variant w-11 sm:w-12 shrink-0">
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
                  className="linen-touch-compact min-h-[34px] min-w-0 flex-1 sm:flex-none max-w-full truncate bg-light-surface-container-low hover:bg-light-surface-container rounded-lg px-2.5 py-1 font-body text-body-md text-light-on-surface border-0 focus:ring-1 focus:ring-light-primary focus:outline-none cursor-pointer"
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
              onChange={(e) => {
                setSubject(e.target.value);
                subjectAutoFilledRef.current = e.target.value.trim().length === 0;
                setSaveStatus('草稿已自动保存 · 刚刚');
              }}
              placeholder="填写邮件主题..."
              className="w-full bg-transparent border-0 p-0 font-headline text-title-lg sm:text-headline-lg text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none"
            />
          </div>

          {/* Minimalist Inline Formatting Strip */}
          <div className="shrink-0 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 bg-light-surface-container-low rounded-2xl sm:rounded-full px-2.5 py-2 sm:px-3 sm:py-1.5">
            <div className="flex items-center justify-between sm:justify-start gap-1 sm:gap-gutter-xs min-w-0">
              <div className="flex items-center gap-0.5 sm:gap-gutter-xs">
                <button
                  type="button"
                  aria-label="加粗"
                  onClick={() => handleFormat('bold')}
                  className="linen-touch-compact w-9 h-9 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    format_bold
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="斜体"
                  onClick={() => handleFormat('italic')}
                  className="linen-touch-compact w-9 h-9 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    format_italic
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="项目列表"
                  onClick={() => handleFormat('list')}
                  className="linen-touch-compact w-9 h-9 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    format_list_bulleted
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="引用块"
                  onClick={() => handleFormat('quote')}
                  className="linen-touch-compact w-9 h-9 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    format_quote
                  </span>
                </button>
                <span className="h-4 w-px bg-light-outline-variant/50 mx-1 sm:mx-gutter-xs" aria-hidden="true" />
                <button
                  type="button"
                  aria-label="插入链接"
                  onClick={() => handleFormat('link')}
                  className="linen-touch-compact w-9 h-9 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    link
                  </span>
                </button>
              </div>

              <span className="sm:hidden font-mono text-mono-sm text-light-on-surface-variant tabular-nums px-1.5 shrink-0 whitespace-nowrap">
                {charCount} 字
              </span>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFilePick}
              />
              <button
                type="button"
                onClick={handleAddAttachmentClick}
                className="hidden sm:inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-lowest text-light-on-surface ring-1 ring-light-outline-variant/40 hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer whitespace-nowrap shrink-0"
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

            <div className="flex flex-wrap items-center gap-2 sm:gap-gutter-sm">
              <button
                type="button"
                onClick={handleAddAttachmentClick}
                className="linen-touch-compact sm:hidden inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-full bg-light-surface-container-lowest text-light-on-surface ring-1 ring-light-outline-variant/40 hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer whitespace-nowrap shrink-0"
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
              {polishModel && (
                <span className="font-label text-label-sm text-light-secondary truncate max-w-[140px] sm:max-w-none">
                  已润色 · {polishModel}
                </span>
              )}
              {originalDraftBeforePolish !== null && (
                <button
                  type="button"
                  onClick={handleUndoPolish}
                  className="linen-touch-compact min-h-[34px] px-2.5 sm:px-gutter-sm py-1 sm:py-gutter-xs rounded-full text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change cursor-pointer whitespace-nowrap shrink-0"
                >
                  还原原文
                </button>
              )}
              <button
                type="button"
                onClick={handlePolish}
                disabled={polishing}
                className="linen-touch-compact inline-flex items-center gap-1 sm:gap-gutter-xs min-h-[36px] sm:min-h-0 px-3 sm:px-gutter-md py-1.5 sm:py-gutter-xs rounded-full bg-light-secondary-container text-light-on-secondary-container hover:opacity-90 font-label text-label-md transition-opacity duration-state-change cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  auto_awesome
                </span>
                <span>{polishing ? '正在美化...' : 'AI 一键美化'}</span>
              </button>
              <span className="hidden sm:inline font-mono text-mono-sm text-light-on-surface-variant tabular-nums px-gutter-sm whitespace-nowrap">
                {charCount} 字
              </span>
            </div>
          </div>

          {/* Spacious Writing Canvas + Separated Stationery Signature Block */}
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            <label htmlFor="compose-body" className="sr-only">
              邮件正文
            </label>
            <textarea
              ref={bodyRef}
              id="compose-body"
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setSaveStatus('草稿已自动保存 · 刚刚');
              }}
              placeholder="从这里开始书写..."
              className="w-full min-h-[120px] flex-1 overflow-y-auto linen-scroll pr-2 bg-transparent border-0 p-0 font-body text-body-lg text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none resize-none leading-relaxed"
            />

            {/* Visually Separated Signature Zone */}
            <div className="shrink-0 pt-2.5 border-t border-dashed border-light-outline-variant/65">
              {includeSignature ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-light-on-surface-variant/80 select-none">
                      <span
                        className="material-symbols-outlined text-[14px] text-light-primary/75"
                        aria-hidden="true"
                      >
                        draw
                      </span>
                      <span className="font-label text-[11px] tracking-[0.06em]">
                        落款签名（发信时将自动与正文分隔）
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingSignature((prev) => !prev)}
                        className="linen-touch-compact min-h-[30px] px-2.5 py-0.5 rounded-full text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {editingSignature ? '完成' : '编辑'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeSignature(false);
                          setEditingSignature(false);
                        }}
                        className="linen-touch-compact min-h-[30px] px-2.5 py-0.5 rounded-full text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        本次隐藏
                      </button>
                    </div>
                  </div>

                  {editingSignature ? (
                    <textarea
                      rows={3}
                      aria-label="编辑本次落款签名"
                      value={signatureText}
                      onChange={(e) => setSignatureText(e.target.value)}
                      placeholder="例如：&#10;祝好，&#10;姓名 · 职位&#10;公司名称"
                      className="w-full rounded-xl bg-light-surface-container-low/75 border border-light-outline-variant/35 border-l-[3px] border-l-light-primary/60 px-3.5 py-2.5 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:ring-1 focus:ring-light-primary focus:outline-none resize-none leading-relaxed"
                    />
                  ) : (
                    <div
                      onClick={() => setEditingSignature(true)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEditingSignature(true);
                        }
                      }}
                      title="点击修改本次发信签名"
                      className="rounded-xl bg-light-surface-container-low/55 border border-light-outline-variant/25 border-l-[3px] border-l-light-primary/50 px-3.5 py-2.5 max-h-24 overflow-y-auto linen-scroll font-body text-body-sm text-light-on-surface-variant whitespace-pre-line leading-relaxed hover:bg-light-surface-container-low/80 transition-colors cursor-pointer"
                    >
                      {signatureText.trim() ? (
                        signatureText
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
                    setIncludeSignature(true);
                    if (!signatureText.trim()) {
                      setEditingSignature(true);
                    }
                  }}
                  className="linen-touch-compact min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-light-on-surface-variant/80 hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    draw
                  </span>
                  <span>+ 附加落款签名</span>
                </button>
              )}
            </div>
          </div>

          {/* Attached File Strip */}
          {attachments.length > 0 && (
            <div className="shrink-0 max-h-24 overflow-y-auto linen-scroll flex flex-wrap items-center gap-gutter-sm">
              {attachments.map((att, index) => (
                <div
                  key={`${att.name}-${index}`}
                  className="inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-low text-light-on-surface"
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
                    className="linen-touch-compact ml-gutter-sm w-7 h-7 sm:w-6 sm:h-6 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      close
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="shrink-0 h-px bg-light-surface-container-high" aria-hidden="true" />

          {/* Bottom Action & Schedule Bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-gutter-md">
            <div className="hidden sm:flex items-center gap-gutter-sm min-w-0">
              <button
                type="button"
                onClick={handleAddAttachmentClick}
                className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">
                  attach_file
                </span>
                <span className="font-label text-label-lg">
                  {attachments.length > 0 ? `添加附件 (${attachments.length})` : '添加附件'}
                </span>
              </button>
              {!isMobileNative && (
                <span className="hidden md:inline font-label text-label-sm text-light-on-surface-variant truncate">
                  支持从外部直接拖入文件，自动添加文件名到主题
                </span>
              )}
            </div>

            <div className="relative flex items-center justify-between sm:justify-end gap-2 sm:gap-gutter-sm w-full sm:w-auto">
              <div className="flex items-center gap-2 sm:gap-gutter-sm">
                <button
                  type="button"
                  onClick={handleManualSaveDraft}
                  className="inline-flex items-center justify-center min-h-[42px] px-3.5 sm:px-gutter-md py-2 sm:py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="font-label text-label-md sm:text-label-lg sm:hidden">存草稿</span>
                  <span className="font-label text-label-lg hidden sm:inline">存为草稿</span>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleOpen((o) => !o)}
                  className="inline-flex items-center justify-center gap-1 sm:gap-gutter-xs min-h-[42px] px-3.5 sm:px-gutter-md py-2 sm:py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    schedule_send
                  </span>
                  <span className="font-label text-label-md sm:text-label-lg sm:hidden">定时</span>
                  <span className="font-label text-label-lg hidden sm:inline">定时发送</span>
                </button>
              </div>

              <button
                type="button"
                disabled={sendingNow}
                onClick={handleSend}
                className="inline-flex items-center justify-center gap-1.5 sm:gap-gutter-sm min-h-[42px] px-4 sm:px-gutter-lg py-2 sm:py-gutter-sm rounded-full bg-light-primary text-light-on-primary transition-colors duration-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  send
                </span>
                <span className="font-label text-label-md sm:text-label-lg">
                  {sendingNow ? '发送中...' : '发送邮件'}
                </span>
              </button>

              {/* Schedule Popover */}
              {scheduleOpen && (
                <div className="absolute right-0 bottom-12 w-64 bg-light-surface-container-lowest rounded-xl p-gutter-sm shadow-[0_16px_40px_-8px_rgba(35,25,20,0.16)] ring-1 ring-light-outline-variant/40 flex flex-col gap-gutter-xs z-30">
                  <span className="px-gutter-sm py-gutter-xs font-label text-label-md text-light-on-surface-variant">
                    选择发送时间
                  </span>
                  {[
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
                  ].map((opt) => (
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
