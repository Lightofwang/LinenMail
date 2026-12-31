import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImapFolderItem, LabelItem, MailFolder } from '../types/mail';
import { getCustomImapFolders } from '../utils/folderMatching';
import { useMobileBackHandler } from '../utils/mobileBackHandler';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'linenmail_folder_sidebar_collapsed_v1';
const CUSTOM_FOLDERS_COLLAPSED_KEY = 'linenmail_custom_folders_collapsed_v1';
const COLLAPSED_SIDEBAR_WIDTH = 52;
const SIDEBAR_ANIM_DURATION_MS = 220;
const SIDEBAR_ANIM_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const getExpandedSidebarWidth = (): number => {
  if (typeof window === 'undefined') return 212;
  if (window.innerWidth >= 1280) return 220;
  if (window.innerWidth >= 1024) return 212;
  return 196;
};

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

const readCurrentTranslateX = (el: HTMLElement | null): number | null => {
  if (!el || typeof window === 'undefined') return null;
  const transform = window.getComputedStyle(el).transform;
  if (!transform || transform === 'none') return 0;
  if (typeof DOMMatrixReadOnly !== 'undefined') {
    try {
      const matrix = new DOMMatrixReadOnly(transform);
      return Number.isFinite(matrix.m41) ? matrix.m41 : 0;
    } catch {
      return 0;
    }
  }
  const match = transform.match(/matrix\(([^)]+)\)/);
  if (!match) return 0;
  const parts = match[1].split(',').map((v) => Number.parseFloat(v.trim()));
  return Number.isFinite(parts[4]) ? parts[4] : 0;
};

export type MailFolderStripLayout = 'sidebar' | 'mobile-inline';

type SidebarAnimPhase = 'idle' | 'collapsing' | 'expanding';

interface MailFolderStripProps {
  layout?: MailFolderStripLayout;
  contentPanRef?: React.RefObject<HTMLDivElement | null>;
  activeFolder: MailFolder;
  isDraftsActive: boolean;
  inboxUnreadCount: number;
  draftCount: number;
  trashCount?: number;
  junkCount?: number;
  imapFolders: ImapFolderItem[];
  labels?: LabelItem[];
  tagFilter?: string | null;
  refreshingFolders?: boolean;
  onCompose?: () => void;
  onSelectFolder: (folder: MailFolder) => void;
  onSelectDrafts: () => void;
  onSelectImapFolder: (folder: ImapFolderItem) => void;
  onSelectTagFilter?: (tag: string | null) => void;
  onOpenLabelSettings?: () => void;
  onRefreshFolders?: () => void;
  onCreateFolder?: (folderName: string) => Promise<void>;
  systemUnreadCounts?: Partial<Record<'inbox' | 'sent' | 'archive' | 'trash' | 'junk', number>>;
  onSyncFolder?: (folder: ImapFolderItem) => Promise<void> | void;
  onSyncSystemFolder?: (kind: 'inbox' | 'sent' | 'archive' | 'trash' | 'junk') => Promise<void> | void;
  onMarkFolderAllRead?: (folderKey: MailFolder, folderLabel?: string) => Promise<void> | void;
  onRenameFolder?: (folder: ImapFolderItem, newName: string) => Promise<void>;
  onDeleteFolder?: (folder: ImapFolderItem) => Promise<void>;
  onEmptyTrash?: () => void;
  mobileOpenControlled?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  hideMobileTriggerBar?: boolean;
  mobileDrawerHeader?: React.ReactNode;
}

interface CoreFolderEntry {
  key: 'inbox' | 'sent' | 'drafts' | 'archive' | 'trash' | 'junk';
  label: string;
  icon: string;
  count: number;
  countTone: 'secondary' | 'primary' | 'muted';
}

type FolderContextMenuState =
  | {
      kind: 'custom';
      folder: ImapFolderItem;
      x: number;
      y: number;
    }
  | {
      kind: 'system';
      core: CoreFolderEntry & { key: 'inbox' | 'sent' | 'archive' | 'trash' | 'junk' };
      x: number;
      y: number;
    };

