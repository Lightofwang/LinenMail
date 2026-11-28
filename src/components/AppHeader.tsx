import React, { useEffect, useRef, useState } from 'react';
import { AppRoute, ConnectedAccount } from '../types/mail';
import {
  AccountScope,
  getAccountCompactLabel,
  getHeaderAccountContext,
} from '../utils/accountScope';

interface AppHeaderProps {
  activeRoute: AppRoute;
  unreadCount: number;
  searchQuery: string;
  searchPlaceholder: string;
  userInitial: string;
  userName: string;
  userEmail: string;
  accounts?: ConnectedAccount[];
  selectedAccountId?: AccountScope;
  totalUnreadCount?: number;
  unreadByAccountId?: Record<string, number>;
  onSelectAccount?: (accountId: AccountScope) => void;
  onManageAccounts?: () => void;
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
  accounts = [],
  selectedAccountId = 'all',
  totalUnreadCount = 0,
  unreadByAccountId = {},
  onSelectAccount,
  onManageAccounts,
  syncing = false,
  lastSyncText = '刚刚',
  onSyncNow,
  onSelectMailWorkspace,
  onNavigate,
  onSearchChange,
  onCompose,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [accountMenuOpen]);

  const isMailActive = activeRoute === 'inbox' || activeRoute === 'drafts';
  const headerAccount = getHeaderAccountContext(selectedAccountId, accounts);
  const canSwitchInHeader = headerAccount.canSwitch && Boolean(onSelectAccount);

  const handleChooseAccount = (nextScope: AccountScope) => {
    setAccountMenuOpen(false);
    if (onSelectAccount && nextScope !== selectedAccountId) {
      onSelectAccount(nextScope);
    }
  };

  return (
    <header className="shrink-0 w-full bg-light-surface-container-lowest rounded-xl px-5 lg:px-6 py-3 shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)] flex items-center justify-between gap-4 lg:gap-6 z-30">
      {/* Zone 1: Brand + Primary Workspace Navigation + Active Account Context */}
      <div className="flex items-center gap-gutter-sm lg:gap-gutter-md min-w-0 shrink-0">
        <button
          type="button"
          onClick={onSelectMailWorkspace}
          className="flex items-center gap-gutter-sm text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-md px-gutter-xs shrink-0 cursor-pointer"
        >
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-light-primary text-light-on-primary">
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              mail
            </span>
          </span>
          <span className="font-headline text-title-lg text-light-on-surface tracking-tight whitespace-nowrap">
            素笺
          </span>
        </button>

        <span className="h-5 w-px bg-light-outline-variant/50 shrink-0" aria-hidden="true" />

        <nav aria-label="主导航" className="flex items-center gap-gutter-xs shrink-0">
          <button
            type="button"
            onClick={onSelectMailWorkspace}
            aria-current={isMailActive ? 'page' : undefined}
            className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change cursor-pointer ${
              isMailActive
                ? 'bg-light-surface-container-highest text-light-on-surface'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
            }`}
          >
            <span>邮件</span>
            {unreadCount > 0 && (
              <span className="font-mono text-mono-sm tabular-nums text-light-secondary">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('contacts')}
            aria-current={activeRoute === 'contacts' ? 'page' : undefined}
            className={`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change cursor-pointer ${
              activeRoute === 'contacts'
                ? 'bg-light-surface-container-highest text-light-on-surface'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
            }`}
          >
            <span>联系人</span>
          </button>
        </nav>

        {headerAccount.mode !== 'none' && (
          <>
            <span
              className="hidden sm:block h-5 w-px bg-light-outline-variant/50 shrink-0"
              aria-hidden="true"
            />

            <div ref={accountMenuRef} className="relative hidden sm:block shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (canSwitchInHeader) {
                    setAccountMenuOpen((prev) => !prev);
                  } else {
                    onNavigate('account');
                  }
                }}
                aria-haspopup={canSwitchInHeader ? 'listbox' : undefined}
                aria-expanded={canSwitchInHeader ? accountMenuOpen : undefined}
                aria-label={
                  canSwitchInHeader
                    ? `当前邮箱上下文：${headerAccount.label}，点击切换`
                    : `当前邮箱账户：${headerAccount.label}`
                }
                title={
                  headerAccount.subtitle
                    ? `${headerAccount.label} · ${headerAccount.subtitle}`
                    : headerAccount.label
                }
                className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
                  accountMenuOpen
                    ? 'bg-light-surface-container-highest text-light-on-surface ring-1 ring-light-outline-variant/40'
                    : 'bg-light-surface-container-low/85 text-light-on-surface hover:bg-light-surface-container-high/80'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0 font-label text-label-sm ${
                    headerAccount.mode === 'account'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-highest text-light-on-surface'
                  }`}
                  aria-hidden="true"
                >
                  {headerAccount.mode === 'all' ? (
                    <span className="material-symbols-outlined text-[15px] leading-none">
                      all_inbox
                    </span>
                  ) : (
                    headerAccount.badgeChar
                  )}
                </span>

                <span className="font-label text-label-md text-light-on-surface truncate max-w-[150px] lg:max-w-[180px] xl:max-w-[220px]">
                  {headerAccount.label}
                </span>

                {canSwitchInHeader && (
                  <span
                    className={`material-symbols-outlined text-[18px] leading-none text-light-on-surface-variant shrink-0 transition-transform duration-state-change ${
                      accountMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  >
                    expand_more
                  </span>
                )}
              </button>

              {canSwitchInHeader && accountMenuOpen && (
                <div
                  role="listbox"
                  aria-label="切换顶部邮箱上下文"
                  className="absolute left-0 top-[calc(100%+8px)] w-72 z-50 bg-light-surface-container-lowest rounded-xl p-1.5 shadow-[0_20px_48px_-12px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex flex-col gap-0.5"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedAccountId === 'all'}
                    onClick={() => handleChooseAccount('all')}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      selectedAccountId === 'all'
                        ? 'bg-light-surface-container-low text-light-on-surface'
                        : 'text-light-on-surface hover:bg-light-surface-container-low/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-light-surface-container-highest text-light-on-surface shrink-0"
                        aria-hidden="true"
                      >
                        <span className="material-symbols-outlined text-title-md">all_inbox</span>
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-light-on-surface truncate">
                          全部邮箱
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                          合并查看 {accounts.length} 个已连接邮箱
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {totalUnreadCount > 0 && (
                        <span className="font-mono text-mono-sm tabular-nums text-light-secondary">
                          {totalUnreadCount}
                        </span>
                      )}
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          selectedAccountId === 'all' ? 'text-light-primary' : 'text-transparent'
                        }`}
                        aria-hidden="true"
                      >
                        check
                      </span>
                    </div>
                  </button>

                  <div className="my-1 h-px bg-light-outline-variant/25" aria-hidden="true" />

                  {accounts.map((acc) => {
                    const selected = selectedAccountId === acc.id;
                    const unread = unreadByAccountId[acc.id] || 0;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleChooseAccount(acc.id)}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-light-surface-container-low text-light-on-surface'
                            : 'text-light-on-surface hover:bg-light-surface-container-low/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 font-label text-label-md ${
                              selected
                                ? 'bg-light-primary text-light-on-primary'
                                : 'bg-light-surface-container text-light-on-surface'
                            }`}
                            aria-hidden="true"
                          >
                            {acc.badgeChar || acc.email.charAt(0).toUpperCase()}
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="font-label text-label-md text-light-on-surface truncate">
                              {acc.email}
                            </span>
                            <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                              {acc.description || acc.provider || getAccountCompactLabel(acc)}
                              {acc.isDefault && !(acc.description || '').includes('默认')
                                ? ' · 默认发件'
                                : ''}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {unread > 0 && (
                            <span className="font-mono text-mono-sm tabular-nums text-light-secondary">
                              {unread}
                            </span>
                          )}
                          <span
                            className={`material-symbols-outlined text-title-md ${
                              selected ? 'text-light-primary' : 'text-transparent'
                            }`}
                            aria-hidden="true"
                          >
                            check
                          </span>
                        </div>
                      </button>
                    );
                  })}

                  {onManageAccounts && (
                    <>
                      <div className="my-1 h-px bg-light-outline-variant/25" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onManageAccounts();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          manage_accounts
                        </span>
                        <span>管理或添加邮箱账户</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Zone 2: Command Searchbar */}
      <form
        role="search"
        onSubmit={(e) => e.preventDefault()}
        className="hidden md:flex items-center gap-gutter-sm flex-1 max-w-md min-w-[180px] px-gutter-md py-2 rounded-full bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change focus-within:bg-light-surface-container-lowest focus-within:ring-1 focus-within:ring-light-outline-variant"
      >
        <button
          type="submit"
          aria-label="搜索"
          onClick={() => searchInputRef.current?.focus()}
          className="inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-on-surface shrink-0 cursor-pointer"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            search
          </span>
        </button>
        <input
          ref={searchInputRef}
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          className="w-full min-w-0 bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-0 focus:outline-none"
        />
      </form>

      {/* Zone 3: Compose CTA + Utility Actions */}
      <div className="flex items-center gap-gutter-sm shrink-0">
        <button
          type="button"
          onClick={onCompose}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 whitespace-nowrap cursor-pointer"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            edit_square
          </span>
          <span className="font-label text-label-lg">写邮件</span>
        </button>

        {onSyncNow && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing}
            aria-label="立即同步全部邮箱"
            title={syncing ? '正在同步邮箱...' : `立即同步邮箱（上次同步：${lastSyncText}）`}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low hover:text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer disabled:opacity-60"
          >
            <span
              className={`material-symbols-outlined text-title-lg ${syncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            >
              sync
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('system-settings')}
          aria-label="系统设置"
          title="系统设置（含自动过滤规则与个人标签）"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low hover:text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            settings
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('account')}
          aria-label={`个人账户${userName}`}
          title={`${userName} (${userEmail})`}
          className="relative w-10 h-10 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center transition-opacity duration-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
        >
          <span className="font-label text-label-md">{userInitial}</span>
        </button>
      </div>
    </header>
  );
};
