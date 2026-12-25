import React from 'react';
import appIconImg from '../assets/images/linenmail_app_icon_1796396538004.jpg';
import { AppRoute, UserProfile } from '../types/mail';

interface DesktopSubpageHeaderProps {
  activeRoute: 'system-settings' | 'account';
  profile?: UserProfile;
  onBackToInbox: () => void;
  onNavigate: (route: AppRoute) => void;
}

/**
 * Shared seamless warm-paper desktop top bar for System Settings and Account Center.
 * Pixel-aligned with AppHeader.tsx (icons, font sizes, divider, spacing, and 8px rounded-lg nav tabs)
 * to guarantee zero layout or typography jump across all 4 primary desktop workspaces.
 */
export const DesktopSubpageHeader: React.FC<DesktopSubpageHeaderProps> = ({
  activeRoute,
  profile,
  onBackToInbox,
  onNavigate,
}) => {
  const isSettingsActive = activeRoute === 'system-settings';
  const isAccountActive = activeRoute === 'account';

  const baseTabClass =
    'folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer';
  const activeTabClass = 'bg-light-surface-container-low text-light-primary font-semibold';
  const inactiveTabClass =
    'text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface';

  return (
    <header className="shrink-0 w-full bg-light-surface border-b border-light-outline-variant/35 px-6 py-2 z-20">
      <div className="w-full max-w-[1720px] mx-auto min-h-[42px] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 lg:gap-4 min-w-0 shrink-0">
          <button
            type="button"
            onClick={onBackToInbox}
            title="返回收件箱"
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
              onClick={onBackToInbox}
              className={`${baseTabClass} ${inactiveTabClass}`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                mail
              </span>
              <span>邮件</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className={`${baseTabClass} ${inactiveTabClass}`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                group
              </span>
              <span>联系人</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isSettingsActive) onNavigate('system-settings');
              }}
              aria-current={isSettingsActive ? 'page' : undefined}
              className={`${baseTabClass} ${isSettingsActive ? activeTabClass : inactiveTabClass}`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  isSettingsActive ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                tune
              </span>
              <span>系统设置</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isAccountActive) onNavigate('account');
              }}
              aria-current={isAccountActive ? 'page' : undefined}
              className={`${baseTabClass} ${isAccountActive ? activeTabClass : inactiveTabClass}`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  isAccountActive ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                manage_accounts
              </span>
              <span>账户与同步</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant whitespace-nowrap select-none">
            <span className="w-1.5 h-1.5 rounded-full bg-light-secondary shrink-0" aria-hidden="true" />
            <span>更改自动生效</span>
          </span>
          {profile && (
            <button
              type="button"
              onClick={() => {
                if (!isAccountActive) onNavigate('account');
              }}
              aria-label={`个人账户 ${profile.name}`}
              title={`${profile.name}${profile.primaryEmail ? ` (${profile.primaryEmail})` : ''}`}
              className="w-8 h-8 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer shrink-0 select-none"
            >
              <span className="font-label text-label-sm font-semibold">{profile.initial}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
