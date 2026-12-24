import React from 'react';
import { AppRoute } from '../types/mail';
import { shouldShowMobileBottomNav } from '../utils/mobileSync';

interface MobileBottomNavProps {
  activeRoute: AppRoute;
  unreadCount: number;
  mobileDetailOpen?: boolean;
  onSelectMailWorkspace: () => void;
  onNavigate: (route: AppRoute) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeRoute,
  unreadCount,
  mobileDetailOpen = false,
  onSelectMailWorkspace,
  onNavigate,
}) => {
  // Automatically hide bottom navigation in detail reading mode or non-tab routes
  // to provide a full-screen immersive reading experience on mobile.
  if (mobileDetailOpen || !shouldShowMobileBottomNav(activeRoute, mobileDetailOpen)) {
    return null;
  }

  const isMailActive = activeRoute === 'inbox' || activeRoute === 'drafts';

  const items: {
    id: string;
    label: string;
    icon: string;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      id: 'mail',
      label: '邮件',
      icon: 'mail',
      active: isMailActive,
      badge: unreadCount > 0 ? unreadCount : undefined,
      onClick: onSelectMailWorkspace,
    },
    {
      id: 'contacts',
      label: '联系人',
      icon: 'group',
      active: activeRoute === 'contacts',
      onClick: () => onNavigate('contacts'),
    },
    {
      id: 'settings',
      label: '设置',
      icon: 'tune',
      active: activeRoute === 'system-settings',
      onClick: () => onNavigate('system-settings'),
    },
    {
      id: 'account',
      label: '账户',
      icon: 'account_circle',
      active: activeRoute === 'account',
      onClick: () => onNavigate('account'),
    },
  ];

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 inset-x-0 z-30 h-28 bg-gradient-to-t from-light-background via-light-background/85 to-transparent md:hidden"
      />
      <nav
        aria-label="移动端底部导航"
        className="md:hidden fixed inset-x-4 z-40 bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] h-[60px] rounded-[22px] bg-white/88 backdrop-blur-xl border border-light-outline-variant/45 shadow-[0_10px_28px_rgba(45,34,29,0.08)]"
      >
        <div className="grid grid-cols-4 h-full px-1.5 py-1.5 gap-1">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              className={`linen-touch-compact relative flex flex-col items-center justify-center gap-0.5 h-full rounded-[14px] transition-colors duration-state-change cursor-pointer ${
                item.active
                  ? 'bg-light-surface-container-low text-light-primary'
                  : 'text-light-outline active:bg-light-surface-container-low/60'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <span
                  className={`material-symbols-outlined text-[21px] leading-none ${
                    item.active ? 'material-symbols-filled' : ''
                  }`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                {item.badge !== undefined && (
                  <span className="absolute -top-1 -right-3 min-w-[16px] h-[16px] px-1 rounded-[6px] bg-light-secondary text-light-on-secondary font-mono text-[10px] leading-[16px] text-center tabular-nums">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span
                className={`font-label text-[10.5px] leading-tight whitespace-nowrap ${
                  item.active ? 'font-semibold' : 'font-normal'
                }`}
              >
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </nav>
    </>
  );
};
