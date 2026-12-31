import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountSwitcher } from '../components/AccountSwitcher';
import { Avatar } from '../components/Avatar';
import { EmailBodyRenderer } from '../components/EmailBodyRenderer';
import { EmailHeaderMetadataLines } from '../components/EmailHeaderDetailsPanel';
import { EmailSummaryCard, EmailSummaryErrorState } from '../components/EmailSummaryCard';
import { HighlightText } from '../components/HighlightText';
import { MailFolderStrip } from '../components/MailFolderStrip';
import { ThreadConversationReader } from '../components/ThreadConversationReader';
import { mailService } from '../services/mailService';
import {
  BatchEmailAction,
  ComposePrefill,
  ConnectedAccount,
  EmailAttachment,
  EmailItem,
  EmailSearchMatch,
  EmailSearchResult,
  EmailSummaryRecord,
  EmailTranslationRecord,
  ImapFolderItem,
  InboxFilter,
  LabelItem,
  LlmProfile,
  MailFolder,
  TranslationTargetLang,
  TranslationTargetPreference,
} from '../types/mail';
import { AccountScope, getAccountCompactLabel } from '../utils/accountScope';
import { formatEmailFullTime, formatEmailShortTime } from '../utils/dateFormat';
import {
  buildSingleSummaryDescriptor,
  buildThreadSummaryDescriptor,
  EmailSummaryError,
  getCachedEmailSummary,
  summarizeEmailUnified,
  summarizeThreadUnified,
} from '../utils/emailSummary';
import {
  buildEmailThreads,
  buildReplyThreadHeaders,
  EmailThreadGroup,
} from '../utils/emailThreading';
import { resolveDisplayEmailHeader } from '../utils/mailHeaderDisplay';
import { useMobileBackHandler } from '../utils/mobileBackHandler';
import {
  detectDefaultTargetLang,
  getCachedEmailTranslation,
  getLangLabel,
  TRANSLATION_LANG_OPTIONS,
  translateEmailUnified,
  TranslationError,
} from '../utils/aiClient';
import {
  emailBelongsToFolder,
  getCustomImapFolders,
  isEmailInTrash,
} from '../utils/folderMatching';
import {
  evaluateEmailSearchMatch,
  tokenizeSearchQuery,
} from '../utils/searchHighlight';
import {
  clampSwipeOffset,
  resolveSwipeAxis,
  shouldCommitSwipeRead,
  SwipeAxis,
  SWIPE_TRIGGER_THRESHOLD_PX,
} from '../utils/swipeReadGesture';
import {
  cleanMailText,
  getCleanEmailParagraphs,
  getCleanEmailPreview,
  isMacPlatform,
  stripHtmlToCleanParagraphs,
} from '../utils/textClean';

interface MainInboxViewProps {
  emails: EmailItem[];
  labels: LabelItem[];
  accounts: ConnectedAccount[];
  selectedAccountId: AccountScope;
  totalUnreadCount: number;
  unreadByAccountId: Record<string, number>;
  activeFolder: MailFolder;
  activeImapFolder?: ImapFolderItem | null;
  inboxUnreadCount: number;
  draftCount: number;
  trashCount?: number;
  junkCount?: number;
  imapFolders: ImapFolderItem[];
  refreshingFolders?: boolean;
  canSyncActiveFolder?: boolean;
  activeEmailId: string;
  searchQuery: string;
  onSearchChange?: (query: string) => void;
  onClearSearch?: () => void;
  onCompose?: () => void;
  tagFilter: string | null;
  activeLlm: LlmProfile | null;
  translationTargetLang?: TranslationTargetPreference;
  enableShortcuts: boolean;
  minimalReading?: boolean;
  conversationThreading?: boolean;
  onToggleConversationThreading?: (next: boolean) => void;
  onMarkEmailsRead?: (ids: string[]) => void;
  undoSeconds: number;
  userName: string;
  userEmail: string;
  syncing?: boolean;
  syncingFolder?: boolean;
  loadingOlder?: boolean;
  loadingAllOlder?: boolean;
  loadAllProgress?: {
    fetched: number;
    remaining: number | null;
    folderKey: string;
  } | null;
  remainingOlderCount?: number | null;
  hasMoreOlder?: boolean;
  lastSyncText?: string;
  syncNotice?: string | null;
  onSyncNow?: () => void;
  onSyncActiveFolder?: () => void;
  onLoadOlderEmails?: () => void;
  onLoadAllOlderEmails?: () => void;
  onStopLoadAllOlder?: () => void;
  onSelectFolder: (folder: MailFolder) => void;
  onSelectDrafts: () => void;
  onSelectImapFolder: (folder: ImapFolderItem) => void;
  onRefreshFolders?: () => void;
  onCreateFolder?: (folderName: string) => Promise<void>;
  onSyncSpecificFolder?: (folder: ImapFolderItem) => Promise<void> | void;
  onSyncSystemFolder?: (kind: 'inbox' | 'sent' | 'archive' | 'trash' | 'junk') => Promise<void> | void;
  onRenameFolder?: (folder: ImapFolderItem, newName: string) => Promise<void>;
  onDeleteFolder?: (folder: ImapFolderItem) => Promise<void>;
  onMoveEmailToFolder?: (emailId: string, targetFolderKey: string, targetLabel: string) => void;
  onDownloadAttachment: (email: EmailItem, att: EmailAttachment) => Promise<string>;
  onSelectEmail: (id: string) => void;
  onSelectTagFilter?: (tag: string | null) => void;
  onClearTagFilter: () => void;
  onToggleStar: (id: string) => void;
  onToggleRead: (id: string) => void;
  onSwipeToggleRead?: (id: string, nextUnread: boolean) => void | Promise<void>;
  onArchiveEmail: (id: string) => void;
  onDeleteEmail: (id: string) => void;
  onRestoreEmail?: (id: string) => void;
  onEmptyTrash?: () => Promise<void>;
  onMarkFolderAllRead?: (folderKey: MailFolder, folderLabel?: string) => Promise<void>;
  onBatchOperateEmails?: (
    emailIds: string[],
    action: BatchEmailAction,
    value?: string | null,
    targetLabel?: string
  ) => Promise<void>;
  onSelectAccount: (accountId: AccountScope) => void;
  onManageAccounts?: () => void;
  onChangeTag: (id: string, tag: string) => void;
  onSendQuickReply: (
    toEmail: string,
    subject: string,
    body: string,
    accountId?: string | null,
    threadHeaders?: {
      inReplyTo?: string | null;
      references?: string[];
      recipients?: string[];
      cc?: string;
    }
  ) => void;
  onReplyEmail?: (prefill: ComposePrefill) => void;
  onForwardEmail: (prefill: ComposePrefill) => void;
  onOpenAiSettings?: () => void;
  onOpenLabelSettings?: () => void;
  onFetchEmailHtml?: (emailId: string) => Promise<string | null>;
  mobileDetailOpen?: boolean;
  onOpenMobileDetail?: () => void;
  onCloseMobileDetail?: () => void;
}

const FOLDER_TITLES: Record<string, string> = {
  inbox: '收件箱',
  sent: '已发送',
  archive: '归档',
  trash: '已删除',
  junk: '垃圾邮件',
};

const FORWARD_SUBJECT_RE = /^(?:转发|Fw|Fwd)\s*[:：]/i;
const REPLY_SUBJECT_RE = /^(?:回复|Re)\s*[:：]/i;
const ANGLE_EMAIL_RE = /<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>/;
const BARE_EMAIL_RE = /^[^\s<>@,;:"'()]+@[^\s<>@,;:"'()]+\.[^\s<>@,;:"'()]+$/;

