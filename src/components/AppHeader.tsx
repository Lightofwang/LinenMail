import React, { useEffect, useRef, useState } from 'react';
import { AppRoute } from '../types/mail';
import { useMobileBackHandler } from '../utils/mobileBackHandler';
import { isMacPlatform } from '../utils/textClean';
import appIconImg from '../assets/images/linenmail_app_icon_1796396538004.jpg';

interface AppHeaderProps {
  activeRoute: AppRoute;
  unreadCount: number;
  searchQuery: string;
  searchPlaceholder: string;
  userInitial: string;
  userName: string;
  userEmail: string;
  syncing?: boolean;
  lastSyncText?: string;
  onSyncNow?: () => void;
  onSelectMailWorkspace: () => void;
  onNavigate: (route: AppRoute) => void;
  onSearchChange: (q: string) => void;
  onCompose: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  activeRoute,
  unreadCount,
  searchQuery,
  searchPlaceholder,
  userInitial,
  userName,
  userEmail,
  syncing = false,
  lastSyncText = '刚刚',
  onSyncNow,
  onSelectMailWorkspace,
  onNavigate,
  onSearchChange,
  onCompose,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const isMac = isMacPlatform();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!searchInputRef.current) return;
        e.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useMobileBackHandler(mobileSearchOpen, () => {
    onSearchChange('');
    setMobileSearchOpen(false);
  });

  const isMailActive = activeRoute === 'inbox' || activeRoute === 'drafts';
  const showDesktopSearch =
    activeRoute !== 'compose' && activeRoute !== 'system-settings' && activeRoute !== 'account';

  return (
    <header className="shrink-0 w-full bg-light-surface-container-lowest md:bg-transparent rounded-xl md:rounded-none px-3 md:px-0 py-2 md:py-1.5 shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)] md:shadow-none md:border-b md:border-light-outline-variant/35 z-30">
      {/* Mobile Compact Top Bar (< md) */}
      <div className="flex md:hidden items-center justify-between gap-2 min-h-[44px]">
        {mobileSearchOpen || searchQuery.trim().length > 0 ? (
          <form
            role="search"
            onSubmit={(e) => e.preventDefault()}
            className="flex items-center gap-2 flex-1 min-w-0 px-3 py-1.5 rounded-full bg-light-surface-container-low"
          >
            <span
              className="material-symbols-outlined text-title-md text-light-on-surface-variant shrink-0"
              aria-hidden="true"
            >
              search
            </span>
            <input
              ref={mobileSearchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  onSearchChange('');
                  setMobileSearchOpen(false);
                }
              }}
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              className="w-full min-w-0 bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none"
            />
            <button
              type="button"
              aria-label="关闭搜索"
              onClick={() => {
                onSearchChange('');
                setMobileSearchOpen(false);
              }}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-surface-container shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={onSelectMailWorkspace}
              className="flex items-center gap-2 text-light-on-surface min-h-[44px] pr-1 rounded-md shrink-0 cursor-pointer"
            >
              <img
                src={appIconImg}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover shrink-0 shadow-[0_2px_6px_-1px_rgba(144,63,0,0.28)]"
              />
              <span className="font-headline text-title-lg text-light-on-surface tracking-tight whitespace-nowrap">
                素笺
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                aria-label="打开搜索"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  search
                </span>
              </button>

              {onSyncNow && (
                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={syncing}
                  aria-label="立即同步全部邮箱"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer disabled:opacity-60"
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      syncing ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    sync
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onCompose}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-light-primary text-light-on-primary active:bg-light-primary-container whitespace-nowrap cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  edit_square
                </span>
                <span className="font-label text-label-md">写信</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Tablet & Desktop Unified Warm-Paper Header (>= md) */}
      <div className="hidden md:flex items-center justify-between gap-4 lg:gap-6 min-h-[42px]">
        {/* Zone 1: Brand + 4 Primary Workspace Nav Items (rounded-lg, zero pills) */}
        <div className="flex items-center gap-3 lg:gap-4 min-w-0 shrink-0">
          <button
            type="button"
            onClick={onSelectMailWorkspace}
            className="flex items-center gap-2 text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-lg px-1 py-0.5 shrink-0 cursor-pointer"
          >
            <img
              src={appIconImg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover shrink-0 shadow-[0_2px_8px_-2px_rgba(144,63,0,0.28)]"
            />
            <span className="font-headline text-title-lg text-light-on-surface tracking-tight whitespace-nowrap">
              素笺
            </span>
          </button>

          <span className="h-4 w-px bg-light-outline-variant/45 shrink-0" aria-hidden="true" />

          <nav aria-label="主导航" className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onSelectMailWorkspace}
              aria-current={isMailActive ? 'page' : undefined}
              className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                isMailActive
                  ? 'bg-light-surface-container-low text-light-primary font-semibold'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  isMailActive ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                mail
              </span>
              <span>邮件</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-light-primary/12 text-light-primary font-mono text-[11px] font-semibold leading-none tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              aria-current={activeRoute === 'contacts' ? 'page' : undefined}
              className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                activeRoute === 'contacts'
                  ? 'bg-light-surface-container-low text-light-primary font-semibold'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  activeRoute === 'contacts' ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                group
              </span>
              <span>联系人</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('system-settings')}
              aria-current={activeRoute === 'system-settings' ? 'page' : undefined}
              className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                activeRoute === 'system-settings'
                  ? 'bg-light-surface-container-low text-light-primary font-semibold'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  activeRoute === 'system-settings' ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                tune
              </span>
              <span>系统设置</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('account')}
              aria-current={activeRoute === 'account' ? 'page' : undefined}
              className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                activeRoute === 'account'
                  ? 'bg-light-surface-container-low text-light-primary font-semibold'
                  : 'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  activeRoute === 'account' ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                manage_accounts
              </span>
              <span>账户与同步</span>
            </button>
          </nav>
        </div>

        {/* Zone 2: Restrained Command Searchbar (auto-hidden on compose / settings / account) */}
        {showDesktopSearch ? (
          <form
            role="search"
            onSubmit={(e) => e.preventDefault()}
            className="flex items-center gap-2 flex-1 max-w-[420px] min-w-[160px] h-9 px-3 rounded-[10px] bg-light-surface-container-low/85 border border-light-outline-variant/35 text-light-on-surface transition-colors duration-state-change focus-within:bg-light-surface-container-lowest focus-within:border-light-primary/45 focus-within:shadow-[0_2px_10px_-4px_rgba(35,25,20,0.08)]"
          >
            <button
              type="submit"
              aria-label="搜索"
              onClick={() => searchInputRef.current?.focus()}
              className="inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-on-surface shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                search
              </span>
            </button>
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (searchQuery) {
                    onSearchChange('');
                  } else {
                    searchInputRef.current?.blur();
                  }
                }
              }}
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              className="w-full min-w-0 bg-transparent border-0 p-0 font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant/85 focus:ring-0 focus:outline-none"
            />
            {searchQuery.trim().length > 0 ? (
              <button
                type="button"
                aria-label="清除搜索"
                title="清除搜索 (Esc)"
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
                className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface shrink-0 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  close
                </span>
              </button>
            ) : (
              <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md bg-light-surface-container-lowest/90 border border-light-outline-variant/35 font-mono text-[10px] leading-none text-light-on-surface-variant/75 shrink-0 select-none">
                {isMac ? '⌘K' : 'Ctrl K'}
              </kbd>
            )}
          </form>
        ) : (
          <div className="flex-1" aria-hidden="true" />
        )}

        {/* Zone 3: Quiet Sync Status + Sync Utility + Circular Account Avatar */}
        <div className="flex items-center gap-2 shrink-0">
          {onSyncNow && (
            <div className="hidden xl:inline-flex items-center gap-1.5 pr-1 font-label text-label-sm text-light-on-surface-variant tabular-nums whitespace-nowrap select-none">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  syncing ? 'bg-light-primary animate-pulse' : 'bg-emerald-600/80'
                }`}
                aria-hidden="true"
              />
              <span>{syncing ? '正在同步…' : `已同步 · ${lastSyncText}`}</span>
            </div>
          )}

          {onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing}
              aria-label="立即同步全部邮箱"
              title={syncing ? '正在同步邮箱...' : `立即同步邮箱（上次同步：${lastSyncText}）`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low hover:text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-60"
            >
              <span
                className={`material-symbols-outlined text-[20px] ${syncing ? 'animate-spin text-light-primary' : ''}`}
                aria-hidden="true"
              >
                sync
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('account')}
            aria-label={`个人账户 ${userName}`}
            title={`${userName} (${userEmail})`}
            className="relative w-8 h-8 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center transition-opacity duration-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span className="font-label text-label-sm font-semibold">{userInitial}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