export const MailFolderStrip: React.FC<MailFolderStripProps> = ({
  layout = 'sidebar',
  contentPanRef,
  activeFolder,
  isDraftsActive,
  inboxUnreadCount,
  draftCount,
  trashCount = 0,
  junkCount = 0,
  imapFolders,
  labels,
  tagFilter = null,
  refreshingFolders = false,
  onCompose,
  onSelectFolder,
  onSelectDrafts,
  onSelectImapFolder,
  onSelectTagFilter,
  onOpenLabelSettings,
  onRefreshFolders,
  onCreateFolder,
  systemUnreadCounts,
  onSyncFolder,
  onSyncSystemFolder,
  onMarkFolderAllRead,
  onRenameFolder,
  onDeleteFolder,
  onEmptyTrash,
  mobileOpenControlled,
  onMobileOpenChange,
  hideMobileTriggerBar = false,
  mobileDrawerHeader,
}) => {
  const asideRef = useRef<HTMLElement>(null);
  const overlayPanelRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const ctxMenuRef = useRef<HTMLDivElement>(null);

  const activeAnimsRef = useRef<Animation[]>([]);
  const animRunIdRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const savedScrollTopRef = useRef<number | null>(null);
  const animMetaRef = useRef<{ delta: number; startOffset: number; duration: number }>({
    delta: 0,
    startOffset: 0,
    duration: SIDEBAR_ANIM_DURATION_MS,
  });

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  const [layoutCollapsed, setLayoutCollapsed] = useState<boolean>(collapsed);
  const [animPhase, setAnimPhase] = useState<SidebarAnimPhase>('idle');
  const [animTriggerSeq, setAnimTriggerSeq] = useState(0);
  const [animExpandedWidth, setAnimExpandedWidth] = useState<number>(() =>
    getExpandedSidebarWidth()
  );

  const [customFoldersCollapsed, setCustomFoldersCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CUSTOM_FOLDERS_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpenInternal, setMobileOpenInternal] = useState(false);
  const [folderFilter, setFolderFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [ctxMenu, setCtxMenu] = useState<FolderContextMenuState | null>(null);

  const [renameTarget, setRenameTarget] = useState<ImapFolderItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ImapFolderItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isMobileOpen =
    mobileOpenControlled !== undefined ? mobileOpenControlled : mobileOpenInternal;
  const setMobileOpenState = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(isMobileOpen) : next;
    if (mobileOpenControlled === undefined) {
      setMobileOpenInternal(resolved);
    }
    onMobileOpenChange?.(resolved);
  };

  useMobileBackHandler(layout === 'mobile-inline' && isMobileOpen, () => {
    setMobileOpenState(false);
    setCreateOpen(false);
  });

  // Only show user-created custom folders below the system group; server system folders
  // (Sent, Drafts, Archive, Trash, Junk) are seamlessly unified into the standard entries above.
  const customFolders = useMemo(
    () => getCustomImapFolders(imapFolders),
    [imapFolders]
  );

  const hasMultipleAccounts = useMemo(() => {
    const set = new Set(customFolders.map((f) => f.accountId));
    return set.size > 1;
  }, [customFolders]);

  const coreFolders: CoreFolderEntry[] = useMemo(
    () => [
      {
        key: 'inbox',
        label: '收件箱',
        icon: 'inbox',
        count: inboxUnreadCount,
        countTone: 'secondary',
      },
      {
        key: 'sent',
        label: '已发送',
        icon: 'send',
        count: 0,
        countTone: 'muted',
      },
      {
        key: 'drafts',
        label: '草稿箱',
        icon: 'drafts',
        count: draftCount,
        countTone: 'primary',
      },
      {
        key: 'archive',
        label: '归档',
        icon: 'archive',
        count: 0,
        countTone: 'muted',
      },
      {
        key: 'trash',
        label: '已删除',
        icon: 'delete_outline',
        count: trashCount,
        countTone: 'muted',
      },
      {
        key: 'junk',
        label: '垃圾邮件',
        icon: 'report_gmailerrorred',
        count: junkCount,
        countTone: 'muted',
      },
    ],
    [inboxUnreadCount, draftCount, trashCount, junkCount]
  );

  const normalizedFilter = folderFilter.trim().toLowerCase();

  const visibleCoreFolders = useMemo(() => {
    if (!normalizedFilter) return coreFolders;
    return coreFolders.filter((f) => f.label.toLowerCase().includes(normalizedFilter));
  }, [coreFolders, normalizedFilter]);

  const visibleCustomFolders = useMemo(() => {
    if (!normalizedFilter) return customFolders;
    return customFolders.filter(
      (f) =>
        f.displayName.toLowerCase().includes(normalizedFilter) ||
        (f.accountEmail && f.accountEmail.toLowerCase().includes(normalizedFilter))
    );
  }, [customFolders, normalizedFilter]);

  const customFoldersTotalUnread = useMemo(
    () => customFolders.reduce((sum, f) => sum + (f.unreadCount || 0), 0),
    [customFolders]
  );

  // Auto-expand custom folders while the user is actively filtering folders
  const isCustomCollapsed = customFoldersCollapsed && normalizedFilter.length === 0;

  const isCoreActive = (key: CoreFolderEntry['key']) =>
    key === 'drafts' ? isDraftsActive : !isDraftsActive && activeFolder === key;

  const activeSummary = useMemo(() => {
    if (isDraftsActive) {
      return { label: '草稿箱', icon: 'drafts', count: draftCount };
    }
    const matchedCore = coreFolders.find((f) => f.key === activeFolder);
    if (matchedCore) {
      return { label: matchedCore.label, icon: matchedCore.icon, count: matchedCore.count };
    }
    const matchedCustom = customFolders.find((f) => f.folderKey === activeFolder);
    if (matchedCustom) {
      return {
        label: matchedCustom.displayName,
        icon: 'folder_open',
        count: matchedCustom.unreadCount > 0 ? matchedCustom.unreadCount : matchedCustom.emailCount,
      };
    }
    return { label: '收件箱', icon: 'inbox', count: inboxUnreadCount };
  }, [isDraftsActive, draftCount, coreFolders, activeFolder, customFolders, inboxUnreadCount]);

  // Smoothly scroll the active folder into view vertically when changed externally
  useEffect(() => {
    const container = navRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeFolder, isDraftsActive, isMobileOpen]);

  useEffect(() => {
    if (!createOpen) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) {
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [createOpen, creating]);

  useEffect(() => {
    if (!ctxMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ctxMenuRef.current && ctxMenuRef.current.contains(e.target as Node)) {
        return;
      }
      setCtxMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxMenu(null);
      }
    };
    const onDismiss = () => setCtxMenu(null);
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (!renameTarget) return;
    const timer = window.setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !renaming) {
        setRenameTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [renameTarget, renaming]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [deleteTarget, deleting]);

  const cancelActiveAnimations = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    const anims = activeAnimsRef.current;
    activeAnimsRef.current = [];
    for (const anim of anims) {
      try {
        anim.cancel();
      } catch {
        // ignore already cancelled animation
      }
    }
  }, []);

  // Cleanup any running Web Animations and willChange hints on unmount
  useEffect(() => {
    return () => {
      animRunIdRef.current += 1;
      cancelActiveAnimations();
      if (contentPanRef?.current) {
        contentPanRef.current.style.willChange = '';
      }
    };
  }, [cancelActiveAnimations, contentPanRef]);

  // If the viewport resizes mid-animation, cancel immediately and snap to the target idle state
  useEffect(() => {
    if (layout !== 'sidebar' || animPhase === 'idle') return;
    const onResize = () => {
      animRunIdRef.current += 1;
      cancelActiveAnimations();
      if (contentPanRef?.current) {
        contentPanRef.current.style.willChange = '';
      }
      setLayoutCollapsed(collapsedRef.current);
      setAnimPhase('idle');
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [animPhase, cancelActiveAnimations, contentPanRef, layout]);

  // Synchronously drive GPU-composited WAAPI animations and seamless idle handoff before paint
  useLayoutEffect(() => {
    if (layout !== 'sidebar') return;

    if (savedScrollTopRef.current !== null && navRef.current) {
      navRef.current.scrollTop = savedScrollTopRef.current;
    }

    const contentEl = contentPanRef?.current ?? null;

    if (animPhase === 'idle') {
      cancelActiveAnimations();
      if (contentEl) {
        contentEl.style.willChange = '';
      }
      savedScrollTopRef.current = null;
      return;
    }

    const panelEl = overlayPanelRef.current;
    const { delta, startOffset, duration } = animMetaRef.current;
    if (!contentEl || !panelEl || typeof contentEl.animate !== 'function' || delta <= 0) {
      cancelActiveAnimations();
      if (contentEl) {
        contentEl.style.willChange = '';
      }
      setLayoutCollapsed(collapsedRef.current);
      setAnimPhase('idle');
      return;
    }

    const runId = animRunIdRef.current;
    const isCollapsing = animPhase === 'collapsing';
    const targetOffset = isCollapsing ? 0 : delta;
    const startClipRight = Math.max(0, delta - startOffset);
    const endClipRight = isCollapsing ? delta : 0;

    contentEl.style.willChange = 'transform';
    panelEl.style.willChange = 'clip-path';

    const anims: Animation[] = [];

    const contentAnim = contentEl.animate(
      [
        { transform: `translate3d(${startOffset}px, 0, 0)` },
        { transform: `translate3d(${targetOffset}px, 0, 0)` },
      ],
      {
        duration,
        easing: SIDEBAR_ANIM_EASING,
        fill: 'forwards',
      }
    );
    anims.push(contentAnim);

    const panelAnim = panelEl.animate(
      [
        { clipPath: `inset(0px ${startClipRight}px 0px 0px round 12px)` },
        { clipPath: `inset(0px ${endClipRight}px 0px 0px round 12px)` },
      ],
      {
        duration,
        easing: SIDEBAR_ANIM_EASING,
        fill: 'forwards',
      }
    );
    anims.push(panelAnim);

    const fadeNodes = panelEl.querySelectorAll<HTMLElement>('.linen-sidebar-fade');
    const fadeDuration = isCollapsing
      ? Math.min(110, duration)
      : Math.min(165, Math.max(80, duration - 35));
    const fadeDelay = isCollapsing ? 0 : Math.min(35, Math.floor(duration * 0.16));

    fadeNodes.forEach((node) => {
      const anim = node.animate(
        isCollapsing
          ? [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(-6px, 0, 0)' },
            ]
          : [
              { opacity: 0, transform: 'translate3d(-6px, 0, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
        {
          duration: fadeDuration,
          delay: fadeDelay,
          easing: 'ease-out',
          fill: 'both',
        }
      );
      anims.push(anim);
    });

    const invFadeNodes = panelEl.querySelectorAll<HTMLElement>('.linen-sidebar-fade-inv');
    invFadeNodes.forEach((node) => {
      const anim = node.animate(
        isCollapsing
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 1 }, { opacity: 0 }],
        {
          duration: isCollapsing ? Math.min(120, duration) : Math.min(90, duration),
          delay: isCollapsing ? Math.min(85, Math.floor(duration * 0.4)) : 0,
          easing: 'ease-out',
          fill: 'both',
        }
      );
      anims.push(anim);
    });

    activeAnimsRef.current = anims;

    const finishTransition = () => {
      if (runId !== animRunIdRef.current) return;
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (navRef.current) {
        savedScrollTopRef.current = navRef.current.scrollTop;
      }
      panelEl.style.willChange = '';
      if (!isCollapsing) {
        setLayoutCollapsed(false);
      }
      setAnimPhase('idle');
    };

    contentAnim.onfinish = finishTransition;
    fallbackTimerRef.current = window.setTimeout(finishTransition, duration + 140);
  }, [animPhase, animTriggerSeq, cancelActiveAnimations, contentPanRef, layout]);

  const startSidebarTransition = (nextCollapsed: boolean) => {
    setCtxMenu(null);
    collapsedRef.current = nextCollapsed;
    setCollapsed(nextCollapsed);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, nextCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
    if (nextCollapsed) {
      setCreateOpen(false);
      setFolderFilter('');
    }

    if (navRef.current) {
      savedScrollTopRef.current = navRef.current.scrollTop;
    }

    const contentEl = contentPanRef?.current ?? null;
    const canAnimate =
      layout === 'sidebar' &&
      !prefersReducedMotion() &&
      Boolean(contentEl) &&
      typeof contentEl?.animate === 'function' &&
      typeof window !== 'undefined' &&
      window.innerWidth >= 768;

    if (!canAnimate) {
      animRunIdRef.current += 1;
      cancelActiveAnimations();
      if (contentEl) {
        contentEl.style.willChange = '';
      }
      setLayoutCollapsed(nextCollapsed);
      setAnimPhase('idle');
      return;
    }

    const measuredExpanded =
      animPhase === 'idle' && !layoutCollapsed
        ? Math.round(asideRef.current?.getBoundingClientRect().width || getExpandedSidebarWidth())
        : animPhase !== 'idle'
        ? animExpandedWidth
        : getExpandedSidebarWidth();

    const delta = Math.max(0, measuredExpanded - COLLAPSED_SIDEBAR_WIDTH);
    if (delta <= 1) {
      animRunIdRef.current += 1;
      cancelActiveAnimations();
      if (contentEl) {
        contentEl.style.willChange = '';
      }
      setLayoutCollapsed(nextCollapsed);
      setAnimPhase('idle');
      return;
    }

    // Read current visual translation BEFORE cancelling running animations for seamless mid-flight reversal
    let startOffset = nextCollapsed ? delta : 0;
    if (animPhase !== 'idle') {
      const currentTx = readCurrentTranslateX(contentEl);
      if (currentTx !== null) {
        startOffset = Math.max(0, Math.min(delta, currentTx));
      }
    }

    const targetOffset = nextCollapsed ? 0 : delta;
    const distance = Math.abs(targetOffset - startOffset);
    const ratio = distance / delta;

    animRunIdRef.current += 1;
    cancelActiveAnimations();

    if (ratio <= 0.02) {
      if (contentEl) {
        contentEl.style.willChange = '';
      }
      setLayoutCollapsed(nextCollapsed);
      setAnimPhase('idle');
      return;
    }

    const duration = Math.max(90, Math.round(SIDEBAR_ANIM_DURATION_MS * ratio));
    animMetaRef.current = { delta, startOffset, duration };
    setAnimExpandedWidth(measuredExpanded);
    setLayoutCollapsed(true);
    setAnimPhase(nextCollapsed ? 'collapsing' : 'expanding');
    setAnimTriggerSeq((seq) => seq + 1);
  };

  const toggleCollapsed = () => {
    startSidebarTransition(!collapsedRef.current);
  };

  const toggleCustomFoldersCollapsed = () => {
    setCustomFoldersCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(CUSTOM_FOLDERS_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openInlineCreate = () => {
    if (layout === 'sidebar' && collapsedRef.current) {
      startSidebarTransition(false);
    }
    if (layout === 'mobile-inline' && !isMobileOpen) {
      setMobileOpenState(true);
    }
    setNewFolderName('');
    setCreateError(null);
    setCreateOpen((prev) => !prev);
  };

  const handleConfirmCreate = async () => {
    if (!onCreateFolder || creating) return;
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setCreateError('请输入文件夹名称');
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      setCreateError('文件夹名称不能包含斜杠 / 或 \\');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await onCreateFolder(trimmed);
      setCreateOpen(false);
      setNewFolderName('');
      if (customFoldersCollapsed) {
        setCustomFoldersCollapsed(false);
        try {
          localStorage.setItem(CUSTOM_FOLDERS_COLLAPSED_KEY, '0');
        } catch {
          // ignore
        }
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handlePickCore = (key: CoreFolderEntry['key']) => {
    if (key === 'drafts') {
      onSelectDrafts();
    } else {
      onSelectFolder(key);
    }
    if (layout === 'mobile-inline') {
      setMobileOpenState(false);
      setFolderFilter('');
    }
  };

  const handlePickCustom = (folder: ImapFolderItem) => {
    onSelectImapFolder(folder);
    if (layout === 'mobile-inline') {
      setMobileOpenState(false);
      setFolderFilter('');
    }
  };

  const clampContextPosition = (clientX: number, clientY: number, menuHeight: number) => {
    const menuWidth = 196;
    const margin = 8;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    return {
      x: Math.max(margin, Math.min(clientX, vw - menuWidth - margin)),
      y: Math.max(margin, Math.min(clientY, vh - menuHeight - margin)),
    };
  };

  const splitFolderDisplayPath = (folder: ImapFolderItem): { parentPath: string; leafName: string } => {
    const rawDisplay = folder.displayName.trim();
    const sep = folder.delimiter && rawDisplay.includes(folder.delimiter) ? folder.delimiter : '/';
    const idx = rawDisplay.lastIndexOf(sep);
    if (idx > 0 && idx + sep.length < rawDisplay.length) {
      return {
        parentPath: rawDisplay.slice(0, idx),
        leafName: rawDisplay.slice(idx + sep.length),
      };
    }
    return { parentPath: '', leafName: rawDisplay };
  };

  const openCustomContextMenu = (e: React.MouseEvent, folder: ImapFolderItem) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = clampContextPosition(e.clientX, e.clientY, 208);
    setCtxMenu({ kind: 'custom', folder, x: pos.x, y: pos.y });
  };

  const openSystemContextMenu = (e: React.MouseEvent, core: CoreFolderEntry) => {
    if (core.key === 'drafts') return;
    const hasSync = Boolean(onSyncSystemFolder);
    const hasMarkAll = Boolean(onMarkFolderAllRead);
    const hasEmptyTrash = core.key === 'trash' && trashCount > 0 && Boolean(onEmptyTrash);
    if (!hasSync && !hasMarkAll && !hasEmptyTrash) return;
    e.preventDefault();
    e.stopPropagation();
    const pos = clampContextPosition(e.clientX, e.clientY, hasEmptyTrash ? 152 : 112);
    setCtxMenu({
      kind: 'system',
      core: core as CoreFolderEntry & { key: 'inbox' | 'sent' | 'archive' | 'trash' | 'junk' },
      x: pos.x,
      y: pos.y,
    });
  };

  const openRenameDialog = (folder: ImapFolderItem) => {
    setCtxMenu(null);
    const { leafName } = splitFolderDisplayPath(folder);
    setRenameTarget(folder);
    setRenameValue(leafName);
    setRenameError(null);
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !onRenameFolder || renaming) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('请输入新的文件夹名称');
      return;
    }
    if (/[\\/*%]/.test(trimmed)) {
      setRenameError('文件夹名称不能包含 /、\\、* 或 % 等特殊字符');
      return;
    }
    const { leafName: currentLeafName } = splitFolderDisplayPath(renameTarget);
    if (trimmed === currentLeafName) {
      setRenameTarget(null);
      return;
    }
    setRenaming(true);
    setRenameError(null);
    try {
      await onRenameFolder(renameTarget, trimmed);
      setRenameTarget(null);
      setRenameValue('');
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : String(err));
    } finally {
      setRenaming(false);
    }
  };

  const openDeleteDialog = (folder: ImapFolderItem) => {
    setCtxMenu(null);
    setDeleteTarget(folder);
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !onDeleteFolder || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteFolder(deleteTarget);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const showFilterInput = customFolders.length >= 6;
  const totalFolderCount = coreFolders.length + customFolders.length;

  const renderInlineCreateForm = () => {
    if (!createOpen || !onCreateFolder) return null;
    return (
      <div className="shrink-0 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 p-2.5 flex flex-col gap-2 shadow-[0_6px_18px_-6px_rgba(35,25,20,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label text-label-sm font-medium text-light-on-surface">
            新建邮箱文件夹
          </span>
          <button
            type="button"
            disabled={creating}
            aria-label="关闭新建文件夹"
            onClick={() => setCreateOpen(false)}
            className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <input
          ref={inputRef}
          type="text"
          value={newFolderName}
          disabled={creating}
          onChange={(e) => {
            setNewFolderName(e.target.value);
            if (createError) setCreateError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleConfirmCreate();
            }
          }}
          placeholder="如：项目归档、财务发票"
          className="w-full px-2.5 py-1.5 rounded-md bg-light-surface-container-low border border-light-outline-variant/30 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none disabled:opacity-60"
        />

        {createError && (
          <p className="font-body text-label-sm text-light-error leading-snug" role="alert">
            {createError}
          </p>
        )}

        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            disabled={creating}
            onClick={() => setCreateOpen(false)}
            className="px-2.5 py-1 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant font-label text-label-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={creating || !newFolderName.trim()}
            onClick={() => void handleConfirmCreate()}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            {creating && (
              <span className="material-symbols-outlined text-body-sm animate-spin" aria-hidden="true">
                progress_activity
              </span>
            )}
            <span>{creating ? '创建中...' : '创建'}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderVerticalFolderList = (isCompactRail: boolean, isMobileList: boolean) => {
    // Desktop rows share uniform `w-full pl-2 pr-2` + `w-6 h-6` icon box (6 + 8 + 12 = 26.0px exact icon center across states)
    const rowPadding = isCompactRail
      ? 'w-full h-9 pl-2 pr-2 justify-start'
      : isMobileList
      ? 'w-full justify-between px-3 py-2.5 min-h-[44px]'
      : 'w-full h-9 justify-between pl-2 pr-2';

    const customRowPadding = isCompactRail
      ? 'w-full h-9 pl-2 pr-2 justify-start'
      : isMobileList
      ? 'w-full justify-between px-3 py-2.5 min-h-[44px]'
      : 'w-full min-h-[36px] py-1.5 justify-between pl-2 pr-2';

    const activeRowClass = isMobileList
      ? 'bg-light-surface-container-lowest text-light-primary font-semibold shadow-[0_2px_10px_-2px_rgba(35,25,20,0.1)] ring-1 ring-light-primary/25'
      : 'bg-light-surface-container-low text-light-primary font-semibold';
    const idleRowClass = isMobileList
      ? 'text-light-on-surface-variant hover:bg-light-surface-container/75 hover:text-light-on-surface active:bg-light-surface-container'
      : 'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface';

    const fadeClass = !isMobileList ? 'linen-sidebar-fade' : '';

    return (
      <nav
        ref={navRef}
        aria-label="邮箱文件夹列表"
        className={
          isCompactRail
            ? 'w-full flex-1 min-h-0 overflow-y-auto linen-scroll-hidden flex flex-col gap-0.5 pr-0'
            : 'w-full flex-1 min-h-0 overflow-y-auto linen-scroll flex flex-col gap-0.5 pr-0'
        }
      >
        {visibleCoreFolders.map((folder) => {
          const selected = !isMobileList && tagFilter ? false : isCoreActive(folder.key);
          const badgeClass = selected
            ? 'bg-light-primary/12 text-light-primary font-semibold'
            : folder.countTone === 'secondary'
            ? 'bg-light-secondary-container/80 text-light-on-secondary-container font-medium'
            : folder.countTone === 'primary'
            ? 'bg-light-primary/10 text-light-primary font-medium'
            : 'text-light-on-surface-variant';

          return (
            <button
              key={folder.key}
              type="button"
              title={isCompactRail ? `${folder.label}${folder.count > 0 ? ` (${folder.count})` : ''}` : folder.label}
              onClick={() => handlePickCore(folder.key)}
              onContextMenu={
                !isMobileList
                  ? (e) => openSystemContextMenu(e, folder)
                  : undefined
              }
              aria-current={selected ? 'page' : undefined}
              className={`relative shrink-0 flex items-center gap-2 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${rowPadding} ${
                selected ? activeRowClass : idleRowClass
              }`}
            >
              {selected && isMobileList && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-light-primary"
                />
              )}

              <span className={`flex items-center ${isMobileList ? 'gap-2.5' : 'gap-2'} min-w-0`}>
                <span className={`${isMobileList ? 'w-5 h-5' : 'w-6 h-6'} shrink-0 inline-flex items-center justify-center`}>
                  <span
                    className={`material-symbols-outlined ${isMobileList ? 'text-[19px]' : 'text-[20px]!'} shrink-0 ${
                      selected ? 'text-light-primary material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {folder.icon}
                  </span>
                </span>
                {!isCompactRail && (
                  <span className={`${fadeClass} truncate whitespace-nowrap`}>
                    {folder.label}
                  </span>
                )}
              </span>

              {!isCompactRail && folder.count > 0 && (
                <span
                  className={`${fadeClass} shrink-0 whitespace-nowrap px-1.5 py-0.5 ${
                    isMobileList ? 'rounded-full' : 'rounded-md'
                  } font-mono text-mono-sm tabular-nums leading-none ${badgeClass}`}
                >
                  {folder.count}
                </span>
              )}

              {isCompactRail && folder.count > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                    selected || folder.countTone === 'primary'
                      ? 'bg-light-primary'
                      : 'bg-light-secondary'
                  }`}
                />
              )}
            </button>
          );
        })}

        {customFolders.length > 0 && (
          <>
            {isCompactRail ? (
              <>
                <div className="w-6 h-px mx-auto my-1 bg-light-outline-variant/35 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={toggleCustomFoldersCollapsed}
                  aria-expanded={!isCustomCollapsed}
                  aria-label={
                    isCustomCollapsed
                      ? `展开 ${customFolders.length} 个自定义文件夹`
                      : `收起 ${customFolders.length} 个自定义文件夹`
                  }
                  title={
                    isCustomCollapsed
                      ? `展开 ${customFolders.length} 个自定义文件夹${
                          customFoldersTotalUnread > 0 ? `（${customFoldersTotalUnread} 封未读）` : ''
                        }`
                      : `收起 ${customFolders.length} 个自定义文件夹`
                  }
                  className="relative shrink-0 w-full h-7 pl-2 pr-2 rounded-lg inline-flex items-center justify-start text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                >
                  <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
                    <span className="material-symbols-outlined text-[18px]! shrink-0" aria-hidden="true">
                      {isCustomCollapsed ? 'unfold_more' : 'unfold_less'}
                    </span>
                  </span>
                  {isCustomCollapsed && customFoldersTotalUnread > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-light-secondary"
                    />
                  )}
                </button>
              </>
            ) : (
              <div className="shrink-0 pt-2.5 pb-1 mt-1 border-t border-light-outline-variant/25">
                <button
                  type="button"
                  onClick={toggleCustomFoldersCollapsed}
                  aria-expanded={!isCustomCollapsed}
                  title={isCustomCollapsed ? '展开自定义文件夹' : '收起自定义文件夹'}
                  className={`${fadeClass} w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-left text-light-on-surface-variant/90 hover:bg-light-surface-container-low/75 hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer`}
                >
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <span
                      className={`material-symbols-outlined text-[16px]! shrink-0 text-light-on-surface-variant/80 transition-transform duration-200 ease-out ${
                        isCustomCollapsed ? '-rotate-90' : 'rotate-0'
                      }`}
                      aria-hidden="true"
                    >
                      expand_more
                    </span>
                    <span className="font-label text-label-sm truncate whitespace-nowrap">
                      自定义文件夹
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                    {isCustomCollapsed && customFoldersTotalUnread > 0 && (
                      <span
                        className={`px-1.5 py-0.5 ${
                          isMobileList ? 'rounded-full' : 'rounded-md'
                        } bg-light-secondary-container text-light-on-secondary-container font-mono text-[11px] font-medium tabular-nums leading-none`}
                      >
                        {customFoldersTotalUnread}
                      </span>
                    )}
                    <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant/75">
                      {visibleCustomFolders.length}
                    </span>
                  </span>
                </button>
              </div>
            )}

            <div
              className="linen-collapse-grid w-full shrink-0"
              data-collapsed={isCustomCollapsed ? 'true' : 'false'}
              aria-hidden={isCustomCollapsed || undefined}
            >
              <div className="min-h-0 overflow-hidden flex flex-col gap-0.5">
                {visibleCustomFolders.map((folder) => {
                  const selected = !isDraftsActive && !tagFilter && activeFolder === folder.folderKey;
                  const badgeCount =
                    folder.unreadCount > 0
                      ? folder.unreadCount
                      : folder.emailCount > 0
                      ? folder.emailCount
                      : 0;
                  const tooltip =
                    hasMultipleAccounts && folder.accountEmail
                      ? `${folder.displayName} · ${folder.accountEmail}`
                      : folder.displayName;

                  return (
                    <button
                      key={folder.id}
                      type="button"
                      tabIndex={isCustomCollapsed ? -1 : undefined}
                      title={tooltip}
                      onClick={() => handlePickCustom(folder)}
                      onContextMenu={
                        !isMobileList
                          ? (e) => openCustomContextMenu(e, folder)
                          : undefined
                      }
                      aria-current={selected ? 'page' : undefined}
                      className={`relative shrink-0 flex items-center gap-2 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${customRowPadding} ${
                        selected ? activeRowClass : idleRowClass
                      }`}
                    >
                      {selected && isMobileList && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-light-primary"
                        />
                      )}

                      <span className={`flex items-center ${isMobileList ? 'gap-2.5' : 'gap-2'} min-w-0`}>
                        <span className={`${isMobileList ? 'w-5 h-5' : 'w-6 h-6'} shrink-0 inline-flex items-center justify-center`}>
                          <span
                            className={`material-symbols-outlined ${isMobileList ? 'text-[19px]' : 'text-[20px]!'} shrink-0 ${
                              selected ? 'text-light-primary material-symbols-filled' : ''
                            }`}
                            aria-hidden="true"
                          >
                            {selected ? 'folder_open' : 'folder'}
                          </span>
                        </span>
                        {!isCompactRail && (
                          <span className={`${fadeClass} flex flex-col min-w-0 text-left`}>
                            <span className="truncate whitespace-nowrap leading-snug">
                              {folder.displayName}
                            </span>
                            {hasMultipleAccounts && folder.accountEmail && (
                              <span className="font-body text-[11px] leading-tight text-light-on-surface-variant/75 truncate whitespace-nowrap">
                                {folder.accountEmail}
                              </span>
                            )}
                          </span>
                        )}
                      </span>

                      {!isCompactRail && badgeCount > 0 && (
                        <span
                          className={`${fadeClass} shrink-0 whitespace-nowrap px-1.5 py-0.5 ${
                            isMobileList ? 'rounded-full' : 'rounded-md'
                          } font-mono text-mono-sm tabular-nums leading-none ${
                            selected
                              ? 'bg-light-primary/12 text-light-primary font-semibold'
                              : folder.unreadCount > 0
                              ? 'bg-light-secondary-container/80 text-light-on-secondary-container font-medium'
                              : 'text-light-on-surface-variant'
                          }`}
                        >
                          {badgeCount}
                        </span>
                      )}

                      {isCompactRail && folder.unreadCount > 0 && (
                        <span
                          aria-hidden="true"
                          className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                            selected ? 'bg-light-primary' : 'bg-light-secondary'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Desktop Personal Labels Section (below folders) */}
        {!isMobileList && labels && (
          <>
            {isCompactRail ? (
              labels.length > 0 && (
                <>
                  <div className="w-6 h-px mx-auto my-1 bg-light-outline-variant/35 shrink-0" aria-hidden="true" />
                  {labels.slice(0, 6).map((lbl) => {
                    const selected = tagFilter === lbl.name;
                    return (
                      <button
                        key={lbl.id}
                        type="button"
                        title={`标签：${lbl.name}${lbl.count > 0 ? ` (${lbl.count})` : ''}`}
                        onClick={() => onSelectTagFilter?.(selected ? null : lbl.name)}
                        aria-current={selected ? 'page' : undefined}
                        className={`relative shrink-0 w-full h-9 pl-2 pr-2 flex items-center justify-start rounded-lg transition-colors cursor-pointer ${
                          selected ? activeRowClass : idleRowClass
                        }`}
                      >
                        <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${lbl.dotClass}`}
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    );
                  })}
                </>
              )
            ) : (
              <>
                <div className="shrink-0 flex items-center justify-between gap-2 pl-2 pr-1 pt-3 pb-1 mt-1 border-t border-light-outline-variant/25">
                  <span className={`${fadeClass} font-label text-label-sm text-light-on-surface-variant/85 whitespace-nowrap`}>
                    个人标签
                  </span>
                  {onOpenLabelSettings && (
                    <button
                      type="button"
                      onClick={onOpenLabelSettings}
                      aria-label="管理个人标签"
                      title="新建或管理个人标签"
                      className={`${fadeClass} inline-flex items-center justify-center w-6 h-6 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-primary transition-colors cursor-pointer shrink-0`}
                    >
                      <span className="material-symbols-outlined text-[16px]! shrink-0" aria-hidden="true">
                        add
                      </span>
                    </button>
                  )}
                </div>

                {labels.length === 0 ? (
                  <p className={`${fadeClass} px-2 py-1.5 font-body text-label-sm text-light-on-surface-variant/75 whitespace-nowrap`}>
                    暂无个人标签
                  </p>
                ) : (
                  labels.map((lbl) => {
                    const selected = tagFilter === lbl.name;
                    return (
                      <button
                        key={lbl.id}
                        type="button"
                        title={lbl.name}
                        onClick={() => onSelectTagFilter?.(selected ? null : lbl.name)}
                        aria-current={selected ? 'page' : undefined}
                        className={`shrink-0 w-full h-9 flex items-center justify-between gap-2 pl-2 pr-2 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                          selected ? activeRowClass : idleRowClass
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${lbl.dotClass}`}
                              aria-hidden="true"
                            />
                          </span>
                          <span className={`${fadeClass} truncate whitespace-nowrap`}>
                            {lbl.name}
                          </span>
                        </span>
                        {lbl.count > 0 && (
                          <span
                            className={`${fadeClass} shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded-md font-mono text-mono-sm tabular-nums leading-none ${
                              selected
                                ? 'bg-light-primary/12 text-light-primary font-semibold'
                                : 'text-light-on-surface-variant/85'
                            }`}
                          >
                            {lbl.count}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </>
            )}
          </>
        )}

        {normalizedFilter &&
          visibleCoreFolders.length === 0 &&
          visibleCustomFolders.length === 0 && (
            <p className={`${fadeClass} px-2.5 py-4 text-center font-body text-body-sm text-light-on-surface-variant`}>
              未找到匹配“{folderFilter.trim()}”的文件夹
            </p>
          )}
      </nav>
    );
  };

  if (layout === 'mobile-inline') {
    if (hideMobileTriggerBar) {
      if (!isMobileOpen) {
        return null;
      }
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mobileDrawerHeader ? '切换邮箱账户与文件夹' : '切换邮箱文件夹'}
          onClick={() => {
            setMobileOpenState(false);
            setCreateOpen(false);
          }}
          className="md:hidden fixed inset-0 z-50 bg-light-scrim/35 flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[82dvh] rounded-t-2xl bg-light-surface-container-lowest border-t border-light-outline-variant/25 px-3 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] flex flex-col gap-2.5 shadow-[0_-16px_44px_-12px_rgba(35,25,20,0.22)]"
          >
            <div className="w-9 h-1 rounded-full bg-light-outline-variant/45 mx-auto shrink-0" aria-hidden="true" />

            <div className="shrink-0 flex items-center justify-between gap-2 px-0.5">
              <span className="font-title text-title-md font-semibold text-light-on-surface">
                {mobileDrawerHeader ? '邮箱与文件夹' : '邮箱文件夹'}
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                {onCreateFolder && (
                  <button
                    type="button"
                    onClick={openInlineCreate}
                    aria-label="新建邮箱文件夹"
                    className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      create_new_folder
                    </span>
                  </button>
                )}
                {onRefreshFolders && (
                  <button
                    type="button"
                    disabled={refreshingFolders}
                    onClick={onRefreshFolders}
                    aria-label="刷新邮箱服务器文件夹"
                    className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer disabled:opacity-50"
                  >
                    <span
                      className={`material-symbols-outlined text-[20px] ${
                        refreshingFolders ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    >
                      refresh
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpenState(false);
                    setCreateOpen(false);
                  }}
                  aria-label="关闭抽屉"
                  className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </div>

            {mobileDrawerHeader && (
              <div className="shrink-0 max-h-[30dvh] overflow-y-auto linen-scroll">
                {mobileDrawerHeader}
              </div>
            )}

            {showFilterInput && (
              <div className="relative shrink-0">
                <span
                  className="material-symbols-outlined text-body-md text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  type="search"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  placeholder="快速筛选文件夹..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1 rounded-lg bg-light-surface-container-low border border-light-outline-variant/30 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
              </div>
            )}

            {renderInlineCreateForm()}

            <div className="flex-1 min-h-0 flex flex-col gap-1">
              {mobileDrawerHeader && (
                <span className="px-1 font-label text-label-sm font-medium text-light-on-surface-variant tracking-wide shrink-0">
                  文件夹
                </span>
              )}
              {renderVerticalFolderList(false, true)}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="md:hidden shrink-0 flex flex-col gap-1.5">
        <div className="flex items-center gap-1 rounded-xl bg-light-surface-container-low/80 border border-light-outline-variant/25 px-2 py-1">
          <button
            type="button"
            aria-expanded={isMobileOpen}
            aria-label="切换邮箱文件夹"
            onClick={() => setMobileOpenState((prev) => !prev)}
            className="flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 px-1.5 rounded-lg active:bg-light-surface-container cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="material-symbols-outlined text-title-md text-light-primary material-symbols-filled shrink-0"
                aria-hidden="true"
              >
                {activeSummary.icon}
              </span>
              <span className="font-title text-title-sm font-semibold text-light-on-surface truncate">
                {activeSummary.label}
              </span>
              {activeSummary.count > 0 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-light-primary/12 text-light-primary font-mono text-mono-sm tabular-nums leading-none">
                  {activeSummary.count}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0 text-light-on-surface-variant">
              <span className="font-label text-label-sm">
                全部 {totalFolderCount} 个
              </span>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {isMobileOpen ? 'expand_less' : 'expand_more'}
              </span>
            </div>
          </button>

          {onCreateFolder && (
            <button
              type="button"
              onClick={openInlineCreate}
              aria-label="新建邮箱文件夹"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                create_new_folder
              </span>
            </button>
          )}

          {onRefreshFolders && (
            <button
              type="button"
              disabled={refreshingFolders}
              onClick={onRefreshFolders}
              aria-label="刷新邮箱服务器文件夹"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant active:bg-light-surface-container cursor-pointer disabled:opacity-50 shrink-0"
            >
              <span
                className={`material-symbols-outlined text-title-md ${
                  refreshingFolders ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                refresh
              </span>
            </button>
          )}
        </div>

        {isMobileOpen && (
          <div className="rounded-xl bg-light-surface-container-low/90 border border-light-outline-variant/30 p-2 flex flex-col gap-1.5 max-h-[50dvh] shadow-[0_8px_24px_-8px_rgba(35,25,20,0.1)]">
            {showFilterInput && (
              <div className="relative shrink-0">
                <span
                  className="material-symbols-outlined text-body-md text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  type="search"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  placeholder="快速筛选文件夹..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/30 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
              </div>
            )}

            {renderInlineCreateForm()}
            {renderVerticalFolderList(false, true)}
          </div>
        )}
      </div>
    );
  }

  const renderDesktopSidebarInner = (isCompactRail: boolean, isAnimatingOverlay: boolean) => (
    <>
      {/* Top Primary Compose CTA (40px rounded-xl, icon anchored at 26.0px in both states) */}
      {onCompose && (
        <button
          type="button"
          onClick={onCompose}
          title={isCompactRail ? '写新邮件' : undefined}
          aria-label="写新邮件"
          className="shrink-0 w-full h-10 pl-2 pr-2 inline-flex items-center justify-start gap-2 rounded-xl bg-light-primary hover:bg-light-primary-container text-light-on-primary shadow-[0_3px_12px_-3px_rgba(144,63,0,0.34)] transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
        >
          <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]! shrink-0" aria-hidden="true">
              edit_square
            </span>
          </span>
          {!isCompactRail && (
            <span className="linen-sidebar-fade font-label text-label-lg font-medium whitespace-nowrap shrink-0">
              写新邮件
            </span>
          )}
        </button>
      )}

      {/* Sidebar Header (uniform h-8 across expanded & collapsed states) */}
      <div
        className={`relative shrink-0 w-full h-8 flex items-center ${
          isCompactRail ? 'justify-start' : 'justify-between pl-2 pr-0.5'
        }`}
      >
        {isAnimatingOverlay && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? '展开文件夹侧边栏' : '收起文件夹侧边栏'}
            className="linen-sidebar-fade-inv absolute left-0 top-0 w-10 h-8 pl-2 pr-2 inline-flex items-center justify-start rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors cursor-pointer"
          >
            <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]! shrink-0" aria-hidden="true">
                left_panel_open
              </span>
            </span>
          </button>
        )}

        {!isCompactRail && (
          <span className="linen-sidebar-fade font-label text-label-sm font-medium text-light-on-surface-variant tracking-wide whitespace-nowrap shrink-0">
            文件夹
          </span>
        )}

        <div className={`flex items-center gap-0.5 ${isCompactRail ? 'w-full' : 'linen-sidebar-fade shrink-0'}`}>
          {!isCompactRail && onCreateFolder && (
            <button
              type="button"
              onClick={openInlineCreate}
              aria-label="新建邮箱文件夹"
              title="新建邮箱文件夹（同步到邮箱服务器）"
              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                createOpen
                  ? 'bg-light-primary/12 text-light-primary'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-primary'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]! shrink-0" aria-hidden="true">
                create_new_folder
              </span>
            </button>
          )}

          {!isCompactRail && onRefreshFolders && (
            <button
              type="button"
              disabled={refreshingFolders}
              onClick={onRefreshFolders}
              aria-label="刷新邮箱服务器文件夹"
              title={refreshingFolders ? '正在拉取服务器文件夹...' : '从邮箱服务器刷新文件夹列表'}
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-50"
            >
              <span
                className={`material-symbols-outlined text-[20px]! shrink-0 ${
                  refreshingFolders ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                refresh
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? '展开文件夹侧边栏' : '收起文件夹侧边栏'}
            title={collapsed ? '展开文件夹侧边栏' : '收起文件夹侧边栏'}
            className={`inline-flex items-center rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
              isCompactRail ? 'w-full h-8 pl-2 pr-2 justify-start' : 'w-7 h-7 justify-center'
            }`}
          >
            <span className="w-6 h-6 shrink-0 inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]! shrink-0" aria-hidden="true">
                {isCompactRail ? 'left_panel_open' : 'left_panel_close'}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* Quick Filter Input when user has many custom folders */}
      {!isCompactRail && showFilterInput && (
        <div className="linen-sidebar-fade relative shrink-0">
          <span
            className="material-symbols-outlined text-[18px]! shrink-0 text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            placeholder="筛选文件夹..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-light-surface-container-lowest/90 border border-light-outline-variant/25 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
          />
        </div>
      )}

      {!isCompactRail && renderInlineCreateForm()}

      {renderVerticalFolderList(isCompactRail, false)}
    </>
  );

  const isAnimating = animPhase !== 'idle';

  return (
    <aside
      ref={asideRef}
      aria-label="邮箱文件夹侧边栏"
      className={`hidden md:flex shrink-0 flex-col gap-2.5 min-h-0 h-full bg-transparent px-1.5 ${
        isAnimating
          ? 'w-[52px] relative z-20 overflow-visible [contain:style]'
          : layoutCollapsed
          ? 'w-[52px] [contain:layout_style]'
          : 'w-[196px] lg:w-[212px] xl:w-[220px] [contain:layout_style]'
      }`}
    >
      {isAnimating ? (
        <div
          ref={overlayPanelRef}
          style={{ width: `${animExpandedWidth}px` }}
          className="absolute top-0 left-0 bottom-0 z-20 flex flex-col gap-2.5 px-1.5 bg-light-surface overflow-hidden"
        >
          {renderDesktopSidebarInner(false, true)}
        </div>
      ) : (
        renderDesktopSidebarInner(layoutCollapsed, false)
      )}

      {/* Portalize context menu and dialogs to document.body so <aside>'s contain:layout never clips fixed overlays */}
      {typeof document !== 'undefined' &&
        (ctxMenu || renameTarget || deleteTarget) &&
        createPortal(
          <>
            {/* Desktop Folder Context Menu */}
            {ctxMenu && (
              <div
                ref={ctxMenuRef}
                role="menu"
                aria-label="文件夹快捷操作菜单"
                style={{ left: ctxMenu.x, top: ctxMenu.y }}
                className="fixed z-50 w-[196px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/35 p-1.5 shadow-[0_14px_36px_-8px_rgba(35,25,20,0.22)] flex flex-col gap-0.5"
              >
                {ctxMenu.kind === 'custom' ? (
                  <>
                    <div className="px-2.5 py-1 border-b border-light-outline-variant/20 mb-0.5">
                      <p className="font-label text-label-sm font-medium text-light-on-surface truncate">
                        {ctxMenu.folder.displayName}
                      </p>
                    </div>

                    {onSyncFolder && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const target = ctxMenu.folder;
                          setCtxMenu(null);
                          void onSyncFolder(target);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant" aria-hidden="true">
                          sync
                        </span>
                        <span>同步此文件夹</span>
                      </button>
                    )}

                    {onMarkFolderAllRead && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={ctxMenu.folder.unreadCount <= 0}
                        onClick={() => {
                          const target = ctxMenu.folder;
                          setCtxMenu(null);
                          void onMarkFolderAllRead(target.folderKey, target.displayName);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                      >
                        <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant" aria-hidden="true">
                          done_all
                        </span>
                        <span className="flex-1 truncate">全部标为已读</span>
                        {ctxMenu.folder.unreadCount > 0 && (
                          <span className="font-mono text-[11px] tabular-nums text-light-secondary">
                            {ctxMenu.folder.unreadCount}
                          </span>
                        )}
                      </button>
                    )}

                    {onRenameFolder && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => openRenameDialog(ctxMenu.folder)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant" aria-hidden="true">
                          drive_file_rename_outline
                        </span>
                        <span>重命名文件夹</span>
                      </button>
                    )}

                    {onDeleteFolder && (
                      <>
                        <div className="my-1 border-t border-light-outline-variant/25" role="separator" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openDeleteDialog(ctxMenu.folder)}
                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-error hover:bg-light-error/8 transition-colors text-left cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[17px] text-light-error" aria-hidden="true">
                            delete_outline
                          </span>
                          <span>删除文件夹</span>
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  (() => {
                    const unreadForSystem =
                      ctxMenu.core.key === 'inbox'
                        ? inboxUnreadCount
                        : systemUnreadCounts?.[ctxMenu.core.key] ?? 0;
                    const showEmptyTrash =
                      ctxMenu.core.key === 'trash' && trashCount > 0 && Boolean(onEmptyTrash);
                    return (
                      <>
                        <div className="px-2.5 py-1 border-b border-light-outline-variant/20 mb-0.5">
                          <p className="font-label text-label-sm font-medium text-light-on-surface truncate">
                            {ctxMenu.core.label}
                          </p>
                        </div>

                        {onSyncSystemFolder && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const targetKey = ctxMenu.core.key;
                              setCtxMenu(null);
                              void onSyncSystemFolder(targetKey);
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant" aria-hidden="true">
                              sync
                            </span>
                            <span>立即同步</span>
                          </button>
                        )}

                        {onMarkFolderAllRead && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={unreadForSystem <= 0}
                            onClick={() => {
                              const targetKey = ctxMenu.core.key;
                              const targetLabel = ctxMenu.core.label;
                              setCtxMenu(null);
                              void onMarkFolderAllRead(targetKey, targetLabel);
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          >
                            <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant" aria-hidden="true">
                              done_all
                            </span>
                            <span className="flex-1 truncate">全部标为已读</span>
                            {unreadForSystem > 0 && (
                              <span className="font-mono text-[11px] tabular-nums text-light-secondary">
                                {unreadForSystem}
                              </span>
                            )}
                          </button>
                        )}

                        {showEmptyTrash && onEmptyTrash && (
                          <>
                            <div className="my-1 border-t border-light-outline-variant/25" role="separator" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setCtxMenu(null);
                                onEmptyTrash();
                              }}
                              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-error hover:bg-light-error/8 transition-colors text-left cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[17px] text-light-error" aria-hidden="true">
                                delete_sweep
                              </span>
                              <span>清空已删除</span>
                            </button>
                          </>
                        )}
                      </>
                    );
                  })()
                )}
              </div>
            )}

            {/* Rename Custom Folder Modal */}
            {renameTarget &&
              (() => {
                const { parentPath } = splitFolderDisplayPath(renameTarget);
                return (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="重命名文件夹"
                    onClick={() => {
                      if (!renaming) setRenameTarget(null);
                    }}
                    className="fixed inset-0 z-50 bg-light-scrim/35 flex items-center justify-center p-4"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-[360px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-5 shadow-[0_20px_48px_-12px_rgba(35,25,20,0.28)] flex flex-col gap-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0" aria-hidden="true">
                            drive_file_rename_outline
                          </span>
                          <div className="min-w-0">
                            <h3 className="font-title text-title-md font-semibold text-light-on-surface truncate">
                              重命名文件夹
                            </h3>
                            {parentPath && (
                              <p className="font-body text-label-sm text-light-on-surface-variant truncate">
                                上级目录：{parentPath}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={renaming}
                          aria-label="关闭重命名窗口"
                          onClick={() => setRenameTarget(null)}
                          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            close
                          </span>
                        </button>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="linen-rename-folder-input"
                          className="font-label text-label-sm text-light-on-surface-variant"
                        >
                          新文件夹名称（将同步更新至邮箱服务器）
                        </label>
                        <input
                          id="linen-rename-folder-input"
                          ref={renameInputRef}
                          type="text"
                          value={renameValue}
                          disabled={renaming}
                          onChange={(e) => {
                            setRenameValue(e.target.value);
                            if (renameError) setRenameError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleConfirmRename();
                            }
                          }}
                          placeholder="输入新名称"
                          className="w-full px-3 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>

                      {renameError && (
                        <p className="font-body text-label-sm text-light-error leading-snug" role="alert">
                          {renameError}
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={renaming}
                          onClick={() => setRenameTarget(null)}
                          className="px-3.5 py-1.5 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant font-label text-label-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={renaming || !renameValue.trim()}
                          onClick={() => void handleConfirmRename()}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md font-medium transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {renaming && (
                            <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">
                              progress_activity
                            </span>
                          )}
                          <span>{renaming ? '重命名中...' : '确认重命名'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* Delete Custom Folder Confirmation Modal */}
            {deleteTarget && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="删除文件夹"
                onClick={() => {
                  if (!deleting) setDeleteTarget(null);
                }}
                className="fixed inset-0 z-50 bg-light-scrim/35 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-[380px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-5 shadow-[0_20px_48px_-12px_rgba(35,25,20,0.28)] flex flex-col gap-3.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-light-error/10 text-light-error shrink-0">
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        delete_outline
                      </span>
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-title text-title-md font-semibold text-light-on-surface truncate">
                        删除文件夹「{deleteTarget.displayName}」
                      </h3>
                      <p className="font-body text-label-sm text-light-on-surface-variant">
                        此操作将同步删除邮箱服务器上的该文件夹
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg bg-light-surface-container-low/80 border border-light-outline-variant/25 px-3 py-2.5 flex flex-col gap-1">
                    <p className="font-body text-body-sm text-light-on-surface leading-relaxed">
                      删除后将同时清理本地关联记录与分拣规则中的目标文件夹引用，此操作不可撤销。
                    </p>
                    {deleteTarget.emailCount > 0 && (
                      <p className="font-body text-label-sm text-light-primary leading-relaxed">
                        提示：当前本地显示该文件夹内有 {deleteTarget.emailCount} 封邮件。若邮箱服务器不允许删除非空文件夹，请先移走或清空内含邮件。
                      </p>
                    )}
                  </div>

                  {deleteError && (
                    <p className="font-body text-label-sm text-light-error leading-snug" role="alert">
                      {deleteError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setDeleteTarget(null)}
                      className="px-3.5 py-1.5 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant font-label text-label-md transition-colors cursor-pointer disabled:opacity-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleConfirmDelete()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-light-error hover:bg-light-error/90 text-light-on-error font-label text-label-md font-medium transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {deleting && (
                        <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">
                          progress_activity
                        </span>
                      )}
                      <span>{deleting ? '删除中...' : '确认删除'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>,
          document.body
        )}
    </aside>
  );
};
