import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { DesktopTitleBar, isDesktopFramelessEnv } from './components/DesktopTitleBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { UpdateNoticeBanner } from './components/UpdateNoticeBanner';
import {
  ANDROID_EXIT_DOUBLE_BACK_WINDOW_MS,
  dispatchMobileBackInterceptors,
  resolveAndroidBackAction,
} from './utils/mobileBackHandler';
import {
  createEmptyWorkspaceState,
  DEFAULT_LLM_PROFILES,
  DEFAULT_SYSTEM_SETTINGS,
  WorkspacePersistedState,
} from './data/productionDefaults';
import {
  aggregateContactsFromEmails,
  mailService,
  matchesFilterRule,
} from './services/mailService';
import {
  AccountConfigInput,
  AppRoute,
  BatchEmailAction,
  ComposePrefill,
  ConnectedAccount,
  ContactAttachment,
  ContactItem,
  DirectoryContact,
  DraftItem,
  EmailAttachment,
  EmailItem,
  FilterRuleItem,
  ImapFolderItem,
  InlineImageAttachment,
  LabelItem,
  LlmProfile,
  MailFolder,
  ScheduledEmailItem,
  SmartFolderItem,
  SystemSettingsState,
  UpdateCheckResult,
  UserProfile,
} from './types/mail';
import { hydrateCidHtmlForPreview } from './utils/composeRichText';
import {
  AccountScope,
  emailBelongsToAccount,
  filterEmailsByAccount,
  filterImapFoldersByAccount,
  filterUnifiedDraftsByAccount,
  getAccountInboxUnreadCount,
  resolveComposeAccountId,
  resolveSelectedAccountId,
} from './utils/accountScope';
import {
  buildUnifiedDrafts,
  emailBelongsToFolder,
  getSystemImapFoldersByKind,
  isEmailInTrash,
  isUnifiedSystemKind,
  resolveCanonicalFolder,
  UnifiedSystemKind,
} from './utils/folderMatching';
import { shouldTriggerForegroundSync } from './utils/mobileSync';
import { AccountSettingsView } from './views/AccountSettingsView';
import { ComposeView } from './views/ComposeView';
import { ContactsView } from './views/ContactsView';
import { DraftsView } from './views/DraftsView';
import { MainInboxView } from './views/MainInboxView';
import { OnboardingView } from './views/OnboardingView';
import { SystemSettingsView } from './views/SystemSettingsView';

const STORAGE_KEY = 'linenmail_workspace_v2';
const SELECTED_ACCOUNT_STORAGE_KEY = 'linenmail_selected_account_v1';
// Mobile touch ergonomics: disable double-tap zoom delay (touch-action: manipulation)
// and enforce >=44px touch targets on interactive elements for narrow mobile viewports.
const MOBILE_TOUCH_LAYOUT_CLASS = 'touch-manipulation linen-mobile-touch';

type PersistedState = WorkspacePersistedState;

