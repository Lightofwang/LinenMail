import React, { useEffect, useRef, useState } from 'react';
import { ConnectedAccount } from '../types/mail';
import { AccountScope, getAccountCompactLabel } from '../utils/accountScope';

interface AccountSwitcherProps {
  accounts: ConnectedAccount[];
  selectedAccountId: AccountScope;
  totalUnreadCount: number;
  unreadByAccountId: Record<string, number>;
  onSelectAccount: (accountId: AccountScope) => void;
  onManageAccounts?: () => void;
  variant?: 'dropdown' | 'inline';
  onAfterSelect?: () => void;
}

export const AccountSwitcher: React.FC<AccountSwitcherProps> = ({
  accounts,
  selectedAccountId,
  totalUnreadCount,
  unreadByAccountId,
  onSelectAccount,
  onManageAccounts,
  variant = 'dropdown',
  onAfterSelect,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (variant !== 'dropdown' || !open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, variant]);

  if (accounts.length <= 1) {
    return null;
  }

  const activeAccount =
    selectedAccountId === 'all'
      ? null
      : accounts.find((a) => a.id === selectedAccountId) || null;

  const activeUnread = activeAccount
    ? unreadByAccountId[activeAccount.id] || 0
    : totalUnreadCount;

  const handleChoose = (nextId: AccountScope) => {
    setOpen(false);
    if (nextId !== selectedAccountId) {
      onSelectAccount(nextId);
    }
    onAfterSelect?.();
  };

  if (variant === 'inline') {
    return (
      <div className="shrink-0 flex flex-col gap-1" role="listbox" aria-label="选择邮箱账户">
        <div className="flex items-center justify-between px-1">
          <span className="font-label text-label-sm font-medium text-light-on-surface-variant tracking-wide">
            邮箱账户
          </span>
          {onManageAccounts && (
            <button
              type="button"
              onClick={() => {
                onAfterSelect?.();
                onManageAccounts();
              }}
              className="linen-touch-compact inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-light-primary active:bg-light-surface-container-low font-label text-label-sm cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                manage_accounts
              </span>
              <span>管理</span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-0.5 rounded-xl bg-light-surface-container-low/70 p-1 border border-light-outline-variant/20">
          <button
            type="button"
            role="option"
            aria-selected={selectedAccountId === 'all'}
            onClick={() => handleChoose('all')}
            className={`linen-touch-compact w-full min-h-[40px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
              selectedAccountId === 'all'
                ? 'bg-light-surface-container-lowest text-light-primary shadow-[0_2px_8px_-2px_rgba(35,25,20,0.08)] ring-1 ring-light-primary/20'
                : 'text-light-on-surface active:bg-light-surface-container'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-light-surface-container-highest text-light-on-surface shrink-0"
                aria-hidden="true"
              >
                <span className="material-symbols-outlined text-[16px]">all_inbox</span>
              </span>
              <span className="font-label text-label-md truncate">
                全部邮箱 · {accounts.length} 个
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {totalUnreadCount > 0 && (
                <span className="font-mono text-label-sm tabular-nums text-light-secondary">
                  {totalUnreadCount}
                </span>
              )}
              {selectedAccountId === 'all' && (
                <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                  check
                </span>
              )}
            </div>
          </button>

          {accounts.map((acc) => {
            const selected = selectedAccountId === acc.id;
            const unread = unreadByAccountId[acc.id] || 0;
            return (
              <button
                key={acc.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => handleChoose(acc.id)}
                className={`linen-touch-compact w-full min-h-[40px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                  selected
                    ? 'bg-light-surface-container-lowest text-light-primary shadow-[0_2px_8px_-2px_rgba(35,25,20,0.08)] ring-1 ring-light-primary/20'
                    : 'text-light-on-surface active:bg-light-surface-container'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md shrink-0 font-label text-label-sm ${
                      selected
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container text-light-on-surface'
                    }`}
                    aria-hidden="true"
                  >
                    {acc.badgeChar || acc.email.charAt(0).toUpperCase()}
                  </span>
                  <span className="font-label text-label-md truncate">{acc.email}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {unread > 0 && (
                    <span className="font-mono text-label-sm tabular-nums text-light-secondary">
                      {unread}
                    </span>
                  )}
                  {selected && (
                    <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                      check
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="切换邮箱账户"
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer ${
          open
            ? 'bg-light-surface-container-lowest shadow-[0_6px_20px_-6px_rgba(35,25,20,0.08)] ring-1 ring-light-outline-variant/40'
            : 'bg-light-surface-container-low/75 hover:bg-light-surface-container-lowest hover:shadow-[0_4px_14px_-4px_rgba(35,25,20,0.06)]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 font-label text-label-md ${
              activeAccount
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-highest text-light-on-surface'
            }`}
            aria-hidden="true"
          >
            {activeAccount ? (
              activeAccount.badgeChar || activeAccount.email.charAt(0).toUpperCase()
            ) : (
              <span className="material-symbols-outlined text-title-md">all_inbox</span>
            )}
          </span>

          <div className="flex items-baseline gap-1.5 min-w-0 text-left">
            <span className="font-title text-title-sm text-light-on-surface truncate">
              {activeAccount ? activeAccount.email : '全部邮箱'}
            </span>
            {!activeAccount && (
              <span className="font-body text-body-sm text-light-on-surface-variant whitespace-nowrap shrink-0">
                · {accounts.length} 个账户
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeUnread > 0 && (
            <span className="font-mono text-mono-sm tabular-nums text-light-secondary">
              {activeUnread}
            </span>
          )}
          <span
            className="material-symbols-outlined text-title-md text-light-on-surface-variant"
            aria-hidden="true"
          >
            unfold_more
          </span>
        </div>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="选择邮箱账户"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 bg-light-surface-container-lowest rounded-xl p-1.5 shadow-[0_20px_48px_-12px_rgba(35,25,20,0.18)] ring-1 ring-light-outline-variant/40 flex flex-col gap-0.5"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedAccountId === 'all'}
            onClick={() => handleChoose('all')}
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
                onClick={() => handleChoose(acc.id)}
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
                      {acc.isDefault && !(acc.description || '').includes('默认') ? ' · 默认发件' : ''}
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
                  setOpen(false);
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
  );
};