function extractEmailAddresses(raw?: string | null): string[] {
  if (!raw) return [];
  const parts = raw.split(/[,;，；\r\n]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const angleMatch = trimmed.match(ANGLE_EMAIL_RE);
    const candidate = (angleMatch ? angleMatch[1] : trimmed)
      .replace(/^["'<\s]+|["'>\s]+$/g, '')
      .trim();
    if (!candidate || !BARE_EMAIL_RE.test(candidate)) continue;
    const lower = candidate.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(candidate);
    }
  }
  return result;
}

function buildReplyTargets(
  mail: EmailItem,
  ownEmailsLower: Set<string>,
  mode: 'reply' | 'reply-all',
  isSentFolder: boolean
): { recipients: string[]; cc: string } {
  const senderAddrs = extractEmailAddresses(mail.email);
  const recipientAddrs = extractEmailAddresses(mail.recipient);
  const ccAddrs = extractEmailAddresses(mail.cc);

  const senderIsSelf =
    senderAddrs.length > 0 && senderAddrs.every((a) => ownEmailsLower.has(a.toLowerCase()));
  const treatAsSent = isSentFolder || senderIsSelf;

  const nonSelfRecipients = recipientAddrs.filter((a) => !ownEmailsLower.has(a.toLowerCase()));
  const nonSelfSenders = senderAddrs.filter((a) => !ownEmailsLower.has(a.toLowerCase()));

  let primaryRecipients: string[] = [];
  if (treatAsSent) {
    if (mode === 'reply-all') {
      primaryRecipients =
        nonSelfRecipients.length > 0
          ? [...nonSelfRecipients]
          : recipientAddrs.length > 0
          ? [recipientAddrs[0]]
          : senderAddrs.length > 0
          ? [senderAddrs[0]]
          : [];
    } else {
      const firstTarget = nonSelfRecipients[0] || recipientAddrs[0] || senderAddrs[0];
      if (firstTarget) primaryRecipients = [firstTarget];
    }
  } else {
    const firstTarget = nonSelfSenders[0] || senderAddrs[0] || nonSelfRecipients[0];
    if (firstTarget) primaryRecipients = [firstTarget];
  }

  if (mode === 'reply') {
    return { recipients: primaryRecipients, cc: '' };
  }

  const usedLower = new Set(primaryRecipients.map((a) => a.toLowerCase()));
  const ccResult: string[] = [];
  const candidatePool = [...recipientAddrs, ...ccAddrs, ...senderAddrs];
  for (const addr of candidatePool) {
    const lower = addr.toLowerCase();
    if (ownEmailsLower.has(lower) || usedLower.has(lower)) continue;
    usedLower.add(lower);
    ccResult.push(addr);
  }

  return {
    recipients: primaryRecipients,
    cc: ccResult.join(', '),
  };
}

export const MainInboxView: React.FC<MainInboxViewProps> = ({
  emails,
  labels,
  accounts,
  selectedAccountId,
  totalUnreadCount,
  unreadByAccountId,
  activeFolder,
  activeImapFolder = null,
  inboxUnreadCount,
  draftCount,
  trashCount = 0,
  junkCount = 0,
  imapFolders,
  refreshingFolders = false,
  canSyncActiveFolder = false,
  activeEmailId,
  searchQuery,
  onSearchChange,
  onClearSearch,
  onCompose,
  tagFilter,
  activeLlm,
  translationTargetLang = 'auto',
  enableShortcuts,
  conversationThreading = false,
  onToggleConversationThreading,
  onMarkEmailsRead,
  userName,
  userEmail,
  syncing = false,
  syncingFolder = false,
  loadingOlder = false,
  loadingAllOlder = false,
  loadAllProgress = null,
  remainingOlderCount = null,
  hasMoreOlder = false,
  syncNotice,
  onSyncNow,
  onSyncActiveFolder,
  onLoadOlderEmails,
  onLoadAllOlderEmails,
  onStopLoadAllOlder,
  onSelectFolder,
  onSelectDrafts,
  onSelectImapFolder,
  onRefreshFolders,
  onCreateFolder,
  onSyncSpecificFolder,
  onSyncSystemFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveEmailToFolder,
  onDownloadAttachment,
  onSelectEmail,
  onSelectTagFilter,
  onClearTagFilter,
  onToggleStar,
  onToggleRead,
  onSwipeToggleRead,
  onArchiveEmail,
  onDeleteEmail,
  onRestoreEmail,
  onEmptyTrash,
  onMarkFolderAllRead,
  onBatchOperateEmails,
  onSelectAccount,
  onManageAccounts,
  onChangeTag,
  onSendQuickReply,
  onReplyEmail,
  onForwardEmail,
  onOpenAiSettings,
  onOpenLabelSettings,
  onFetchEmailHtml,
  mobileDetailOpen = false,
  onOpenMobileDetail,
  onCloseMobileDetail,
}) => {
  const isMobileNative = mailService.isMobileNative();
  const [currentFilter, setCurrentFilter] = useState<InboxFilter>('all');
  const [quickReply, setQuickReply] = useState('');
  const [mobileQuickReplyOpen, setMobileQuickReplyOpen] = useState(false);
  const [quickReplyMode, setQuickReplyMode] = useState<'reply' | 'reply-all'>('reply');
  const [replyRecipientVisible, setReplyRecipientVisible] = useState(true);
  const [replyToast, setReplyToast] = useState<string | null>(null);
  const [readerNotice, setReaderNotice] = useState<string | null>(null);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [headerDetailsExpanded, setHeaderDetailsExpanded] = useState(false);

  const systemUnreadCounts = useMemo(() => {
    const counts: Record<'inbox' | 'sent' | 'archive' | 'trash' | 'junk', number> = {
      inbox: inboxUnreadCount,
      sent: 0,
      archive: 0,
      trash: 0,
      junk: 0,
    };
    for (const m of emails) {
      if (!m.unread) continue;
      if (emailBelongsToFolder(m, 'sent', imapFolders)) counts.sent += 1;
      else if (emailBelongsToFolder(m, 'archive', imapFolders)) counts.archive += 1;
      else if (emailBelongsToFolder(m, 'trash', imapFolders)) counts.trash += 1;
      else if (emailBelongsToFolder(m, 'junk', imapFolders)) counts.junk += 1;
    }
    const remoteSums: Record<'sent' | 'archive' | 'trash' | 'junk', number> = {
      sent: 0,
      archive: 0,
      trash: 0,
      junk: 0,
    };
    for (const f of imapFolders) {
      if (
        f.kind === 'sent' ||
        f.kind === 'archive' ||
        f.kind === 'trash' ||
        f.kind === 'junk'
      ) {
        remoteSums[f.kind] += f.unreadCount || 0;
      }
    }
    counts.sent = Math.max(counts.sent, remoteSums.sent);
    counts.archive = Math.max(counts.archive, remoteSums.archive);
    counts.trash = Math.max(counts.trash, remoteSums.trash);
    counts.junk = Math.max(counts.junk, remoteSums.junk);
    return counts;
  }, [emails, imapFolders, inboxUnreadCount]);

  const [translating, setTranslating] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [translation, setTranslation] = useState<EmailTranslationRecord | null>(null);
  const [translationFromCache, setTranslationFromCache] = useState(false);
  const [selectedTargetLang, setSelectedTargetLang] = useState<TranslationTargetLang>('zh-CN');
  const [translationError, setTranslationError] = useState<{
    message: string;
    code: 'NO_AI_KEY' | 'TRANSLATE_FAILED';
  } | null>(null);

  const [summaryLoading, setSummaryLoading] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [summaryRecord, setSummaryRecord] = useState<EmailSummaryRecord | null>(null);
  const [summaryFromCache, setSummaryFromCache] = useState(false);
  const [summaryError, setSummaryError] = useState<EmailSummaryErrorState | null>(null);
  const summaryReqSeqRef = useRef<number>(0);
  const activeSummaryKeyRef = useRef<string>('');
  const contentPanRef = useRef<HTMLDivElement | null>(null);

  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    targetId: string;
  }>({ open: false, x: 0, y: 0, targetId: '' });

  const [mobileSheetId, setMobileSheetId] = useState<string | null>(null);
  const [mobileSheetView, setMobileSheetView] = useState<'main' | 'move' | 'label'>('main');
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const swipeGestureRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    axis: SwipeAxis;
    offsetX: number;
    ready: boolean;
    hapticFired: boolean;
  } | null>(null);
  const swipeConsumedRef = useRef(false);
  const swipeConsumedTimerRef = useRef<number | null>(null);
  const swipeSettleTimerRef = useRef<number | null>(null);
  const [swipeVisual, setSwipeVisual] = useState<{
    id: string;
    offsetX: number;
    ready: boolean;
    settling: boolean;
  } | null>(null);

  const quickReplyRef = useRef<HTMLTextAreaElement>(null);
  const readerBodyRef = useRef<HTMLDivElement>(null);
  const fetchedHtmlIdsRef = useRef<Set<string>>(new Set());
  const noticeTimerRef = useRef<number | null>(null);
  const replyToastTimerRef = useRef<number | null>(null);
  const focusReplyTimerRef = useRef<number | null>(null);
  const pendingQuickReplyMailIdRef = useRef<string | null>(null);
  const [loadingHtmlEmailId, setLoadingHtmlEmailId] = useState<string | null>(null);
  const [emptyTrashConfirmOpen, setEmptyTrashConfirmOpen] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const mailListRef = useRef<HTMLUListElement>(null);
  const [showScrollTopBtn, setShowScrollTopBtn] = useState(false);
  const [renderLimit, setRenderLimit] = useState(120);
  const lastHeaderTapRef = useRef<number>(0);
  const headerSingleTapTimerRef = useRef<number | null>(null);

  const handleScrollListToTop = useCallback(() => {
    mailListRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleMobileHeaderTitleTap = useCallback(() => {
    const now = Date.now();
    const isScrolledDown = (mailListRef.current?.scrollTop ?? 0) > 40;
    if (now - lastHeaderTapRef.current < 320) {
      if (headerSingleTapTimerRef.current !== null) {
        window.clearTimeout(headerSingleTapTimerRef.current);
        headerSingleTapTimerRef.current = null;
      }
      lastHeaderTapRef.current = 0;
      handleScrollListToTop();
      return;
    }
    lastHeaderTapRef.current = now;
    if (!isScrolledDown) {
      setMobileNavOpen(true);
      return;
    }
    if (headerSingleTapTimerRef.current !== null) {
      window.clearTimeout(headerSingleTapTimerRef.current);
    }
    headerSingleTapTimerRef.current = window.setTimeout(() => {
      headerSingleTapTimerRef.current = null;
      setMobileNavOpen(true);
    }, 240);
  }, [handleScrollListToTop]);

  useEffect(() => {
    setShowScrollTopBtn(false);
    setRenderLimit(120);
    if (mailListRef.current) {
      mailListRef.current.scrollTop = 0;
    }
  }, [activeFolder, currentFilter, searchQuery, tagFilter, selectedAccountId]);

  useEffect(() => {
    return () => {
      if (headerSingleTapTimerRef.current !== null) {
        window.clearTimeout(headerSingleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const timer = window.setTimeout(() => {
      mobileSearchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [mobileSearchOpen]);

  useMobileBackHandler(mobileQuickReplyOpen, () => setMobileQuickReplyOpen(false));
  useMobileBackHandler(tagPickerOpen, () => setTagPickerOpen(false));
  useMobileBackHandler(emptyTrashConfirmOpen, () => setEmptyTrashConfirmOpen(false));
  useMobileBackHandler(mobileSheetId !== null, () => {
    setMobileSheetId(null);
    setMobileSheetView('main');
  });

  // Local full-text search state powered by mailService.searchEmails
  const [searchScope, setSearchScope] = useState<'all' | 'folder'>('all');
  const [serviceSearchResult, setServiceSearchResult] = useState<EmailSearchResult | null>(null);
  const [searchingFullText, setSearchingFullText] = useState(false);
  const [readerHitCount, setReaderHitCount] = useState(0);
  const [activeHitIndex, setActiveHitIndex] = useState(0);

  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;
  const searchTerms = useMemo(() => tokenizeSearchQuery(trimmedQuery), [trimmedQuery]);
  const searchTermsKey = searchTerms.join('\u0001');

  useMobileBackHandler(!mobileDetailOpen && (mobileSearchOpen || isSearching), () => {
    setMobileSearchOpen(false);
    onSearchChange?.('');
    onClearSearch?.();
  });

  const customImapFolders = useMemo(() => getCustomImapFolders(imapFolders), [imapFolders]);

  const accountById = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, acc])),
    [accounts]
  );

  const activeAccount = useMemo(
    () =>
      selectedAccountId === 'all'
        ? null
        : accounts.find((acc) => acc.id === selectedAccountId) || null,
    [accounts, selectedAccountId]
  );

  const showAccountAttribution = selectedAccountId === 'all' && accounts.length > 1;

  // Compute emails in current folder (unifying local + server system folders)
  const folderEmails = useMemo(() => {
    return emails.filter((e) => emailBelongsToFolder(e, activeFolder, imapFolders));
  }, [emails, activeFolder, imapFolders]);

  const currentFolderTitle =
    FOLDER_TITLES[activeFolder] || activeImapFolder?.displayName || '文件夹';

  const currentFolderIcon =
    activeFolder === 'inbox'
      ? 'inbox'
      : activeFolder === 'sent'
      ? 'send'
      : activeFolder === 'archive'
      ? 'archive'
      : activeFolder === 'trash'
      ? 'delete_outline'
      : activeFolder === 'junk'
      ? 'report_gmailerrorred'
      : 'folder_open';

  const mobileSyncHandler =
    (activeImapFolder || canSyncActiveFolder) && onSyncActiveFolder
      ? onSyncActiveFolder
      : onSyncNow;
  const mobileHeaderSyncing = Boolean(syncing || syncingFolder);

  const getEmailFolderBadgeLabel = useCallback(
    (mail: EmailItem): string | null => {
      if (mail.archived) return '归档';
      if (FOLDER_TITLES[mail.folder]) return FOLDER_TITLES[mail.folder];
      const matchedImap = imapFolders.find((f) => f.folderKey === mail.folder);
      if (matchedImap) {
        if (matchedImap.kind && FOLDER_TITLES[matchedImap.kind]) {
          return FOLDER_TITLES[matchedImap.kind];
        }
        return matchedImap.displayName;
      }
      return null;
    },
    [imapFolders]
  );

  // Instant in-memory full-text search for zero-latency responsiveness while SQLite query resolves
  const instantSearchMatches = useMemo(() => {
    if (!isSearching) {
      return { emails: [] as EmailItem[], matchesById: {} as Record<string, EmailSearchMatch> };
    }
    const matchesById: Record<string, EmailSearchMatch> = {};
    const matched: EmailItem[] = [];
    for (const item of emails) {
      const m = evaluateEmailSearchMatch(item, trimmedQuery);
      if (m) {
        matchesById[item.id] = m;
        matched.push(item);
      }
    }
    return { emails: matched, matchesById };
  }, [isSearching, emails, trimmedQuery]);

  // Invoke mailService.searchEmails (SQLite local full-text search on desktop/Android, memory fallback on web)
  useEffect(() => {
    if (!isSearching) {
      setServiceSearchResult(null);
      setSearchingFullText(false);
      return;
    }

    let cancelled = false;
    setSearchingFullText(true);
    const timer = window.setTimeout(() => {
      void mailService
        .searchEmails(trimmedQuery, {
          accountId: selectedAccountId === 'all' ? null : selectedAccountId,
          fallbackEmails: emails,
          limit: 200,
        })
        .then((res) => {
          if (!cancelled) {
            setServiceSearchResult(res);
          }
        })
        .catch(() => {
          // Keep instant local matches as resilient fallback
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingFullText(false);
          }
        });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isSearching, trimmedQuery, selectedAccountId, emails]);

  const activeSearchMatchesById = useMemo(() => {
    if (!isSearching) return {} as Record<string, EmailSearchMatch>;
    if (serviceSearchResult && serviceSearchResult.query === trimmedQuery) {
      return { ...instantSearchMatches.matchesById, ...serviceSearchResult.matchesById };
    }
    return instantSearchMatches.matchesById;
  }, [isSearching, serviceSearchResult, trimmedQuery, instantSearchMatches.matchesById]);

  const filteredEmails = useMemo(() => {
    const basePool = isSearching
      ? serviceSearchResult && serviceSearchResult.query === trimmedQuery
        ? serviceSearchResult.emails
        : instantSearchMatches.emails
      : folderEmails;

    return basePool.filter((item) => {
      if (isSearching && searchScope === 'folder' && !emailBelongsToFolder(item, activeFolder, imapFolders)) {
        return false;
      }
      if (tagFilter && item.tag !== tagFilter) return false;
      if (currentFilter === 'unread' && !item.unread) return false;
      if (currentFilter === 'starred' && !item.starred) return false;
      if (currentFilter === 'attachment' && !item.attachment && !(item.attachments && item.attachments.length > 0)) {
        return false;
      }
      return true;
    });
  }, [
    isSearching,
    serviceSearchResult,
    trimmedQuery,
    instantSearchMatches.emails,
    folderEmails,
    searchScope,
    activeFolder,
    imapFolders,
    tagFilter,
    currentFilter,
  ]);

  const activeMail = useMemo(() => {
    if (isSearching) {
      return (
        filteredEmails.find((e) => e.id === activeEmailId) ||
        filteredEmails[0] ||
        null
      );
    }
    return (
      filteredEmails.find((e) => e.id === activeEmailId) ||
      folderEmails.find((e) => e.id === activeEmailId) ||
      filteredEmails[0] ||
      folderEmails[0] ||
      null
    );
  }, [isSearching, filteredEmails, folderEmails, activeEmailId]);

  const unreadCount = useMemo(
    () => folderEmails.filter((e) => e.unread).length,
    [folderEmails]
  );

  // Track rendered <mark data-search-hit="true"> elements in reading pane and manage active hit highlight
  const applyActiveHitMarker = useCallback((index: number, shouldScroll: boolean) => {
    const container = readerBodyRef.current;
    if (!container) return;
    const marks = Array.from(
      container.querySelectorAll<HTMLElement>('[data-search-hit="true"]')
    );
    marks.forEach((m, i) => {
      if (i === index) {
        m.setAttribute('data-search-hit-active', 'true');
      } else {
        m.removeAttribute('data-search-hit-active');
      }
    });
    if (shouldScroll && marks[index]) {
      marks[index].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  useEffect(() => {
    if (!isSearching || !activeMail) {
      setReaderHitCount(0);
      setActiveHitIndex(0);
      return;
    }

    const frameId = window.requestAnimationFrame(() => {
      const container = readerBodyRef.current;
      if (!container) {
        setReaderHitCount(0);
        setActiveHitIndex(0);
        return;
      }
      const marks = container.querySelectorAll<HTMLElement>('[data-search-hit="true"]');
      const count = marks.length;
      setReaderHitCount(count);
      setActiveHitIndex(0);
      if (count > 0) {
        applyActiveHitMarker(0, true);
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [
    isSearching,
    searchTermsKey,
    activeMail?.id,
    activeMail?.bodyHtml,
    showTranslation,
    applyActiveHitMarker,
  ]);

  const handleJumpSearchHit = useCallback(
    (delta: number) => {
      if (readerHitCount <= 0) return;
      const nextIdx = (activeHitIndex + delta + readerHitCount) % readerHitCount;
      setActiveHitIndex(nextIdx);
      applyActiveHitMarker(nextIdx, true);
    },
    [readerHitCount, activeHitIndex, applyActiveHitMarker]
  );

  // Reset translation & silently check local SQLite cache when switching email
  useEffect(() => {
    setShowTranslation(false);
    setTranslation(null);
    setTranslationFromCache(false);
    setTranslationError(null);
    setTranslating(false);
    setQuickReply('');
    setQuickReplyMode('reply');
    if (activeMail && pendingQuickReplyMailIdRef.current === activeMail.id) {
      pendingQuickReplyMailIdRef.current = null;
      setMobileQuickReplyOpen(true);
    } else {
      pendingQuickReplyMailIdRef.current = null;
      setMobileQuickReplyOpen(false);
    }
    setReplyRecipientVisible(true);
    setTagPickerOpen(false);
    setAiMenuOpen(false);
    setHeaderDetailsExpanded(false);
    if (quickReplyRef.current) {
      quickReplyRef.current.style.height = 'auto';
      quickReplyRef.current.style.overflowY = 'hidden';
    }

    if (!activeMail) return;
    const defaultLang = detectDefaultTargetLang(activeMail, translationTargetLang);
    setSelectedTargetLang(defaultLang);

    let cancelled = false;
    void (async () => {
      try {
        let cached = await getCachedEmailTranslation(activeMail.id, defaultLang, 'ai');
        if (!cached) {
          cached = await getCachedEmailTranslation(activeMail.id);
        }
        if (!cancelled && cached && cached.paragraphs.length > 0) {
          setTranslation(cached);
          setTranslationFromCache(true);
          setSelectedTargetLang(cached.targetLang);
        }
      } catch {
        // Ignore silent cache lookup failures
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMail?.id, translationTargetLang]);

  // Silently fetch & cache rich HTML body (with inline images) for previously synced emails
  useEffect(() => {
    if (
      !activeMail ||
      !onFetchEmailHtml ||
      !activeMail.remoteUid ||
      (activeMail.bodyHtml !== undefined && activeMail.bodyHtml !== null) ||
      fetchedHtmlIdsRef.current.has(activeMail.id)
    ) {
      return;
    }

    const targetId = activeMail.id;
    fetchedHtmlIdsRef.current.add(targetId);
    let cancelled = false;
    setLoadingHtmlEmailId(targetId);

    void onFetchEmailHtml(targetId)
      .catch(() => null)
      .finally(() => {
        if (!cancelled) {
          setLoadingHtmlEmailId((prev) => (prev === targetId ? null : prev));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeMail?.id, activeMail?.remoteUid, activeMail?.bodyHtml, onFetchEmailHtml]);

  // Close context menu and popovers on global click or escape
  useEffect(() => {
    const handleGlobalClick = () => {
      setCtxMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
      setTagPickerOpen(false);
      setAiMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
        setTagPickerOpen(false);
        setAiMenuOpen(false);
        setMobileSheetId(null);
        setMobileSheetView('main');
      }
    };
    window.addEventListener('click', handleGlobalClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const ownEmailsLower = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      const cleaned = acc.email?.trim().toLowerCase();
      if (cleaned) set.add(cleaned);
    }
    const primary = userEmail?.trim().toLowerCase();
    if (primary) set.add(primary);
    return set;
  }, [accounts, userEmail]);

  const isMailInSentFolder = useCallback(
    (mail: EmailItem) =>
      mail.folder === 'sent' || emailBelongsToFolder(mail, 'sent', imapFolders),
    [imapFolders]
  );

  const canReplyAllForMail = useCallback(
    (mail: EmailItem) => {
      const targets = buildReplyTargets(
        mail,
        ownEmailsLower,
        'reply-all',
        isMailInSentFolder(mail)
      );
      return targets.cc.length > 0 || targets.recipients.length > 1;
    },
    [ownEmailsLower, isMailInSentFolder]
  );

  const threadingActive =
    Boolean(conversationThreading) && activeFolder !== 'trash' && activeFolder !== 'junk';

  const accountEmailById = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      if (acc.id && acc.email) map.set(acc.id, acc.email);
    }
    return map;
  }, [accounts]);

  const resolveHeaderForMail = useCallback(
    (mail: EmailItem) => {
      const mailAcc = mail.accountId ? accountById.get(mail.accountId) : null;
      const fallbackMailboxEmail = mailAcc?.email || userEmail;
      const folderLabel = getEmailFolderBadgeLabel(mail) || currentFolderTitle;
      return resolveDisplayEmailHeader(mail, {
        ownEmailsLower,
        userName,
        fallbackMailboxEmail,
        isSentFolder: isMailInSentFolder(mail),
        folderLabel,
      });
    },
    [
      accountById,
      userEmail,
      userName,
      ownEmailsLower,
      isMailInSentFolder,
      getEmailFolderBadgeLabel,
      currentFolderTitle,
    ]
  );

  const handleForwardMail = useCallback(
    (mail: EmailItem) => {
      const cleanSubject = cleanMailText(mail.subject);
      const forwardSubject = FORWARD_SUBJECT_RE.test(cleanSubject)
        ? cleanSubject
        : `转发：${cleanSubject}`;

      let bodyParagraphs = getCleanEmailParagraphs(mail.paragraphs, mail.bodyHtml, false)
        .map(cleanMailText)
        .filter((p) => p.length > 0);
      if (bodyParagraphs.length === 0 && mail.bodyHtml) {
        bodyParagraphs = stripHtmlToCleanParagraphs(mail.bodyHtml);
      }

      const quotedHeader = resolveHeaderForMail(mail);
      const headerLines: string[] = [
        `发件人：${quotedHeader.fromName}${quotedHeader.showFromEmail ? ` <${quotedHeader.fromEmail}>` : ''}`,
        `发送时间：${formatEmailFullTime(mail.timestampMs, mail.fullTime || mail.time)}`,
      ];
      if (quotedHeader.toDisplay) {
        headerLines.push(`收件人：${quotedHeader.toDisplay}`);
      }
      if (quotedHeader.ccDisplay) {
        headerLines.push(`抄送：${quotedHeader.ccDisplay}`);
      }
      if (cleanSubject) {
        headerLines.push(`主题：${cleanSubject}`);
      }

      const bodyText = bodyParagraphs.join('\n\n');
      const signoffText = cleanMailText(mail.signoff || '');
      const fullOriginalBody =
        signoffText && !bodyText.includes(signoffText)
          ? `${bodyText}${bodyText ? '\n\n' : ''}${signoffText}`
          : bodyText;

      const forwardedAttachments =
        mail.attachments && mail.attachments.length > 0
          ? mail.attachments
          : mail.attachment
          ? [mail.attachment]
          : [];

      onForwardEmail({
        accountId: mail.accountId || null,
        recipients: [],
        subject: forwardSubject,
        body: `\n\n---------- 转发邮件 ----------\n${headerLines.join('\n')}\n\n${fullOriginalBody}`,
        attachment: forwardedAttachments[0] || null,
        attachments: forwardedAttachments,
      });
    },
    [resolveHeaderForMail, onForwardEmail]
  );

  const emailThreads = useMemo<EmailThreadGroup[]>(() => {
    if (!threadingActive) return [];
    return buildEmailThreads(emails, filteredEmails, {
      ownEmailsLower,
      imapFolders,
    });
  }, [threadingActive, emails, filteredEmails, ownEmailsLower, imapFolders]);

  const activeThread = useMemo<EmailThreadGroup | null>(() => {
    if (!threadingActive) return null;
    if (activeMail) {
      const matched = emailThreads.find((t) => t.messages.some((m) => m.id === activeMail.id));
      if (matched) return matched;
    }
    return emailThreads[0] || null;
  }, [threadingActive, emailThreads, activeMail]);

  const renderedThreads = useMemo(
    () => (emailThreads.length > 150 ? emailThreads.slice(0, renderLimit) : emailThreads),
    [emailThreads, renderLimit]
  );

  const renderedFilteredEmails = useMemo(
    () => (filteredEmails.length > 150 ? filteredEmails.slice(0, renderLimit) : filteredEmails),
    [filteredEmails, renderLimit]
  );

  const hasMoreLocalRender = threadingActive
    ? renderedThreads.length < emailThreads.length
    : renderedFilteredEmails.length < filteredEmails.length;

  // --- Batch multi-select & Mark-Folder-All-Read state ---
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(() => new Set());
  const lastSelectedIndexRef = useRef<number | null>(null);
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const [batchTagOpen, setBatchTagOpen] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteConfirmOpen, setBatchDeleteConfirmOpen] = useState(false);
  const [markAllReadConfirmOpen, setMarkAllReadConfirmOpen] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const batchMoveMenuRef = useRef<HTMLDivElement>(null);
  const batchTagMenuRef = useRef<HTMLDivElement>(null);

  const clearSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedRowKeys(new Set());
    lastSelectedIndexRef.current = null;
    setBatchMoveOpen(false);
    setBatchTagOpen(false);
    setBatchDeleteConfirmOpen(false);
  }, []);

  useEffect(() => {
    clearSelection();
  }, [
    activeFolder,
    selectedAccountId,
    searchQuery,
    tagFilter,
    currentFilter,
    threadingActive,
    clearSelection,
  ]);

  useMobileBackHandler(selectionMode, clearSelection);

  useEffect(() => {
    if (!selectionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (batchDeleteConfirmOpen) {
          setBatchDeleteConfirmOpen(false);
        } else if (batchMoveOpen || batchTagOpen) {
          setBatchMoveOpen(false);
          setBatchTagOpen(false);
        } else {
          clearSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectionMode, batchDeleteConfirmOpen, batchMoveOpen, batchTagOpen, clearSelection]);

  useEffect(() => {
    if (!batchMoveOpen && !batchTagOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (batchMoveOpen && batchMoveMenuRef.current && target && !batchMoveMenuRef.current.contains(target)) {
        setBatchMoveOpen(false);
      }
      if (batchTagOpen && batchTagMenuRef.current && target && !batchTagMenuRef.current.contains(target)) {
        setBatchTagOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [batchMoveOpen, batchTagOpen]);

  const selectableRows = useMemo(
    () =>
      threadingActive
        ? emailThreads.map((t) => ({
            rowKey: t.threadId,
            emailIds: t.messages.map((m) => m.id),
          }))
        : filteredEmails.map((m) => ({
            rowKey: m.id,
            emailIds: [m.id],
          })),
    [threadingActive, emailThreads, filteredEmails]
  );

  const selectedEmailIds = useMemo(() => {
    if (selectedRowKeys.size === 0) return [] as string[];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const row of selectableRows) {
      if (!selectedRowKeys.has(row.rowKey)) continue;
      for (const id of row.emailIds) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
    return ids;
  }, [selectableRows, selectedRowKeys]);

  const allVisibleSelected =
    selectableRows.length > 0 && selectableRows.every((r) => selectedRowKeys.has(r.rowKey));

  const toggleSelectAllVisible = useCallback(() => {
    if (allVisibleSelected) {
      setSelectedRowKeys(new Set());
      lastSelectedIndexRef.current = null;
    } else {
      setSelectedRowKeys(new Set(selectableRows.map((r) => r.rowKey)));
    }
  }, [allVisibleSelected, selectableRows]);

  const toggleRowSelection = useCallback(
    (rowKey: string, rowIndex: number, shiftKey = false) => {
      setSelectionMode(true);
      setSelectedRowKeys((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastSelectedIndexRef.current !== null && selectableRows.length > 0) {
          const start = Math.max(0, Math.min(lastSelectedIndexRef.current, rowIndex));
          const end = Math.min(selectableRows.length - 1, Math.max(lastSelectedIndexRef.current, rowIndex));
          for (let i = start; i <= end; i += 1) {
            next.add(selectableRows[i].rowKey);
          }
        } else if (next.has(rowKey)) {
          next.delete(rowKey);
        } else {
          next.add(rowKey);
        }
        return next;
      });
      lastSelectedIndexRef.current = rowIndex;
    },
    [selectableRows]
  );

  const executeBatchAction = useCallback(
    async (action: BatchEmailAction, value?: string | null, targetLabel?: string) => {
      if (!onBatchOperateEmails || selectedEmailIds.length === 0 || batchBusy) return;
      if (action === 'delete' && activeFolder === 'trash' && !batchDeleteConfirmOpen) {
        setBatchDeleteConfirmOpen(true);
        return;
      }
      setBatchBusy(true);
      setBatchMoveOpen(false);
      setBatchTagOpen(false);
      try {
        await onBatchOperateEmails(selectedEmailIds, action, value, targetLabel);
        clearSelection();
      } finally {
        setBatchBusy(false);
      }
    },
    [
      onBatchOperateEmails,
      selectedEmailIds,
      batchBusy,
      activeFolder,
      batchDeleteConfirmOpen,
      clearSelection,
    ]
  );

  const canMarkFolderAllRead =
    Boolean(onMarkFolderAllRead) &&
    !isSearching &&
    !tagFilter &&
    (unreadCount > 0 || Boolean(activeImapFolder && activeImapFolder.unreadCount > 0));

  const renderBatchActionBar = (compactMobile: boolean) => {
    const selectedCount = selectedEmailIds.length;
    const disabled = selectedCount === 0 || batchBusy;
    const actionBtnClass = compactMobile
      ? 'linen-touch-compact h-7 px-2 rounded-lg inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-lowest active:bg-light-surface-container-lowest transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap'
      : 'h-7 px-2 rounded-lg inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-lowest transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap';

    return (
      <div
        className="flex flex-col gap-1.5 rounded-xl bg-light-surface-container-low/95 border border-light-outline-variant/35 p-2"
        role="toolbar"
        aria-label="批量邮件操作"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              disabled={selectableRows.length === 0 || batchBusy}
              className="linen-touch-compact inline-flex items-center gap-1.5 h-7 px-1.5 rounded-lg hover:bg-light-surface-container text-light-on-surface font-label text-label-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <span
                className={`w-4 h-4 rounded-md inline-flex items-center justify-center border transition-colors ${
                  allVisibleSelected
                    ? 'bg-light-primary border-light-primary text-light-on-primary'
                    : selectedRowKeys.size > 0
                    ? 'bg-light-primary/15 border-light-primary text-light-primary'
                    : 'bg-light-surface-container-lowest border-light-outline-variant/80 text-transparent'
                }`}
                aria-hidden="true"
              >
                <span className="material-symbols-outlined text-[13px] font-bold">
                  {allVisibleSelected ? 'check' : 'remove'}
                </span>
              </span>
              <span>全选</span>
            </button>
            <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums truncate">
              已选{' '}
              <span className="font-mono font-semibold text-light-primary">{selectedCount}</span> 封
              {threadingActive && selectedRowKeys.size > 0 && selectedRowKeys.size !== selectedCount
                ? ` · ${selectedRowKeys.size} 组`
                : ''}
            </span>
          </div>
          <button
            type="button"
            disabled={batchBusy}
            onClick={clearSelection}
            className="linen-touch-compact h-7 px-2.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/30 hover:bg-light-surface-container text-light-on-surface font-label text-label-sm transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            取消
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-light-outline-variant/25">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void executeBatchAction('mark_read')}
            title="标为已读"
            className={actionBtnClass}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              mark_email_read
            </span>
            <span>已读</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void executeBatchAction('mark_unread')}
            title="标为未读"
            className={actionBtnClass}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              mark_email_unread
            </span>
            <span>未读</span>
          </button>

          <div ref={batchMoveMenuRef} className="relative">
            <button
              type="button"
              disabled={disabled}
              aria-expanded={batchMoveOpen}
              onClick={() => {
                setBatchTagOpen(false);
                setBatchMoveOpen((prev) => !prev);
              }}
              title="移动到文件夹"
              className={actionBtnClass}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                drive_file_move
              </span>
              <span>移动</span>
            </button>
            {batchMoveOpen && (
              <div className="absolute left-0 top-full mt-1 z-40 w-48 max-h-60 overflow-y-auto rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/40 p-1 shadow-[0_14px_32px_-8px_rgba(35,25,20,0.18)] flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => void executeBatchAction('move_folder', 'inbox', '收件箱')}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px] text-light-on-surface-variant" aria-hidden="true">
                    inbox
                  </span>
                  <span className="truncate">收件箱</span>
                </button>
                {customImapFolders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() =>
                      void executeBatchAction('move_folder', folder.folderKey, folder.displayName)
                    }
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-light-on-surface-variant" aria-hidden="true">
                      folder
                    </span>
                    <span className="truncate">{folder.displayName}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div ref={batchTagMenuRef} className="relative">
            <button
              type="button"
              disabled={disabled}
              aria-expanded={batchTagOpen}
              onClick={() => {
                setBatchMoveOpen(false);
                setBatchTagOpen((prev) => !prev);
              }}
              title="批量设置标签"
              className={actionBtnClass}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                label
              </span>
              <span>标签</span>
            </button>
            {batchTagOpen && (
              <div className="absolute left-0 top-full mt-1 z-40 w-44 max-h-60 overflow-y-auto rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/40 p-1 shadow-[0_14px_32px_-8px_rgba(35,25,20,0.18)] flex flex-col gap-0.5">
                {labels.map((lbl) => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => void executeBatchAction('set_tag', lbl.name, lbl.name)}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${lbl.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{lbl.name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void executeBatchAction('set_tag', '', '清除标签')}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left font-label text-label-sm text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer border-t border-light-outline-variant/20 mt-0.5 pt-1.5"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    label_off
                  </span>
                  <span>清除标签</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void executeBatchAction('archive')}
            title="归档所选邮件"
            className={actionBtnClass}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              archive
            </span>
            <span>归档</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void executeBatchAction('delete')}
            title={activeFolder === 'trash' ? '彻底删除所选邮件' : '移入已删除'}
            className={`${actionBtnClass} text-light-error hover:bg-light-error-container/60`}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {activeFolder === 'trash' ? 'delete_forever' : 'delete'}
            </span>
            <span>{activeFolder === 'trash' ? '彻底删除' : '删除'}</span>
          </button>
        </div>
      </div>
    );
  };

  const handleMailListScroll = useCallback(
    (e: React.UIEvent<HTMLUListElement>) => {
      const el = e.currentTarget;
      const shouldShowTop = el.scrollTop > 420;
      setShowScrollTopBtn((prev) => (prev === shouldShowTop ? prev : shouldShowTop));
      if (hasMoreLocalRender && el.scrollHeight - el.scrollTop - el.clientHeight < 600) {
        setRenderLimit((prev) => prev + 120);
      }
    },
    [hasMoreLocalRender]
  );

  const isMultiMessageThreadView = Boolean(
    threadingActive && activeThread && activeThread.messageCount >= 2
  );

  const [expandedThreadMap, setExpandedThreadMap] = useState<Record<string, boolean>>({});
  const lastExpandedThreadIdRef = useRef<string | null>(null);
  const lastExpandedThreadCountRef = useRef<number>(0);

  useEffect(() => {
    if (!isMultiMessageThreadView || !activeThread) {
      lastExpandedThreadIdRef.current = null;
      lastExpandedThreadCountRef.current = 0;
      return;
    }

    const threadChanged = lastExpandedThreadIdRef.current !== activeThread.threadId;
    const countGrew = activeThread.messages.length > lastExpandedThreadCountRef.current;

    if (threadChanged) {
      const initial: Record<string, boolean> = {};
      const latestId = activeThread.latestMessage.id;
      activeThread.messages.forEach((m) => {
        initial[m.id] = m.id === latestId || m.unread;
      });
      setExpandedThreadMap(initial);
    } else if (countGrew) {
      const latestId = activeThread.latestMessage.id;
      setExpandedThreadMap((prev) => ({ ...prev, [latestId]: true }));
    }

    lastExpandedThreadIdRef.current = activeThread.threadId;
    lastExpandedThreadCountRef.current = activeThread.messages.length;
  }, [isMultiMessageThreadView, activeThread]);

  // Reset reading pane scroll position to top when switching emails or threads
  useEffect(() => {
    if (readerBodyRef.current) {
      readerBodyRef.current.scrollTop = 0;
    }
  }, [activeMail?.id, activeThread?.threadId]);

  const allThreadMessagesExpanded = useMemo(() => {
    if (!activeThread || activeThread.messages.length < 2) return false;
    return activeThread.messages.every((m) => Boolean(expandedThreadMap[m.id]));
  }, [activeThread, expandedThreadMap]);

  const handleToggleThreadMessageExpand = useCallback((emailId: string) => {
    setExpandedThreadMap((prev) => ({
      ...prev,
      [emailId]: !prev[emailId],
    }));
  }, []);

  const handleToggleExpandAllThread = useCallback(() => {
    if (!activeThread) return;
    if (allThreadMessagesExpanded) {
      const latestId = activeThread.latestMessage.id;
      const collapsed: Record<string, boolean> = {};
      for (const m of activeThread.messages) {
        collapsed[m.id] = m.id === latestId;
      }
      setExpandedThreadMap(collapsed);
    } else {
      const expanded: Record<string, boolean> = {};
      for (const m of activeThread.messages) {
        expanded[m.id] = true;
      }
      setExpandedThreadMap(expanded);
    }
  }, [activeThread, allThreadMessagesExpanded]);

  const handleSelectThread = useCallback(
    (thread: EmailThreadGroup) => {
      onSelectEmail(thread.displayMessage.id);
      const otherUnreadIds = thread.messages
        .filter((m) => m.unread && m.id !== thread.displayMessage.id)
        .map((m) => m.id);
      if (otherUnreadIds.length > 0) {
        onMarkEmailsRead?.(otherUnreadIds);
      }
      onOpenMobileDetail?.();
    },
    [onSelectEmail, onMarkEmailsRead, onOpenMobileDetail]
  );

  const handleReplyMail = useCallback(
    (mail: EmailItem, mode: 'reply' | 'reply-all' = 'reply', draftBody?: string) => {
      const cleanSubject = cleanMailText(mail.subject);
      const replySubject = REPLY_SUBJECT_RE.test(cleanSubject)
        ? cleanSubject
        : `回复：${cleanSubject}`;

      const targets = buildReplyTargets(
        mail,
        ownEmailsLower,
        mode,
        isMailInSentFolder(mail)
      );

      let bodyParagraphs = getCleanEmailParagraphs(mail.paragraphs, mail.bodyHtml, false)
        .map(cleanMailText)
        .filter((p) => p.length > 0);
      if (bodyParagraphs.length === 0 && mail.bodyHtml) {
        bodyParagraphs = stripHtmlToCleanParagraphs(mail.bodyHtml);
      }

      const quotedHeader = resolveHeaderForMail(mail);
      const headerLines: string[] = [
        `发件人：${quotedHeader.fromName}${quotedHeader.showFromEmail ? ` <${quotedHeader.fromEmail}>` : ''}`,
        `时间：${formatEmailFullTime(mail.timestampMs, mail.fullTime || mail.time)}`,
      ];
      if (quotedHeader.toDisplay) {
        headerLines.push(`收件人：${quotedHeader.toDisplay}`);
      }
      if (quotedHeader.ccDisplay) {
        headerLines.push(`抄送：${quotedHeader.ccDisplay}`);
      }
      if (cleanSubject) {
        headerLines.push(`主题：${cleanSubject}`);
      }

      const bodyText = bodyParagraphs.join('\n\n');
      const signoffText = cleanMailText(mail.signoff || '');
      const fullOriginalBody =
        signoffText && !bodyText.includes(signoffText)
          ? `${bodyText}${bodyText ? '\n\n' : ''}${signoffText}`
          : bodyText;

      const quoteBlock = `---------- 原始邮件 ----------\n${headerLines.join('\n')}\n\n${fullOriginalBody}`;
      const carriedDraft = draftBody ? draftBody.replace(/\s+$/, '') : '';
      const composedBody = carriedDraft
        ? `${carriedDraft}\n\n${quoteBlock}`
        : `\n\n${quoteBlock}`;

      if (draftBody !== undefined) {
        setQuickReply('');
        setMobileQuickReplyOpen(false);
        if (quickReplyRef.current) {
          quickReplyRef.current.style.height = 'auto';
          quickReplyRef.current.style.overflowY = 'hidden';
        }
      }

      const threadHeaders = buildReplyThreadHeaders(mail);
      const openReplyCompose = onReplyEmail || onForwardEmail;
      openReplyCompose({
        accountId: mail.accountId || null,
        recipients: targets.recipients,
        cc: targets.cc || undefined,
        subject: replySubject,
        body: composedBody,
        inReplyTo: threadHeaders.inReplyTo,
        references: threadHeaders.references,
      });
    },
    [ownEmailsLower, isMailInSentFolder, resolveHeaderForMail, onReplyEmail, onForwardEmail]
  );

  // Auto-grow inline quick reply textarea (desktop up to 180px ~7 lines, mobile up to 136px ~5-6 lines)
  useEffect(() => {
    const el = quickReplyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight <= 0) {
      el.style.overflowY = 'hidden';
      return;
    }
    const maxHeight = typeof window !== 'undefined' && window.innerWidth < 768 ? 136 : 180;
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [quickReply, mobileQuickReplyOpen, activeMail?.id]);

  const focusQuickReplyInput = useCallback((expandMobile = false) => {
    if (expandMobile) {
      setMobileQuickReplyOpen(true);
    }
    if (focusReplyTimerRef.current !== null) {
      window.clearTimeout(focusReplyTimerRef.current);
    }
    focusReplyTimerRef.current = window.setTimeout(() => {
      focusReplyTimerRef.current = null;
      quickReplyRef.current?.focus();
    }, 50);
  }, []);

  const showNotice = useCallback((msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setReaderNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setReaderNotice(null);
      noticeTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (replyToastTimerRef.current !== null) {
        window.clearTimeout(replyToastTimerRef.current);
      }
      if (focusReplyTimerRef.current !== null) {
        window.clearTimeout(focusReplyTimerRef.current);
      }
    };
  }, []);

  // Single-key shortcuts (J / K / E / S / R / F / 1-9 / 0)
  useEffect(() => {
    if (!enableShortcuts || isMobileNative) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (filteredEmails.length === 0) return;

      const key = e.key.toLowerCase();
      const idx = filteredEmails.findIndex((m) => m.id === activeMail?.id);

      if (key === 'j') {
        e.preventDefault();
        const nextIdx = idx < filteredEmails.length - 1 ? idx + 1 : 0;
        onSelectEmail(filteredEmails[nextIdx].id);
      } else if (key === 'k') {
        e.preventDefault();
        const prevIdx = idx > 0 ? idx - 1 : filteredEmails.length - 1;
        onSelectEmail(filteredEmails[prevIdx].id);
      } else if (key === 'e' && activeMail) {
        e.preventDefault();
        onArchiveEmail(activeMail.id);
      } else if (key === 's' && activeMail) {
        e.preventDefault();
        onToggleStar(activeMail.id);
      } else if (key === 'r' && activeMail) {
        e.preventDefault();
        if (e.shiftKey) {
          handleReplyMail(activeMail, 'reply', quickReply);
        } else {
          focusQuickReplyInput(true);
        }
      } else if (key === 'a' && !e.shiftKey && activeMail && canReplyAllForMail(activeMail)) {
        e.preventDefault();
        handleReplyMail(activeMail, 'reply-all', quickReply);
      } else if (key === 'f' && activeMail) {
        e.preventDefault();
        handleForwardMail(activeMail);
      } else if (activeMail && /^[1-9]$/.test(e.key)) {
        const targetLabel = labels[Number(e.key) - 1];
        if (targetLabel) {
          e.preventDefault();
          const nextTag = activeMail.tag === targetLabel.name ? '' : targetLabel.name;
          onChangeTag(activeMail.id, nextTag);
          showNotice(nextTag ? `已标记为「${nextTag}」` : `已取消标签「${targetLabel.name}」`);
        }
      } else if (activeMail && e.key === '0' && activeMail.tag) {
        e.preventDefault();
        onChangeTag(activeMail.id, '');
        showNotice('已清除当前标签');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    enableShortcuts,
    isMobileNative,
    filteredEmails,
    activeMail,
    labels,
    quickReply,
    onSelectEmail,
    onArchiveEmail,
    onToggleStar,
    onChangeTag,
    canReplyAllForMail,
    handleReplyMail,
    handleForwardMail,
    focusQuickReplyInput,
    showNotice,
  ]);

  const runTranslate = async (
    targetLang: TranslationTargetLang,
    forceRefresh = false
  ) => {
    if (!activeMail) return;
    setSelectedTargetLang(targetLang);
    setTranslationError(null);
    setTranslating(true);
    try {
      const res = await translateEmailUnified({
        email: activeMail,
        targetLang,
        llmProfile: activeLlm,
        forceRefresh,
      });
      setTranslation(res.record);
      setTranslationFromCache(res.fromCache);
      setShowTranslation(true);
    } catch (err) {
      if (err instanceof TranslationError) {
        setTranslationError({ message: err.message, code: err.code });
      } else {
        setTranslationError({
          message: err instanceof Error ? err.message : String(err),
          code: 'TRANSLATE_FAILED',
        });
      }
    } finally {
      setTranslating(false);
    }
  };

  const handleToggleTranslate = () => {
    if (!activeMail || translating) return;
    if (showTranslation) {
      setShowTranslation(false);
      return;
    }
    if (translation && translation.emailId === activeMail.id) {
      setTranslationError(null);
      setShowTranslation(true);
      return;
    }
    void runTranslate(selectedTargetLang, false);
  };

  const activeSummaryDescriptor = useMemo(() => {
    if (isMultiMessageThreadView && activeThread) {
      return buildThreadSummaryDescriptor(activeThread);
    }
    if (activeMail) {
      return buildSingleSummaryDescriptor(activeMail);
    }
    return null;
  }, [isMultiMessageThreadView, activeThread, activeMail]);

  const activeSummaryCompositeKey = activeSummaryDescriptor
    ? `${activeSummaryDescriptor.cacheKey}::${activeSummaryDescriptor.contentHash}`
    : '';
  activeSummaryKeyRef.current = activeSummaryCompositeKey;

  // Silently check local summary cache on email/thread change (never auto-calls LLM, never auto-expands)
  useEffect(() => {
    summaryReqSeqRef.current += 1;
    setShowSummary(false);
    setSummaryRecord(null);
    setSummaryFromCache(false);
    setSummaryError(null);
    setSummaryLoading(false);

    if (!activeSummaryDescriptor) return;
    const { cacheKey, contentHash } = activeSummaryDescriptor;
    let cancelled = false;
    void (async () => {
      try {
        const cached = await getCachedEmailSummary(cacheKey, contentHash);
        if (!cancelled && cached) {
          setSummaryRecord(cached);
          setSummaryFromCache(true);
        }
      } catch {
        // Ignore silent cache lookup failures
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSummaryCompositeKey]);

  const runSummary = async (forceRefresh = false) => {
    if (!activeSummaryDescriptor) return;
    const targetKey = `${activeSummaryDescriptor.cacheKey}::${activeSummaryDescriptor.contentHash}`;
    const reqSeq = ++summaryReqSeqRef.current;

    if (activeSummaryDescriptor.isTooShort) {
      const shortMsg =
        activeSummaryDescriptor.scope === 'thread'
          ? '会话正文过短或仅含图片，无需提炼'
          : '邮件正文过短或仅含图片，无需提炼';
      setSummaryError({ message: shortMsg, code: 'TOO_SHORT' });
      setShowSummary(true);
      showNotice(shortMsg);
      return;
    }

    setSummaryError(null);
    setSummaryLoading(true);
    setShowSummary(true);

    try {
      const res =
        activeSummaryDescriptor.scope === 'thread' && activeThread
          ? await summarizeThreadUnified({
              thread: activeThread,
              llmProfile: activeLlm,
              forceRefresh,
            })
          : activeMail
          ? await summarizeEmailUnified({
              email: activeMail,
              llmProfile: activeLlm,
              forceRefresh,
            })
          : null;

      if (!res) return;
      if (summaryReqSeqRef.current !== reqSeq || activeSummaryKeyRef.current !== targetKey) {
        return;
      }
      setSummaryRecord(res.record);
      setSummaryFromCache(res.fromCache);
      setShowSummary(true);
    } catch (err) {
      if (summaryReqSeqRef.current !== reqSeq || activeSummaryKeyRef.current !== targetKey) {
        return;
      }
      if (err instanceof EmailSummaryError) {
        setSummaryError({ message: err.message, code: err.code });
        if (err.code === 'TOO_SHORT') {
          showNotice(err.message);
        }
      } else {
        setSummaryError({
          message: err instanceof Error ? err.message : String(err),
          code: 'SUMMARY_FAILED',
        });
      }
    } finally {
      if (summaryReqSeqRef.current === reqSeq && activeSummaryKeyRef.current === targetKey) {
        setSummaryLoading(false);
      }
    }
  };

  const handleToggleSummary = () => {
    if (!activeSummaryDescriptor || summaryLoading) return;
    if (showSummary && (summaryRecord || summaryError)) {
      setShowSummary(false);
      setSummaryError(null);
      return;
    }
    if (
      summaryRecord &&
      summaryRecord.cacheKey === activeSummaryDescriptor.cacheKey &&
      summaryRecord.contentHash === activeSummaryDescriptor.contentHash
    ) {
      setSummaryError(null);
      setShowSummary(true);
      return;
    }
    void runSummary(false);
  };

  const quickReplySourceMail = useMemo(
    () => (isMultiMessageThreadView && activeThread ? activeThread.latestMessage : activeMail),
    [isMultiMessageThreadView, activeThread, activeMail]
  );

  const activeMailReplyTarget = useMemo(() => {
    if (!quickReplySourceMail) return '';
    const targets = buildReplyTargets(
      quickReplySourceMail,
      ownEmailsLower,
      'reply',
      isMailInSentFolder(quickReplySourceMail)
    );
    return targets.recipients[0] || quickReplySourceMail.email;
  }, [quickReplySourceMail, ownEmailsLower, isMailInSentFolder]);

  const activeMailReplyAllTargets = useMemo(() => {
    if (!quickReplySourceMail) {
      return {
        recipients: [] as string[],
        cc: '',
        ccList: [] as string[],
        totalCount: 0,
        isMulti: false,
      };
    }
    const targets = buildReplyTargets(
      quickReplySourceMail,
      ownEmailsLower,
      'reply-all',
      isMailInSentFolder(quickReplySourceMail)
    );
    const ccList = targets.cc
      ? targets.cc
          .split(/[,;]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    const totalCount = targets.recipients.length + ccList.length;
    return {
      recipients: targets.recipients,
      cc: targets.cc,
      ccList,
      totalCount,
      isMulti: totalCount > 1,
    };
  }, [quickReplySourceMail, ownEmailsLower, isMailInSentFolder]);

  const activeMailCanReplyAll = useMemo(
    () => (quickReplySourceMail ? canReplyAllForMail(quickReplySourceMail) : false),
    [quickReplySourceMail, canReplyAllForMail]
  );

  const handleSendReply = () => {
    const sourceMail = quickReplySourceMail;
    if (!sourceMail || !quickReply.trim() || !replyRecipientVisible) return;
    const isReplyAllActive = quickReplyMode === 'reply-all' && activeMailReplyAllTargets.isMulti;
    const targetEmail = isReplyAllActive
      ? activeMailReplyAllTargets.recipients[0] || activeMailReplyTarget || sourceMail.email
      : activeMailReplyTarget || sourceMail.email;
    if (!targetEmail) return;
    const cleanSubject = cleanMailText(sourceMail.subject);
    const replySubject = REPLY_SUBJECT_RE.test(cleanSubject)
      ? cleanSubject
      : `回复：${cleanSubject}`;
    const threadHeaders = buildReplyThreadHeaders(sourceMail);
    onSendQuickReply(
      targetEmail,
      replySubject,
      quickReply.trim(),
      sourceMail.accountId,
      isReplyAllActive
        ? {
            ...threadHeaders,
            recipients:
              activeMailReplyAllTargets.recipients.length > 0
                ? activeMailReplyAllTargets.recipients
                : [targetEmail],
            cc: activeMailReplyAllTargets.cc,
          }
        : threadHeaders
    );
    setQuickReply('');
    if (quickReplyRef.current) {
      quickReplyRef.current.style.height = 'auto';
      quickReplyRef.current.style.overflowY = 'hidden';
    }
    setReplyToast(isReplyAllActive ? '已回复全部' : '已发送回复');
    if (replyToastTimerRef.current !== null) {
      window.clearTimeout(replyToastTimerRef.current);
    }
    replyToastTimerRef.current = window.setTimeout(() => {
      setReplyToast(null);
      replyToastTimerRef.current = null;
    }, 2600);
  };

  const ctxTargetMail = emails.find((e) => e.id === ctxMenu.targetId);
  const mobileSheetMail = mobileSheetId ? emails.find((e) => e.id === mobileSheetId) || null : null;
  const isMac = isMacPlatform();

  const openMobileSheet = (id: string) => {
    setMobileSheetView('main');
    setMobileSheetId(id);
  };

  const closeMobileSheet = () => {
    setMobileSheetId(null);
    setMobileSheetView('main');
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPress();
      if (swipeConsumedTimerRef.current !== null) {
        window.clearTimeout(swipeConsumedTimerRef.current);
      }
      if (swipeSettleTimerRef.current !== null) {
        window.clearTimeout(swipeSettleTimerRef.current);
      }
    };
  }, []);

  const handleRowTouchStart = (
    e: React.TouchEvent<HTMLLIElement>,
    item: EmailItem,
    rowKey?: string,
    rowIndex = 0
  ) => {
    if (selectionMode) return;
    if (e.touches.length !== 1) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;

    const touch = e.touches[0];
    longPressTriggeredRef.current = false;
    clearLongPress();

    if (swipeSettleTimerRef.current !== null) {
      window.clearTimeout(swipeSettleTimerRef.current);
      swipeSettleTimerRef.current = null;
    }

    swipeGestureRef.current = {
      id: item.id,
      startX: touch.clientX,
      startY: touch.clientY,
      axis: 'pending',
      offsetX: 0,
      ready: false,
      hapticFired: false,
    };

    longPressTimerRef.current = window.setTimeout(() => {
      if (swipeGestureRef.current?.axis === 'horizontal') return;
      longPressTriggeredRef.current = true;
      swipeGestureRef.current = null;
      setSwipeVisual(null);
      if (onBatchOperateEmails) {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(14);
          } catch {
            // ignore
          }
        }
        toggleRowSelection(rowKey || item.id, rowIndex, false);
      } else {
        openMobileSheet(item.id);
      }
    }, 500);
  };

  const handleRowTouchMove = (e: React.TouchEvent<HTMLLIElement>, item: EmailItem) => {
    if (selectionMode) return;
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.id !== item.id || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;

    if (Math.abs(dx) >= 10 || Math.abs(dy) >= 10) {
      clearLongPress();
    }

    const nextAxis = resolveSwipeAxis(dx, dy, gesture.axis);
    gesture.axis = nextAxis;

    if (nextAxis !== 'horizontal') return;

    const offsetX = clampSwipeOffset(dx);
    const ready = Math.abs(offsetX) >= SWIPE_TRIGGER_THRESHOLD_PX;
    gesture.offsetX = offsetX;
    gesture.ready = ready;

    if (ready && !gesture.hapticFired) {
      gesture.hapticFired = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(8);
        } catch {
          // ignore
        }
      }
    }

    setSwipeVisual({
      id: item.id,
      offsetX,
      ready,
      settling: false,
    });
  };

  const handleRowTouchFinish = (
    item: EmailItem,
    commit: boolean
  ) => {
    clearLongPress();
    const gesture = swipeGestureRef.current;
    swipeGestureRef.current = null;

    if (!gesture || gesture.id !== item.id || gesture.axis !== 'horizontal') {
      return;
    }

    // Suppress the trailing synthetic click after a horizontal swipe gesture
    swipeConsumedRef.current = true;
    if (swipeConsumedTimerRef.current !== null) {
      window.clearTimeout(swipeConsumedTimerRef.current);
    }
    swipeConsumedTimerRef.current = window.setTimeout(() => {
      swipeConsumedRef.current = false;
      swipeConsumedTimerRef.current = null;
    }, 350);

    if (commit && shouldCommitSwipeRead(gesture.offsetX, gesture.axis)) {
      if (onSwipeToggleRead) {
        void onSwipeToggleRead(item.id, !item.unread);
      } else {
        onToggleRead(item.id);
      }
    }

    setSwipeVisual({
      id: item.id,
      offsetX: 0,
      ready: false,
      settling: true,
    });

    if (swipeSettleTimerRef.current !== null) {
      window.clearTimeout(swipeSettleTimerRef.current);
    }
    swipeSettleTimerRef.current = window.setTimeout(() => {
      setSwipeVisual((prev) => (prev?.id === item.id ? null : prev));
      swipeSettleTimerRef.current = null;
    }, 220);
  };

  return (
    <main className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 lg:gap-4 overflow-hidden">
      {/* Desktop Left Column: Vertical Collapsible Folder Sidebar */}
      <MailFolderStrip
        layout="sidebar"
        contentPanRef={contentPanRef}
        activeFolder={activeFolder}
        isDraftsActive={false}
        inboxUnreadCount={inboxUnreadCount}
        draftCount={draftCount}
        trashCount={trashCount}
        junkCount={junkCount}
        imapFolders={imapFolders}
        labels={labels}
        tagFilter={tagFilter}
        refreshingFolders={refreshingFolders}
        onCompose={onCompose}
        onSelectFolder={onSelectFolder}
        onSelectDrafts={onSelectDrafts}
        onSelectImapFolder={onSelectImapFolder}
        onSelectTagFilter={onSelectTagFilter}
        onOpenLabelSettings={onOpenLabelSettings}
        onRefreshFolders={onRefreshFolders}
        onCreateFolder={onCreateFolder}
        systemUnreadCounts={systemUnreadCounts}
        onSyncFolder={onSyncSpecificFolder}
        onSyncSystemFolder={onSyncSystemFolder}
        onMarkFolderAllRead={onMarkFolderAllRead}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
        onEmptyTrash={onEmptyTrash ? () => setEmptyTrashConfirmOpen(true) : undefined}
      />

      {/* Right Content Pan Wrapper (GPU translate3d target during sidebar collapse/expand) */}
      <div
        ref={contentPanRef}
        className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row gap-3 lg:gap-4"
      >
      {/* Middle Column: Account Switcher + Single-List Triage */}
      <section
        aria-label="邮件列表"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } w-full md:w-[320px] lg:w-[340px] xl:w-[360px] 2xl:w-[390px] shrink-0 flex-col gap-1.5 md:gap-2.5 min-h-0 h-full`}
      >
        <div className="hidden md:block shrink-0">
          <AccountSwitcher
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            totalUnreadCount={totalUnreadCount}
            unreadByAccountId={unreadByAccountId}
            onSelectAccount={onSelectAccount}
            onManageAccounts={onManageAccounts}
          />
        </div>

        <MailFolderStrip
          layout="mobile-inline"
          activeFolder={activeFolder}
          isDraftsActive={false}
          inboxUnreadCount={inboxUnreadCount}
          draftCount={draftCount}
          trashCount={trashCount}
          junkCount={junkCount}
          imapFolders={imapFolders}
          refreshingFolders={refreshingFolders}
          onSelectFolder={onSelectFolder}
          onSelectDrafts={onSelectDrafts}
          onSelectImapFolder={onSelectImapFolder}
          onRefreshFolders={onRefreshFolders}
          onCreateFolder={onCreateFolder}
          mobileOpenControlled={mobileNavOpen}
          onMobileOpenChange={setMobileNavOpen}
          hideMobileTriggerBar
          mobileDrawerHeader={
            accounts.length > 1 ? (
              <AccountSwitcher
                variant="inline"
                accounts={accounts}
                selectedAccountId={selectedAccountId}
                totalUnreadCount={totalUnreadCount}
                unreadByAccountId={unreadByAccountId}
                onSelectAccount={onSelectAccount}
                onManageAccounts={onManageAccounts}
                onAfterSelect={() => setMobileNavOpen(false)}
              />
            ) : undefined
          }
        />

        {/* Mobile Compact 2-Layer Header (< md only) */}
        <div className="md:hidden shrink-0 flex flex-col gap-1.5 px-0.5">
          {/* Layer 1: Compact Main Bar / Inline Search Bar */}
          {mobileSearchOpen || isSearching ? (
            <div className="h-11 flex items-center gap-1.5">
              <div className="flex-1 min-w-0 h-10 bg-light-surface-container-low rounded-xl px-3 flex items-center gap-1.5 focus-within:ring-1 focus-within:ring-light-primary/60">
                <span
                  className="material-symbols-outlined text-[19px] text-light-on-surface-variant shrink-0"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange?.(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setMobileSearchOpen(false);
                      onSearchChange?.('');
                      onClearSearch?.();
                    }
                  }}
                  placeholder={`搜索${currentFolderTitle}或全部邮件...`}
                  aria-label="搜索邮件"
                  className="w-full min-w-0 bg-transparent border-0 text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:outline-none"
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      onSearchChange?.('');
                      onClearSearch?.();
                      mobileSearchInputRef.current?.focus();
                    }}
                    className="linen-touch-compact inline-flex items-center justify-center w-6 h-6 rounded-full text-light-on-surface-variant active:bg-light-surface-container shrink-0 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  onSearchChange?.('');
                  onClearSearch?.();
                }}
                className="linen-touch-compact h-9 px-2.5 rounded-lg font-label text-label-md text-light-primary active:bg-light-surface-container-low shrink-0 cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <div
              className="h-11 flex items-center justify-between gap-2"
              onDoubleClick={handleScrollListToTop}
            >
              <button
                type="button"
                aria-expanded={mobileNavOpen}
                aria-label="切换邮箱账户或文件夹（双击回到顶部）"
                onClick={handleMobileHeaderTitleTap}
                className="linen-touch-compact flex-1 min-w-0 h-10 -ml-1.5 px-1.5 rounded-xl flex items-center gap-2 text-left active:bg-light-surface-container-low transition-colors cursor-pointer"
              >
                <span
                  className="material-symbols-outlined text-[20px] text-light-primary material-symbols-filled shrink-0"
                  aria-hidden="true"
                >
                  {currentFolderIcon}
                </span>
                <span className="font-headline text-title-lg text-light-on-surface truncate">
                  {currentFolderTitle}
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant -ml-1 shrink-0"
                  aria-hidden="true"
                >
                  expand_more
                </span>
                {unreadCount > 0 ? (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-light-primary/10 text-light-primary font-mono text-[11px] font-semibold tabular-nums leading-none">
                    {unreadCount} 未读
                  </span>
                ) : folderEmails.length > 0 ? (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-light-surface-container-low text-light-on-surface-variant font-mono text-[11px] tabular-nums leading-none">
                    {folderEmails.length}
                  </span>
                ) : null}
                {accounts.length > 1 && activeAccount && (
                  <span className="shrink-0 max-w-[78px] truncate px-1.5 py-0.5 rounded-md bg-light-surface-container-high text-light-on-surface-variant font-label text-[10px] leading-none">
                    {getAccountCompactLabel(activeAccount)}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                {!selectionMode && canMarkFolderAllRead && (
                  <button
                    type="button"
                    aria-label="将当前文件夹全部标为已读"
                    title="将当前文件夹全部标为已读"
                    disabled={markingAllRead}
                    onClick={() => setMarkAllReadConfirmOpen(true)}
                    className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                      done_all
                    </span>
                  </button>
                )}
                {!selectionMode && onBatchOperateEmails && selectableRows.length > 0 && (
                  <button
                    type="button"
                    aria-label="批量选择"
                    title="批量选择"
                    onClick={() => setSelectionMode(true)}
                    className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                      checklist
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="搜索邮件"
                  onClick={() => setMobileSearchOpen(true)}
                  className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                    search
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={mobileHeaderSyncing ? '正在同步邮件' : '同步邮件'}
                  disabled={mobileHeaderSyncing || !mobileSyncHandler}
                  onClick={() => mobileSyncHandler?.()}
                  className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={`material-symbols-outlined text-[21px] ${
                      mobileHeaderSyncing ? 'animate-spin text-light-primary' : ''
                    }`}
                    aria-hidden="true"
                  >
                    sync
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Layer 2: Batch Action Bar OR Native Segmented Control Filter Strip + Contextual Slot */}
          {selectionMode ? (
            renderBatchActionBar(true)
          ) : (
          <div className="flex items-center justify-between gap-1.5">
            <div
              className="flex-1 min-w-0 grid grid-cols-4 gap-0.5 p-[3px] rounded-[10px] bg-[#F5E5DD]"
              role="group"
              aria-label="邮件筛选"
            >
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'unread', label: '未读' },
                  { id: 'starred', label: '星标' },
                  { id: 'attachment', label: '附件' },
                ] as { id: InboxFilter; label: string }[]
              ).map((chip) => {
                const selected = currentFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCurrentFilter(chip.id)}
                    className={`linen-touch-compact h-7 px-1.5 rounded-lg font-label text-label-sm whitespace-nowrap transition-all cursor-pointer ${
                      selected
                        ? 'bg-white text-light-primary font-semibold shadow-[0_1px_3px_rgba(35,25,20,0.08)]'
                        : 'text-light-on-surface-variant active:bg-white/50'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 flex items-center gap-1">
              {tagFilter ? (
                <button
                  type="button"
                  onClick={onClearTagFilter}
                  className="linen-touch-compact h-7 px-2 rounded-md bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm inline-flex items-center gap-0.5 max-w-[104px] cursor-pointer"
                >
                  <span className="truncate">{tagFilter}</span>
                  <span className="material-symbols-outlined text-[14px] shrink-0" aria-hidden="true">
                    close
                  </span>
                </button>
              ) : activeFolder === 'trash' && folderEmails.length > 0 && onEmptyTrash ? (
                <button
                  type="button"
                  disabled={emptyingTrash}
                  onClick={() => setEmptyTrashConfirmOpen(true)}
                  className="linen-touch-compact h-7 px-2.5 rounded-lg bg-light-error-container/85 text-light-on-error-container font-label text-label-sm inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    delete_sweep
                  </span>
                  <span>清空</span>
                </button>
              ) : !isSearching && accounts.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="切换邮箱账户"
                  className="linen-touch-compact h-7 px-2 rounded-md bg-light-surface-container-low text-light-on-surface-variant active:bg-light-surface-container font-label text-label-sm inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                >
                  <span className="max-w-[68px] truncate">
                    {activeAccount
                      ? getAccountCompactLabel(activeAccount)
                      : `${accounts.length}账户`}
                  </span>
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    unfold_more
                  </span>
                </button>
              ) : null}
            </div>
          </div>
          )}

          {isSearching && (
            <div
              role="status"
              className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-light-surface-container-low/90 border border-light-outline-variant/25"
            >
              <div className="flex items-center gap-1 min-w-0 font-label text-label-sm text-light-on-surface-variant">
                <span
                  className={`material-symbols-outlined text-[15px] text-light-primary shrink-0 ${
                    searchingFullText ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {searchingFullText ? 'progress_activity' : 'manage_search'}
                </span>
                <span className="truncate">
                  {searchingFullText ? '检索中…' : `匹配 ${filteredEmails.length} 封`}
                </span>
              </div>

              <div
                className="inline-flex items-center rounded-[10px] bg-[#F5E5DD] p-0.5 shrink-0"
                role="group"
                aria-label="搜索范围"
              >
                <button
                  type="button"
                  aria-pressed={searchScope === 'all'}
                  onClick={() => setSearchScope('all')}
                  className={`linen-touch-compact h-6 px-2.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                    searchScope === 'all'
                      ? 'bg-white text-light-primary font-semibold shadow-xs'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  全部
                </button>
                <button
                  type="button"
                  aria-pressed={searchScope === 'folder'}
                  onClick={() => setSearchScope('folder')}
                  className={`linen-touch-compact h-6 px-2.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                    searchScope === 'folder'
                      ? 'bg-white text-light-primary font-semibold shadow-xs'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  本夹
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Triage Title & Native Segmented Control (>= md) */}
        <div className="hidden md:flex shrink-0 flex-col gap-2 px-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <h1
                title={(() => {
                  const baseTitle = activeImapFolder
                    ? `${activeImapFolder.displayName} (${activeImapFolder.accountEmail})`
                    : currentFolderTitle;
                  if (isSearching) return baseTitle;
                  const totalText = threadingActive
                    ? `共 ${emailThreads.length} 组`
                    : `共 ${folderEmails.length} 封`;
                  return unreadCount > 0
                    ? `${baseTitle} · ${totalText}，${unreadCount} 封未读`
                    : `${baseTitle} · ${totalText}`;
                })()}
                className="font-headline text-headline-lg text-light-on-surface truncate min-w-0"
              >
                {currentFolderTitle}
              </h1>
              {!isSearching &&
                (unreadCount > 0 ? (
                  <span className="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded-md bg-light-primary/10 text-light-primary font-mono text-[11px] font-semibold leading-none tabular-nums">
                    {unreadCount} 未读
                  </span>
                ) : (
                  <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-light-on-surface-variant/80 tabular-nums leading-none">
                    {threadingActive ? `${emailThreads.length} 组` : `${folderEmails.length} 封`}
                  </span>
                ))}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {(activeImapFolder || canSyncActiveFolder) && onSyncActiveFolder && (
                <button
                  type="button"
                  disabled={syncingFolder || syncing}
                  onClick={onSyncActiveFolder}
                  aria-label={syncingFolder ? '正在同步此文件夹' : '同步此文件夹'}
                  title={syncingFolder ? '正在同步此文件夹...' : '同步此文件夹'}
                  className="linen-touch-compact shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={`material-symbols-outlined text-[18px]! shrink-0 ${
                      syncingFolder ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    sync
                  </span>
                </button>
              )}
              {!selectionMode && canMarkFolderAllRead && (
                <button
                  type="button"
                  disabled={markingAllRead}
                  aria-label="将当前文件夹全部标为已读"
                  title="将当前文件夹全部标为已读"
                  onClick={() => setMarkAllReadConfirmOpen(true)}
                  className="linen-touch-compact shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]! shrink-0" aria-hidden="true">
                    done_all
                  </span>
                </button>
              )}
              {!selectionMode && onBatchOperateEmails && selectableRows.length > 0 && (
                <button
                  type="button"
                  aria-label="批量选择"
                  title="批量选择"
                  onClick={() => setSelectionMode(true)}
                  className="linen-touch-compact shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]! shrink-0" aria-hidden="true">
                    checklist
                  </span>
                </button>
              )}
            </div>
          </div>

          {tagFilter && (
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onClearTagFilter}
                title={`清除标签筛选：${tagFilter}`}
                className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm hover:opacity-90 transition-opacity cursor-pointer"
              >
                <span className="truncate">标签：{tagFilter}</span>
                <span className="material-symbols-outlined text-[14px]! shrink-0" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          )}

          {activeFolder === 'trash' && folderEmails.length > 0 && onEmptyTrash && !isSearching && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-light-error-container/35 border border-light-error/15">
              <span className="font-body text-label-sm text-light-on-surface-variant truncate">
                共 {folderEmails.length} 封已删除邮件
              </span>
              <button
                type="button"
                disabled={emptyingTrash}
                onClick={() => setEmptyTrashConfirmOpen(true)}
                title="彻底清空已删除文件夹"
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-light-error/10 hover:bg-light-error/18 text-light-error font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[15px]! shrink-0" aria-hidden="true">
                  delete_sweep
                </span>
                <span>清空已删除</span>
              </button>
            </div>
          )}

          {isSearching && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-light-surface-container-low/90 border border-light-outline-variant/25"
            >
              <div className="flex items-center gap-1.5 min-w-0 font-label text-label-sm text-light-on-surface-variant">
                <span
                  className={`material-symbols-outlined text-body-md text-light-primary shrink-0 ${
                    searchingFullText ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {searchingFullText ? 'progress_activity' : 'manage_search'}
                </span>
                <span className="truncate">
                  {searchingFullText
                    ? '正在检索本地全文…'
                    : `本地全文匹配 ${filteredEmails.length} 封`}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <div
                  className="inline-flex items-center rounded-[10px] bg-[#F5E5DD] p-0.5"
                  role="group"
                  aria-label="搜索范围"
                >
                  <button
                    type="button"
                    aria-pressed={searchScope === 'all'}
                    onClick={() => setSearchScope('all')}
                    className={`px-2 py-0.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                      searchScope === 'all'
                        ? 'bg-light-surface-container-lowest text-light-primary font-semibold shadow-[0_1px_2px_rgba(35,25,20,0.08)]'
                        : 'text-light-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    全部文件夹
                  </button>
                  <button
                    type="button"
                    aria-pressed={searchScope === 'folder'}
                    onClick={() => setSearchScope('folder')}
                    className={`px-2 py-0.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                      searchScope === 'folder'
                        ? 'bg-light-surface-container-lowest text-light-primary font-semibold shadow-[0_1px_2px_rgba(35,25,20,0.08)]'
                        : 'text-light-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    仅{currentFolderTitle}
                  </button>
                </div>

                {onClearSearch && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    className="px-2 py-0.5 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                  >
                    清除
                  </button>
                )}
              </div>
            </div>
          )}

          {selectionMode ? (
            renderBatchActionBar(false)
          ) : (
          <div className="flex items-center gap-1.5" role="group" aria-label="邮件筛选">
            <div className="flex-1 min-w-0 grid grid-cols-4 gap-0.5 p-[3px] rounded-[10px] bg-[#F5E5DD]">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'unread', label: '未读' },
                  { id: 'starred', label: '星标' },
                  { id: 'attachment', label: '附件' },
                ] as { id: InboxFilter; label: string }[]
              ).map((chip) => {
                const selected = currentFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCurrentFilter(chip.id)}
                    className={`filter-chip h-7 px-1.5 rounded-lg font-label text-label-sm whitespace-nowrap transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                      selected
                        ? 'bg-light-surface-container-lowest text-light-primary font-semibold shadow-[0_1px_3px_rgba(35,25,20,0.08)]'
                        : 'text-light-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {onToggleConversationThreading && (
              <button
                type="button"
                aria-pressed={Boolean(conversationThreading)}
                aria-label={conversationThreading ? '关闭会话串视图' : '开启会话串视图'}
                title={
                  activeFolder === 'trash' || activeFolder === 'junk'
                    ? conversationThreading
                      ? '会话串已开启（已删除/垃圾邮件保持单封展示）'
                      : '开启会话串视图（已删除/垃圾邮件保持单封展示）'
                    : conversationThreading
                    ? '已开启会话串视图（点击切回单封列表）'
                    : '切换为会话串视图'
                }
                onClick={() => onToggleConversationThreading(!conversationThreading)}
                className={`linen-touch-compact shrink-0 inline-flex items-center gap-1 h-[34px] px-2.5 rounded-lg transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                  conversationThreading
                    ? 'bg-light-primary/12 text-light-primary hover:bg-light-primary/18'
                    : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  forum
                </span>
                <span className="hidden xl:inline font-label text-label-sm whitespace-nowrap">
                  会话串
                </span>
              </button>
            )}
          </div>
          )}
        </div>

        {/* Email Rows Container */}
        <ul
          ref={mailListRef}
          onScroll={handleMailListScroll}
          className="flex-1 min-h-0 overflow-y-auto pr-0.5 md:pr-1.5 pb-[120px] md:pb-6 linen-scroll flex flex-col gap-1 md:gap-1.5"
          role="listbox"
          aria-label="邮件列表"
        >
          {filteredEmails.length === 0 ? (
            <li className="py-section px-gutter-lg text-center rounded-lg bg-light-surface-container-low/60 flex flex-col items-center gap-gutter-sm">
              <span
                className={`material-symbols-outlined text-display-lg text-light-on-surface-variant ${
                  syncingFolder ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                {syncingFolder
                  ? 'sync'
                  : activeFolder === 'trash'
                  ? 'delete_outline'
                  : activeFolder === 'junk'
                  ? 'report_gmailerrorred'
                  : activeImapFolder
                  ? 'folder_open'
                  : 'done_all'}
              </span>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {syncingFolder
                  ? `正在静默同步「${currentFolderTitle}」中的邮件...`
                  : isSearching
                  ? searchScope === 'folder'
                    ? `在「${currentFolderTitle}」中未找到包含“${trimmedQuery}”的邮件`
                    : `未找到包含“${trimmedQuery}”的邮件（已检索发件人、主题、正文与附件）`
                  : activeFolder === 'trash' && currentFilter === 'all' && !searchQuery.trim()
                  ? '已删除回收站很整洁，暂无已删除邮件'
                  : activeFolder === 'junk' && currentFilter === 'all' && !searchQuery.trim()
                  ? '暂无垃圾邮件'
                  : (activeImapFolder || canSyncActiveFolder) &&
                    currentFilter === 'all' &&
                    !searchQuery.trim() &&
                    !tagFilter
                  ? `「${currentFolderTitle}」暂无已同步邮件`
                  : '当前筛选下暂无邮件，享受片刻宁静'}
              </p>
              {isSearching && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  {searchScope === 'folder' && (
                    <button
                      type="button"
                      onClick={() => setSearchScope('all')}
                      className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded-xl bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors cursor-pointer"
                    >
                      <span>在全部文件夹中搜索</span>
                    </button>
                  )}
                  {onClearSearch && (
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded-xl bg-light-surface-container text-light-on-surface font-label text-label-md hover:bg-light-surface-container-high transition-colors cursor-pointer"
                    >
                      <span>清除搜索条件</span>
                    </button>
                  )}
                </div>
              )}
              {(activeImapFolder || canSyncActiveFolder) &&
                !syncingFolder &&
                currentFilter === 'all' &&
                !searchQuery.trim() &&
                !tagFilter &&
                onSyncActiveFolder && (
                  <button
                    type="button"
                    onClick={onSyncActiveFolder}
                    className="mt-1 inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-xl bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      sync
                    </span>
                    <span>立即同步此文件夹</span>
                  </button>
                )}
            </li>
          ) : threadingActive ? (
            renderedThreads.map((thread, rowIndex) => {
              const item = thread.displayMessage;
              const latest = thread.latestMessage;
              const isMulti = thread.messageCount >= 2;
              const isRowSelected = selectionMode && selectedRowKeys.has(thread.threadId);
              const isActive = !selectionMode && Boolean(activeThread && activeThread.threadId === thread.threadId);
              const searchMatch = isSearching
                ? activeSearchMatchesById[item.id] || activeSearchMatchesById[latest.id]
                : undefined;
              const crossFolderLabel =
                isSearching &&
                searchScope === 'all' &&
                !emailBelongsToFolder(item, activeFolder, imapFolders)
                  ? getEmailFolderBadgeLabel(item)
                  : null;
              const isRowSwiping = !selectionMode && swipeVisual?.id === item.id;
              const swipeOffsetX = isRowSwiping ? swipeVisual.offsetX : 0;
              const swipeReady = isRowSwiping ? swipeVisual.ready : false;
              const swipeSettling = isRowSwiping ? swipeVisual.settling : false;
              const swipingRight = swipeOffsetX >= 0;
              const rowUnread = isMulti ? thread.hasUnread : item.unread;
              const rowStarred = isMulti ? thread.hasStarred : item.starred;
              const rowHasAtt = isMulti
                ? thread.hasAttachment
                : Boolean(item.attachment || (item.attachments && item.attachments.length > 0));
              const itemHeader = resolveHeaderForMail(item);
              const rowTitle = isMulti ? thread.participantSummary : itemHeader.listDisplaySender;
              const rowSubject = isMulti ? thread.subject : cleanMailText(item.subject);
              const rowTimeMs = isMulti ? latest.timestampMs : item.timestampMs;
              const rowTimeFallback = isMulti ? latest.time : item.time;
              const rowPreviewItem = isMulti ? latest : item;

              return (
                <li
                  key={thread.threadId}
                  role="option"
                  aria-selected={selectionMode ? isRowSelected : isActive}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    if (swipeConsumedRef.current) {
                      swipeConsumedRef.current = false;
                      return;
                    }
                    if (selectionMode) {
                      toggleRowSelection(thread.threadId, rowIndex, e.shiftKey);
                      return;
                    }
                    handleSelectThread(thread);
                  }}
                  onTouchStart={(e) => handleRowTouchStart(e, item, thread.threadId, rowIndex)}
                  onTouchMove={(e) => handleRowTouchMove(e, item)}
                  onTouchEnd={() => handleRowTouchFinish(item, true)}
                  onTouchCancel={() => handleRowTouchFinish(item, false)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (window.innerWidth < 768) {
                      openMobileSheet(item.id);
                      return;
                    }
                    const menuW = 240;
                    const menuH = 340;
                    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
                    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
                    setCtxMenu({
                      open: true,
                      x: Math.max(12, x),
                      y: Math.max(12, y),
                      targetId: item.id,
                    });
                  }}
                  className="relative shrink-0 overflow-hidden rounded-lg touch-pan-y select-none md:select-auto"
                >
                  {isRowSwiping && (
                    <div
                      aria-hidden="true"
                      className={`absolute inset-0 flex items-center px-4 rounded-lg transition-colors duration-150 ${
                        swipingRight ? 'justify-start' : 'justify-end'
                      } ${
                        item.unread
                          ? swipeReady
                            ? 'bg-light-secondary text-light-on-secondary'
                            : 'bg-light-secondary-container text-light-on-secondary-container'
                          : swipeReady
                          ? 'bg-light-primary text-light-on-primary'
                          : 'bg-light-primary/15 text-light-primary'
                      }`}
                    >
                      <div
                        className={`inline-flex items-center gap-1.5 font-label text-label-md transition-transform duration-150 ${
                          swipeReady ? 'scale-105' : 'scale-95 opacity-85'
                        }`}
                      >
                        <span className="material-symbols-outlined text-title-lg">
                          {item.unread ? 'mark_email_read' : 'mark_email_unread'}
                        </span>
                        <span>
                          {item.unread
                            ? swipeReady
                              ? '松手标为已读'
                              : '标为已读'
                            : swipeReady
                            ? '松手标为未读'
                            : '标为未读'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div
                    style={
                      isRowSwiping
                        ? { transform: `translate3d(${swipeOffsetX}px, 0, 0)` }
                        : undefined
                    }
                    className={`email-row group relative flex items-start gap-2.5 md:gap-gutter-md px-2.5 py-2 md:p-gutter-md rounded-lg md:rounded-xl cursor-pointer ${
                      isRowSwiping
                        ? swipeSettling
                          ? 'transition-transform duration-200 ease-out will-change-transform'
                          : 'will-change-transform'
                        : 'transition-colors duration-state-change'
                    } ${
                      isRowSelected
                        ? 'bg-[#FFF1EB] ring-1 ring-inset ring-light-primary/25'
                        : isActive
                        ? 'bg-light-surface-container-lowest md:bg-light-surface-container-low shadow-[0_4px_16px_-4px_rgba(35,25,20,0.06)] md:shadow-none'
                        : isRowSwiping
                        ? 'bg-light-surface'
                        : 'hover:bg-light-surface-container-low/75 active:bg-light-surface-container-low'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className={selectionMode ? 'opacity-0 pointer-events-none' : ''}>
                        <Avatar src={item.avatarImg} initials={item.initials} alt={rowTitle} />
                      </div>
                      {onBatchOperateEmails && (
                        <button
                          type="button"
                          aria-label={isRowSelected ? '取消选择此会话' : '选择此会话'}
                          aria-pressed={isRowSelected}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRowSelection(thread.threadId, rowIndex, e.shiftKey);
                          }}
                          className={`linen-touch-compact absolute inset-0 rounded-full items-center justify-center transition-opacity cursor-pointer ${
                            selectionMode
                              ? 'flex opacity-100'
                              : 'hidden md:flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto bg-light-surface/90'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-md inline-flex items-center justify-center border transition-colors ${
                              isRowSelected
                                ? 'bg-light-primary border-light-primary text-light-on-primary'
                                : 'bg-light-surface-container-lowest border-light-outline-variant/80 text-transparent hover:border-light-primary/60'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[14px] font-bold" aria-hidden="true">
                              check
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-0.5 md:gap-gutter-xs">
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <div className="flex items-center gap-gutter-xs min-w-0">
                          {rowUnread && (
                            <span
                              className="w-2 h-2 rounded-full bg-light-secondary shrink-0"
                              aria-label="未读"
                            />
                          )}
                          <span
                            className={`font-title text-title-md text-light-on-surface truncate ${
                              rowUnread ? 'font-semibold' : ''
                            }`}
                          >
                            <HighlightText text={rowTitle} terms={searchTerms} />
                          </span>
                          {isMulti && (
                            <span
                              className="px-1.5 py-[1px] rounded-md bg-light-surface-container-high text-light-on-surface-variant font-mono text-[11px] leading-tight tabular-nums shrink-0"
                              aria-label={`共 ${thread.messageCount} 封往来邮件`}
                            >
                              {thread.messageCount}
                            </span>
                          )}
                          {crossFolderLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-light-surface-container-high text-light-on-surface-variant font-label text-[10px] leading-none shrink-0">
                              {crossFolderLabel}
                            </span>
                          )}
                        </div>
                        <div className="relative flex items-center justify-end gap-1 shrink-0 min-w-[58px] h-6">
                          <time
                            className={`font-mono text-mono-sm text-light-on-surface-variant tabular-nums transition-opacity duration-150 ${
                              selectionMode ? '' : 'md:group-hover:opacity-0'
                            }`}
                          >
                            {formatEmailShortTime(rowTimeMs, rowTimeFallback)}
                          </time>
                          {!selectionMode && (
                            <button
                              type="button"
                              aria-label="更多操作"
                              onClick={(e) => {
                                e.stopPropagation();
                                openMobileSheet(item.id);
                              }}
                              className="linen-touch-compact md:hidden inline-flex items-center justify-center w-8 h-8 -mr-1.5 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                                more_horiz
                              </span>
                            </button>
                          )}
                          {!selectionMode && (
                          <div className="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150">
                            <button
                              type="button"
                              aria-label="归档"
                              title="归档"
                              onClick={(e) => {
                                e.stopPropagation();
                                onArchiveEmail(item.id);
                              }}
                              className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                                archive
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label="标星"
                              title="标星"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleStar(item.id);
                              }}
                              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center hover:bg-light-surface-container cursor-pointer ${
                                rowStarred ? 'text-light-primary' : 'text-light-on-surface-variant'
                              }`}
                            >
                              <span
                                className={`material-symbols-outlined text-body-lg ${
                                  rowStarred ? 'material-symbols-filled' : ''
                                }`}
                                aria-hidden="true"
                              >
                                star
                              </span>
                            </button>
                          </div>
                          )}
                        </div>
                      </div>
                      <p
                        className={`font-body text-body-md text-light-on-surface truncate ${
                          rowUnread ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        <HighlightText text={rowSubject} terms={searchTerms} />
                      </p>
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <p
                          className={`font-body text-body-sm text-light-on-surface-variant min-w-0 flex-1 ${
                            isSearching && searchMatch?.bodySnippet ? 'line-clamp-2 leading-snug' : 'truncate'
                          }`}
                        >
                          {showAccountAttribution && (() => {
                            const rowAcc = item.accountId ? accountById.get(item.accountId) : null;
                            return rowAcc ? (
                              <>
                                <span className="text-light-primary/90 font-medium">
                                  {getAccountCompactLabel(rowAcc)}
                                </span>
                                <span className="mx-1" aria-hidden="true">
                                  ·
                                </span>
                              </>
                            ) : null;
                          })()}
                          {isSearching && searchMatch?.bodySnippet ? (
                            <>
                              <span className="inline-block align-baseline mr-1.5 px-1.5 py-[1px] rounded bg-light-primary/10 text-light-primary font-label text-[10px] leading-tight">
                                正文
                              </span>
                              <HighlightText text={searchMatch.bodySnippet} terms={searchTerms} />
                            </>
                          ) : isSearching && searchMatch?.matchedAttachmentName ? (
                            <>
                              <span className="inline-block align-baseline mr-1.5 px-1.5 py-[1px] rounded bg-light-secondary-container/70 text-light-on-secondary-container font-label text-[10px] leading-tight">
                                附件
                              </span>
                              <HighlightText
                                text={searchMatch.matchedAttachmentName}
                                terms={searchTerms}
                              />
                            </>
                          ) : (
                            <HighlightText text={getCleanEmailPreview(rowPreviewItem)} terms={searchTerms} />
                          )}
                        </p>
                        {rowHasAtt && (
                          <span
                            className="material-symbols-outlined text-body-md text-light-on-surface-variant shrink-0 mt-0.5"
                            aria-label="含附件"
                          >
                            attach_file
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })
          ) : (
            renderedFilteredEmails.map((item, rowIndex) => {
              const isRowSelected = selectionMode && selectedRowKeys.has(item.id);
              const isActive = !selectionMode && item.id === activeMail?.id;
              const searchMatch = isSearching ? activeSearchMatchesById[item.id] : undefined;
              const crossFolderLabel =
                isSearching &&
                searchScope === 'all' &&
                !emailBelongsToFolder(item, activeFolder, imapFolders)
                  ? getEmailFolderBadgeLabel(item)
                  : null;
              const isRowSwiping = !selectionMode && swipeVisual?.id === item.id;
              const swipeOffsetX = isRowSwiping ? swipeVisual.offsetX : 0;
              const swipeReady = isRowSwiping ? swipeVisual.ready : false;
              const swipeSettling = isRowSwiping ? swipeVisual.settling : false;
              const swipingRight = swipeOffsetX >= 0;
              return (
                <li
                  key={item.id}
                  role="option"
                  aria-selected={selectionMode ? isRowSelected : isActive}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    if (swipeConsumedRef.current) {
                      swipeConsumedRef.current = false;
                      return;
                    }
                    if (selectionMode) {
                      toggleRowSelection(item.id, rowIndex, e.shiftKey);
                      return;
                    }
                    onSelectEmail(item.id);
                    onOpenMobileDetail?.();
                  }}
                  onTouchStart={(e) => handleRowTouchStart(e, item, item.id, rowIndex)}
                  onTouchMove={(e) => handleRowTouchMove(e, item)}
                  onTouchEnd={() => handleRowTouchFinish(item, true)}
                  onTouchCancel={() => handleRowTouchFinish(item, false)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (window.innerWidth < 768) {
                      openMobileSheet(item.id);
                      return;
                    }
                    const menuW = 240;
                    const menuH = 340;
                    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
                    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
                    setCtxMenu({
                      open: true,
                      x: Math.max(12, x),
                      y: Math.max(12, y),
                      targetId: item.id,
                    });
                  }}
                  className="relative shrink-0 overflow-hidden rounded-lg touch-pan-y select-none md:select-auto"
                >
                  {isRowSwiping && (
                    <div
                      aria-hidden="true"
                      className={`absolute inset-0 flex items-center px-4 rounded-lg transition-colors duration-150 ${
                        swipingRight ? 'justify-start' : 'justify-end'
                      } ${
                        item.unread
                          ? swipeReady
                            ? 'bg-light-secondary text-light-on-secondary'
                            : 'bg-light-secondary-container text-light-on-secondary-container'
                          : swipeReady
                          ? 'bg-light-primary text-light-on-primary'
                          : 'bg-light-primary/15 text-light-primary'
                      }`}
                    >
                      <div
                        className={`inline-flex items-center gap-1.5 font-label text-label-md transition-transform duration-150 ${
                          swipeReady ? 'scale-105' : 'scale-95 opacity-85'
                        }`}
                      >
                        <span className="material-symbols-outlined text-title-lg">
                          {item.unread ? 'mark_email_read' : 'mark_email_unread'}
                        </span>
                        <span>
                          {item.unread
                            ? swipeReady
                              ? '松手标为已读'
                              : '标为已读'
                            : swipeReady
                            ? '松手标为未读'
                            : '标为未读'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div
                    style={
                      isRowSwiping
                        ? { transform: `translate3d(${swipeOffsetX}px, 0, 0)` }
                        : undefined
                    }
                    className={`email-row group relative flex items-start gap-2.5 md:gap-gutter-md px-2.5 py-2 md:p-gutter-md rounded-lg md:rounded-xl cursor-pointer ${
                      isRowSwiping
                        ? swipeSettling
                          ? 'transition-transform duration-200 ease-out will-change-transform'
                          : 'will-change-transform'
                        : 'transition-colors duration-state-change'
                    } ${
                      isRowSelected
                        ? 'bg-[#FFF1EB] ring-1 ring-inset ring-light-primary/25'
                        : isActive
                        ? 'bg-light-surface-container-lowest md:bg-light-surface-container-low shadow-[0_4px_16px_-4px_rgba(35,25,20,0.06)] md:shadow-none'
                        : isRowSwiping
                        ? 'bg-light-surface'
                        : 'hover:bg-light-surface-container-low/75 active:bg-light-surface-container-low'
                    }`}
                  >
                  <div className="relative shrink-0">
                    <div className={selectionMode ? 'opacity-0 pointer-events-none' : ''}>
                      <Avatar
                        src={item.avatarImg}
                        initials={item.initials}
                        alt={resolveHeaderForMail(item).listDisplaySender}
                      />
                    </div>
                    {onBatchOperateEmails && (
                      <button
                        type="button"
                        aria-label={isRowSelected ? '取消选择此邮件' : '选择此邮件'}
                        aria-pressed={isRowSelected}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRowSelection(item.id, rowIndex, e.shiftKey);
                        }}
                        className={`linen-touch-compact absolute inset-0 rounded-full items-center justify-center transition-opacity cursor-pointer ${
                          selectionMode
                            ? 'flex opacity-100'
                            : 'hidden md:flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto bg-light-surface/90'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-md inline-flex items-center justify-center border transition-colors ${
                            isRowSelected
                              ? 'bg-light-primary border-light-primary text-light-on-primary'
                              : 'bg-light-surface-container-lowest border-light-outline-variant/80 text-transparent hover:border-light-primary/60'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px] font-bold" aria-hidden="true">
                            check
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5 md:gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <div className="flex items-center gap-gutter-xs min-w-0">
                        {item.unread && (
                          <span
                            className="w-2 h-2 rounded-full bg-light-secondary shrink-0"
                            aria-label="未读"
                          />
                        )}
                        <span
                          className={`font-title text-title-md text-light-on-surface truncate ${
                            item.unread ? 'font-semibold' : ''
                          }`}
                        >
                          <HighlightText
                            text={resolveHeaderForMail(item).listDisplaySender}
                            terms={searchTerms}
                          />
                        </span>
                        {crossFolderLabel && (
                          <span className="px-1.5 py-0.5 rounded bg-light-surface-container-high text-light-on-surface-variant font-label text-[10px] leading-none shrink-0">
                            {crossFolderLabel}
                          </span>
                        )}
                      </div>
                      <div className="relative flex items-center justify-end gap-1 shrink-0 min-w-[58px] h-6">
                        <time
                          className={`font-mono text-mono-sm text-light-on-surface-variant tabular-nums transition-opacity duration-150 ${
                            selectionMode ? '' : 'md:group-hover:opacity-0'
                          }`}
                        >
                          {formatEmailShortTime(item.timestampMs, item.time)}
                        </time>
                        {!selectionMode && (
                          <button
                            type="button"
                            aria-label="更多操作"
                            onClick={(e) => {
                              e.stopPropagation();
                              openMobileSheet(item.id);
                            }}
                            className="linen-touch-compact md:hidden inline-flex items-center justify-center w-8 h-8 -mr-1.5 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                              more_horiz
                            </span>
                          </button>
                        )}
                        {!selectionMode && (
                        <div className="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150">
                          <button
                            type="button"
                            aria-label="归档"
                            title="归档"
                            onClick={(e) => {
                              e.stopPropagation();
                              onArchiveEmail(item.id);
                            }}
                            className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                              archive
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label="标星"
                            title="标星"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleStar(item.id);
                            }}
                            className={`w-6 h-6 rounded-lg inline-flex items-center justify-center hover:bg-light-surface-container cursor-pointer ${
                              item.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                            }`}
                          >
                            <span
                              className={`material-symbols-outlined text-body-lg ${
                                item.starred ? 'material-symbols-filled' : ''
                              }`}
                              aria-hidden="true"
                            >
                              star
                            </span>
                          </button>
                        </div>
                        )}
                      </div>
                    </div>
                    <p
                      className={`font-body text-body-md text-light-on-surface truncate ${
                        item.unread ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      <HighlightText text={cleanMailText(item.subject)} terms={searchTerms} />
                    </p>
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <p
                        className={`font-body text-body-sm text-light-on-surface-variant min-w-0 flex-1 ${
                          isSearching && searchMatch?.bodySnippet ? 'line-clamp-2 leading-snug' : 'truncate'
                        }`}
                      >
                        {showAccountAttribution && (() => {
                          const rowAcc = item.accountId ? accountById.get(item.accountId) : null;
                          return rowAcc ? (
                            <>
                              <span className="text-light-primary/90 font-medium">
                                {getAccountCompactLabel(rowAcc)}
                              </span>
                              <span className="mx-1" aria-hidden="true">
                                ·
                              </span>
                            </>
                          ) : null;
                        })()}
                        {isSearching && searchMatch?.bodySnippet ? (
                          <>
                            <span className="inline-block align-baseline mr-1.5 px-1.5 py-[1px] rounded bg-light-primary/10 text-light-primary font-label text-[10px] leading-tight">
                              正文
                            </span>
                            <HighlightText text={searchMatch.bodySnippet} terms={searchTerms} />
                          </>
                        ) : isSearching && searchMatch?.matchedAttachmentName ? (
                          <>
                            <span className="inline-block align-baseline mr-1.5 px-1.5 py-[1px] rounded bg-light-secondary-container/70 text-light-on-secondary-container font-label text-[10px] leading-tight">
                              附件
                            </span>
                            <HighlightText
                              text={searchMatch.matchedAttachmentName}
                              terms={searchTerms}
                            />
                          </>
                        ) : (
                          <HighlightText text={getCleanEmailPreview(item)} terms={searchTerms} />
                        )}
                      </p>
                      {(item.attachment || (item.attachments && item.attachments.length > 0)) && (
                        <span
                          className="material-symbols-outlined text-body-md text-light-on-surface-variant shrink-0 mt-0.5"
                          aria-label="含附件"
                        >
                          attach_file
                        </span>
                      )}
                    </div>
                  </div>
                  </div>
                </li>
              );
            })
          )}

          {/* Progressive local render expansion when list has > 150 items */}
          {hasMoreLocalRender && (
            <li className="pt-1 pb-1 flex justify-center">
              <button
                type="button"
                onClick={() => setRenderLimit((prev) => prev + 120)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-low/75 hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  expand_more
                </span>
                <span>
                  继续展开本地邮件（已显示{' '}
                  {threadingActive ? renderedThreads.length : renderedFilteredEmails.length} /{' '}
                  {threadingActive ? emailThreads.length : filteredEmails.length}）
                </span>
              </button>
            </li>
          )}

          {/* Fast Header-Only Batch Load Older & Load-All Footer (strict 12px rounded-xl, zero pills) */}
          {(activeFolder === 'inbox' ||
            activeFolder.startsWith('imap:') ||
            ((activeFolder === 'sent' ||
              activeFolder === 'trash' ||
              activeFolder === 'junk' ||
              activeFolder === 'archive') &&
              imapFolders.some((f) => f.kind === activeFolder))) &&
            !searchQuery.trim() &&
            !tagFilter &&
            folderEmails.length > 0 &&
            onLoadOlderEmails && (
              <li className="pt-2 pb-1">
                {loadingAllOlder ? (
                  <div className="w-full p-2.5 rounded-xl bg-light-surface-container-low/90 border border-light-outline-variant/40 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="material-symbols-outlined text-[17px] text-light-primary animate-spin shrink-0"
                          aria-hidden="true"
                        >
                          sync
                        </span>
                        <span className="font-label text-label-sm text-light-on-surface truncate">
                          正在极速加载历史… 已新增 +{loadAllProgress?.fetched ?? 0} 封
                          {typeof loadAllProgress?.remaining === 'number' &&
                          loadAllProgress.remaining > 0
                            ? `（剩余约 ${loadAllProgress.remaining} 封）`
                            : ''}
                        </span>
                      </div>
                    </div>
                    {onStopLoadAllOlder && (
                      <button
                        type="button"
                        onClick={onStopLoadAllOlder}
                        className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-light-error-container/75 hover:bg-light-error-container text-light-on-error-container font-label text-label-md font-medium transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                          stop_circle
                        </span>
                        <span>停止加载</span>
                      </button>
                    )}
                  </div>
                ) : hasMoreOlder ? (
                  <div className="w-full flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingOlder || syncing || syncingFolder}
                      onClick={onLoadOlderEmails}
                      className="flex-1 min-w-0 h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-light-surface-container-low/85 hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm font-medium transition-colors duration-state-change cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`material-symbols-outlined text-[17px] shrink-0 ${
                          loadingOlder ? 'animate-spin text-light-primary' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {loadingOlder ? 'sync' : 'history'}
                      </span>
                      <span className="truncate">
                        {loadingOlder ? '极速加载中...' : '加载更多（100 封）'}
                      </span>
                    </button>
                    {onLoadAllOlderEmails && (
                      <button
                        type="button"
                        disabled={loadingOlder || syncing || syncingFolder}
                        onClick={onLoadAllOlderEmails}
                        className="shrink-0 h-10 inline-flex items-center justify-center gap-1 px-3.5 rounded-xl bg-light-primary/10 hover:bg-light-primary/15 border border-light-primary/20 text-light-primary font-label text-label-sm font-medium transition-colors duration-state-change cursor-pointer disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                          cloud_download
                        </span>
                        <span className="whitespace-nowrap">
                          加载全部
                          {typeof remainingOlderCount === 'number' && remainingOlderCount > 0
                            ? ` (${remainingOlderCount})`
                            : ''}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex justify-center">
                    <span className="py-2 font-label text-label-sm text-light-on-surface-variant/75">
                      已加载全部历史邮件
                    </span>
                  </div>
                )}
              </li>
            )}
        </ul>

        {/* Dedicated Sync Notice / Error Strip (never crowds keyboard shortcuts) */}
        {syncNotice && !syncing && (
          <div
            role="status"
            title={syncNotice}
            className={`shrink-0 flex items-start justify-between gap-2 px-3 py-2 rounded-lg text-label-sm font-body ${
              syncNotice.includes('失败') || syncNotice.includes('提醒') || syncNotice.includes('错误')
                ? 'bg-light-error-container/60 text-light-on-error-container'
                : 'bg-light-surface-container-low text-light-on-surface-variant'
            }`}
          >
            <div className="flex items-start gap-1.5 min-w-0 flex-1">
              <span
                className="material-symbols-outlined text-body-md shrink-0 mt-0.5"
                aria-hidden="true"
              >
                {syncNotice.includes('失败') || syncNotice.includes('提醒') || syncNotice.includes('错误')
                  ? 'error_outline'
                  : 'info'}
              </span>
              <span className="line-clamp-2 break-words leading-snug">{syncNotice}</span>
            </div>
            {onSyncNow && (
              <button
                type="button"
                onClick={() => onSyncNow()}
                className="shrink-0 px-2 py-0.5 rounded-lg bg-light-surface-container-lowest/80 hover:bg-light-surface-container-lowest text-light-on-surface font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer"
              >
                重试
              </button>
            )}
          </div>
        )}

        {/* Keyboard Shortcut Legend (Desktop / Tablet non-native only) */}
        {!isMobileNative && (
          <div className="hidden md:flex shrink-0 items-center gap-gutter-md px-1 pt-2 border-t border-light-outline-variant/25 font-label text-label-sm text-light-on-surface-variant min-w-0">
            <span className="inline-flex items-center gap-gutter-xs whitespace-nowrap">
              <kbd className="font-mono text-mono-sm px-1.5 py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant">
                J/K
              </kbd>{' '}
              切换
            </span>
            <span className="inline-flex items-center gap-gutter-xs whitespace-nowrap">
              <kbd className="font-mono text-mono-sm px-1.5 py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant">
                E
              </kbd>{' '}
              归档
            </span>
            <span className="inline-flex items-center gap-gutter-xs whitespace-nowrap">
              <kbd className="font-mono text-mono-sm px-1.5 py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant">
                R
              </kbd>{' '}
              回复
            </span>
          </div>
        )}
      </section>

      {/* Right Column: Full-Height Editorial Reading Sheet */}
      <article
        aria-label="邮件阅读视图"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } relative flex-1 min-w-0 h-full min-h-0 bg-light-surface-container-lowest rounded-none md:rounded-2xl md:border md:border-light-outline-variant/35 shadow-[0_12px_36px_-8px_rgba(35,25,20,0.06)] flex-col overflow-hidden`}
      >
        {!activeMail ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-gutter-sm text-center p-8">
            <span className="material-symbols-outlined text-display-lg text-light-on-surface-variant">
              mark_email_read
            </span>
            <p className="font-body text-body-md text-light-on-surface-variant">
              选择左侧任意一封邮件开始阅读
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Sticky Back & Quick Action Bar (< md) — streamlined 4 icons so Back never wraps on 360px */}
            <div className="flex md:hidden shrink-0 items-center justify-between gap-2 px-2 pt-[calc(0.375rem+env(safe-area-inset-top,0px))] pb-1.5 border-b border-light-outline-variant/20 bg-light-surface-container-lowest">
              <button
                type="button"
                onClick={() => onCloseMobileDetail?.()}
                aria-label="返回邮件列表"
                className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg text-light-on-surface active:bg-light-surface-container-low font-label text-label-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-lg shrink-0" aria-hidden="true">
                  arrow_back
                </span>
                <span>返回</span>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleSummary()}
                  disabled={summaryLoading}
                  aria-label={showSummary ? '收起 AI 摘要' : 'AI 摘要'}
                  title="AI 摘要"
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg transition-colors active:bg-light-surface-container-low cursor-pointer disabled:opacity-60 ${
                    showSummary || summaryLoading
                      ? 'bg-light-surface-container-low text-light-primary'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${summaryLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  >
                    {summaryLoading ? 'progress_activity' : 'auto_awesome'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleStar(activeMail.id)}
                  aria-label="标星"
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg active:bg-light-surface-container-low cursor-pointer ${
                    activeMail.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      activeMail.starred ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onDeleteEmail(activeMail.id);
                    onCloseMobileDetail?.();
                  }}
                  aria-label={isEmailInTrash(activeMail, imapFolders) ? '彻底删除邮件' : '移入已删除'}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-light-on-surface-variant active:bg-light-error-container active:text-light-on-error-container cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    {isEmailInTrash(activeMail, imapFolders) ? 'delete_forever' : 'delete_outline'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openMobileSheet(activeMail.id)}
                  aria-label="更多邮件操作"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    more_vert
                  </span>
                </button>
              </div>
            </div>

            {/* Pinned Reader Header (Desktop >= md): Toolbar + Subject + Sender Metadata */}
            <div className="hidden md:block shrink-0 px-8 pt-6 pb-5 border-b border-light-outline-variant/30">
            <div className="w-full max-w-[840px] mx-auto flex flex-col gap-4">
            {/* Desktop Reader Top Toolbar */}
            <div className="hidden md:flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex flex-wrap items-center gap-gutter-sm min-w-0">
                {FORWARD_SUBJECT_RE.test(cleanMailText(activeMail.subject)) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-light-primary/10 text-light-primary font-label text-label-sm whitespace-nowrap shrink-0">
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      forward
                    </span>
                    <span>转发邮件</span>
                  </span>
                )}
                {activeMail.tag && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAiMenuOpen(false);
                      setTagPickerOpen((o) => !o);
                    }}
                    title="点击切换或清除个人标签"
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-light-secondary-container/75 text-light-on-secondary-container hover:bg-light-secondary-container font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    <span
                      className={`w-2 h-2 rounded-xs shrink-0 ${
                        labels.find((l) => l.name === activeMail.tag)?.dotClass || 'bg-light-secondary'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{activeMail.tag}</span>
                  </button>
                )}
                {readerNotice && (
                  <span className="font-label text-label-sm text-light-secondary truncate">
                    {readerNotice}
                  </span>
                )}
              </div>

              <div className="relative flex flex-wrap items-center justify-end gap-1 2xl:gap-gutter-xs ml-auto">
                {!isMultiMessageThreadView && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTagPickerOpen(false);
                        setAiMenuOpen((o) => !o);
                      }}
                      aria-expanded={aiMenuOpen}
                      aria-haspopup="menu"
                      title={
                        summaryLoading
                          ? '正在提炼 3 行要点...'
                          : translating
                          ? '正在翻译邮件...'
                          : 'AI 助手（3 行要点提炼 / 翻译整封邮件）'
                      }
                      className={`inline-flex items-center gap-1 2xl:gap-gutter-xs px-2.5 py-1.5 2xl:px-3 rounded-lg font-label text-label-sm 2xl:text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                        aiMenuOpen ||
                        summaryLoading ||
                        translating ||
                        (showSummary && Boolean(summaryRecord)) ||
                        (showTranslation && Boolean(translation))
                          ? 'bg-light-primary/14 text-light-primary hover:bg-light-primary/20'
                          : summaryRecord || translation || activeSummaryDescriptor?.isLong
                          ? 'bg-light-surface-container-low text-light-primary hover:bg-light-primary/12'
                          : 'bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          summaryLoading || translating ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {summaryLoading || translating ? 'progress_activity' : 'auto_awesome'}
                      </span>
                      <span>
                        {summaryLoading
                          ? '提炼中...'
                          : translating
                          ? '翻译中...'
                          : 'AI 助手'}
                      </span>
                      {!summaryLoading && !translating && (
                        <span
                          className={`material-symbols-outlined text-body-md transition-transform duration-state-change ${
                            aiMenuOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        >
                          expand_more
                        </span>
                      )}
                    </button>

                    {aiMenuOpen && (
                      <div
                        role="menu"
                        aria-label="AI 助手操作"
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1.5 w-60 bg-light-surface-container-lowest rounded-xl p-1.5 shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex flex-col gap-0.5 z-30"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          disabled={summaryLoading}
                          onClick={() => {
                            setAiMenuOpen(false);
                            handleToggleSummary();
                          }}
                          className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer disabled:opacity-55 ${
                            showSummary && summaryRecord
                              ? 'bg-light-primary/10 text-light-primary'
                              : 'text-light-on-surface hover:bg-light-surface-container-low'
                          }`}
                        >
                          <span
                            className={`material-symbols-outlined text-title-md mt-0.5 shrink-0 ${
                              summaryLoading ? 'animate-spin' : 'text-light-primary'
                            }`}
                            aria-hidden="true"
                          >
                            {summaryLoading ? 'progress_activity' : 'summarize'}
                          </span>
                          <span className="flex flex-col min-w-0">
                            <span className="font-label text-label-md leading-snug">
                              {summaryLoading
                                ? '正在提炼 3 行要点...'
                                : showSummary && summaryRecord
                                ? '收起 3 行要点提炼'
                                : summaryRecord
                                ? '查看 3 行要点提炼（已缓存）'
                                : '3 行要点提炼'}
                            </span>
                            <span className="font-body text-label-sm text-light-on-surface-variant">
                              提炼结论、待办与截止时间
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          disabled={translating}
                          onClick={() => {
                            setAiMenuOpen(false);
                            handleToggleTranslate();
                          }}
                          className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer disabled:opacity-55 ${
                            showTranslation && translation
                              ? 'bg-light-secondary-container/70 text-light-on-secondary-container'
                              : 'text-light-on-surface hover:bg-light-surface-container-low'
                          }`}
                        >
                          <span
                            className={`material-symbols-outlined text-title-md mt-0.5 shrink-0 ${
                              translating ? 'animate-spin' : 'text-light-secondary'
                            }`}
                            aria-hidden="true"
                          >
                            {translating ? 'progress_activity' : 'translate'}
                          </span>
                          <span className="flex flex-col min-w-0">
                            <span className="font-label text-label-md leading-snug">
                              {translating
                                ? '正在翻译邮件...'
                                : showTranslation && translation
                                ? '切换回邮件原文'
                                : translation
                                ? '查看邮件译文（已缓存）'
                                : '翻译整封邮件'}
                            </span>
                            <span className="font-body text-label-sm text-light-on-surface-variant">
                              保留排版并在下方呈现译文
                            </span>
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleReplyMail(quickReplySourceMail || activeMail, 'reply', quickReply)}
                  aria-label="回复此邮件"
                  title="在完整信纸中回复 (Shift + R)"
                  className="inline-flex items-center gap-1 2xl:gap-gutter-xs px-2.5 py-1.5 2xl:px-3 rounded-lg bg-light-primary/10 text-light-primary hover:bg-light-primary/18 font-label text-label-sm 2xl:text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    reply
                  </span>
                  <span>回复</span>
                </button>

                {activeMailCanReplyAll && (
                  <button
                    type="button"
                    onClick={() => handleReplyMail(quickReplySourceMail || activeMail, 'reply-all', quickReply)}
                    aria-label="回复全部"
                    title="回复全部参与者 (A)"
                    className="inline-flex items-center gap-1 2xl:gap-gutter-xs px-2.5 py-1.5 2xl:px-3 rounded-lg bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-sm 2xl:text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      reply_all
                    </span>
                    <span>回复全部</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleForwardMail(quickReplySourceMail || activeMail)}
                  aria-label="转发此邮件"
                  title="转发 (F)"
                  className="inline-flex items-center gap-1 2xl:gap-gutter-xs px-2.5 py-1.5 2xl:px-3 rounded-lg bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-sm 2xl:text-label-md transition-colors duration-state-change 2xl:mr-gutter-xs whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    forward
                  </span>
                  <span>转发</span>
                </button>

                {(activeFolder === 'trash' || activeFolder === 'junk') && onRestoreEmail ? (
                  <button
                    type="button"
                    onClick={() => onRestoreEmail(activeMail.id)}
                    aria-label="恢复至收件箱"
                    title="恢复至收件箱"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 2xl:px-3 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-primary font-label text-label-sm 2xl:text-label-md whitespace-nowrap shrink-0 transition-colors duration-state-change cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      restore_from_trash
                    </span>
                    <span>恢复到收件箱</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onArchiveEmail(activeMail.id)}
                    aria-label="归档此邮件"
                    title="归档 (E)"
                    className="inline-flex items-center justify-center w-8 h-8 2xl:w-9 2xl:h-9 rounded-lg text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container hover:text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      archive
                    </span>
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAiMenuOpen(false);
                      setTagPickerOpen((o) => !o);
                    }}
                    aria-label="设置个人标签"
                    title={isMobileNative ? '设置个人标签' : '设置个人标签（快捷键 1–9，0 清除）'}
                    className={`inline-flex items-center justify-center w-8 h-8 2xl:w-9 2xl:h-9 rounded-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container hover:text-light-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                      activeMail.tag || tagPickerOpen
                        ? 'text-light-primary bg-light-surface-container-low'
                        : 'text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      label
                    </span>
                  </button>

                  {tagPickerOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full mt-1.5 w-56 bg-light-surface-container-lowest rounded-xl p-gutter-xs shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex flex-col gap-0.5 z-30"
                    >
                      <div className="px-gutter-sm py-1 flex items-center justify-between">
                        <span className="font-label text-label-sm text-light-on-surface-variant">
                          手动贴标签
                        </span>
                        {!isMobileNative && (
                          <span className="font-mono text-[11px] text-light-on-surface-variant">
                            快捷键 1–9
                          </span>
                        )}
                      </div>
                      {labels.length === 0 ? (
                        <div className="px-gutter-sm py-2 font-body text-body-sm text-light-on-surface-variant">
                          暂无个人标签
                        </div>
                      ) : (
                        labels.map((lbl, idx) => (
                          <button
                            key={lbl.id}
                            type="button"
                            onClick={() => {
                              const nextTag = activeMail.tag === lbl.name ? '' : lbl.name;
                              onChangeTag(activeMail.id, nextTag);
                              setTagPickerOpen(false);
                              showNotice(nextTag ? `已标记为「${nextTag}」` : `已取消标签「${lbl.name}」`);
                            }}
                            className="w-full text-left px-gutter-sm py-1.5 rounded-lg hover:bg-light-surface-container-low font-body text-body-sm text-light-on-surface flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2.5 h-2.5 rounded-xs shrink-0 ${lbl.dotClass}`}
                                aria-hidden="true"
                              />
                              <span className="truncate">{lbl.name}</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5 shrink-0">
                              {!isMobileNative && idx < 9 && (
                                <span className="font-mono text-[11px] text-light-on-surface-variant">
                                  {idx + 1}
                                </span>
                              )}
                              {activeMail.tag === lbl.name && (
                                <span
                                  className="material-symbols-outlined text-title-md text-light-secondary"
                                  aria-hidden="true"
                                >
                                  check
                                </span>
                              )}
                            </span>
                          </button>
                        ))
                      )}
                      {activeMail.tag && (
                        <>
                          <div className="h-px bg-light-surface-container-high my-0.5" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => {
                              onChangeTag(activeMail.id, '');
                              setTagPickerOpen(false);
                              showNotice('已清除当前标签');
                            }}
                            className="w-full text-left px-gutter-sm py-1.5 rounded-lg hover:bg-light-surface-container-low font-body text-body-sm text-light-on-surface-variant flex items-center justify-between cursor-pointer"
                          >
                            <span>清除当前标签</span>
                            <span className="font-mono text-[11px]">0</span>
                          </button>
                        </>
                      )}
                      {onOpenLabelSettings && (
                        <>
                          <div className="h-px bg-light-surface-container-high my-0.5" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => {
                              setTagPickerOpen(false);
                              onOpenLabelSettings();
                            }}
                            className="w-full text-left px-gutter-sm py-1.5 rounded-lg hover:bg-light-surface-container-low font-label text-label-sm text-light-primary cursor-pointer"
                          >
                            管理个人标签…
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onToggleStar(activeMail.id)}
                  aria-label="标星"
                  title="标星 (S)"
                  className={`inline-flex items-center justify-center w-8 h-8 2xl:w-9 2xl:h-9 rounded-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container hover:text-light-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                    activeMail.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      activeMail.starred ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteEmail(activeMail.id)}
                  aria-label={isEmailInTrash(activeMail, imapFolders) ? '彻底删除邮件' : '移入已删除'}
                  title={isEmailInTrash(activeMail, imapFolders) ? '彻底删除（不可恢复）' : '移入已删除'}
                  className={`inline-flex items-center justify-center w-8 h-8 2xl:w-9 2xl:h-9 rounded-lg transition-colors duration-state-change ease-state-change hover:bg-light-error-container hover:text-light-on-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                    isEmailInTrash(activeMail, imapFolders)
                      ? 'text-light-error'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    {isEmailInTrash(activeMail, imapFolders) ? 'delete_forever' : 'delete_outline'}
                  </span>
                </button>
              </div>
            </div>

            {/* Editorial Subject Line + Optional Conversation Thread Controls */}
            {isMultiMessageThreadView && activeThread ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                  <h2 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface text-balance">
                    <HighlightText
                      text={cleanMailText(activeThread.subject)}
                      terms={searchTerms}
                    />
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-light-surface-container text-light-on-surface-variant font-label text-label-sm tabular-nums whitespace-nowrap shrink-0">
                    共 {activeThread.messageCount} 封往来
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleSummary}
                    disabled={summaryLoading}
                    title={
                      summaryLoading
                        ? '正在提炼整串要点...'
                        : showSummary && summaryRecord
                        ? '收起提炼'
                        : summaryRecord
                        ? '查看整串提炼（已缓存）'
                        : 'AI 3 行提炼整串往来'
                    }
                    className={`linen-touch-compact inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                      showSummary && summaryRecord
                        ? 'bg-light-primary/16 text-light-primary hover:bg-light-primary/22'
                        : 'bg-light-primary/10 text-light-primary hover:bg-light-primary/16'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-body-lg ${
                        summaryLoading ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    >
                      {summaryLoading ? 'progress_activity' : 'summarize'}
                    </span>
                    <span>
                      {summaryLoading
                        ? '提炼中...'
                        : showSummary && summaryRecord
                        ? '收起提炼'
                        : summaryRecord
                        ? '查看提炼'
                        : '提炼整串'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleExpandAllThread}
                    className="linen-touch-compact inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                      {allThreadMessagesExpanded ? 'unfold_less' : 'unfold_more'}
                    </span>
                    <span>{allThreadMessagesExpanded ? '折叠历史' : '全部展开'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface text-balance">
                  <HighlightText
                    text={
                      showTranslation && translation
                        ? cleanMailText(translation.subject)
                        : cleanMailText(activeMail.subject)
                    }
                    terms={searchTerms}
                  />
                </h2>

                {/* Sender / To / CC Metadata */}
                {(() => {
                  const activeHeader = resolveHeaderForMail(activeMail);
                  const fullTimeLabel = formatEmailFullTime(
                    activeMail.timestampMs,
                    activeMail.fullTime
                  );
                  return (
                    <EmailHeaderMetadataLines
                      avatar={
                        <Avatar
                          src={activeMail.avatarImg}
                          initials={activeMail.initials}
                          alt={activeHeader.fromName}
                        />
                      }
                      header={activeHeader}
                      fullTimeLabel={fullTimeLabel}
                      expanded={headerDetailsExpanded}
                      onToggleExpanded={() => setHeaderDetailsExpanded((v) => !v)}
                      searchTerms={searchTerms}
                    />
                  );
                })()}
              </>
            )}

            </div>
            </div>

            {/* Compact In-Email Search Highlight Match Bar */}
            {isSearching && (
              <div
                aria-label="邮件正文匹配定位"
                className="shrink-0 px-4 md:px-8 py-2 bg-light-surface-container-low/75 border-b border-light-surface-container-high"
              >
                <div className="w-full max-w-[840px] mx-auto flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 font-label text-label-sm text-light-on-surface-variant">
                  <span className="material-symbols-outlined text-body-md text-light-primary shrink-0" aria-hidden="true">
                    find_in_page
                  </span>
                  <span className="truncate">
                    {readerHitCount > 0 ? (
                      <>
                        正文匹配{' '}
                        <span className="font-mono tabular-nums font-semibold text-light-primary">
                          {activeHitIndex + 1} / {readerHitCount}
                        </span>{' '}
                        处
                      </>
                    ) : (
                      '已高亮发件人、主题或附件中的匹配关键词'
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {readerHitCount > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleJumpSearchHit(-1)}
                        aria-label="上一处匹配"
                        title="上一处匹配"
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-light-surface-container-lowest hover:bg-light-surface-container text-light-on-surface font-label text-label-sm ring-1 ring-light-outline-variant/30 transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                          keyboard_arrow_up
                        </span>
                        <span>上一处</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleJumpSearchHit(1)}
                        aria-label="下一处匹配"
                        title="下一处匹配"
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-light-surface-container-lowest hover:bg-light-surface-container text-light-on-surface font-label text-label-sm ring-1 ring-light-outline-variant/30 transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                          keyboard_arrow_down
                        </span>
                        <span>下一处</span>
                      </button>
                    </>
                  )}
                  {onClearSearch && (
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                    >
                      <span>清除高亮</span>
                    </button>
                  )}
                </div>
                </div>
              </div>
            )}

            {/* Independently Scrollable Email Body + Mobile Scrollable Header + Attachments */}
            <div
              ref={readerBodyRef}
              className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-4 pt-3.5 pb-28 md:px-8 md:py-7 linen-scroll"
            >
              <div className="w-full max-w-[840px] mx-auto flex flex-col gap-4 md:gap-6">
              {/* Mobile Scrollable Reader Header (< md): scrolls with body to reclaim reading height */}
              <div className="md:hidden flex flex-col gap-3 pb-3.5 border-b border-light-outline-variant/25">
                {(FORWARD_SUBJECT_RE.test(cleanMailText(activeMail.subject)) ||
                  Boolean(activeMail.tag) ||
                  (isMultiMessageThreadView && Boolean(activeThread)) ||
                  Boolean(readerNotice)) && (
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {FORWARD_SUBJECT_RE.test(cleanMailText(activeMail.subject)) && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-light-primary/10 text-light-primary font-label text-[11px] whitespace-nowrap shrink-0">
                        <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                          forward
                        </span>
                        <span>转发邮件</span>
                      </span>
                    )}
                    {activeMail.tag && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-light-secondary-container/75 text-light-on-secondary-container font-label text-[11px] whitespace-nowrap shrink-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-xs shrink-0 ${
                            labels.find((l) => l.name === activeMail.tag)?.dotClass || 'bg-light-secondary'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{activeMail.tag}</span>
                      </span>
                    )}
                    {isMultiMessageThreadView && activeThread && (
                      <span className="px-2 py-0.5 rounded-lg bg-light-surface-container text-light-on-surface-variant font-label text-[11px] tabular-nums whitespace-nowrap shrink-0">
                        共 {activeThread.messageCount} 封往来
                      </span>
                    )}
                    {readerNotice && (
                      <span className="font-label text-[11.5px] text-light-secondary truncate">
                        {readerNotice}
                      </span>
                    )}
                  </div>
                )}

                <h2 className="font-title font-bold text-[19px] leading-[1.38] tracking-[-0.01em] text-light-on-surface break-words">
                  <HighlightText
                    text={
                      isMultiMessageThreadView && activeThread
                        ? cleanMailText(activeThread.subject)
                        : showTranslation && translation
                        ? cleanMailText(translation.subject)
                        : cleanMailText(activeMail.subject)
                    }
                    terms={searchTerms}
                  />
                </h2>

                {isMultiMessageThreadView && activeThread ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleSummary}
                      disabled={summaryLoading}
                      className={`linen-touch-compact inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                        showSummary && summaryRecord
                          ? 'bg-light-primary/16 text-light-primary'
                          : 'bg-light-primary/10 text-light-primary'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-body-lg ${
                          summaryLoading ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {summaryLoading ? 'progress_activity' : 'summarize'}
                      </span>
                      <span>
                        {summaryLoading
                          ? '提炼中...'
                          : showSummary && summaryRecord
                          ? '收起提炼'
                          : summaryRecord
                          ? '查看提炼'
                          : '提炼整串'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleExpandAllThread}
                      className="linen-touch-compact inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                        {allThreadMessagesExpanded ? 'unfold_less' : 'unfold_more'}
                      </span>
                      <span>{allThreadMessagesExpanded ? '折叠历史' : '全部展开'}</span>
                    </button>
                  </div>
                ) : (
                  (() => {
                    const activeHeader = resolveHeaderForMail(activeMail);
                    const fullTimeLabel = formatEmailFullTime(
                      activeMail.timestampMs,
                      activeMail.fullTime
                    );
                    return (
                      <EmailHeaderMetadataLines
                        avatar={
                          <Avatar
                            src={activeMail.avatarImg}
                            initials={activeMail.initials}
                            alt={activeHeader.fromName}
                            size="compact"
                          />
                        }
                        header={activeHeader}
                        fullTimeLabel={fullTimeLabel}
                        expanded={headerDetailsExpanded}
                        onToggleExpanded={() => setHeaderDetailsExpanded((v) => !v)}
                        searchTerms={searchTerms}
                      />
                    );
                  })()
                )}
              </div>
              {isMultiMessageThreadView && activeThread ? (
                <>
                  {(showSummary || summaryLoading || summaryError) && (
                    <EmailSummaryCard
                      scope="thread"
                      record={summaryRecord}
                      fromCache={summaryFromCache}
                      loading={summaryLoading}
                      error={summaryError}
                      onRefresh={() => void runSummary(true)}
                      onClose={() => {
                        setShowSummary(false);
                        setSummaryError(null);
                      }}
                      onOpenAiSettings={onOpenAiSettings}
                      onShowNotice={showNotice}
                    />
                  )}
                  <ThreadConversationReader
                    thread={activeThread}
                    expandedMap={expandedThreadMap}
                    onToggleExpand={handleToggleThreadMessageExpand}
                    ownEmailsLower={ownEmailsLower}
                    imapFolders={imapFolders}
                    userName={userName}
                    userEmail={userEmail}
                    accountEmailById={accountEmailById}
                    searchTerms={searchTerms}
                    activeLlm={activeLlm}
                    translationTargetLang={translationTargetLang}
                    onReplyMessage={(msg, mode) => handleReplyMail(msg, mode)}
                    onForwardMessage={(msg) => handleForwardMail(msg)}
                    canReplyAll={canReplyAllForMail}
                    onToggleStar={onToggleStar}
                    onDownloadAttachment={onDownloadAttachment}
                    onShowNotice={showNotice}
                    onFetchEmailHtml={onFetchEmailHtml}
                    onOpenAiSettings={onOpenAiSettings}
                    getFolderLabel={getEmailFolderBadgeLabel}
                  />
                </>
              ) : (
                <>
              {/* Mobile Compact Long-Email / Cached 3-Line Summary Trigger Capsule */}
              {!showSummary &&
                !summaryLoading &&
                !summaryError &&
                (activeSummaryDescriptor?.isLong || Boolean(summaryRecord)) && (
                  <div className="md:hidden flex items-center">
                    <button
                      type="button"
                      onClick={handleToggleSummary}
                      className="linen-touch-compact inline-flex items-center gap-1.5 h-[30px] px-3 rounded-lg bg-light-surface-container-low/90 hover:bg-light-primary/12 border border-light-primary/20 text-light-primary font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                        summarize
                      </span>
                      <span>
                        {summaryRecord
                          ? '查看已缓存的 3 行提炼'
                          : '长邮件 · 点击 AI 3 行提炼'}
                      </span>
                    </button>
                  </div>
                )}

              {/* Structured AI 3-Line Email Summary Card (On-Demand Only) */}
              {(showSummary || summaryLoading || summaryError) && (
                <EmailSummaryCard
                  scope="single"
                  record={summaryRecord}
                  fromCache={summaryFromCache}
                  loading={summaryLoading}
                  error={summaryError}
                  onRefresh={() => void runSummary(true)}
                  onClose={() => {
                    setShowSummary(false);
                    setSummaryError(null);
                  }}
                  onOpenAiSettings={onOpenAiSettings}
                  onShowNotice={showNotice}
                />
              )}

              {/* Quiet Whole-Email Translation Control Strip */}
              {showTranslation && translation && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-light-surface-container-low/80 border border-light-outline-variant/25">
                  <div className="flex flex-wrap items-center gap-2 text-body-sm text-light-on-surface-variant min-w-0">
                    <span className="font-label text-label-md text-light-secondary">译文</span>
                    <span aria-hidden="true">·</span>
                    <span>{getLangLabel(translation.targetLang)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{translation.providerLabel}</span>
                    {translationFromCache && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>本地缓存</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="选择目标语言"
                      value={selectedTargetLang}
                      disabled={translating}
                      onChange={(e) =>
                        void runTranslate(e.target.value as TranslationTargetLang, false)
                      }
                      className="px-2.5 py-1 rounded-md bg-light-surface-container-lowest border border-light-outline-variant/30 font-label text-label-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none cursor-pointer disabled:opacity-60"
                    >
                      {TRANSLATION_LANG_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={translating}
                      onClick={() => void runTranslate(selectedTargetLang, true)}
                      title="跳过缓存重新翻译"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`material-symbols-outlined text-body-md ${
                          translating ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        refresh
                      </span>
                      <span>重新翻译</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTranslation(false)}
                      className="px-2.5 py-1 rounded-md text-light-primary hover:bg-light-surface-container font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      查看原文
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Translation Error Recovery Bar */}
              {translationError && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-light-error-container/55 text-light-on-error-container">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
                      error_outline
                    </span>
                    <span className="font-body text-body-sm">{translationError.message}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {translationError.code === 'NO_AI_KEY' && onOpenAiSettings && (
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="px-3 py-1 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        去配置 AI 模型
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={translating}
                      onClick={() => void runTranslate(selectedTargetLang, true)}
                      className="px-3 py-1 rounded-lg bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      重试
                    </button>
                    <button
                      type="button"
                      aria-label="关闭错误提示"
                      onClick={() => setTranslationError(null)}
                      className="w-7 h-7 rounded-lg inline-flex items-center justify-center hover:bg-light-surface-container-lowest/60 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Top-Pinned Attachments Strip (Immediate access above long email body) */}
              {(() => {
                const mailAttachments =
                  activeMail.attachments && activeMail.attachments.length > 0
                    ? activeMail.attachments
                    : activeMail.attachment
                    ? [activeMail.attachment]
                    : [];
                if (mailAttachments.length === 0) return null;
                return (
                  <div className="flex flex-col gap-2 pb-3 border-b border-light-outline-variant/20">
                    <div className="flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                      <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                        attach_file
                      </span>
                      <span>附件</span>
                      <span aria-hidden="true">·</span>
                      <span>{mailAttachments.length} 个</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-gutter-sm">
                      {mailAttachments.map((att, attIdx) => (
                        <button
                          key={att.id || `${att.name}-${attIdx}`}
                          type="button"
                          onClick={async () => {
                            const msg = await onDownloadAttachment(activeMail, att);
                            showNotice(msg);
                          }}
                          className="linen-touch-compact inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-light-surface-container-low/85 hover:bg-light-surface-container border border-light-outline-variant/25 transition-colors duration-state-change text-light-on-surface cursor-pointer text-left max-w-full"
                        >
                          <span
                            className="material-symbols-outlined text-[17px] text-light-primary shrink-0"
                            aria-hidden="true"
                          >
                            description
                          </span>
                          <span className="font-label text-label-md text-light-on-surface truncate max-w-[200px] sm:max-w-[260px]">
                            <HighlightText text={att.name} terms={searchTerms} />
                          </span>
                          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">
                            {att.size}
                          </span>
                          <span
                            className="material-symbols-outlined text-[16px] text-light-primary shrink-0"
                            aria-hidden="true"
                          >
                            download
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Email Body (Original Rich HTML / Smart Plain Text / Whole-Email Translation) */}
              <EmailBodyRenderer
                emailId={
                  showTranslation && translation
                    ? `${activeMail.id}-tr-${translation.targetLang}-${translation.engine}`
                    : activeMail.id
                }
                subject={showTranslation && translation ? translation.subject : activeMail.subject}
                paragraphs={
                  showTranslation && translation ? translation.paragraphs : activeMail.paragraphs
                }
                bodyHtml={activeMail.bodyHtml}
                isTranslated={showTranslation && Boolean(translation)}
                loadingHtml={loadingHtmlEmailId === activeMail.id}
                signoff={showTranslation && translation ? '' : activeMail.signoff}
                highlightTerms={searchTerms}
              />
                </>
              )}
              </div>
            </div>

            {/* Pinned Reply Bar: Floating frosted reply island on mobile (< md), full auto-grow quick reply on desktop (>= md) */}
            <div className="absolute inset-x-0 bottom-0 z-20 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] bg-gradient-to-t from-light-surface-container-lowest via-light-surface-container-lowest/85 to-transparent pointer-events-none md:pointer-events-auto md:static md:z-auto md:shrink-0 md:px-8 md:pb-5 md:pt-3.5 md:border-t md:border-light-surface-container-high/70 md:bg-light-surface-container-lowest md:bg-none">
              <div className="w-full max-w-[840px] mx-auto pointer-events-auto rounded-[18px] bg-white/90 backdrop-blur-xl border border-light-outline-variant/45 shadow-[0_8px_24px_rgba(45,34,29,0.08)] p-2 md:p-0 md:rounded-none md:bg-transparent md:backdrop-blur-none md:border-0 md:shadow-none">
                {/* Mobile Collapsed Action Strip (< md when !mobileQuickReplyOpen) */}
                {!mobileQuickReplyOpen && (
                  <div className="flex md:hidden items-center gap-1 min-h-[40px]">
                    <button
                      type="button"
                      onClick={() => focusQuickReplyInput(true)}
                      className="linen-touch-compact flex-1 min-w-0 h-10 px-3 rounded-xl bg-light-surface-container-low/95 border border-light-outline-variant/25 text-left flex items-center gap-2 text-light-on-surface-variant active:bg-light-surface-container transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant shrink-0" aria-hidden="true">
                        edit_note
                      </span>
                      <span className="font-body text-body-sm truncate">
                        {quickReply.trim()
                          ? `[草稿] ${quickReply.trim()}`
                          : `快速回复 ${(quickReplySourceMail || activeMail).sender.replace('我 → ', '')}…`}
                      </span>
                    </button>
                    {activeMailReplyAllTargets.isMulti && (
                      <button
                        type="button"
                        onClick={() =>
                          handleReplyMail(quickReplySourceMail || activeMail, 'reply-all', quickReply)
                        }
                        aria-label={`回复全部 (${activeMailReplyAllTargets.totalCount}人)`}
                        title="回复全部"
                        className="linen-touch-compact inline-flex items-center justify-center w-10 h-10 rounded-lg bg-light-surface-container-low/90 text-light-primary active:bg-light-surface-container shrink-0 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                          reply_all
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReplyMail(quickReplySourceMail || activeMail, 'reply', quickReply)}
                      aria-label="在完整信纸中回复"
                      title="回复"
                      className={`linen-touch-compact inline-flex items-center justify-center w-10 h-10 rounded-lg active:bg-light-surface-container-low shrink-0 cursor-pointer ${
                        activeMailReplyAllTargets.isMulti
                          ? 'text-light-on-surface-variant'
                          : 'text-light-primary'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                        reply
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleForwardMail(quickReplySourceMail || activeMail)}
                      aria-label="转发邮件"
                      title="转发"
                      className="linen-touch-compact inline-flex items-center justify-center w-10 h-10 rounded-lg text-light-on-surface-variant active:bg-light-surface-container-low shrink-0 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                        forward
                      </span>
                    </button>
                  </div>
                )}

                {/* Expanded Inline Quick Reply Composer (always visible on >= md; shown on < md when expanded) */}
                <div
                  className={`${
                    mobileQuickReplyOpen ? 'flex' : 'hidden md:flex'
                  } bg-light-surface-container-low/80 border border-light-outline-variant/25 focus-within:border-light-primary/40 rounded-xl px-3 py-2.5 md:p-gutter-md flex-col gap-2 md:gap-gutter-sm transition-colors`}
                >
                  {/* Mobile Reply / Reply-All Mode Switcher (< md, multi-recipient only) */}
                  {activeMailReplyAllTargets.isMulti && (
                    <div className="flex md:hidden items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQuickReplyMode('reply')}
                        className={`linen-touch-compact h-7 px-2.5 rounded-lg font-label text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
                          quickReplyMode === 'reply'
                            ? 'bg-light-surface-container-lowest text-light-primary font-semibold border border-light-primary/30 shadow-[0_1px_2px_rgba(45,34,29,0.06)]'
                            : 'text-light-on-surface-variant hover:bg-light-surface-container'
                        }`}
                      >
                        仅回复发件人
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickReplyMode('reply-all')}
                        className={`linen-touch-compact h-7 px-2.5 rounded-lg font-label text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
                          quickReplyMode === 'reply-all'
                            ? 'bg-light-surface-container-lowest text-light-primary font-semibold border border-light-primary/30 shadow-[0_1px_2px_rgba(45,34,29,0.06)]'
                            : 'text-light-on-surface-variant hover:bg-light-surface-container'
                        }`}
                      >
                        回复全部 ({activeMailReplyAllTargets.totalCount}人)
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 min-h-[26px] max-h-[32px]">
                    <div className="flex items-center gap-1.5 md:gap-gutter-sm min-w-0 flex-1">
                      <span className="font-label text-label-sm md:text-label-md text-light-on-surface-variant shrink-0">
                        <span className="md:hidden">
                          {quickReplyMode === 'reply-all' && activeMailReplyAllTargets.isMulti
                            ? '全员'
                            : '回复'}
                        </span>
                        <span className="hidden md:inline">回复</span>
                      </span>
                      {activeMailReplyTarget ? (
                        replyRecipientVisible ? (
                          <span className="inline-flex items-center gap-1 pl-2 pr-1 h-[26px] rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/40 text-light-on-surface max-w-full min-w-0">
                            <span className="font-label text-label-sm truncate">
                              <span className="md:hidden">
                                {quickReplyMode === 'reply-all' && activeMailReplyAllTargets.isMulti
                                  ? `${activeMailReplyAllTargets.recipients.join(', ')}${
                                      activeMailReplyAllTargets.ccList.length > 0
                                        ? ` · 抄送 ${activeMailReplyAllTargets.ccList.length} 人`
                                        : ''
                                    }`
                                  : activeMailReplyTarget}
                              </span>
                              <span className="hidden md:inline">{activeMailReplyTarget}</span>
                            </span>
                            <button
                              type="button"
                              aria-label="移除收件人"
                              onClick={() => setReplyRecipientVisible(false)}
                              className="linen-touch-compact inline-flex items-center justify-center w-5 h-5 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change shrink-0 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                close
                              </span>
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReplyRecipientVisible(true)}
                            className="linen-touch-compact h-[26px] px-1.5 font-label text-label-sm text-light-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            + 恢复收件人
                          </button>
                        )
                      ) : (
                        <span className="font-label text-label-sm text-light-on-surface-variant/80 truncate">
                          无可用收件人地址
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {replyToast && (
                        <span className="font-label text-label-sm md:text-label-md text-light-secondary shrink-0">
                          {replyToast}
                        </span>
                      )}
                      {/* Mobile compact expand-to-full & collapse controls */}
                      <button
                        type="button"
                        aria-label="展开全屏写信页"
                        title="展开全屏写信页"
                        onClick={() =>
                          handleReplyMail(
                            quickReplySourceMail || activeMail,
                            quickReplyMode === 'reply-all' && activeMailReplyAllTargets.isMulti
                              ? 'reply-all'
                              : 'reply',
                            quickReply
                          )
                        }
                        className="linen-touch-compact inline-flex md:hidden items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          open_in_full
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="收起快捷回复"
                        title="收起快捷回复"
                        onClick={() => setMobileQuickReplyOpen(false)}
                        className="linen-touch-compact inline-flex md:hidden items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          keyboard_arrow_down
                        </span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    ref={quickReplyRef}
                    rows={mobileQuickReplyOpen ? 3 : 2}
                    value={quickReply}
                    onChange={(e) => setQuickReply(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleSendReply();
                      }
                    }}
                    placeholder={
                      isMobileNative
                        ? '输入回复内容...'
                        : `输入回复内容，按 ${isMac ? '⌘' : 'Ctrl'} + Enter 快速发送...`
                    }
                    className="w-full bg-transparent border-0 p-0 font-body text-body-md leading-relaxed text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none resize-none"
                  />

                  <div className="flex items-center justify-between gap-2 pt-0.5 md:pt-gutter-xs">
                    <div className="flex items-center gap-1 md:gap-gutter-xs min-w-0">
                      <button
                        type="button"
                        aria-label="展开完整写信页"
                        title="展开完整写信页（带原邮件引用与附件）"
                        onClick={() => handleReplyMail(quickReplySourceMail || activeMail, 'reply', quickReply)}
                        className="linen-touch-compact hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          open_in_full
                        </span>
                        <span>展开完整写信页</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!quickReply.trim() || !replyRecipientVisible}
                      onClick={handleSendReply}
                      className="linen-touch-compact inline-flex items-center justify-center h-9 md:h-9 px-4 md:px-5 rounded-xl bg-light-primary text-light-on-primary transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <span className="font-label text-label-md md:hidden">
                        {quickReplyMode === 'reply-all' && activeMailReplyAllTargets.isMulti
                          ? '回复全部'
                          : '发送回复'}
                      </span>
                      <span className="font-label text-label-md hidden md:inline">发送回复</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </article>
      </div>

      {/* Email Right-Click Context Menu */}
      {ctxMenu.open && ctxTargetMail && (
        <div
          role="menu"
          aria-label="邮件右键操作列表"
          onClick={(e) => e.stopPropagation()}
          style={{ top: `${ctxMenu.y}px`, left: `${ctxMenu.x}px` }}
          className="fixed z-40 w-60 bg-light-surface-container-lowest rounded-xl p-gutter-xs shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex flex-col gap-0.5"
        >
          <div className="px-gutter-sm py-1 flex items-center justify-between">
            <span className="font-label text-label-sm text-light-on-surface-variant truncate">
              {ctxTargetMail.sender} · 快捷操作
            </span>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (ctxTargetMail.id !== activeMail?.id) {
                pendingQuickReplyMailIdRef.current = ctxTargetMail.id;
              }
              onSelectEmail(ctxTargetMail.id);
              setCtxMenu((p) => ({ ...p, open: false }));
              focusQuickReplyInput(true);
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                reply
              </span>
              <span>快捷回复</span>
            </span>
            <kbd className="font-mono text-mono-sm text-light-on-surface-variant">R</kbd>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCtxMenu((p) => ({ ...p, open: false }));
              handleReplyMail(ctxTargetMail, 'reply');
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                open_in_full
              </span>
              <span>在完整信纸中回复</span>
            </span>
            <kbd className="font-mono text-mono-sm text-light-on-surface-variant">Shift+R</kbd>
          </button>

          {canReplyAllForMail(ctxTargetMail) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu((p) => ({ ...p, open: false }));
                handleReplyMail(ctxTargetMail, 'reply-all');
              }}
              className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
            >
              <span className="flex items-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  reply_all
                </span>
                <span>回复全部</span>
              </span>
              <kbd className="font-mono text-mono-sm text-light-on-surface-variant">A</kbd>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCtxMenu((p) => ({ ...p, open: false }));
              handleForwardMail(ctxTargetMail);
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                forward
              </span>
              <span>转发</span>
            </span>
            <kbd className="font-mono text-mono-sm text-light-on-surface-variant">F</kbd>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleRead(ctxTargetMail.id);
              setCtxMenu((p) => ({ ...p, open: false }));
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                mark_email_read
              </span>
              <span>{ctxTargetMail.unread ? '标记为已读' : '标记为未读'}</span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleStar(ctxTargetMail.id);
              setCtxMenu((p) => ({ ...p, open: false }));
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-title-md text-light-primary material-symbols-filled"
                aria-hidden="true"
              >
                star
              </span>
              <span>{ctxTargetMail.starred ? '取消星标' : '添加星标'}</span>
            </span>
            <kbd className="font-mono text-mono-sm text-light-on-surface-variant">S</kbd>
          </button>

          {onMoveEmailToFolder && (
            <div className="relative group/folder-move">
              <button
                type="button"
                aria-haspopup="menu"
                className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
              >
                <span className="flex items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-title-md text-light-primary"
                    aria-hidden="true"
                  >
                    drive_file_move
                  </span>
                  <span>移动到文件夹</span>
                </span>
                <span
                  className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>

              <div
                role="menu"
                aria-label="选择目标文件夹"
                className="hidden group-hover/folder-move:flex absolute left-full top-0 ml-1.5 w-52 max-h-64 overflow-y-auto linen-scroll bg-light-surface-container-lowest rounded-xl p-gutter-xs shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex-col gap-0.5 z-50"
              >
                {(
                  [
                    { key: 'inbox', label: '收件箱' },
                    { key: 'archive', label: '归档' },
                    { key: 'junk', label: '垃圾邮件' },
                    { key: 'trash', label: '已删除' },
                  ] as const
                ).map((sysTarget) => {
                  const isHere = emailBelongsToFolder(ctxTargetMail, sysTarget.key, imapFolders);
                  return (
                    <button
                      key={sysTarget.key}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onMoveEmailToFolder(ctxTargetMail.id, sysTarget.key, sysTarget.label);
                        setCtxMenu((p) => ({ ...p, open: false }));
                      }}
                      className="w-full flex items-center justify-between px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
                    >
                      <span className="truncate">{sysTarget.label}</span>
                      {isHere && (
                        <span
                          className="material-symbols-outlined text-title-md text-light-secondary shrink-0"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      )}
                    </button>
                  );
                })}

                {customImapFolders.length > 0 && (
                  <div className="h-px bg-light-surface-container-high my-0.5" aria-hidden="true" />
                )}

                {customImapFolders.map((folder) => {
                  const isHere = ctxTargetMail.folder === folder.folderKey && !ctxTargetMail.archived;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onMoveEmailToFolder(ctxTargetMail.id, folder.folderKey, folder.displayName);
                        setCtxMenu((p) => ({ ...p, open: false }));
                      }}
                      className="w-full flex items-center justify-between px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
                    >
                      <span className="truncate">{folder.displayName}</span>
                      {isHere && (
                        <span
                          className="material-symbols-outlined text-title-md text-light-secondary shrink-0"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      )}
                    </button>
                  );
                })}

                {customImapFolders.length === 0 && (
                  <div className="px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                    暂无自定义文件夹，可点列表上方「+」新建
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="relative group/move">
            <button
              type="button"
              aria-haspopup="menu"
              className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
            >
              <span className="flex items-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-title-md text-light-secondary"
                  aria-hidden="true"
                >
                  label
                </span>
                <span>设置个人标签</span>
              </span>
              <span
                className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>

            <div
              role="menu"
              aria-label="选择目标标签"
              className="hidden group-hover/move:flex absolute left-full top-0 ml-1.5 w-48 bg-light-surface-container-lowest rounded-xl p-gutter-xs shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex-col gap-0.5 z-50"
            >
              {labels.length === 0 ? (
                <div className="px-gutter-sm py-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                  暂无个人标签，请在「系统设置 → 个人标签」中新建
                </div>
              ) : (
                labels.map((lbl, idx) => (
                  <button
                    key={lbl.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onChangeTag(ctxTargetMail.id, ctxTargetMail.tag === lbl.name ? '' : lbl.name);
                      setCtxMenu((p) => ({ ...p, open: false }));
                    }}
                    className="w-full flex items-center justify-between gap-2 px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-xs shrink-0 ${lbl.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{lbl.name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {idx < 9 && (
                        <span className="font-mono text-[11px] text-light-on-surface-variant">
                          {idx + 1}
                        </span>
                      )}
                      {ctxTargetMail.tag === lbl.name && (
                        <span
                          className="material-symbols-outlined text-title-md text-light-secondary shrink-0"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      )}
                    </span>
                  </button>
                ))
              )}
              {ctxTargetMail.tag && (
                <>
                  <div className="h-px bg-light-surface-container-high my-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onChangeTag(ctxTargetMail.id, '');
                      setCtxMenu((p) => ({ ...p, open: false }));
                    }}
                    className="w-full flex items-center justify-between px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low font-body text-body-sm transition-colors duration-state-change cursor-pointer"
                  >
                    <span>清除当前标签</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="h-px bg-light-surface-container-high my-1" aria-hidden="true" />

          {isEmailInTrash(ctxTargetMail, imapFolders) && onRestoreEmail ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onRestoreEmail(ctxTargetMail.id);
                setCtxMenu((p) => ({ ...p, open: false }));
              }}
              className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-primary hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  restore_from_trash
                </span>
                <span>恢复到收件箱</span>
              </span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onArchiveEmail(ctxTargetMail.id);
                setCtxMenu((p) => ({ ...p, open: false }));
              }}
              className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-on-surface hover:bg-light-surface-container-low font-body text-body-md transition-colors duration-state-change cursor-pointer"
            >
              <span className="flex items-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-title-md text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  archive
                </span>
                <span>归档</span>
              </span>
              <kbd className="font-mono text-mono-sm text-light-on-surface-variant">E</kbd>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDeleteEmail(ctxTargetMail.id);
              setCtxMenu((p) => ({ ...p, open: false }));
            }}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-light-error hover:bg-light-error-container hover:text-light-on-error-container font-body text-body-md transition-colors duration-state-change cursor-pointer"
          >
            <span className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {isEmailInTrash(ctxTargetMail, imapFolders) ? 'delete_forever' : 'delete_outline'}
              </span>
              <span>
                {isEmailInTrash(ctxTargetMail, imapFolders) ? '彻底删除' : '移入已删除'}
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Empty Trash Confirmation Modal */}
      {emptyTrashConfirmOpen && onEmptyTrash && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-light-scrim/35 p-gutter-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="empty-trash-title"
          onClick={() => {
            if (!emptyingTrash) setEmptyTrashConfirmOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/35 p-gutter-xl shadow-[0_24px_60px_-12px_rgba(35,25,20,0.2)] flex flex-col gap-gutter-md"
          >
            <div className="flex items-start gap-gutter-md">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-light-error-container text-light-on-error-container shrink-0">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  delete_forever
                </span>
              </span>
              <div className="flex flex-col gap-1">
                <h2
                  id="empty-trash-title"
                  className="font-headline text-headline-md text-light-on-surface"
                >
                  确认清空「已删除」？
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                  将彻底清除当前回收站中的{' '}
                  <span className="font-mono tabular-nums font-medium text-light-on-surface">
                    {folderEmails.length}
                  </span>{' '}
                  封邮件，并同步清理服务器已删除目录，此操作不可恢复。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-gutter-sm pt-1">
              <button
                type="button"
                disabled={emptyingTrash}
                onClick={() => setEmptyTrashConfirmOpen(false)}
                className="px-gutter-md py-gutter-sm rounded-xl bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={emptyingTrash}
                onClick={async () => {
                  setEmptyingTrash(true);
                  try {
                    await onEmptyTrash();
                    setEmptyTrashConfirmOpen(false);
                  } finally {
                    setEmptyingTrash(false);
                  }
                }}
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-xl bg-light-error text-light-on-error hover:opacity-90 font-label text-label-md transition-opacity cursor-pointer disabled:opacity-60"
              >
                {emptyingTrash && (
                  <span className="material-symbols-outlined text-body-md animate-spin" aria-hidden="true">
                    progress_activity
                  </span>
                )}
                <span>{emptyingTrash ? '正在清空...' : '确认彻底清空'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Mark Folder All Read Confirmation Modal */}
      {markAllReadConfirmOpen && onMarkFolderAllRead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-light-scrim/35 p-gutter-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mark-all-read-title"
          onClick={() => {
            if (!markingAllRead) setMarkAllReadConfirmOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/35 p-gutter-xl shadow-[0_24px_60px_-12px_rgba(35,25,20,0.2)] flex flex-col gap-gutter-md"
          >
            <div className="flex items-start gap-gutter-md">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-light-primary/12 text-light-primary shrink-0">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  done_all
                </span>
              </span>
              <div className="flex flex-col gap-1">
                <h2
                  id="mark-all-read-title"
                  className="font-headline text-headline-md text-light-on-surface"
                >
                  确认全部标为已读？
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                  将「{currentFolderTitle}」中的全部未读邮件（含云端未读）标为已读。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-gutter-sm pt-1">
              <button
                type="button"
                disabled={markingAllRead}
                onClick={() => setMarkAllReadConfirmOpen(false)}
                className="px-gutter-md py-gutter-sm rounded-xl bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={markingAllRead}
                onClick={async () => {
                  setMarkingAllRead(true);
                  try {
                    await onMarkFolderAllRead(activeFolder, currentFolderTitle);
                    setMarkAllReadConfirmOpen(false);
                  } finally {
                    setMarkingAllRead(false);
                  }
                }}
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
              >
                {markingAllRead && (
                  <span className="material-symbols-outlined text-body-md animate-spin" aria-hidden="true">
                    progress_activity
                  </span>
                )}
                <span>{markingAllRead ? '正在标记...' : '全部标为已读'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Permanent Delete Confirmation Modal (Trash folder) */}
      {batchDeleteConfirmOpen && onBatchOperateEmails && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-light-scrim/35 p-gutter-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batch-delete-title"
          onClick={() => {
            if (!batchBusy) setBatchDeleteConfirmOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/35 p-gutter-xl shadow-[0_24px_60px_-12px_rgba(35,25,20,0.2)] flex flex-col gap-gutter-md"
          >
            <div className="flex items-start gap-gutter-md">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-light-error-container text-light-on-error-container shrink-0">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  delete_forever
                </span>
              </span>
              <div className="flex flex-col gap-1">
                <h2
                  id="batch-delete-title"
                  className="font-headline text-headline-md text-light-on-surface"
                >
                  确认彻底删除所选邮件？
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                  将彻底删除已选的{' '}
                  <span className="font-mono tabular-nums font-medium text-light-on-surface">
                    {selectedEmailIds.length}
                  </span>{' '}
                  封邮件并同步清理服务器，此操作不可恢复。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-gutter-sm pt-1">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setBatchDeleteConfirmOpen(false)}
                className="px-gutter-md py-gutter-sm rounded-xl bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={batchBusy}
                onClick={async () => {
                  setBatchBusy(true);
                  try {
                    await onBatchOperateEmails(selectedEmailIds, 'delete');
                    clearSelection();
                  } finally {
                    setBatchBusy(false);
                  }
                }}
                className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-xl bg-light-error text-light-on-error hover:opacity-90 font-label text-label-md transition-opacity cursor-pointer disabled:opacity-60"
              >
                {batchBusy && (
                  <span className="material-symbols-outlined text-body-md animate-spin" aria-hidden="true">
                    progress_activity
                  </span>
                )}
                <span>{batchBusy ? '正在删除...' : '确认彻底删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Touch Bottom Action Sheet (replaces hover/right-click menus on phones) */}
      {mobileSheetMail && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-light-scrim/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="邮件快捷操作"
          onClick={closeMobileSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[82dvh] overflow-y-auto bg-light-surface-container-lowest rounded-t-2xl px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-[0_-12px_40px_-8px_rgba(35,25,20,0.22)] flex flex-col gap-1"
          >
            <div className="w-10 h-1 rounded-full bg-light-outline-variant/60 mx-auto mb-2" aria-hidden="true" />
            <div className="px-2 pb-2.5 mb-1 border-b border-light-surface-container-high flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-title text-title-md text-light-on-surface truncate">
                  {cleanMailText(mobileSheetMail.subject)}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                  {mobileSheetMail.sender}
                </p>
              </div>
              {mobileSheetView !== 'main' && (
                <button
                  type="button"
                  onClick={() => setMobileSheetView('main')}
                  className="shrink-0 min-h-[36px] px-3 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-label-md cursor-pointer"
                >
                  返回
                </button>
              )}
            </div>

            {mobileSheetView === 'main' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileSheetMail;
                    closeMobileSheet();
                    handleReplyMail(target, 'reply');
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg text-light-primary" aria-hidden="true">
                    reply
                  </span>
                  <span>回复邮件</span>
                </button>

                {canReplyAllForMail(mobileSheetMail) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = mobileSheetMail;
                      closeMobileSheet();
                      handleReplyMail(target, 'reply-all');
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-lg text-light-primary" aria-hidden="true">
                      reply_all
                    </span>
                    <span>回复全部</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const target = mobileSheetMail;
                    closeMobileSheet();
                    handleForwardMail(target);
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg text-light-primary" aria-hidden="true">
                    forward
                  </span>
                  <span>转发邮件</span>
                </button>

                {activeMail && mobileSheetMail.id === activeMail.id && (
                  <>
                    <button
                      type="button"
                      disabled={summaryLoading}
                      onClick={() => {
                        closeMobileSheet();
                        handleToggleSummary();
                      }}
                      className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`material-symbols-outlined text-title-lg ${
                          showSummary && summaryRecord
                            ? 'text-light-primary'
                            : 'text-light-on-surface-variant'
                        }`}
                        aria-hidden="true"
                      >
                        summarize
                      </span>
                      <span>
                        {summaryLoading
                          ? '正在提炼要点...'
                          : showSummary && summaryRecord
                          ? '收起 3 行提炼'
                          : isMultiMessageThreadView
                          ? summaryRecord
                            ? '查看整串提炼（已缓存）'
                            : '提炼整串要点'
                          : summaryRecord
                          ? '查看 3 行提炼（已缓存）'
                          : 'AI 3 行提炼'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={translating}
                      onClick={() => {
                        closeMobileSheet();
                        handleToggleTranslate();
                      }}
                      className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`material-symbols-outlined text-title-lg ${
                          showTranslation && translation
                            ? 'text-light-secondary'
                            : 'text-light-on-surface-variant'
                        }`}
                        aria-hidden="true"
                      >
                        translate
                      </span>
                      <span>
                        {translating
                          ? '正在翻译...'
                          : showTranslation && translation
                          ? '查看原文'
                          : '翻译邮件'}
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onToggleRead(mobileSheetMail.id);
                    closeMobileSheet();
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg text-light-on-surface-variant" aria-hidden="true">
                    {mobileSheetMail.unread ? 'mark_email_read' : 'mark_email_unread'}
                  </span>
                  <span>{mobileSheetMail.unread ? '标为已读' : '标为未读'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleStar(mobileSheetMail.id);
                    closeMobileSheet();
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      mobileSheetMail.starred ? 'text-light-primary material-symbols-filled' : 'text-light-on-surface-variant'
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                  <span>{mobileSheetMail.starred ? '取消星标' : '添加星标'}</span>
                </button>

                {(isEmailInTrash(mobileSheetMail, imapFolders) ||
                  activeFolder === 'junk' ||
                  emailBelongsToFolder(mobileSheetMail, 'junk', imapFolders)) &&
                onRestoreEmail ? (
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreEmail(mobileSheetMail.id);
                      closeMobileSheet();
                      onCloseMobileDetail?.();
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-primary active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      restore_from_trash
                    </span>
                    <span>恢复到收件箱</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onArchiveEmail(mobileSheetMail.id);
                      closeMobileSheet();
                      onCloseMobileDetail?.();
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-lg text-light-on-surface-variant" aria-hidden="true">
                      archive
                    </span>
                    <span>归档</span>
                  </button>
                )}

                {onMoveEmailToFolder && (
                  <button
                    type="button"
                    onClick={() => setMobileSheetView('move')}
                    className="w-full min-h-[48px] flex items-center justify-between gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-title-lg text-light-primary" aria-hidden="true">
                        drive_file_move
                      </span>
                      <span>移入文件夹</span>
                    </span>
                    <span className="material-symbols-outlined text-title-md text-light-on-surface-variant" aria-hidden="true">
                      chevron_right
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMobileSheetView('label')}
                  className="w-full min-h-[48px] flex items-center justify-between gap-3 px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-lg cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-title-lg text-light-secondary" aria-hidden="true">
                      label
                    </span>
                    <span>设置个人标签</span>
                  </span>
                  <span className="material-symbols-outlined text-title-md text-light-on-surface-variant" aria-hidden="true">
                    chevron_right
                  </span>
                </button>

                <div className="h-px bg-light-surface-container-high my-1" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    onDeleteEmail(mobileSheetMail.id);
                    closeMobileSheet();
                    onCloseMobileDetail?.();
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-light-error active:bg-light-error-container font-body text-body-lg cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    {isEmailInTrash(mobileSheetMail, imapFolders) ? 'delete_forever' : 'delete_outline'}
                  </span>
                  <span>
                    {isEmailInTrash(mobileSheetMail, imapFolders) ? '彻底删除' : '移入已删除'}
                  </span>
                </button>
              </>
            )}

            {mobileSheetView === 'move' && onMoveEmailToFolder && (
              <div className="flex flex-col gap-1 py-1">
                {[
                  { key: 'inbox', label: '收件箱' },
                  { key: 'archive', label: '归档' },
                  { key: 'junk', label: '垃圾邮件' },
                  { key: 'trash', label: '已删除' },
                  ...customImapFolders.map((f) => ({ key: f.folderKey, label: f.displayName })),
                ].map((dest) => (
                  <button
                    key={dest.key}
                    type="button"
                    onClick={() => {
                      onMoveEmailToFolder(mobileSheetMail.id, dest.key, dest.label);
                      closeMobileSheet();
                      onCloseMobileDetail?.();
                    }}
                    className="w-full min-h-[46px] flex items-center justify-between px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-md cursor-pointer"
                  >
                    <span className="truncate">{dest.label}</span>
                    {mobileSheetMail.folder === dest.key && (
                      <span className="material-symbols-outlined text-title-md text-light-secondary" aria-hidden="true">
                        check
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {mobileSheetView === 'label' && (
              <div className="flex flex-col gap-1 py-1">
                {labels.length === 0 ? (
                  <p className="px-3 py-4 font-body text-body-sm text-light-on-surface-variant">
                    暂无个人标签，可在「设置 → 个人标签」中新建
                  </p>
                ) : (
                  labels.map((lbl) => (
                    <button
                      key={lbl.id}
                      type="button"
                      onClick={() => {
                        onChangeTag(mobileSheetMail.id, lbl.name);
                        closeMobileSheet();
                      }}
                      className="w-full min-h-[46px] flex items-center justify-between px-3 rounded-xl text-light-on-surface active:bg-light-surface-container-low font-body text-body-md cursor-pointer"
                    >
                      <span className="truncate">{lbl.name}</span>
                      {mobileSheetMail.tag === lbl.name && (
                        <span className="material-symbols-outlined text-title-md text-light-secondary" aria-hidden="true">
                          check
                        </span>
                      )}
                    </button>
                  ))
                )}
                {mobileSheetMail.tag && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeTag(mobileSheetMail.id, '');
                      closeMobileSheet();
                    }}
                    className="w-full min-h-[44px] text-left px-3 rounded-xl text-light-on-surface-variant active:bg-light-surface-container-low font-body text-body-sm cursor-pointer"
                  >
                    清除当前标签
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Floating Back-to-Top Button (12px above Compose FAB, < md list view only) */}
      {showScrollTopBtn &&
        !mobileDetailOpen &&
        !mobileNavOpen &&
        !mobileSearchOpen &&
        !isSearching &&
        mobileSheetId === null &&
        !emptyTrashConfirmOpen &&
        !mobileQuickReplyOpen &&
        !tagPickerOpen && (
          <button
            type="button"
            onClick={handleScrollListToTop}
            aria-label="回到顶部"
            title="回到顶部"
            className="md:hidden fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+144px)] z-40 w-[42px] h-[42px] rounded-xl bg-white/90 backdrop-blur-md border border-light-outline-variant/45 shadow-[0_6px_16px_rgba(35,25,20,0.12)] text-light-on-surface flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_upward
            </span>
          </button>
        )}

      {/* Mobile Floating Compose FAB (< md list view only) */}
      {onCompose &&
        !mobileDetailOpen &&
        !mobileNavOpen &&
        !mobileSearchOpen &&
        !isSearching &&
        mobileSheetId === null &&
        !emptyTrashConfirmOpen &&
        !mobileQuickReplyOpen &&
        !tagPickerOpen && (
          <button
            type="button"
            onClick={onCompose}
            aria-label="写信"
            title="写信"
            className="md:hidden fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+82px)] z-40 w-[50px] h-[50px] rounded-[16px] bg-light-primary text-light-on-primary shadow-[0_8px_20px_rgba(144,63,0,0.28)] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          >
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              edit_square
            </span>
          </button>
        )}
    </main>
  );
};
