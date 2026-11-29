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
    <nav
      aria-label="移动端底部导航"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-light-surface-container-lowest/95 backdrop-blur-md border-t border-light-outline-variant/35 shadow-[0_-4px_20px_-6px_rgba(35,25,20,0.08)] pb-safe"
    >
      <div className="grid grid-cols-4 h-[56px] px-1">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            aria-current={item.active ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] rounded-lg transition-colors duration-state-change cursor-pointer ${
              item.active
                ? 'text-light-primary'
                : 'text-light-on-surface-variant active:bg-light-surface-container-low'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <span
                className={`material-symbols-outlined text-[22px] ${
                  item.active ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                {item.icon}
              </span>
              {item.badge !== undefined && (
                <span className="absolute -top-1 -right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-light-secondary text-light-on-secondary font-mono text-[10px] leading-[16px] text-center tabular-nums">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </span>
            <span className="font-label text-[11px] leading-tight whitespace-nowrap">
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
};