function loadInitialWorkspaceState(): { state: PersistedState; hasSavedWebState: boolean } {
  const empty = createEmptyWorkspaceState();
  if (mailService.isDesktop()) {
    return { state: empty, hasSavedWebState: true };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        hasSavedWebState: true,
        state: {
          emails: Array.isArray(parsed.emails) ? parsed.emails : empty.emails,
          contacts: Array.isArray(parsed.contacts) ? parsed.contacts : empty.contacts,
          smartFolders: Array.isArray(parsed.smartFolders) ? parsed.smartFolders : empty.smartFolders,
          labels: Array.isArray(parsed.labels) ? parsed.labels : empty.labels,
          filters: Array.isArray(parsed.filters) ? parsed.filters : empty.filters,
          llmProfiles: Array.isArray(parsed.llmProfiles)
            ? parsed.llmProfiles.filter(
                (p: LlmProfile) =>
                  !((p.id === 'llm-1' || p.id === 'llm-2') && !p.apiKey?.trim() && !p.hasApiKey)
              )
            : DEFAULT_LLM_PROFILES,
          accounts: Array.isArray(parsed.accounts) ? parsed.accounts : empty.accounts,
          profile: parsed.profile ? { ...empty.profile, ...parsed.profile } : empty.profile,
          systemSettings: {
            ...DEFAULT_SYSTEM_SETTINGS,
            ...(parsed.systemSettings || {}),
          },
          drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
          scheduledEmails: Array.isArray(parsed.scheduledEmails) ? parsed.scheduledEmails : [],
          starredContacts: Array.isArray(parsed.starredContacts) ? parsed.starredContacts : [],
          directoryContacts: Array.isArray(parsed.directoryContacts) ? parsed.directoryContacts : [],
          imapFolders: Array.isArray(parsed.imapFolders) ? parsed.imapFolders : [],
        },
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return { state: empty, hasSavedWebState: false };
}

type DevDemoViewMode = 'inbox' | 'compose' | 'settings' | 'toast-showcase';

function getDevDemoParams(): {
  view: DevDemoViewMode;
  section: string | null;
  mobileDetail: boolean;
} | null {
  if (!import.meta.env.DEV || mailService.isDesktop()) return null;
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const view = params.get('demoView');
  if (
    view === 'inbox' ||
    view === 'compose' ||
    view === 'settings' ||
    view === 'toast-showcase'
  ) {
    const rawSection = params.get('section')?.trim() || null;
    const mobileDetail = params.get('mobileDetail') === '1';
    return { view, section: rawSection, mobileDetail };
  }
  return null;
}

export default function App() {
  const devDemoParams = useMemo(() => getDevDemoParams(), []);
  const isDevDemoMode = Boolean(import.meta.env.DEV && devDemoParams);
  const { state: initial, hasSavedWebState } = useMemo(
    () =>
      isDevDemoMode
        ? { state: createEmptyWorkspaceState(), hasSavedWebState: false }
        : loadInitialWorkspaceState(),
    [isDevDemoMode]
  );
  const [webStorageReady, setWebStorageReady] = useState<boolean>(
    () => mailService.isDesktop() || (!isDevDemoMode && hasSavedWebState) || !import.meta.env.DEV
  );
  const [DevToastShowcaseComp, setDevToastShowcaseComp] = useState<ComponentType | null>(
    null
  );

  const [emails, setEmails] = useState<EmailItem[]>(initial.emails);
  const [seedContacts, setSeedContacts] = useState<ContactItem[]>(initial.contacts);
  const [starredContacts, setStarredContacts] = useState<string[]>(initial.starredContacts || []);
  const [directoryContacts, setDirectoryContacts] = useState<DirectoryContact[]>(
    initial.directoryContacts || []
  );
  const [smartFolders, setSmartFolders] = useState<SmartFolderItem[]>(initial.smartFolders);
  const [labels, setLabels] = useState<LabelItem[]>(initial.labels);
  const [filters, setFilters] = useState<FilterRuleItem[]>(initial.filters);
  const [llmProfiles, setLlmProfiles] = useState<LlmProfile[]>(initial.llmProfiles);
  const [accounts, setAccounts] = useState<ConnectedAccount[]>(initial.accounts);
  const [profile, setProfile] = useState<UserProfile>(initial.profile);
  const [systemSettings, setSystemSettings] = useState<SystemSettingsState>(initial.systemSettings);
  const [drafts, setDrafts] = useState<DraftItem[]>(initial.drafts || []);
  const [scheduledEmails, setScheduledEmails] = useState<ScheduledEmailItem[]>(
    initial.scheduledEmails || []
  );

  const [imapFolders, setImapFolders] = useState<ImapFolderItem[]>(initial.imapFolders || []);
  const [refreshingFolders, setRefreshingFolders] = useState<boolean>(false);
  const [syncingFolder, setSyncingFolder] = useState<boolean>(false);
  const [dataDir, setDataDir] = useState<string>('');
  const [portableMode, setPortableMode] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [loadingOlder, setLoadingOlder] = useState<boolean>(false);
  const [loadingAllOlder, setLoadingAllOlder] = useState<boolean>(false);
  const [loadAllProgress, setLoadAllProgress] = useState<{
    fetched: number;
    remaining: number | null;
    folderKey: string;
  } | null>(null);
  const [hasMoreOlderByFolder, setHasMoreOlderByFolder] = useState<Record<string, boolean>>({});
  const [remainingOlderByFolder, setRemainingOlderByFolder] = useState<
    Record<string, number | null>
  >({});
  const cancelLoadAllRef = useRef<boolean>(false);
  const [lastSyncText, setLastSyncText] = useState<string>('刚刚');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const syncNoticeTimerRef = useRef<number | null>(null);

  const showSyncNotice = useCallback((message: string, durationMs = 3500) => {
    if (syncNoticeTimerRef.current !== null) {
      window.clearTimeout(syncNoticeTimerRef.current);
      syncNoticeTimerRef.current = null;
    }
    setSyncNotice(message);
    syncNoticeTimerRef.current = window.setTimeout(() => {
      syncNoticeTimerRef.current = null;
      setSyncNotice(null);
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (syncNoticeTimerRef.current !== null) {
        window.clearTimeout(syncNoticeTimerRef.current);
        syncNoticeTimerRef.current = null;
      }
    };
  }, []);

  const [activeRoute, setActiveRoute] = useState<AppRoute>('inbox');
  const [settingsInitialSection, setSettingsInitialSection] = useState<string | null>(null);
  const [accountInitialSection, setAccountInitialSection] = useState<string | null>(null);
  const [activeFolder, setActiveFolder] = useState<MailFolder>('inbox');
  const [rawSelectedAccountId, setRawSelectedAccountId] = useState<AccountScope>(() => {
    try {
      return localStorage.getItem(SELECTED_ACCOUNT_STORAGE_KEY) || 'all';
    } catch {
      return 'all';
    }
  });
  const [activeEmailId, setActiveEmailId] = useState<string>(initial.emails[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [composePrefill, setComposePrefill] = useState<ComposePrefill | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [settingsSubPageOpen, setSettingsSubPageOpen] = useState<boolean>(false);
  const [accountSubPageOpen, setAccountSubPageOpen] = useState<boolean>(false);
  const [backExitPromptVisible, setBackExitPromptVisible] = useState<boolean>(false);
  const [readFlagToast, setReadFlagToast] = useState<{
    emailId: string;
    prevUnread: boolean;
    message: string;
    isError?: boolean;
  } | null>(null);
  const [sentToast, setSentToast] = useState<{
    message: string;
    isError?: boolean;
  } | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [lastUpdateCheckAt, setLastUpdateCheckAt] = useState<number | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState<boolean>(false);
  const [composeUpdateConfirmOpen, setComposeUpdateConfirmOpen] = useState<boolean>(false);
  const lastBackExitAttemptRef = useRef<number>(0);
  const backExitTimerRef = useRef<number | null>(null);
  const readFlagToastTimerRef = useRef<number | null>(null);
  const sentToastTimerRef = useRef<number | null>(null);
  const lastForegroundSyncRef = useRef<number>(0);
  const startupSyncRanRef = useRef<boolean>(false);
  const updateCheckInFlightRef = useRef<boolean>(false);
  const lastUpdateCheckAtRef = useRef<number>(0);
  const updateSchedulerStartedAtRef = useRef<number>(Date.now());
  const lastNotifiedUpdateVersionRef = useRef<string | null>(null);
  const systemSettingsRef = useRef<SystemSettingsState>(systemSettings);
  systemSettingsRef.current = systemSettings;
  const pendingOpenEmailIdRef = useRef<string | null>(null);
  const openEmailHandlerRef = useRef<(emailId?: string) => void>(() => {});

  const showSentToast = useCallback(
    (message: string | null, options?: { isError?: boolean }) => {
      if (sentToastTimerRef.current !== null) {
        window.clearTimeout(sentToastTimerRef.current);
        sentToastTimerRef.current = null;
      }
      if (!message) {
        setSentToast(null);
        return;
      }
      const isError = Boolean(options?.isError);
      setSentToast({ message, isError });
      sentToastTimerRef.current = window.setTimeout(
        () => {
          setSentToast(null);
          sentToastTimerRef.current = null;
        },
        isError ? 5500 : 3600
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      if (readFlagToastTimerRef.current !== null) {
        window.clearTimeout(readFlagToastTimerRef.current);
      }
      if (sentToastTimerRef.current !== null) {
        window.clearTimeout(sentToastTimerRef.current);
      }
    };
  }, []);

  const autoCheckUpdatesEnabled = systemSettings.autoCheckUpdates !== false;

  const runUpdateCheck = useCallback(
    async (
      source: 'startup' | 'retry' | 'interval' | 'resume'
    ): Promise<'ok' | 'failed' | 'skipped'> => {
      if (!mailService.isDesktop()) return 'skipped';
      const cfg = systemSettingsRef.current;
      if (cfg.autoCheckUpdates === false) return 'skipped';
      if (updateCheckInFlightRef.current) return 'skipped';

      updateCheckInFlightRef.current = true;
      try {
        const res = await mailService.checkForUpdates(cfg.updateMirrorUrl || undefined);
        const checkedAt = Date.now();
        lastUpdateCheckAtRef.current = checkedAt;
        setLastUpdateCheckAt(checkedAt);
        setAvailableUpdate(res);

        if (res.hasUpdate) {
          const latestCfg = systemSettingsRef.current;
          const skipped = (latestCfg.skippedUpdateVersion || '').trim();
          if (latestCfg.autoCheckUpdates === false || (skipped && skipped === res.latestVersion)) {
            setUpdateBannerDismissed(true);
          } else if (
            source === 'interval' ||
            lastNotifiedUpdateVersionRef.current !== res.latestVersion
          ) {
            lastNotifiedUpdateVersionRef.current = res.latestVersion;
            setUpdateBannerDismissed(false);
          }
        }
        return 'ok';
      } catch {
        // Silent failure on background checks — never disturb the user
        return 'failed';
      } finally {
        updateCheckInFlightRef.current = false;
      }
    },
    []
  );

  // Three-stage background auto-update scheduler:
  // 1) Startup check after 8s (+ single 5-minute backoff retry on network failure)
  // 2) Periodic silent polling every 2 hours while resident in tray/desktop
  // 3) Focus / visibility resume check (debounced 1.5s, 30-minute cooldown)
  useEffect(() => {
    if (!mailService.isDesktop() || !autoCheckUpdatesEnabled) return;

    const STARTUP_DELAY_MS = 8 * 1000;
    const RETRY_DELAY_MS = 5 * 60 * 1000;
    const PERIODIC_INTERVAL_MS = 2 * 60 * 60 * 1000;
    const RESUME_COOLDOWN_MS = 30 * 60 * 1000;
    const RESUME_DEBOUNCE_MS = 1500;

    let active = true;
    let startupTimer: number | null = null;
    let retryTimer: number | null = null;
    let resumeTimer: number | null = null;

    if (
      lastUpdateCheckAtRef.current === 0 ||
      Date.now() - lastUpdateCheckAtRef.current >= RESUME_COOLDOWN_MS
    ) {
      startupTimer = window.setTimeout(() => {
        startupTimer = null;
        if (!active) return;
        void runUpdateCheck('startup').then((outcome) => {
          if (!active || outcome !== 'failed') return;
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (!active) return;
            void runUpdateCheck('retry');
          }, RETRY_DELAY_MS);
        });
      }, STARTUP_DELAY_MS);
    }

    const intervalId = window.setInterval(() => {
      if (!active) return;
      void runUpdateCheck('interval');
    }, PERIODIC_INTERVAL_MS);

    const scheduleResumeCheck = () => {
      if (!active) return;
      if (document.visibilityState === 'hidden') return;
      if (updateCheckInFlightRef.current) return;
      const baselineAt =
        lastUpdateCheckAtRef.current > 0
          ? lastUpdateCheckAtRef.current
          : updateSchedulerStartedAtRef.current;
      if (Date.now() - baselineAt < RESUME_COOLDOWN_MS) return;

      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        if (!active) return;
        if (document.visibilityState === 'hidden') return;
        const latestBaseline =
          lastUpdateCheckAtRef.current > 0
            ? lastUpdateCheckAtRef.current
            : updateSchedulerStartedAtRef.current;
        if (Date.now() - latestBaseline < RESUME_COOLDOWN_MS) return;
        void runUpdateCheck('resume');
      }, RESUME_DEBOUNCE_MS);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleResumeCheck();
      }
    };

    window.addEventListener('focus', scheduleResumeCheck);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      if (startupTimer !== null) window.clearTimeout(startupTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', scheduleResumeCheck);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoCheckUpdatesEnabled, runUpdateCheck]);

  const refreshFromSqlite = useCallback(async () => {
    const snap = await mailService.getWorkspace();
    if (!snap) return;
    setEmails(snap.emails);
    setAccounts(snap.accounts);
    setSmartFolders(snap.smartFolders);
    setLabels(snap.labels);
    setFilters(snap.filters);
    setLlmProfiles(snap.llmProfiles);
    setProfile(snap.profile);
    setSystemSettings(snap.systemSettings);
    setDrafts(snap.drafts);
    setScheduledEmails(snap.scheduledEmails);
    setStarredContacts(snap.starredContacts);
    setDirectoryContacts(snap.directoryContacts || []);
    setImapFolders(snap.imapFolders || []);
    setDataDir(snap.dataDir);
    setPortableMode(snap.portableMode);
    if (snap.emails.length > 0) {
      setActiveEmailId((prev) =>
        snap.emails.some((e) => e.id === prev) ? prev : snap.emails[0].id
      );
    }
  }, []);

  // Hydrate from Rust SQLite on desktop startup & listen to tray/sync events
  useEffect(() => {
    if (!mailService.isDesktop()) return;
    void refreshFromSqlite();

    let cleanup = () => {};
    void mailService
      .subscribeDesktopEvents({
        onSyncComplete: (summary) => {
          setLastSyncText(summary.syncedAt);
          if (summary.fetchedCount > 0) {
            setSyncNotice(`已同步 ${summary.fetchedCount} 封新邮件`);
            setTimeout(() => setSyncNotice(null), 4000);
          }
          void refreshFromSqlite();
        },
        onTrayCompose: () => {
          setComposePrefill(null);
          setActiveRoute('compose');
        },
        onScheduledSent: () => {
          void refreshFromSqlite();
        },
        onOpenEmail: (emailId) => {
          if (!emailId) return;
          pendingOpenEmailIdRef.current = emailId;
          openEmailHandlerRef.current(emailId);
          void refreshFromSqlite();
        },
      })
      .then((fn) => {
        cleanup = fn;
      });

    return () => cleanup();
  }, [refreshFromSqlite]);

  // Dev-only browser preview: hydrate demo fixtures exclusively during `vite dev` outside Tauri.
  // Also handles `?demoView=inbox|compose|settings|toast-showcase` for reproducible screenshots.
  // In production builds (`npm run build` / Tauri releases), `import.meta.env.DEV` is statically false
  // so demoFixtures.ts and DemoToastShowcase.tsx are completely tree-shaken out of the packaged bundle.
  useEffect(() => {
    if (!import.meta.env.DEV || mailService.isDesktop()) return;
    if (!isDevDemoMode && hasSavedWebState) return;
    let cancelled = false;

    if (devDemoParams?.view === 'toast-showcase') {
      void import('./components/DemoToastShowcase')
        .then(({ DemoToastShowcase }) => {
          if (!cancelled) {
            setDevToastShowcaseComp(() => DemoToastShowcase);
            setWebStorageReady(true);
          }
        })
        .catch(() => {
          if (!cancelled) setWebStorageReady(true);
        });
      return () => {
        cancelled = true;
      };
    }

    void import('./data/demoFixtures')
      .then(({ createDemoWorkspaceState, DEMO_COMPOSE_PREFILL }) => {
        if (cancelled) return;
        const demo = createDemoWorkspaceState();
        setEmails(demo.emails);
        setSeedContacts(demo.contacts);
        setSmartFolders(demo.smartFolders);
        setLabels(demo.labels);
        setFilters(demo.filters);
        setLlmProfiles(demo.llmProfiles);
        setAccounts(demo.accounts);
        setProfile(demo.profile);
        setSystemSettings(demo.systemSettings);
        setActiveEmailId(demo.emails[0]?.id || '');

        if (devDemoParams?.view === 'inbox') {
          setActiveRoute('inbox');
          setActiveFolder('inbox');
          setMobileDetailOpen(Boolean(devDemoParams.mobileDetail));
        } else if (devDemoParams?.view === 'compose') {
          setComposePrefill(DEMO_COMPOSE_PREFILL);
          setActiveRoute('compose');
        } else if (devDemoParams?.view === 'settings') {
          setSettingsInitialSection(devDemoParams.section);
          setActiveRoute('system-settings');
        }
        setWebStorageReady(true);
      })
      .catch(() => {
        if (!cancelled) setWebStorageReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hasSavedWebState, isDevDemoMode, devDemoParams]);

  // Persist workspace state to localStorage when in web preview mode (skip during ?demoView= snapshots)
  useEffect(() => {
    if (mailService.isDesktop() || !webStorageReady || isDevDemoMode) return;
    try {
      const payload: PersistedState = {
        emails,
        contacts: seedContacts,
        smartFolders,
        labels,
        filters,
        llmProfiles: llmProfiles.map((p) => ({ ...p, apiKey: '' })),
        accounts,
        profile,
        systemSettings,
        drafts,
        scheduledEmails,
        starredContacts,
        directoryContacts,
        imapFolders,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Quota fallback in web preview: strip bulky base64 inlineImages from drafts/scheduled so workspace saves cleanly
      try {
        const slimPayload: PersistedState = {
          emails,
          contacts: seedContacts,
          smartFolders,
          labels,
          filters,
          llmProfiles: llmProfiles.map((p) => ({ ...p, apiKey: '' })),
          accounts,
          profile,
          systemSettings,
          drafts: drafts.map((d) => ({ ...d, inlineImages: [] })),
          scheduledEmails: scheduledEmails.map((s) => ({ ...s, inlineImages: [] })),
          starredContacts,
          directoryContacts,
          imapFolders,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slimPayload));
      } catch {
        // ignore quota errors
      }
    }
  }, [
    emails,
    seedContacts,
    smartFolders,
    labels,
    filters,
    llmProfiles,
    accounts,
    profile,
    systemSettings,
    drafts,
    scheduledEmails,
    starredContacts,
    directoryContacts,
    imapFolders,
    webStorageReady,
  ]);

  // Browser preview fallback scheduler for scheduled emails
  useEffect(() => {
    if (mailService.isDesktop() || scheduledEmails.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const due = scheduledEmails.filter((s) => s.status === 'pending' && s.scheduledAtMs <= now);
      if (due.length === 0) return;
      setScheduledEmails((prev) => prev.filter((s) => !due.some((d) => d.id === s.id)));
      due.forEach((item) => {
        const lines = item.body.split('\n').filter(Boolean);
        const sentMail: EmailItem = {
          id: `mail-sent-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sender: `我 → ${item.recipients[0]}`,
          email: item.recipients[0],
          recipient: item.recipients.join(', '),
          cc: item.cc || null,
          avatarImg: null,
          initials: profile.initial,
          subject: item.subject,
          preview: lines[0] || item.body.slice(0, 64),
          time: '刚刚',
          fullTime: '今天 刚刚',
          timestampMs: Date.now(),
          unread: false,
          starred: false,
          folder: 'sent',
          tag: '',
          attachment: item.attachments[0] || null,
          attachments: item.attachments,
          paragraphs: lines.length > 0 ? lines : ['（无正文）'],
          signoff: `祝好，${profile.name}`,
        };
        setEmails((prev) => [sentMail, ...prev]);
      });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [scheduledEmails, profile.initial, profile.name]);

  const activeLlm = useMemo<LlmProfile | null>(
    () => llmProfiles.find((p) => p.active) || llmProfiles[0] || null,
    [llmProfiles]
  );

  const defaultAccount = useMemo(
    () => accounts.find((a) => a.isDefault) || accounts[0],
    [accounts]
  );

  const selectedAccountId = useMemo(
    () => resolveSelectedAccountId(rawSelectedAccountId, accounts),
    [rawSelectedAccountId, accounts]
  );

  const activeScopeAccount = useMemo(
    () =>
      selectedAccountId === 'all'
        ? null
        : accounts.find((a) => a.id === selectedAccountId) || null,
    [selectedAccountId, accounts]
  );

  const totalInboxUnreadCount = useMemo(
    () => getAccountInboxUnreadCount(emails, 'all', defaultAccount?.id, imapFolders),
    [emails, defaultAccount?.id, imapFolders]
  );

  const unreadByAccountId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of accounts) {
      map[acc.id] = getAccountInboxUnreadCount(emails, acc.id, defaultAccount?.id, imapFolders);
    }
    return map;
  }, [accounts, emails, defaultAccount?.id, imapFolders]);

  const scopedEmails = useMemo(
    () => filterEmailsByAccount(emails, selectedAccountId, defaultAccount?.id),
    [emails, selectedAccountId, defaultAccount?.id]
  );

  const scopedImapFolders = useMemo(
    () => filterImapFoldersByAccount(imapFolders, selectedAccountId),
    [imapFolders, selectedAccountId]
  );

  const inboxUnreadCount = useMemo(
    () => getAccountInboxUnreadCount(emails, selectedAccountId, defaultAccount?.id, imapFolders),
    [emails, selectedAccountId, defaultAccount?.id, imapFolders]
  );

  const allUnifiedDrafts = useMemo(
    () => buildUnifiedDrafts(drafts, emails, imapFolders),
    [drafts, emails, imapFolders]
  );

  const unifiedDrafts = useMemo(
    () => filterUnifiedDraftsByAccount(allUnifiedDrafts, selectedAccountId, accounts),
    [allUnifiedDrafts, selectedAccountId, accounts]
  );

  const trashCount = useMemo(
    () => scopedEmails.filter((e) => emailBelongsToFolder(e, 'trash', scopedImapFolders)).length,
    [scopedEmails, scopedImapFolders]
  );

  const junkCount = useMemo(
    () => scopedEmails.filter((e) => emailBelongsToFolder(e, 'junk', scopedImapFolders)).length,
    [scopedEmails, scopedImapFolders]
  );

  const serverDraftFolders = useMemo(
    () => getSystemImapFoldersByKind(scopedImapFolders, 'drafts'),
    [scopedImapFolders]
  );

  // Dynamically recompute label counts from live emails

  const computedLabels = useMemo(
    () =>
      labels.map((lbl) => ({
        ...lbl,
        count: emails.filter((e) => e.tag === lbl.name).length,
      })),
    [labels, emails]
  );

  const mergedContacts = useMemo(
    () =>
      aggregateContactsFromEmails(
        emails,
        mailService.isDesktop() ? [] : seedContacts,
        starredContacts,
        directoryContacts,
        defaultAccount?.email || profile.primaryEmail
      ),
    [
      emails,
      seedContacts,
      starredContacts,
      directoryContacts,
      defaultAccount?.email,
      profile.primaryEmail,
    ]
  );

  const handleSyncNow = useCallback(
    async (options?: { silent?: boolean }) => {
      if (syncing) return;
      const silent = Boolean(options?.silent);
      lastForegroundSyncRef.current = Date.now();
      setSyncing(true);
      if (!silent) {
        setSyncNotice(null);
      }
      try {
        const summary = await mailService.syncAllAccounts();
        setLastSyncText(summary.syncedAt);
        if (summary.errors.length > 0) {
          if (!silent) {
            setSyncNotice(`同步提醒：${summary.errors[0]}`);
          }
        } else if (summary.fetchedCount > 0) {
          setSyncNotice(`新收到 ${summary.fetchedCount} 封邮件`);
        } else if (!silent) {
          if (mailService.isDesktop() && summary.syncedAccounts === 0) {
            setSyncNotice('请先在账户设置中配置邮箱授权码');
          } else {
            setSyncNotice(`已是最新 · ${summary.syncedAt}`);
          }
        }
        if (mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        if (!silent || summary.fetchedCount > 0) {
          setTimeout(() => setSyncNotice(null), 4000);
        }
      } catch (e) {
        if (!silent) {
          setSyncNotice(`同步失败：${String(e)}`);
          setTimeout(() => setSyncNotice(null), 4500);
        }
      } finally {
        setSyncing(false);
      }
    },
    [syncing, refreshFromSqlite]
  );

  // Pure-local foreground-triggered sync: run immediately on app launch (once accounts load)
  // and whenever returning to foreground (with 20s cooldown debounce).
  useEffect(() => {
    if (!mailService.isDesktop()) return;
    const hasCreds = accounts.some((a) => a.hasCredentials);
    if (hasCreds && !startupSyncRanRef.current) {
      startupSyncRanRef.current = true;
      void handleSyncNow({ silent: true });
    }
  }, [accounts, handleSyncNow]);

  useEffect(() => {
    if (!mailService.isDesktop()) return;
    const hasCreds = accounts.some((a) => a.hasCredentials);

    const triggerIfEligible = () => {
      if (
        shouldTriggerForegroundSync({
          lastAttemptAt: lastForegroundSyncRef.current,
          now: Date.now(),
          syncing,
          hasAccounts: hasCreds,
          visibilityState: document.visibilityState,
        })
      ) {
        void handleSyncNow({ silent: true });
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerIfEligible();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', triggerIfEligible);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', triggerIfEligible);
    };
  }, [accounts, syncing, handleSyncNow]);

  // Native Android back-gesture bridge (`window.__linenHandleAndroidBack`) & browser popstate fallback
  useEffect(() => {
    const handleAndroidBack = (): 'handled' | 'exit' => {
      const overlayHandled = dispatchMobileBackInterceptors();
      const nowMs = Date.now();
      const decision = resolveAndroidBackAction({
        overlayHandled,
        activeRoute,
        mobileDetailOpen,
        hasSearchQuery: searchQuery.trim().length > 0,
        activeFolder,
        hasTagFilter: tagFilter !== null,
        nowMs,
        lastExitAttemptMs: lastBackExitAttemptRef.current,
      });

      switch (decision.type) {
        case 'overlay-handled':
          return 'handled';
        case 'close-compose':
          setActiveRoute('inbox');
          return 'handled';
        case 'close-detail':
          setMobileDetailOpen(false);
          return 'handled';
        case 'clear-search':
          setSearchQuery('');
          return 'handled';
        case 'reset-to-inbox-folder':
          setTagFilter(null);
          setActiveFolder('inbox');
          return 'handled';
        case 'switch-to-inbox-tab':
          setMobileDetailOpen(false);
          setActiveRoute('inbox');
          return 'handled';
        case 'prompt-exit':
          lastBackExitAttemptRef.current = nowMs;
          setBackExitPromptVisible(true);
          if (backExitTimerRef.current !== null) {
            window.clearTimeout(backExitTimerRef.current);
          }
          backExitTimerRef.current = window.setTimeout(() => {
            setBackExitPromptVisible(false);
            backExitTimerRef.current = null;
          }, ANDROID_EXIT_DOUBLE_BACK_WINDOW_MS);
          return 'handled';
        case 'exit-app':
          lastBackExitAttemptRef.current = 0;
          setBackExitPromptVisible(false);
          return 'exit';
      }
    };

    const win = window as Window & {
      __linenHandleAndroidBack?: () => 'handled' | 'exit';
    };
    win.__linenHandleAndroidBack = handleAndroidBack;

    const handlePopState = () => {
      if (dispatchMobileBackInterceptors()) return;
      if (activeRoute === 'compose') {
        setActiveRoute('inbox');
      } else if (mobileDetailOpen) {
        setMobileDetailOpen(false);
      } else if (
        activeRoute === 'contacts' ||
        activeRoute === 'system-settings' ||
        activeRoute === 'account' ||
        activeRoute === 'drafts'
      ) {
        setActiveRoute('inbox');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (win.__linenHandleAndroidBack === handleAndroidBack) {
        delete win.__linenHandleAndroidBack;
      }
    };
  }, [activeRoute, mobileDetailOpen, searchQuery, activeFolder, tagFilter]);

  useEffect(() => {
    return () => {
      if (backExitTimerRef.current !== null) {
        window.clearTimeout(backExitTimerRef.current);
      }
    };
  }, []);

  const openMobileDetail = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      if (!mobileDetailOpen) {
        try {
          window.history.pushState({ linenDetail: true }, '');
        } catch {
          // ignore history errors in sandboxed iframes
        }
      }
      setMobileDetailOpen(true);
    }
  }, [mobileDetailOpen]);

  const closeMobileDetail = useCallback(() => {
    setMobileDetailOpen(false);
  }, []);

  const activeImapFolder = useMemo(
    () =>
      activeFolder.startsWith('imap:')
        ? scopedImapFolders.find((f) => f.folderKey === activeFolder) || null
        : null,
    [activeFolder, scopedImapFolders]
  );

  const activeSystemImapFolders = useMemo(() => {
    if (isUnifiedSystemKind(activeFolder) && activeFolder !== 'drafts') {
      return getSystemImapFoldersByKind(scopedImapFolders, activeFolder);
    }
    return [];
  }, [activeFolder, scopedImapFolders]);

  // Auto-stop any active Load-All loop whenever the user switches folder/account or unmounts
  useEffect(() => {
    return () => {
      cancelLoadAllRef.current = true;
    };
  }, [activeFolder, selectedAccountId]);

  const handleStopLoadAllOlder = useCallback(() => {
    cancelLoadAllRef.current = true;
  }, []);

  const handleLoadOlderEmails = useCallback(async () => {
    if (loadingOlder || loadingAllOlder || syncing || syncingFolder) return;
    const targetFolder = activeFolder;
    const cacheKey = `${selectedAccountId}:${targetFolder}`;
    const localFolderCount = scopedEmails.filter((e) =>
      emailBelongsToFolder(e, targetFolder, scopedImapFolders)
    ).length;
    setLoadingOlder(true);
    try {
      const res = await mailService.loadOlderEmails(
        100,
        targetFolder,
        selectedAccountId === 'all' ? null : selectedAccountId
      );
      if (typeof res.remainingCount === 'number') {
        setRemainingOlderByFolder((prev) => ({ ...prev, [cacheKey]: res.remainingCount ?? null }));
      }
      if (res.errors.length > 0) {
        // Never lock hasMore to false on transient network/timeout errors so the user can retry.
        setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: true }));
        if (res.fetchedCount > 0 && mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        setSyncNotice(
          res.fetchedCount > 0
            ? `已极速加载 ${res.fetchedCount} 封，部分账户提醒：${res.errors[0]}`
            : `历史拉取提醒：${res.errors[0]}`
        );
        setTimeout(() => setSyncNotice(null), 5000);
      } else {
        setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: res.hasMore }));
        if (!res.hasMore) {
          setRemainingOlderByFolder((prev) => ({ ...prev, [cacheKey]: 0 }));
        }
        if (mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        if (res.fetchedCount > 0) {
          const remHint =
            typeof res.remainingCount === 'number' && res.remainingCount > 0
              ? `（剩余约 ${res.remainingCount} 封）`
              : '';
          setSyncNotice(`已极速加载 ${res.fetchedCount} 封更早邮件${remHint}`);
          setTimeout(() => setSyncNotice(null), 4000);
        } else if (!res.hasMore && localFolderCount <= 35) {
          setSyncNotice(
            '服务端已无更多可见历史邮件（若仍有更早邮件，请检查邮箱网页端 IMAP 收取范围设置）'
          );
          setTimeout(() => setSyncNotice(null), 6000);
        } else {
          setSyncNotice('已加载全部历史邮件');
          setTimeout(() => setSyncNotice(null), 4000);
        }
      }
    } catch (e) {
      setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: true }));
      setSyncNotice(`加载更早邮件失败：${String(e)}`);
      setTimeout(() => setSyncNotice(null), 4500);
    } finally {
      setLoadingOlder(false);
    }
  }, [
    loadingOlder,
    loadingAllOlder,
    syncing,
    syncingFolder,
    activeFolder,
    selectedAccountId,
    scopedEmails,
    scopedImapFolders,
    refreshFromSqlite,
  ]);

  const handleLoadAllOlderEmails = useCallback(async () => {
    if (loadingOlder || loadingAllOlder || syncing || syncingFolder) return;
    const targetFolder = activeFolder;
    const targetAccountId = selectedAccountId === 'all' ? null : selectedAccountId;
    const cacheKey = `${selectedAccountId}:${targetFolder}`;

    cancelLoadAllRef.current = false;
    setLoadingAllOlder(true);
    let totalFetched = 0;
    let lastRemaining: number | null = remainingOlderByFolder[cacheKey] ?? null;
    let encounteredError: string | null = null;
    setLoadAllProgress({
      fetched: 0,
      remaining: lastRemaining,
      folderKey: targetFolder,
    });

    try {
      while (!cancelLoadAllRef.current) {
        const res = await mailService.loadOlderEmails(100, targetFolder, targetAccountId);
        totalFetched += res.fetchedCount;
        if (typeof res.remainingCount === 'number') {
          lastRemaining = res.remainingCount;
          setRemainingOlderByFolder((prev) => ({ ...prev, [cacheKey]: res.remainingCount ?? null }));
        } else if (!res.hasMore) {
          lastRemaining = 0;
          setRemainingOlderByFolder((prev) => ({ ...prev, [cacheKey]: 0 }));
        }

        setLoadAllProgress({
          fetched: totalFetched,
          remaining: lastRemaining,
          folderKey: targetFolder,
        });

        if (res.fetchedCount > 0 && mailService.isDesktop()) {
          await refreshFromSqlite();
        }

        if (res.errors.length > 0) {
          encounteredError = res.errors[0];
          setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: true }));
          break;
        }

        setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: res.hasMore }));
        if (!res.hasMore || res.fetchedCount === 0) {
          break;
        }

        // Yield briefly to keep UI scrolling and Stop button 60fps responsive
        await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
      }
    } catch (e) {
      encounteredError = String(e);
      setHasMoreOlderByFolder((prev) => ({ ...prev, [cacheKey]: true }));
    } finally {
      const wasCancelled = cancelLoadAllRef.current;
      setLoadingAllOlder(false);
      setLoadAllProgress(null);

      if (encounteredError) {
        setSyncNotice(
          totalFetched > 0
            ? `已加载 ${totalFetched} 封，部分账户提醒：${encounteredError}`
            : `历史拉取提醒：${encounteredError}`
        );
        setTimeout(() => setSyncNotice(null), 5000);
      } else if (wasCancelled) {
        setSyncNotice(
          totalFetched > 0
            ? `已停止加载，本次新增 ${totalFetched} 封历史邮件`
            : '已停止加载历史邮件'
        );
        setTimeout(() => setSyncNotice(null), 4000);
      } else if (totalFetched > 0) {
        setSyncNotice(`已加载全部历史邮件（本次新增 ${totalFetched} 封）`);
        setTimeout(() => setSyncNotice(null), 4500);
      } else {
        setSyncNotice('已加载全部历史邮件');
        setTimeout(() => setSyncNotice(null), 4000);
      }
    }
  }, [
    loadingOlder,
    loadingAllOlder,
    syncing,
    syncingFolder,
    activeFolder,
    selectedAccountId,
    remainingOlderByFolder,
    refreshFromSqlite,
  ]);

  const handleRefreshImapFolders = useCallback(async () => {
    if (refreshingFolders) return;
    setRefreshingFolders(true);
    try {
      const folders = await mailService.refreshImapFolders();
      if (mailService.isDesktop()) {
        setImapFolders(folders);
        setSyncNotice(`已刷新 ${folders.length} 个邮箱文件夹`);
        setTimeout(() => setSyncNotice(null), 3500);
      }
    } catch (e) {
      setSyncNotice(`刷新文件夹失败：${String(e)}`);
      setTimeout(() => setSyncNotice(null), 4500);
    } finally {
      setRefreshingFolders(false);
    }
  }, [refreshingFolders]);

  const handleSyncImapFolder = useCallback(
    async (folder: ImapFolderItem) => {
      if (syncingFolder) return;
      setSyncingFolder(true);
      try {
        const fetched = await mailService.syncImapFolder(folder.id);
        if (mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        setSyncNotice(
          fetched > 0
            ? `「${folder.displayName}」已静默同步 ${fetched} 封邮件`
            : `「${folder.displayName}」已是最新`
        );
        setTimeout(() => setSyncNotice(null), 3500);
      } catch (e) {
        setSyncNotice(`同步「${folder.displayName}」失败：${String(e)}`);
        setTimeout(() => setSyncNotice(null), 4500);
      } finally {
        setSyncingFolder(false);
      }
    },
    [syncingFolder, refreshFromSqlite]
  );

  const handleSyncSystemKind = useCallback(
    async (kind: UnifiedSystemKind, label: string, onlyUnsynced = false) => {
      if (syncingFolder || !mailService.isDesktop()) return;
      const targets = getSystemImapFoldersByKind(scopedImapFolders, kind).filter((f) =>
        onlyUnsynced ? !f.syncedAt && f.emailCount === 0 : true
      );
      if (targets.length === 0) return;

      setSyncingFolder(true);
      try {
        let totalFetched = 0;
        for (const folder of targets) {
          try {
            totalFetched += await mailService.syncImapFolder(folder.id);
          } catch {
            // Continue syncing remaining accounts if one fails
          }
        }
        await refreshFromSqlite();
        if (!onlyUnsynced || totalFetched > 0) {
          setSyncNotice(
            totalFetched > 0
              ? `「${label}」已静默同步 ${totalFetched} 封邮件`
              : `「${label}」已是最新`
          );
          setTimeout(() => setSyncNotice(null), 3500);
        }
      } catch (e) {
        if (!onlyUnsynced) {
          setSyncNotice(`同步「${label}」失败：${String(e)}`);
          setTimeout(() => setSyncNotice(null), 4500);
        }
      } finally {
        setSyncingFolder(false);
      }
    },
    [scopedImapFolders, syncingFolder, refreshFromSqlite]
  );

  const handleSelectAccount = (nextId: AccountScope) => {
    setMobileDetailOpen(false);
    setRawSelectedAccountId(nextId);
    try {
      localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, nextId);
    } catch {
      // Ignore storage quota errors
    }

    const nextFolders = filterImapFoldersByAccount(imapFolders, nextId);
    const nextEmails = filterEmailsByAccount(emails, nextId, defaultAccount?.id);

    let nextFolder: MailFolder = activeFolder;
    if (
      activeFolder.startsWith('imap:') &&
      !nextFolders.some((f) => f.folderKey === activeFolder)
    ) {
      nextFolder = 'inbox';
      setActiveFolder('inbox');
    }

    const firstMatch = nextEmails.find((e) =>
      emailBelongsToFolder(e, nextFolder, nextFolders)
    );
    setActiveEmailId(firstMatch?.id || '');
  };

  const handleSelectFolder = (folder: MailFolder) => {
    setMobileDetailOpen(false);
    const canonical = resolveCanonicalFolder(folder, scopedImapFolders);
    setActiveFolder(canonical);
    setActiveRoute('inbox');
    setSearchQuery('');
    const firstInFolder = scopedEmails.find((e) =>
      emailBelongsToFolder(e, canonical, scopedImapFolders)
    );
    if (firstInFolder) {
      setActiveEmailId(firstInFolder.id);
    }
    if (
      mailService.isDesktop() &&
      isUnifiedSystemKind(canonical) &&
      canonical !== 'drafts'
    ) {
      const labelsMap: Record<UnifiedSystemKind, string> = {
        sent: '已发送',
        drafts: '草稿箱',
        archive: '归档',
        trash: '已删除',
        junk: '垃圾邮件',
      };
      void handleSyncSystemKind(canonical, labelsMap[canonical], true);
    }
  };

  const handleSelectDraftsView = () => {
    setMobileDetailOpen(false);
    setSearchQuery('');
    setActiveRoute('drafts');
    if (mailService.isDesktop()) {
      void handleSyncSystemKind('drafts', '草稿箱', true);
    }
  };

  const handleCreateImapFolder = useCallback(
    async (folderName: string) => {
      const targetAccountId = activeScopeAccount?.id || defaultAccount?.id;
      const created = await mailService.createImapFolder(folderName, targetAccountId);
      if (mailService.isDesktop()) {
        await refreshFromSqlite();
      } else {
        setImapFolders((prev) =>
          prev.some((f) => f.id === created.id) ? prev : [created, ...prev]
        );
      }
      setTagFilter(null);
      setActiveFolder(created.folderKey);
      setActiveRoute('inbox');
      setSyncNotice(`已创建文件夹「${created.displayName}」`);
      setTimeout(() => setSyncNotice(null), 3500);
    },
    [activeScopeAccount?.id, defaultAccount?.id, refreshFromSqlite]
  );

  const handleRenameImapFolder = useCallback(
    async (folder: ImapFolderItem, newName: string) => {
      const renamed = await mailService.renameImapFolder(folder.id, newName);
      setActiveFolder((prev) => (prev === folder.folderKey ? renamed.folderKey : prev));
      if (mailService.isDesktop()) {
        await refreshFromSqlite();
      } else {
        setImapFolders((prev) =>
          prev.map((f) =>
            f.id === folder.id
              ? {
                  ...f,
                  id: renamed.id,
                  rawName: renamed.rawName,
                  displayName: renamed.displayName,
                  folderKey: renamed.folderKey,
                }
              : f
          )
        );
        setEmails((prev) =>
          prev.map((m) =>
            m.folder === folder.folderKey ? { ...m, folder: renamed.folderKey } : m
          )
        );
        setFilters((prev) =>
          prev.map((r) =>
            r.actionFolder === folder.folderKey
              ? { ...r, actionFolder: renamed.folderKey, actionFolderName: renamed.displayName }
              : r
          )
        );
      }
      showSyncNotice(`已将文件夹重命名为「${renamed.displayName}」`, 3500);
    },
    [refreshFromSqlite, showSyncNotice]
  );

  const handleDeleteImapFolder = useCallback(
    async (folder: ImapFolderItem) => {
      await mailService.deleteImapFolder(folder.id);
      setActiveFolder((prev) => (prev === folder.folderKey ? 'inbox' : prev));
      if (mailService.isDesktop()) {
        await refreshFromSqlite();
      } else {
        setImapFolders((prev) => prev.filter((f) => f.id !== folder.id));
        setEmails((prev) => prev.filter((m) => m.folder !== folder.folderKey));
        setFilters((prev) =>
          prev.map((r) =>
            r.actionFolder === folder.folderKey
              ? { ...r, actionFolder: undefined, actionFolderName: undefined }
              : r
          )
        );
      }
      showSyncNotice(`已删除文件夹「${folder.displayName}」`, 3500);
    },
    [refreshFromSqlite, showSyncNotice]
  );

  const handleSyncSpecificImapFolder = useCallback(
    async (folder: ImapFolderItem) => {
      await handleSyncImapFolder(folder);
    },
    [handleSyncImapFolder]
  );

  const handleSyncSystemFolderFromMenu = useCallback(
    async (kind: 'inbox' | 'sent' | 'archive' | 'trash' | 'junk') => {
      if (kind === 'inbox') {
        await handleSyncNow();
        return;
      }
      const labelsMap: Record<UnifiedSystemKind, string> = {
        sent: '已发送',
        drafts: '草稿箱',
        archive: '归档',
        trash: '已删除',
        junk: '垃圾邮件',
      };
      await handleSyncSystemKind(kind, labelsMap[kind], false);
    },
    [handleSyncNow, handleSyncSystemKind]
  );

  const handleMoveEmailToFolder = useCallback(
    async (emailId: string, targetFolderKey: string, targetLabel: string) => {
      const targetArchived = targetFolderKey === 'archive';
      setEmails((prev) =>
        prev.map((m) =>
          m.id === emailId
            ? { ...m, folder: targetFolderKey, archived: targetArchived }
            : m
        )
      );
      try {
        await mailService.moveEmailToFolder(emailId, targetFolderKey);
        if (mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        setSyncNotice(`已移入「${targetLabel}」`);
        setTimeout(() => setSyncNotice(null), 3000);
      } catch (e) {
        if (mailService.isDesktop()) {
          await refreshFromSqlite();
        }
        setSyncNotice(`移动邮件失败：${String(e)}`);
        setTimeout(() => setSyncNotice(null), 4500);
      }
    },
    [refreshFromSqlite]
  );

  const handleSelectImapFolder = (folder: ImapFolderItem) => {
    setTagFilter(null);
    handleSelectFolder(folder.folderKey);
    if (mailService.isDesktop() && !folder.syncedAt && folder.emailCount === 0) {
      void handleSyncImapFolder(folder);
    }
  };

  const handleSelectEmail = (id: string) => {
    setActiveEmailId(id);
    const target = emails.find((m) => m.id === id);
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, unread: false } : m)));
    if (target?.unread) {
      void mailService.updateEmailFlags(id, { unread: false });
    }
  };

  const handleMarkEmailsRead = useCallback((ids: string[]) => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return;
    const idSet = new Set(uniqueIds);
    setEmails((prev) =>
      prev.map((m) => (idSet.has(m.id) && m.unread ? { ...m, unread: false } : m))
    );
    for (const id of uniqueIds) {
      void mailService.updateEmailFlags(id, { unread: false });
    }
  }, []);

  const handleToggleStar = (id: string) => {
    const target = emails.find((m) => m.id === id);
    const nextStar = !(target?.starred ?? false);
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, starred: nextStar } : m)));
    void mailService.updateEmailFlags(id, { starred: nextStar });
  };

  const showReadFlagToast = useCallback(
    (
      nextToast: {
        emailId: string;
        prevUnread: boolean;
        message: string;
        isError?: boolean;
      } | null,
      durationMs = 2600
    ) => {
      if (readFlagToastTimerRef.current !== null) {
        window.clearTimeout(readFlagToastTimerRef.current);
        readFlagToastTimerRef.current = null;
      }
      setReadFlagToast(nextToast);
      if (nextToast) {
        readFlagToastTimerRef.current = window.setTimeout(() => {
          setReadFlagToast(null);
          readFlagToastTimerRef.current = null;
        }, durationMs);
      }
    },
    []
  );

  const handleToggleRead = (id: string) => {
    const target = emails.find((m) => m.id === id);
    const nextUnread = !(target?.unread ?? false);
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, unread: nextUnread } : m)));
    void mailService.updateEmailFlags(id, { unread: nextUnread });
  };

  const handleSwipeToggleRead = useCallback(
    async (
      id: string,
      targetUnread?: boolean,
      options?: { showToast?: boolean }
    ) => {
      const target = emails.find((m) => m.id === id);
      if (!target) return;

      const prevUnread = target.unread;
      const nextUnread = typeof targetUnread === 'boolean' ? targetUnread : !prevUnread;
      if (nextUnread === prevUnread) return;

      setEmails((prev) =>
        prev.map((m) => (m.id === id ? { ...m, unread: nextUnread } : m))
      );

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // ignore
        }
      }

      if (options?.showToast !== false) {
        showReadFlagToast({
          emailId: id,
          prevUnread,
          message: nextUnread ? '已标记为未读' : '已标记为已读',
        });
      }

      try {
        await mailService.updateEmailFlags(id, { unread: nextUnread });
      } catch (err) {
        setEmails((prev) =>
          prev.map((m) => (m.id === id ? { ...m, unread: prevUnread } : m))
        );
        console.warn('[swipe-read] mailService.updateEmailFlags failed:', err);
        showReadFlagToast(
          {
            emailId: id,
            prevUnread,
            message: '标记状态同步失败，请稍后重试',
            isError: true,
          },
          3000
        );
      }
    },
    [emails, showReadFlagToast]
  );

  const handleArchiveEmail = (id: string) => {
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, archived: true } : m)));
    void mailService.updateEmailFlags(id, { archived: true });
  };

  const handleDeleteEmail = (id: string) => {
    const target = emails.find((m) => m.id === id);
    const alreadyInTrash = target ? isEmailInTrash(target, imapFolders) : false;

    if (alreadyInTrash) {
      setEmails((prev) => prev.filter((m) => m.id !== id));
      setSyncNotice('已彻底删除该邮件');
      setTimeout(() => setSyncNotice(null), 2500);
    } else {
      const accountTrashFolder = target?.accountId
        ? imapFolders.find((f) => f.accountId === target.accountId && f.kind === 'trash')
        : undefined;
      const targetTrashKey = accountTrashFolder?.folderKey || 'trash';
      setEmails((prev) =>
        prev.map((m) =>
          m.id === id ? { ...m, folder: targetTrashKey, archived: false } : m
        )
      );
      setSyncNotice('已移入「已删除」');
      setTimeout(() => setSyncNotice(null), 2500);
    }
    void mailService.deleteEmail(id);
  };

  const handleRestoreEmail = (id: string) => {
    void handleMoveEmailToFolder(id, 'inbox', '收件箱');
  };

  const handleEmptyTrash = async () => {
    const trashIds = new Set(
      scopedEmails.filter((e) => isEmailInTrash(e, scopedImapFolders)).map((e) => e.id)
    );
    if (trashIds.size === 0) return;

    setEmails((prev) => prev.filter((m) => !trashIds.has(m.id)));
    if (mailService.isDesktop()) {
      try {
        const count = await mailService.emptyTrash(
          selectedAccountId === 'all' ? null : selectedAccountId
        );
        await refreshFromSqlite();
        setSyncNotice(`已彻底清空 ${count} 封已删除邮件`);
        setTimeout(() => setSyncNotice(null), 3500);
      } catch (e) {
        await refreshFromSqlite();
        setSyncNotice(`清空已删除失败：${String(e)}`);
        setTimeout(() => setSyncNotice(null), 4500);
      }
    } else {
      setSyncNotice(`已彻底清空 ${trashIds.size} 封已删除邮件`);
      setTimeout(() => setSyncNotice(null), 3500);
    }
  };

  const handleMarkFolderAllRead = async (folderKey: MailFolder, folderLabel?: string) => {
    const label = folderLabel || (folderKey === 'inbox' ? '收件箱' : folderKey);
    const scopeAccountId = selectedAccountId === 'all' ? null : selectedAccountId;

    setEmails((prev) =>
      prev.map((m) => {
        if (!m.unread) return m;
        if (scopeAccountId && !emailBelongsToAccount(m, scopeAccountId)) return m;
        if (!emailBelongsToFolder(m, folderKey, imapFolders)) return m;
        return { ...m, unread: false };
      })
    );

    setImapFolders((prev) =>
      prev.map((f) => {
        if (scopeAccountId && f.accountId !== scopeAccountId) return f;
        const matches =
          folderKey === 'inbox'
            ? f.kind === 'inbox' || f.folderKey.toLowerCase() === 'inbox'
            : isUnifiedSystemKind(folderKey)
            ? f.kind === folderKey
            : f.folderKey === folderKey;
        return matches ? { ...f, unreadCount: 0 } : f;
      })
    );

    if (mailService.isDesktop()) {
      try {
        await mailService.markFolderAllRead(folderKey, scopeAccountId);
        await refreshFromSqlite();
        setSyncNotice(`已将「${label}」全部标为已读`);
        setTimeout(() => setSyncNotice(null), 3000);
      } catch (e) {
        await refreshFromSqlite();
        setSyncNotice(`全部标为已读失败：${String(e)}`);
        setTimeout(() => setSyncNotice(null), 4500);
      }
    } else {
      setSyncNotice(`已将「${label}」全部标为已读`);
      setTimeout(() => setSyncNotice(null), 3000);
    }
  };

  const handleBatchOperateEmails = async (
    emailIds: string[],
    action: BatchEmailAction,
    value?: string | null,
    targetLabel?: string
  ) => {
    const uniqueIds = Array.from(new Set(emailIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return;
    const idSet = new Set(uniqueIds);
    const matchedEmails = emails.filter((m) => idSet.has(m.id));
    const allInTrash =
      action === 'delete' &&
      matchedEmails.length > 0 &&
      matchedEmails.every((m) => isEmailInTrash(m, imapFolders));

    if (action === 'mark_read') {
      setEmails((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, unread: false } : m)));
    } else if (action === 'mark_unread') {
      setEmails((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, unread: true } : m)));
    } else if (action === 'archive') {
      setEmails((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, archived: true } : m)));
    } else if (action === 'set_tag') {
      const nextTag = (value || '').trim();
      setEmails((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, tag: nextTag } : m)));
    } else if (action === 'move_folder') {
      const targetFolder = (value || 'inbox').trim() || 'inbox';
      setEmails((prev) =>
        prev.map((m) =>
          idSet.has(m.id) ? { ...m, folder: targetFolder, archived: false } : m
        )
      );
    } else if (action === 'delete') {
      setEmails((prev) =>
        prev.flatMap((m) => {
          if (!idSet.has(m.id)) return [m];
          if (isEmailInTrash(m, imapFolders)) {
            return [];
          }
          const accountTrashFolder = m.accountId
            ? imapFolders.find((f) => f.accountId === m.accountId && f.kind === 'trash')
            : undefined;
          const targetTrashKey = accountTrashFolder?.folderKey || 'trash';
          return [{ ...m, folder: targetTrashKey, archived: false }];
        })
      );
    }

    const formatSuccessNotice = (count: number): string => {
      switch (action) {
        case 'mark_read':
          return `已将 ${count} 封邮件标为已读`;
        case 'mark_unread':
          return `已将 ${count} 封邮件标为未读`;
        case 'archive':
          return `已归档 ${count} 封邮件`;
        case 'set_tag': {
          const cleanTag = (value || '').trim();
          return cleanTag
            ? `已为 ${count} 封邮件添加标签「${cleanTag}」`
            : `已清除 ${count} 封邮件的标签`;
        }
        case 'move_folder':
          return `已将 ${count} 封邮件移入「${targetLabel || value || '目标文件夹'}」`;
        case 'delete':
          return allInTrash
            ? `已彻底删除 ${count} 封邮件`
            : `已将 ${count} 封邮件移入「已删除」`;
      }
    };

    if (mailService.isDesktop()) {
      try {
        const affected = await mailService.batchOperateEmails(uniqueIds, action, value);
        await refreshFromSqlite();
        setSyncNotice(formatSuccessNotice(affected > 0 ? affected : uniqueIds.length));
        setTimeout(() => setSyncNotice(null), 3000);
      } catch (e) {
        await refreshFromSqlite();
        setSyncNotice(`批量操作失败：${String(e)}`);
        setTimeout(() => setSyncNotice(null), 4500);
      }
    } else {
      setSyncNotice(formatSuccessNotice(uniqueIds.length));
      setTimeout(() => setSyncNotice(null), 3000);
    }
  };

  const handleDeleteUnifiedDraft = async (draft: DraftItem) => {
    if (draft.source === 'remote' && draft.remoteEmailId) {
      const remoteId = draft.remoteEmailId;
      setEmails((prev) => prev.filter((m) => m.id !== remoteId));
      if (mailService.isDesktop()) {
        await mailService.permanentDeleteEmail(remoteId);
      }
      setSyncNotice('已删除云端草稿');
      setTimeout(() => setSyncNotice(null), 2500);
      return;
    }
    await handleDeleteDraft(draft.id);
  };

  const handleChangeTag = (id: string, tag: string) => {
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, tag } : m)));
    void mailService.updateEmailFlags(id, { tag });
  };

  const handleSendFullEmail = useCallback(
    async (payload: {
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
    }): Promise<{ ok: boolean; sentId?: string; error?: string }> => {
      const resolvedAccountId =
        resolveComposeAccountId(selectedAccountId, accounts, payload.accountId) || null;
      if (mailService.isDesktop()) {
        try {
          const sentMail = await mailService.sendEmail({
            accountId: resolvedAccountId,
            recipients: payload.recipients,
            cc: payload.cc,
            subject: payload.subject,
            body: payload.body,
            bodyHtml: payload.bodyHtml ?? null,
            attachments: payload.attachments,
            inlineImages: payload.inlineImages ?? [],
            inReplyTo: payload.inReplyTo ?? null,
            references: payload.references ?? [],
          });
          if (sentMail) {
            setEmails((prev) => [sentMail, ...prev]);
            return { ok: true, sentId: sentMail.id };
          }
          return { ok: false, error: '发信失败' };
        } catch (err) {
          return { ok: false, error: String(err) };
        }
      }

      const nowMs = Date.now();
      const sentId = `mail-sent-${nowMs}`;
      const syntheticMsgId = `${nowMs}.${Math.random().toString(36).slice(2, 8)}.linenmail@linenmail.local`;
      const recipientLabel = payload.recipients.join(', ');
      const lines = payload.body.split('\n').filter(Boolean);
      const hasExplicitSignature = /\r?\n--\r?\n/.test(payload.body);
      const hasInline = (payload.inlineImages?.length ?? 0) > 0;
      const localBodyHtml = payload.bodyHtml?.trim()
        ? hydrateCidHtmlForPreview(payload.bodyHtml, payload.inlineImages ?? [])
        : null;
      const newMail: EmailItem = {
        id: sentId,
        accountId: resolvedAccountId,
        sender: `我 → ${payload.recipients[0]}`,
        email: payload.recipients[0],
        recipient: recipientLabel,
        cc: payload.cc || null,
        avatarImg: null,
        initials: profile.initial,
        subject: payload.subject,
        preview: lines[0] || (hasInline ? '[图片]' : payload.body.slice(0, 64)),
        time: '刚刚',
        fullTime: '今天 刚刚',
        timestampMs: nowMs,
        unread: false,
        starred: false,
        folder: 'sent',
        tag: '',
        attachment: payload.attachments[0] || null,
        attachments: payload.attachments,
        paragraphs: lines.length > 0 ? lines : [hasInline ? '[图片]' : '（无正文）'],
        bodyHtml: localBodyHtml,
        signoff:
          localBodyHtml || hasExplicitSignature
            ? ''
            : profile.signature || `祝好，${profile.name}`,
        messageId: syntheticMsgId,
        inReplyTo: payload.inReplyTo ?? null,
        references: payload.references ?? [],
      };
      setEmails((prev) => [newMail, ...prev]);
      return { ok: true, sentId };
    },
    [selectedAccountId, accounts, profile.initial, profile.name, profile.signature]
  );

  const handleSendQuickReply = (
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
  ) => {
    const finalRecipients =
      threadHeaders?.recipients && threadHeaders.recipients.length > 0
        ? threadHeaders.recipients
        : [toEmail];
    void handleSendFullEmail({
      accountId: accountId || undefined,
      recipients: finalRecipients,
      cc: threadHeaders?.cc ?? '',
      subject,
      body,
      attachments: [],
      inReplyTo: threadHeaders?.inReplyTo ?? null,
      references: threadHeaders?.references ?? [],
    });
  };

  const handleScheduleEmail = async (item: ScheduledEmailItem) => {
    const withAcc: ScheduledEmailItem = {
      ...item,
      accountId:
        resolveComposeAccountId(selectedAccountId, accounts, item.accountId) || null,
    };
    if (mailService.isDesktop()) {
      const saved = await mailService.scheduleEmail(withAcc);
      if (saved) setScheduledEmails((prev) => [...prev, saved]);
    } else {
      setScheduledEmails((prev) => [...prev, withAcc]);
    }
  };

  const handleSaveDraft = async (draft: DraftItem) => {
    if (mailService.isDesktop()) {
      const saved = await mailService.saveDraft(draft);
      if (saved) {
        setDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)]);
      }
    } else {
      setDrafts((prev) => [draft, ...prev.filter((d) => d.id !== draft.id)]);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    if (mailService.isDesktop()) {
      await mailService.deleteDraft(id);
    }
  };

  const handleAddAccount = async (input: AccountConfigInput) => {
    if (mailService.isDesktop()) {
      const saved = await mailService.saveAccount(input);
      if (saved) {
        await refreshFromSqlite();
        // Trigger immediate sync after connecting a real mailbox
        void handleSyncNow();
      }
      return;
    }

    const label = input.label || input.provider;
    const newAcc: ConnectedAccount = {
      id: `acc-${Date.now()}`,
      email: input.email,
      badgeChar: input.badgeChar || label.charAt(0) || '邮',
      description: `${label} · IMAP/SMTP 已连接`,
      isDefault: accounts.length === 0 || Boolean(input.isDefault),
      provider: input.provider,
      imapHost: input.imapHost,
      imapPort: input.imapPort,
      smtpHost: input.smtpHost,
      smtpPort: input.smtpPort,
      hasCredentials: Boolean(input.authCode),
    };
    setAccounts((prev) => {
      const reset = newAcc.isDefault ? prev.map((a) => ({ ...a, isDefault: false })) : prev;
      return [...reset, newAcc];
    });
  };

  const handleDeleteAccount = async (id: string) => {
    setAccounts((prev) => prev.filter((a) => a.id !== id));
    await mailService.deleteAccount(id);
  };

  const handleDownloadAttachment = async (
    email: EmailItem,
    att: EmailAttachment
  ): Promise<string> => {
    const res = await mailService.downloadAttachment(
      att,
      `素笺 LinenMail 附件\n来自：${email.sender} <${email.email}>\n主题：${email.subject}\n文件：${att.name} (${att.size})\n`
    );
    return res.message;
  };

  const handleFetchEmailHtml = async (emailId: string): Promise<string | null> => {
    const existing = emails.find((m) => m.id === emailId);
    const needsFullHydration = Boolean(
      existing &&
        existing.paragraphs.length === 0 &&
        (existing.bodyHtml === undefined || existing.bodyHtml === null)
    );
    try {
      const html = await mailService.fetchEmailHtml(emailId);
      if (html !== null) {
        if (needsFullHydration && mailService.isDesktop()) {
          await refreshFromSqlite();
        } else {
          setEmails((prev) =>
            prev.map((m) => (m.id === emailId ? { ...m, bodyHtml: html } : m))
          );
        }
      }
      return html;
    } catch {
      return null;
    }
  };

  const handleDownloadContactAttachment = async (att: ContactAttachment): Promise<string> => {
    const res = await mailService.downloadAttachment({
      id: att.id,
      name: att.name,
      contentBase64: att.contentBase64,
    });
    return res.message;
  };

  const handleAddFilter = async (
    rule: FilterRuleItem,
    applyExisting: boolean
  ): Promise<number> => {
    const tagToEnsure = rule.actionTag?.trim();
    if (tagToEnsure && !labels.some((l) => l.name === tagToEnsure)) {
      const newLbl: LabelItem = {
        id: `lbl-${Date.now()}`,
        name: tagToEnsure,
        count: 0,
        dotClass: 'bg-light-primary',
      };
      setLabels((prev) => [...prev, newLbl]);
      void mailService.saveLabel(newLbl.id, newLbl.name, newLbl.dotClass);
    }

    if (mailService.isDesktop()) {
      const matched = await mailService.saveFilterRule(rule, applyExisting);
      await refreshFromSqlite();
      return matched ?? 0;
    }

    let matched = 0;
    if (applyExisting) {
      matched = emails.filter((m) => matchesFilterRule(m, rule)).length;
      setEmails((prev) =>
        prev.map((m) => {
          if (!matchesFilterRule(m, rule)) return m;
          return {
            ...m,
            tag: rule.actionTag || m.tag,
            folder: rule.actionFolder || m.folder,
            archived: rule.actionFolder
              ? rule.actionFolder === 'archive'
              : rule.actionArchive
              ? true
              : m.archived,
            unread: rule.actionMarkRead ? false : m.unread,
            starred: rule.actionStar ? true : m.starred,
          };
        })
      );
    }
    const nextRule: FilterRuleItem = {
      ...rule,
      hits: applyExisting ? matched : rule.hits,
    };
    setFilters((prev) =>
      prev.some((f) => f.id === rule.id)
        ? prev.map((f) => (f.id === rule.id ? nextRule : f))
        : [nextRule, ...prev]
    );
    return matched;
  };

  const handleRunFilter = async (id: string): Promise<number> => {
    if (mailService.isDesktop()) {
      const matched = await mailService.runFilterRule(id);
      await refreshFromSqlite();
      return matched ?? 0;
    }

    const rule = filters.find((f) => f.id === id);
    if (!rule) return 0;
    const matched = emails.filter((m) => matchesFilterRule(m, rule)).length;
    setEmails((prev) =>
      prev.map((m) => {
        if (!matchesFilterRule(m, rule)) return m;
        return {
          ...m,
          tag: rule.actionTag || m.tag,
          folder: rule.actionFolder || m.folder,
          archived: rule.actionFolder
            ? rule.actionFolder === 'archive'
            : rule.actionArchive
            ? true
            : m.archived,
          unread: rule.actionMarkRead ? false : m.unread,
          starred: rule.actionStar ? true : m.starred,
        };
      })
    );
    setFilters((prev) => prev.map((f) => (f.id === id ? { ...f, hits: matched } : f)));
    return matched;
  };

  const handleDeleteFilter = (id: string) => {
    setFilters((prev) => prev.filter((f) => f.id !== id));
    void mailService.deleteFilterRule(id);
  };

  const handleClearCache = async () => {
    if (mailService.isDesktop()) {
      const stats = await mailService.clearAttachmentCache();
      if (stats) {
        setSystemSettings((prev) => ({
          ...prev,
          cacheBytes: stats.cacheBytes,
          dbSizeBytes: stats.dbSizeBytes,
          cacheText: stats.cacheText,
        }));
      }
      return;
    }
    setSystemSettings((prev) => ({
      ...prev,
      cacheBytes: 0,
      cacheText: '本地附件缓存已清理，当前占用 0 KB',
    }));
  };

  const handleUpdateProfile = (next: Partial<UserProfile>) => {
    setProfile((prev) => {
      const updated = { ...prev, ...next };
      void mailService.saveUserProfile(updated);
      return updated;
    });
  };

  const handleUpdateSystemSettings = (next: Partial<SystemSettingsState>) => {
    setSystemSettings((prev) => {
      const updated = { ...prev, ...next };
      void mailService.saveSystemSettings(updated);
      return updated;
    });
  };

  const openCompose = (prefill: ComposePrefill | null = null) => {
    setComposePrefill(prefill);
    setActiveRoute('compose');
  };

  const handleOpenEmailInInbox = (emailId?: string) => {
    if (emailId) {
      const target = emails.find((e) => e.id === emailId);
      if (target) {
        if (
          selectedAccountId !== 'all' &&
          !emailBelongsToAccount(target, selectedAccountId, defaultAccount?.id)
        ) {
          const nextAcc = target.accountId || 'all';
          setRawSelectedAccountId(nextAcc);
          try {
            localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, nextAcc);
          } catch {
            // ignore
          }
        }
        setActiveFolder(
          target.archived ? 'archive' : resolveCanonicalFolder(target.folder, imapFolders)
        );
        setActiveEmailId(target.id);
        setEmails((prev) => prev.map((m) => (m.id === target.id ? { ...m, unread: false } : m)));
        void mailService.updateEmailFlags(target.id, { unread: false });
      }
    } else {
      setActiveFolder('inbox');
    }
    setTagFilter(null);
    setActiveRoute('inbox');
  };

  openEmailHandlerRef.current = handleOpenEmailInInbox;

  useEffect(() => {
    const pendingId = pendingOpenEmailIdRef.current;
    if (!pendingId) return;
    if (emails.some((e) => e.id === pendingId)) {
      pendingOpenEmailIdRef.current = null;
      openEmailHandlerRef.current(pendingId);
    }
  }, [emails]);

  const showDesktopTitleBar = isDesktopFramelessEnv();

  const handleOpenSettingsSection = (section: string) => {
    setMobileDetailOpen(false);
    setSearchQuery('');
    setSettingsInitialSection(section);
    setActiveRoute('system-settings');
  };

  const handleOpenAccountSection = (section: string) => {
    setMobileDetailOpen(false);
    setSearchQuery('');
    setAccountInitialSection(section);
    setActiveRoute('account');
  };

  const handleTriggerUpdateFromBanner = () => {
    if (activeRoute === 'compose') {
      setComposeUpdateConfirmOpen(true);
      return;
    }
    handleOpenSettingsSection('about-section');
  };

  const handleSkipAvailableUpdate = () => {
    if (!availableUpdate) return;
    handleUpdateSystemSettings({ skippedUpdateVersion: availableUpdate.latestVersion });
    setUpdateBannerDismissed(true);
  };

  const showUpdateBanner =
    Boolean(availableUpdate?.hasUpdate) &&
    !updateBannerDismissed &&
    activeRoute !== 'system-settings' &&
    activeRoute !== 'onboarding';

  const composeUpdateConfirmDialog = composeUpdateConfirmOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compose-update-confirm-title"
      className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-light-surface-container-lowest p-gutter-lg shadow-2xl flex flex-col gap-gutter-md">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-headline-sm text-light-primary shrink-0 mt-0.5" aria-hidden="true">
            drafts
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h3 id="compose-update-confirm-title" className="font-headline text-title-lg text-light-on-surface">
              正在撰写邮件，是否先保存草稿？
            </h3>
            <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
              前往安装更新将离开当前写信页面并在升级时重启素笺。如当前邮件有未保存内容，建议先点击写信页内的「存草稿」后再更新。
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setComposeUpdateConfirmOpen(false)}
            className="px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md cursor-pointer"
          >
            先返回保存草稿
          </button>
          <button
            type="button"
            onClick={() => {
              setComposeUpdateConfirmOpen(false);
              setComposePrefill(null);
              handleOpenSettingsSection('about-section');
            }}
            className="px-gutter-md py-gutter-xs rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md cursor-pointer"
          >
            继续前往更新
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const sentToastOverlay =
    sentToast && !readFlagToast && !backExitPromptVisible ? (
      <div
        role={sentToast.isError ? 'alert' : 'status'}
        aria-live={sentToast.isError ? 'assertive' : 'polite'}
        className={`fixed left-1/2 -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 z-50 max-w-[calc(100vw-2rem)] inline-flex items-center gap-2 px-4 py-2 rounded-full shadow-lg ${
          sentToast.isError
            ? 'bg-light-error text-light-on-error'
            : 'bg-light-inverse-surface/95 text-light-inverse-on-surface'
        }`}
      >
        <span
          className={`material-symbols-outlined text-title-md shrink-0 ${
            sentToast.isError ? 'text-light-on-error' : 'text-light-secondary-container'
          }`}
          aria-hidden="true"
        >
          {sentToast.isError ? 'error_outline' : 'check_circle'}
        </span>
        <span className="font-label text-label-md line-clamp-2">
          {sentToast.message}
        </span>
      </div>
    ) : null;

  if (import.meta.env.DEV && devDemoParams?.view === 'toast-showcase') {
    if (!DevToastShowcaseComp) {
      return <div className="min-h-[100dvh] w-full bg-light-surface" />;
    }
    return <DevToastShowcaseComp />;
  }

  if (activeRoute === 'compose') {
    const prefillAccountId =
      composePrefill?.accountId && accounts.some((a) => a.id === composePrefill.accountId)
        ? composePrefill.accountId
        : null;
    const composeAccountId =
      prefillAccountId || resolveComposeAccountId(selectedAccountId, accounts);
    const composeAccount = accounts.find((a) => a.id === composeAccountId) || defaultAccount;
    return (
      <div className={`h-[100dvh] w-full flex flex-col overflow-hidden bg-light-surface ${MOBILE_TOUCH_LAYOUT_CLASS}`}>
        <DesktopTitleBar subtitle="写邮件" />
        {showUpdateBanner && availableUpdate && (
          <div className="hidden md:block shrink-0 px-6 pt-2">
            <UpdateNoticeBanner
              latestVersion={availableUpdate.latestVersion}
              onUpdate={handleTriggerUpdateFromBanner}
              onDismiss={() => setUpdateBannerDismissed(true)}
              onSkip={handleSkipAvailableUpdate}
            />
          </div>
        )}
        <div className="flex-1 min-h-0 w-full">
          <ComposeView
            profile={profile}
            senderEmail={composeAccount?.email || profile.primaryEmail}
            accounts={accounts}
            initialAccountId={composeAccountId}
            activeLlm={activeLlm}
            contacts={mergedContacts}
            prefill={composePrefill}
            onBackToInbox={() => {
              setComposePrefill(null);
              setActiveRoute('inbox');
            }}
            onSentSuccess={({ recipientCount, scheduledLabel, backgroundFlush }) => {
              if (!backgroundFlush) {
                setComposePrefill(null);
                setActiveRoute('inbox');
              }
              showSentToast(
                scheduledLabel
                  ? `已设定定时发送（${scheduledLabel}）`
                  : `邮件已发送至 ${recipientCount} 位收件人`
              );
            }}
            onSendError={(errorMsg) => {
              showSentToast(`邮件发送失败（${errorMsg}），原内容已保留在草稿箱`, {
                isError: true,
              });
            }}
            onSendEmail={handleSendFullEmail}
            onScheduleEmail={handleScheduleEmail}
            onSaveDraft={handleSaveDraft}
            onDeleteDraft={handleDeleteDraft}
          />
        </div>
        {composeUpdateConfirmDialog}
      </div>
    );
  }

  const handleNavigateRoute = (route: AppRoute) => {
    setMobileDetailOpen(false);
    setSettingsSubPageOpen(false);
    setAccountSubPageOpen(false);
    setSearchQuery('');
    setSettingsInitialSection(null);
    setAccountInitialSection(null);
    setActiveRoute(route);
  };

  const handleSelectMailWorkspace = () => {
    setMobileDetailOpen(false);
    setSettingsSubPageOpen(false);
    setAccountSubPageOpen(false);
    setSearchQuery('');
    if (activeRoute !== 'inbox' && activeRoute !== 'drafts') {
      setActiveRoute('inbox');
    } else if (activeRoute === 'drafts') {
      setTagFilter(null);
      handleSelectFolder('inbox');
    }
  };

  if (activeRoute === 'account') {
    return (
      <div className={`h-[100dvh] w-full flex flex-col overflow-hidden bg-light-surface ${MOBILE_TOUCH_LAYOUT_CLASS}`}>
        {showDesktopTitleBar && <DesktopTitleBar subtitle="账户与同步" />}
        {showUpdateBanner && availableUpdate && (
          <div className="shrink-0 px-3 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] md:px-6 md:pt-2">
            <UpdateNoticeBanner
              latestVersion={availableUpdate.latestVersion}
              onUpdate={handleTriggerUpdateFromBanner}
              onDismiss={() => setUpdateBannerDismissed(true)}
              onSkip={handleSkipAvailableUpdate}
            />
          </div>
        )}
        <div className="flex-1 min-h-0 w-full flex flex-col">
          <AccountSettingsView
            profile={profile}
            accounts={accounts}
            dataDir={dataDir}
            portableMode={portableMode}
            directoryContactCount={directoryContacts.length}
            llmProfilesCount={llmProfiles.length}
            filterRulesCount={filters.length}
            labelsCount={computedLabels.length}
            initialSection={accountInitialSection}
            onInitialSectionConsumed={() => setAccountInitialSection(null)}
            hasTopBanner={Boolean(showUpdateBanner && availableUpdate)}
            onMobileSubPageChange={setAccountSubPageOpen}
            onBackToInbox={() => handleNavigateRoute('inbox')}
            onUpdateProfile={handleUpdateProfile}
            onAddAccount={handleAddAccount}
            onDeleteAccount={handleDeleteAccount}
            onSetDefaultAccount={(id) => {
              setAccounts((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
              void mailService.setDefaultAccount(id);
            }}
            onSyncCardDav={async (input) => {
              const res = await mailService.syncCardDavContacts(input);
              if (mailService.isDesktop()) {
                await refreshFromSqlite();
              }
              return res;
            }}
            onImportContactsDesktop={async () => {
              const res = await mailService.importContactsFile();
              if (res && mailService.isDesktop()) {
                await refreshFromSqlite();
              }
              return res;
            }}
            onImportContactsText={async (content, fileName) => {
              const res = await mailService.importContactsText(content, fileName);
              if (res && mailService.isDesktop()) {
                await refreshFromSqlite();
              }
              return res;
            }}
            onImportContactsLocalFallback={(imported) => {
              setDirectoryContacts((prev) => {
                const map = new Map<string, DirectoryContact>();
                for (const item of prev) map.set(item.email.toLowerCase(), item);
                for (const item of imported) map.set(item.email.toLowerCase(), item);
                return Array.from(map.values());
              });
            }}
            onRefreshWorkspace={async () => {
              if (mailService.isDesktop()) {
                await refreshFromSqlite();
              }
            }}
            onNavigate={handleNavigateRoute}
          />
        </div>
        <MobileBottomNav
          activeRoute={activeRoute}
          unreadCount={inboxUnreadCount}
          mobileDetailOpen={mobileDetailOpen || accountSubPageOpen}
          onSelectMailWorkspace={handleSelectMailWorkspace}
          onNavigate={handleNavigateRoute}
        />
        {sentToastOverlay}
      </div>
    );
  }

  if (activeRoute === 'system-settings') {
    return (
      <div className={`h-[100dvh] w-full flex flex-col overflow-hidden bg-light-surface ${MOBILE_TOUCH_LAYOUT_CLASS}`}>
        {showDesktopTitleBar && <DesktopTitleBar subtitle="系统设置" />}
        <div className="flex-1 min-h-0 w-full flex flex-col">
          <SystemSettingsView
          emails={emails}
          imapFolders={imapFolders}
          filters={filters}
          labels={computedLabels}
          llmProfiles={llmProfiles}
          systemSettings={systemSettings}
          profile={profile}
          onUpdateProfile={handleUpdateProfile}
          quietNightMode={profile.quietNightMode}
          initialSection={settingsInitialSection}
          onInitialSectionConsumed={() => setSettingsInitialSection(null)}
          hasTopBanner={false}
          initialUpdateResult={availableUpdate}
          lastUpdateCheckAt={lastUpdateCheckAt}
          onUpdateResultChange={(res, checkedAt) => {
            setAvailableUpdate(res);
            if (typeof checkedAt === 'number' && checkedAt > 0) {
              lastUpdateCheckAtRef.current = checkedAt;
              setLastUpdateCheckAt(checkedAt);
            }
            if (res?.hasUpdate) {
              const skipped = (systemSettingsRef.current.skippedUpdateVersion || '').trim();
              if (!skipped || skipped !== res.latestVersion) {
                lastNotifiedUpdateVersionRef.current = res.latestVersion;
                setUpdateBannerDismissed(false);
              }
            }
          }}
          onBackToInbox={() => handleNavigateRoute('inbox')}
          onNavigate={handleNavigateRoute}
          onToggleFilter={(id) => {
            setFilters((prev) =>
              prev.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f))
            );
            void mailService.toggleFilterRule(id);
          }}
          onAddFilter={handleAddFilter}
          onRunFilter={handleRunFilter}
          onDeleteFilter={handleDeleteFilter}
          onAddLabel={async (name, dotClass) => {
            const trimmed = name.trim();
            if (!trimmed) {
              throw new Error('请输入标签名称');
            }
            const newLbl: LabelItem = {
              id: `lbl-${Date.now()}`,
              name: trimmed,
              count: 0,
              dotClass: dotClass || 'bg-light-primary',
            };
            await mailService.saveLabel(newLbl.id, newLbl.name, newLbl.dotClass);
            setLabels((prev) => [...prev, newLbl]);
          }}
          onRenameLabel={async (id, name, dotClass) => {
            const trimmed = name.trim();
            if (!trimmed) {
              throw new Error('请输入标签名称');
            }
            const existing = labels.find((l) => l.id === id);
            const nextDotClass = dotClass || existing?.dotClass || 'bg-light-primary';
            await mailService.saveLabel(id, trimmed, nextDotClass);
            setLabels((prev) =>
              prev.map((l) => (l.id === id ? { ...l, name: trimmed, dotClass: nextDotClass } : l))
            );
            if (existing && existing.name !== trimmed) {
              setEmails((prev) =>
                prev.map((m) => (m.tag === existing.name ? { ...m, tag: trimmed } : m))
              );
              setFilters((prev) =>
                prev.map((f) =>
                  f.actionTag === existing.name ? { ...f, actionTag: trimmed } : f
                )
              );
              if (tagFilter === existing.name) {
                setTagFilter(trimmed);
              }
            }
          }}
          onDeleteLabel={async (id) => {
            const target = labels.find((l) => l.id === id);
            await mailService.deleteLabel(id);
            setLabels((prev) => prev.filter((l) => l.id !== id));
            if (target) {
              setEmails((prev) =>
                prev.map((m) => (m.tag === target.name ? { ...m, tag: '' } : m))
              );
              if (tagFilter === target.name) {
                setTagFilter(null);
              }
            }
          }}
          onViewTagInInbox={(tag) => {
            setTagFilter(tag);
            setActiveFolder('inbox');
            setMobileDetailOpen(false);
            setActiveRoute('inbox');
          }}
          onViewFolderInInbox={(folderKey) => {
            setTagFilter(null);
            handleSelectFolder(folderKey);
          }}
          onActivateLlm={(id) => {
            setLlmProfiles((prev) => prev.map((p) => ({ ...p, active: p.id === id })));
            void mailService.activateLlmProfile(id);
          }}
          onAddLlm={(savedProfile) => {
            const sanitizedProfile: LlmProfile = {
              ...savedProfile,
              apiKey: '',
              hasApiKey: Boolean(savedProfile.apiKey.trim()) || savedProfile.hasApiKey,
            };
            setLlmProfiles((prev) => {
              const exists = prev.some((p) => p.id === sanitizedProfile.id);
              let next: LlmProfile[];
              if (exists) {
                next = prev.map((p) => {
                  if (p.id === sanitizedProfile.id) {
                    return sanitizedProfile;
                  }
                  return sanitizedProfile.active ? { ...p, active: false } : p;
                });
              } else {
                next = [
                  sanitizedProfile,
                  ...prev.map((p) => (sanitizedProfile.active ? { ...p, active: false } : p)),
                ];
              }
              if (next.length > 0 && !next.some((p) => p.active)) {
                next = next.map((p) => ({ ...p, active: p.id === sanitizedProfile.id }));
              }
              return next;
            });
            void mailService.saveLlmProfile(savedProfile);
          }}
          onDeleteLlm={async (id) => {
            const nextActiveId = await mailService.deleteLlmProfile(id);
            setLlmProfiles((prev) => {
              const remaining = prev.filter((p) => p.id !== id);
              if (remaining.length === 0) return [];
              const resolvedActiveId =
                nextActiveId && remaining.some((p) => p.id === nextActiveId)
                  ? nextActiveId
                  : remaining.find((p) => p.active)?.id || remaining[0].id;
              return remaining.map((p) => ({
                ...p,
                active: p.id === resolvedActiveId,
              }));
            });
          }}
          onUpdateSystemSettings={handleUpdateSystemSettings}
          onClearCache={handleClearCache}
          onMobileSubPageChange={setSettingsSubPageOpen}
        />
        </div>
        <MobileBottomNav
          activeRoute={activeRoute}
          unreadCount={inboxUnreadCount}
          mobileDetailOpen={mobileDetailOpen || settingsSubPageOpen}
          onSelectMailWorkspace={handleSelectMailWorkspace}
          onNavigate={handleNavigateRoute}
        />
        {sentToastOverlay}
      </div>
    );
  }

  if (activeRoute === 'onboarding') {
    return (
      <div className={`h-[100dvh] md:h-auto md:min-h-[100dvh] w-full flex flex-col bg-light-surface ${MOBILE_TOUCH_LAYOUT_CLASS}`}>
        {showDesktopTitleBar && (
          <div className="sticky top-0 z-40">
            <DesktopTitleBar subtitle="初次配置" />
          </div>
        )}
        <div className="flex-1 min-h-0 w-full flex flex-col">
          <OnboardingView
            onComplete={async (config) => {
              if (config) {
                await handleAddAccount(config);
              }
              setActiveRoute('inbox');
            }}
          />
        </div>
      </div>
    );
  }

  const searchPlaceholder =
    activeRoute === 'drafts'
      ? '搜索草稿收件人、主题或正文...'
      : activeRoute === 'contacts'
      ? '搜索联系人姓名、拼音首字母、邮箱或附件...'
      : '搜索发件人、主题、正文或附件...';

  const isSplitPaneRoute =
    activeRoute === 'inbox' || activeRoute === 'drafts' || activeRoute === 'contacts';

  const desktopTitleSubtitle =
    activeRoute === 'contacts' ? '联系人' : activeRoute === 'drafts' ? '草稿箱' : undefined;

  return (
    <div
      className={
        isSplitPaneRoute
          ? `${MOBILE_TOUCH_LAYOUT_CLASS} h-[100dvh] w-full overflow-hidden bg-light-surface flex flex-col`
          : `${MOBILE_TOUCH_LAYOUT_CLASS} min-h-[100dvh] w-full bg-light-surface flex flex-col`
      }
    >
      <DesktopTitleBar subtitle={desktopTitleSubtitle} />

      <div
        className={
          isSplitPaneRoute
            ? `flex-1 min-h-0 w-full flex flex-col ${
                mobileDetailOpen
                  ? `p-0 md:px-6 ${showDesktopTitleBar ? 'md:pt-1 md:pb-4' : 'md:py-4'} gap-0 md:gap-3`
                  : `px-3 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-0 md:px-6 ${
                      showDesktopTitleBar ? 'md:pt-1 md:pb-4' : 'md:py-4'
                    } gap-1.5 md:gap-3`
              }`
            : `flex-1 w-full flex flex-col px-3 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-3 md:px-6 ${
                showDesktopTitleBar ? 'md:pt-1 md:pb-4' : 'md:py-4'
              } gap-2.5 md:gap-5`
        }
      >
      {showUpdateBanner && availableUpdate && (
        <div className={mobileDetailOpen ? 'hidden md:block shrink-0' : 'shrink-0'}>
          <UpdateNoticeBanner
            latestVersion={availableUpdate.latestVersion}
            onUpdate={handleTriggerUpdateFromBanner}
            onDismiss={() => setUpdateBannerDismissed(true)}
            onSkip={handleSkipAvailableUpdate}
          />
        </div>
      )}
      <div className="hidden md:block shrink-0">
        <AppHeader
          activeRoute={activeRoute}
          unreadCount={inboxUnreadCount}
          searchQuery={searchQuery}
          searchPlaceholder={searchPlaceholder}
          userInitial={profile.initial}
          userName={profile.name}
          userEmail={activeScopeAccount?.email || defaultAccount?.email || profile.primaryEmail}
          syncing={syncing || syncingFolder}
          lastSyncText={lastSyncText}
          syncNotice={syncNotice}
          onSyncNow={() => void handleSyncNow()}
          onSelectMailWorkspace={handleSelectMailWorkspace}
          onNavigate={handleNavigateRoute}
          onSearchChange={setSearchQuery}
          onCompose={() => openCompose(null)}
        />
      </div>

      {activeRoute === 'inbox' && (
        <MainInboxView
          emails={scopedEmails}
          labels={computedLabels}
          accounts={accounts}
          selectedAccountId={selectedAccountId}
          totalUnreadCount={totalInboxUnreadCount}
          unreadByAccountId={unreadByAccountId}
          activeFolder={activeFolder}
          activeImapFolder={activeImapFolder}
          inboxUnreadCount={inboxUnreadCount}
          draftCount={unifiedDrafts.length}
          trashCount={trashCount}
          junkCount={junkCount}
          imapFolders={scopedImapFolders}
          refreshingFolders={refreshingFolders}
          canSyncActiveFolder={activeSystemImapFolders.length > 0}
          activeEmailId={activeEmailId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onClearSearch={() => setSearchQuery('')}
          onCompose={() => openCompose(null)}
          tagFilter={tagFilter}
          activeLlm={activeLlm}
          translationTargetLang={systemSettings.translationTargetLang || 'auto'}
          enableShortcuts={profile.enableShortcuts}
          minimalReading={profile.minimalReading}
          conversationThreading={Boolean(profile.conversationThreading)}
          onToggleConversationThreading={(next) =>
            handleUpdateProfile({ conversationThreading: next })
          }
          onMarkEmailsRead={handleMarkEmailsRead}
          undoSeconds={profile.undoSeconds}
          userName={profile.name}
          userEmail={activeScopeAccount?.email || defaultAccount?.email || profile.primaryEmail}
          syncing={syncing}
          syncingFolder={syncingFolder}
          loadingOlder={loadingOlder}
          loadingAllOlder={loadingAllOlder}
          loadAllProgress={loadAllProgress}
          remainingOlderCount={
            remainingOlderByFolder[`${selectedAccountId}:${activeFolder}`] ?? null
          }
          hasMoreOlder={
            (hasMoreOlderByFolder[`${selectedAccountId}:${activeFolder}`] ??
              mailService.isDesktop()) &&
            accounts.some((a) => a.hasCredentials)
          }
          lastSyncText={lastSyncText}
          syncNotice={syncNotice}
          onSyncNow={() => void handleSyncNow()}
          onSyncActiveFolder={
            activeImapFolder
              ? () => void handleSyncImapFolder(activeImapFolder)
              : activeSystemImapFolders.length > 0 &&
                isUnifiedSystemKind(activeFolder) &&
                activeFolder !== 'drafts'
              ? () => {
                  const labelsMap: Record<UnifiedSystemKind, string> = {
                    sent: '已发送',
                    drafts: '草稿箱',
                    archive: '归档',
                    trash: '已删除',
                    junk: '垃圾邮件',
                  };
                  void handleSyncSystemKind(activeFolder, labelsMap[activeFolder], false);
                }
              : undefined
          }
          onLoadOlderEmails={() => void handleLoadOlderEmails()}
          onLoadAllOlderEmails={() => void handleLoadAllOlderEmails()}
          onStopLoadAllOlder={handleStopLoadAllOlder}
          onSelectAccount={handleSelectAccount}
          onManageAccounts={() => setActiveRoute('account')}
          onSelectFolder={(folder) => {
            setTagFilter(null);
            handleSelectFolder(folder);
          }}
          onSelectDrafts={handleSelectDraftsView}
          onSelectImapFolder={handleSelectImapFolder}
          onRefreshFolders={() => void handleRefreshImapFolders()}
          onCreateFolder={handleCreateImapFolder}
          onSyncSpecificFolder={handleSyncSpecificImapFolder}
          onSyncSystemFolder={handleSyncSystemFolderFromMenu}
          onRenameFolder={handleRenameImapFolder}
          onDeleteFolder={handleDeleteImapFolder}
          onMoveEmailToFolder={(emailId, targetFolderKey, targetLabel) =>
            void handleMoveEmailToFolder(emailId, targetFolderKey, targetLabel)
          }
          onDownloadAttachment={handleDownloadAttachment}
          onSelectEmail={handleSelectEmail}
          onSelectTagFilter={(tag) => {
            setTagFilter(tag);
            if (tag) {
              setActiveFolder('inbox');
            }
          }}
          onClearTagFilter={() => setTagFilter(null)}
          onToggleStar={handleToggleStar}
          onToggleRead={handleToggleRead}
          onSwipeToggleRead={handleSwipeToggleRead}
          onArchiveEmail={handleArchiveEmail}
          onDeleteEmail={handleDeleteEmail}
          onRestoreEmail={handleRestoreEmail}
          onEmptyTrash={handleEmptyTrash}
          onMarkFolderAllRead={handleMarkFolderAllRead}
          onBatchOperateEmails={handleBatchOperateEmails}
          onChangeTag={handleChangeTag}
          onSendQuickReply={handleSendQuickReply}
          onReplyEmail={(prefill) => openCompose(prefill)}
          onForwardEmail={(prefill) => openCompose(prefill)}
          onOpenAiSettings={() => handleNavigateRoute('system-settings')}
          onOpenLabelSettings={() => handleOpenSettingsSection('labels-section')}
          onFetchEmailHtml={handleFetchEmailHtml}
          mobileDetailOpen={mobileDetailOpen}
          onOpenMobileDetail={openMobileDetail}
          onCloseMobileDetail={closeMobileDetail}
        />
      )}

      {activeRoute === 'drafts' && (
        <DraftsView
          drafts={unifiedDrafts}
          accounts={accounts}
          selectedAccountId={selectedAccountId}
          totalUnreadCount={totalInboxUnreadCount}
          unreadByAccountId={unreadByAccountId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onClearSearch={() => setSearchQuery('')}
          activeFolder={activeFolder}
          inboxUnreadCount={inboxUnreadCount}
          trashCount={trashCount}
          junkCount={junkCount}
          imapFolders={scopedImapFolders}
          refreshingFolders={refreshingFolders}
          canSyncDrafts={serverDraftFolders.length > 0}
          syncingDrafts={syncingFolder}
          onSelectAccount={handleSelectAccount}
          onManageAccounts={() => setActiveRoute('account')}
          onSelectFolder={(folder) => {
            setTagFilter(null);
            handleSelectFolder(folder);
          }}
          onSelectDrafts={handleSelectDraftsView}
          onSelectImapFolder={handleSelectImapFolder}
          onRefreshFolders={() => void handleRefreshImapFolders()}
          onSyncDrafts={() => void handleSyncSystemKind('drafts', '草稿箱', false)}
          onCreateFolder={handleCreateImapFolder}
          onEditDraft={(draft) =>
            openCompose({
              draftId: draft.source === 'remote' ? undefined : draft.id,
              recipients: draft.recipients,
              cc: draft.cc,
              subject: draft.subject,
              body: draft.body,
              bodyHtml: draft.bodyHtml ?? null,
              attachments: draft.attachments,
              inlineImages: draft.inlineImages ?? [],
              inReplyTo: draft.inReplyTo ?? null,
              references: draft.references ?? [],
            })
          }
          onDeleteDraft={(draft) => void handleDeleteUnifiedDraft(draft)}
          onNewCompose={() => openCompose(null)}
          mobileDetailOpen={mobileDetailOpen}
          onOpenMobileDetail={openMobileDetail}
          onCloseMobileDetail={closeMobileDetail}
        />
      )}

      {activeRoute === 'contacts' && (
        <ContactsView
          contacts={mergedContacts}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onClearSearch={() => setSearchQuery('')}
          onToggleStarContact={(contact) => {
            if (mailService.isDesktop()) {
              void mailService.toggleContactStar(contact.email).then((list) => {
                if (list) setStarredContacts(list);
              });
            } else {
              setSeedContacts((prev) =>
                prev.map((c) => (c.id === contact.id ? { ...c, starred: !c.starred } : c))
              );
              const lower = contact.email.toLowerCase();
              setStarredContacts((prev) =>
                prev.includes(lower) ? prev.filter((e) => e !== lower) : [...prev, lower]
              );
            }
          }}
          onComposeToContact={(prefill) => openCompose(prefill)}
          onOpenEmailInInbox={(emailId) => {
            handleOpenEmailInInbox(emailId);
            if (emailId) openMobileDetail();
          }}
          onDownloadContactAttachment={handleDownloadContactAttachment}
          onManageContactsInAccount={() => handleOpenAccountSection('contacts-sync-section')}
          mobileDetailOpen={mobileDetailOpen}
          onOpenMobileDetail={openMobileDetail}
          onCloseMobileDetail={closeMobileDetail}
        />
      )}

      <MobileBottomNav
        activeRoute={activeRoute}
        unreadCount={inboxUnreadCount}
        mobileDetailOpen={mobileDetailOpen}
        onSelectMailWorkspace={handleSelectMailWorkspace}
        onNavigate={handleNavigateRoute}
      />

      {readFlagToast && !backExitPromptVisible && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 z-50 max-w-[calc(100vw-2rem)] inline-flex items-center gap-2.5 pl-4 pr-2 py-1.5 rounded-full md:rounded-xl shadow-lg ${
            readFlagToast.isError
              ? 'bg-light-error text-light-on-error'
              : 'bg-light-inverse-surface/95 text-light-inverse-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
            {readFlagToast.isError
              ? 'error_outline'
              : readFlagToast.prevUnread
              ? 'mark_email_read'
              : 'mark_email_unread'}
          </span>
          <span className="font-label text-label-md whitespace-nowrap">
            {readFlagToast.message}
          </span>
          {!readFlagToast.isError && (
            <button
              type="button"
              onClick={() => {
                const { emailId, prevUnread } = readFlagToast;
                showReadFlagToast(null);
                void handleSwipeToggleRead(emailId, prevUnread, { showToast: false });
              }}
              className="min-h-[36px] px-3 rounded-full md:rounded-lg bg-light-surface-container-lowest/15 active:bg-light-surface-container-lowest/25 hover:bg-light-surface-container-lowest/25 font-label text-label-md text-light-inverse-on-surface cursor-pointer transition-colors"
            >
              撤销
            </button>
          )}
        </div>
      )}

      {sentToastOverlay}

      {backExitPromptVisible && (
        <div
          role="status"
          aria-live="polite"
          className="md:hidden fixed left-1/2 -translate-x-1/2 bottom-20 z-50 px-4 py-2 rounded-full bg-light-inverse-surface/92 text-light-inverse-on-surface font-label text-label-md shadow-lg whitespace-nowrap pointer-events-none"
        >
          再按一次返回桌面
        </div>
      )}
      </div>
    </div>
  );
}
