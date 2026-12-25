import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { ComposePrefill, ContactAttachment, ContactItem } from '../types/mail';
import { matchesContactQuery } from '../utils/pinyinSearch';
import { useMobileBackHandler } from '../utils/mobileBackHandler';
import { cleanMailText } from '../utils/textClean';

interface ContactsViewProps {
  contacts: ContactItem[];
  searchQuery: string;
  onSearchChange?: (query: string) => void;
  onClearSearch?: () => void;
  onToggleStarContact: (contact: ContactItem) => void;
  onComposeToContact: (prefill: ComposePrefill) => void;
  onOpenEmailInInbox: (emailId?: string) => void;
  onDownloadContactAttachment: (att: ContactAttachment) => Promise<string>;
  onManageContactsInAccount?: () => void;
  mobileDetailOpen?: boolean;
  onOpenMobileDetail?: () => void;
  onCloseMobileDetail?: () => void;
}

type ContactGroup = 'all' | 'starred' | 'team';

export const ContactsView: React.FC<ContactsViewProps> = ({
  contacts,
  searchQuery,
  onSearchChange,
  onClearSearch,
  onToggleStarContact,
  onComposeToContact,
  onOpenEmailInInbox,
  onDownloadContactAttachment,
  onManageContactsInAccount,
  mobileDetailOpen = false,
  onOpenMobileDetail,
  onCloseMobileDetail,
}) => {
  const [activeContactId, setActiveContactId] = useState(contacts[0]?.id || '');
  const [currentGroup, setCurrentGroup] = useState<ContactGroup>('all');
  const [currentTab, setCurrentTab] = useState<'attachments' | 'threads'>('attachments');
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const downloadToastTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const isSearching = searchQuery.trim().length > 0;

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const timer = window.setTimeout(() => {
      mobileSearchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [mobileSearchOpen]);

  useMobileBackHandler(!mobileDetailOpen && (mobileSearchOpen || isSearching), () => {
    setMobileSearchOpen(false);
    onSearchChange?.('');
    onClearSearch?.();
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (downloadToastTimerRef.current !== null) {
        window.clearTimeout(downloadToastTimerRef.current);
        downloadToastTimerRef.current = null;
      }
    };
  }, []);

  const filteredContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (currentGroup === 'starred' && !c.starred) return false;
      if (currentGroup === 'team' && c.group !== 'team') return false;
      if (searchQuery.trim()) {
        return matchesContactQuery(c, searchQuery);
      }
      return true;
    });
  }, [contacts, currentGroup, searchQuery]);

  const activeContact =
    filteredContacts.find((c) => c.id === activeContactId) ||
    contacts.find((c) => c.id === activeContactId) ||
    filteredContacts[0] ||
    null;

  const triggerDownload = async (att: ContactAttachment) => {
    if (downloadToastTimerRef.current !== null) {
      window.clearTimeout(downloadToastTimerRef.current);
      downloadToastTimerRef.current = null;
    }
    setDownloadToast(`正在准备 ${att.name}...`);
    const msg = await onDownloadContactAttachment(att);
    if (!isMountedRef.current) return;
    setDownloadToast(msg);
    downloadToastTimerRef.current = window.setTimeout(() => {
      setDownloadToast(null);
      downloadToastTimerRef.current = null;
    }, 2800);
  };

  return (
    <main className="flex-1 min-h-0 flex flex-col md:flex-row gap-4 lg:gap-5 overflow-hidden">
      {/* Left Column: Contacts Stream */}
      <section
        aria-label="联系人列表"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } w-full md:w-[340px] lg:w-[360px] xl:w-[380px] shrink-0 flex-col gap-1.5 md:gap-2.5 min-h-0 h-full`}
      >
        {/* Mobile Unified 44px Header + Single-Line Filter Strip (< md only) */}
        <div className="md:hidden shrink-0 flex flex-col gap-1.5 px-0.5">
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
                  placeholder="搜索姓名、拼音首字母、邮箱..."
                  aria-label="搜索联系人"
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
                className="linen-touch-compact h-9 px-2 rounded-lg font-label text-label-md text-light-primary active:bg-light-surface-container-low shrink-0 cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <div className="h-11 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="material-symbols-outlined text-[20px] text-light-primary material-symbols-filled shrink-0"
                  aria-hidden="true"
                >
                  group
                </span>
                <span className="font-headline text-title-lg text-light-on-surface truncate">
                  联系人
                </span>
                <span className="shrink-0 font-mono text-label-sm tabular-nums text-light-on-surface-variant">
                  {filteredContacts.length}
                </span>
              </div>

              <button
                type="button"
                aria-label="搜索联系人"
                onClick={() => setMobileSearchOpen(true)}
                className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low shrink-0 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                  search
                </span>
              </button>
            </div>
          )}

          <div
            className="h-9 flex items-center gap-1.5 overflow-x-auto linen-scroll-x"
            role="group"
            aria-label="联系人筛选"
          >
            {(
              [
                { id: 'all', label: '全部联系人' },
                { id: 'starred', label: '星标常用' },
                { id: 'team', label: '企业 · 团队' },
              ] as { id: ContactGroup; label: string }[]
            ).map((grp) => {
              const active = currentGroup === grp.id;
              return (
                <button
                  key={grp.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCurrentGroup(grp.id)}
                  className={`linen-touch-compact h-8 px-3 rounded-lg font-label text-[12.5px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-low border border-light-primary/25 text-light-primary font-semibold'
                      : 'bg-transparent border border-transparent text-light-on-surface-variant active:bg-light-surface-container-low/70'
                  }`}
                >
                  {grp.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Title & Clean 8px Filter Tabs (>= md) */}
        <div className="hidden md:flex shrink-0 flex-col gap-2 px-1">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-headline text-headline-lg text-light-on-surface">联系人与通讯录</h1>
            <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
              {filteredContacts.length} 位联系人
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="联系人筛选">
            {(
              [
                { id: 'all', label: '全部联系人' },
                { id: 'starred', label: '星标常用' },
                { id: 'team', label: '企业 / 团队' },
              ] as { id: ContactGroup; label: string }[]
            ).map((grp) => {
              const active = currentGroup === grp.id;
              return (
                <button
                  key={grp.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCurrentGroup(grp.id)}
                  className={`inline-flex items-center h-8 px-3 rounded-lg font-label text-label-sm transition-colors duration-state-change cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-low border border-light-primary/25 text-light-primary font-semibold'
                      : 'bg-transparent border border-transparent text-light-on-surface-variant hover:bg-light-surface-container-low/75 hover:text-light-on-surface'
                  }`}
                >
                  {grp.label}
                </button>
              );
            })}
          </div>
        </div>

        <ul
          className="flex-1 min-h-0 overflow-y-auto pr-0.5 md:pr-1.5 pb-[120px] md:pb-6 linen-scroll flex flex-col gap-1 md:gap-1.5"
          role="listbox"
          aria-label="联系人列表"
        >
          {filteredContacts.length === 0 ? (
            <li className="p-6 rounded-xl bg-light-surface-container-low/60 text-center flex flex-col items-center gap-2 text-light-on-surface-variant">
              <span className="material-symbols-outlined text-headline-md opacity-60" aria-hidden="true">
                contacts
              </span>
              <p className="font-body text-body-md">
                {searchQuery.trim()
                  ? `未找到与「${searchQuery}」匹配的联系人（支持拼音首字母检索）`
                  : '暂无联系人，可前往「账户与管理」同步企业通讯录或导入 VCF / CSV'}
              </p>
              {!searchQuery.trim() && onManageContactsInAccount && (
                <button
                  type="button"
                  onClick={onManageContactsInAccount}
                  className="mt-1 font-label text-label-md text-light-primary hover:underline transition-colors cursor-pointer"
                >
                  前往账户页面管理通讯录 →
                </button>
              )}
            </li>
          ) : (
            filteredContacts.map((c) => {
              const isActive = c.id === activeContact?.id;
              return (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={isActive}
                  onClick={() => {
                    setActiveContactId(c.id);
                    onOpenMobileDetail?.();
                  }}
                  className={`contact-row flex items-center justify-between gap-2.5 md:gap-gutter-md px-2.5 py-2 md:p-gutter-md rounded-lg md:rounded-xl cursor-pointer transition-colors duration-state-change ${
                    isActive
                      ? 'bg-light-surface-container-lowest md:bg-light-surface-container-low shadow-[0_4px_16px_-4px_rgba(35,25,20,0.06)] md:shadow-none'
                      : 'hover:bg-light-surface-container-low/75 active:bg-light-surface-container-low'
                  }`}
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <Avatar src={c.avatarImg} initials={c.initials} alt={c.name} />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-gutter-xs">
                        <span className="font-title text-title-md text-light-on-surface truncate">
                          {c.name}
                        </span>
                        {c.starred && (
                          <span
                            className="material-symbols-outlined text-body-sm text-light-primary material-symbols-filled"
                            aria-hidden="true"
                          >
                            star
                          </span>
                        )}
                      </div>
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {c.role || c.email}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end shrink-0">
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      {c.attachments.length > 0
                        ? `${c.attachments.length} 个附件`
                        : c.threads.length > 0
                        ? `${c.threads.length} 封邮件`
                        : c.source === 'carddav'
                        ? '企业通讯录'
                        : c.source === 'import'
                        ? '已导入'
                        : '0 个附件'}
                    </span>
                    <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                      {c.lastActive}
                    </span>
                  </div>
                </li>
              );
            })
          )}
        </ul>
      </section>

      {/* Right Column: Contact Detail & Attachment History Hub */}
      <article
        aria-label="联系人往来附件中心"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full min-h-0 bg-light-surface-container-lowest rounded-none md:rounded-2xl md:border md:border-light-outline-variant/35 p-4 md:p-7 shadow-[0_12px_36px_-8px_rgba(35,25,20,0.06)] flex-col gap-4 md:gap-5 overflow-hidden`}
      >
        {activeContact ? (
          <>
            {/* Mobile Sticky Back Row (< md) */}
            <div className="flex md:hidden items-center justify-between gap-2 -mx-2 -mt-1 pt-[calc(0.375rem+env(safe-area-inset-top,0px))] pb-2 border-b border-light-surface-container-high">
              <button
                type="button"
                onClick={() => onCloseMobileDetail?.()}
                aria-label="返回联系人列表"
                className="linen-touch-compact inline-flex items-center gap-1 min-h-[40px] px-2.5 rounded-lg text-light-on-surface active:bg-light-surface-container-low font-label text-label-lg whitespace-nowrap cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  arrow_back
                </span>
                <span>返回</span>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleStarContact(activeContact)}
                  aria-label="星标联系人"
                  className={`linen-touch-compact inline-flex items-center justify-center w-10 h-10 rounded-xl active:bg-light-surface-container transition-colors duration-state-change cursor-pointer ${
                    activeContact.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      activeContact.starred ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onComposeToContact({
                      recipients: [activeContact.email],
                      subject: '',
                      body: `${activeContact.name}，你好：\n\n`,
                    })
                  }
                  title={`给 ${activeContact.name} 写邮件`}
                  className="linen-touch-compact inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-light-primary text-light-on-primary font-label text-label-md whitespace-nowrap cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    edit_square
                  </span>
                  <span>写邮件</span>
                </button>
              </div>
            </div>

            {/* Contact Identity Header */}
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md min-w-0 flex-1">
                <Avatar
                  src={activeContact.avatarImg}
                  initials={activeContact.initials}
                  alt={activeContact.name}
                  size="lg"
                />
                <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                  <div className="flex items-center gap-gutter-sm flex-wrap">
                    <h2 className="font-headline text-headline-md text-light-on-surface truncate">
                      {activeContact.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm shrink-0">
                      {activeContact.groupLabel}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                    {activeContact.role} · {activeContact.email}
                  </p>
                </div>
              </div>

              <div className="hidden md:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleStarContact(activeContact)}
                  aria-label="星标联系人"
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-lg hover:bg-light-surface-container-low transition-colors duration-state-change cursor-pointer ${
                    activeContact.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-lg ${
                      activeContact.starred ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onComposeToContact({
                      recipients: [activeContact.email],
                      subject: '',
                      body: `${activeContact.name}，你好：\n\n`,
                    })
                  }
                  title={`给 ${activeContact.name} 写邮件`}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    edit_square
                  </span>
                  <span className="font-label text-label-md font-medium">写邮件</span>
                </button>
              </div>
            </div>

            {/* View Switcher Tabs (Native Segmented Control on >= md) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant/30 pb-gutter-sm">
              <div
                className="flex items-center gap-gutter-xs md:inline-flex md:gap-0.5 md:p-[3px] md:rounded-[10px] md:bg-[#F5E5DD]"
                role="tablist"
                aria-label="往来内容视图"
              >
                <button
                  role="tab"
                  aria-selected={currentTab === 'attachments'}
                  type="button"
                  onClick={() => setCurrentTab('attachments')}
                  className={`linen-touch-compact px-3.5 py-1.5 md:py-1 rounded-lg font-label text-label-md md:text-label-sm whitespace-nowrap transition-all duration-state-change cursor-pointer ${
                    currentTab === 'attachments'
                      ? 'bg-light-surface-container-low border border-light-primary/25 text-light-primary font-semibold md:border-transparent md:bg-light-surface-container-lowest md:text-light-primary md:font-semibold md:shadow-[0_1px_3px_rgba(35,25,20,0.08)]'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low md:hover:bg-transparent md:hover:text-light-on-surface'
                  }`}
                >
                  往来附件 (<span className="tabular-nums">{activeContact.attachments.length}</span>)
                </button>
                <button
                  role="tab"
                  aria-selected={currentTab === 'threads'}
                  type="button"
                  onClick={() => setCurrentTab('threads')}
                  className={`linen-touch-compact px-3.5 py-1.5 md:py-1 rounded-lg font-label text-label-md md:text-label-sm whitespace-nowrap transition-all duration-state-change cursor-pointer ${
                    currentTab === 'threads'
                      ? 'bg-light-surface-container-low border border-light-primary/25 text-light-primary font-semibold md:border-transparent md:bg-light-surface-container-lowest md:text-light-primary md:font-semibold md:shadow-[0_1px_3px_rgba(35,25,20,0.08)]'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low md:hover:bg-transparent md:hover:text-light-on-surface'
                  }`}
                >
                  历史邮件 (<span className="tabular-nums">{activeContact.threads.length}</span>)
                </button>
              </div>

              <div className="flex items-center gap-gutter-md">
                {downloadToast && (
                  <span className="font-label text-label-sm text-light-secondary">
                    {downloadToast}
                  </span>
                )}
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums whitespace-nowrap">
                  最近往来：{activeContact.lastActive}
                </span>
              </div>
            </div>

            {/* Attachments Panel */}
            {currentTab === 'attachments' ? (
              <div role="tabpanel" className="flex flex-col gap-gutter-sm flex-1 min-h-0 overflow-y-auto pr-1 linen-scroll">
                {activeContact.attachments.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-light-on-surface-variant gap-2 py-12">
                    <span className="material-symbols-outlined text-headline-md opacity-50" aria-hidden="true">
                      attach_file
                    </span>
                    <p className="font-body text-body-md">暂无与该联系人的往来附件</p>
                  </div>
                ) : (
                  activeContact.attachments.map((att, idx) => (
                    <div
                      key={`${att.name}-${idx}`}
                      className="group flex items-center justify-between gap-3 p-3.5 sm:p-gutter-md rounded-lg bg-light-surface-container-low/70 hover:bg-light-surface-container-low transition-colors duration-state-change min-w-0"
                    >
                      <div className="flex items-center gap-3 sm:gap-gutter-md min-w-0 flex-1">
                        <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-light-surface-container-lowest text-light-primary shrink-0">
                          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                            {att.icon}
                          </span>
                        </span>
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                          <span className="font-title text-title-md text-light-on-surface truncate">
                            {att.name}
                          </span>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-body text-body-sm text-light-on-surface-variant">
                            <span className="whitespace-nowrap">{att.dir}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-mono-sm tabular-nums whitespace-nowrap">{att.size}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums whitespace-nowrap">{att.date}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-gutter-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenEmailInInbox(att.emailId)}
                          title="定位原邮件"
                          aria-label="定位原邮件"
                          className="w-8 h-8 rounded-full md:rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                            open_in_new
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDownload(att)}
                          title="下载附件"
                          aria-label="下载附件"
                          className="w-8 h-8 rounded-full md:rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                            download
                          </span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              /* Threads Panel */
              <div role="tabpanel" className="flex flex-col gap-gutter-sm flex-1 min-h-0 overflow-y-auto pr-1 linen-scroll">
                {activeContact.threads.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-light-on-surface-variant gap-2 py-12">
                    <span className="material-symbols-outlined text-headline-md opacity-50" aria-hidden="true">
                      mail_outline
                    </span>
                    <p className="font-body text-body-md">
                      暂无往来邮件，写邮件时输入姓名或拼音首字母即可快速联想此人
                    </p>
                  </div>
                ) : (
                  activeContact.threads.map((t, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onOpenEmailInInbox(t.emailId)}
                      className="text-left flex flex-col gap-gutter-xs p-gutter-md rounded-lg bg-light-surface-container-low/70 hover:bg-light-surface-container-low transition-colors duration-state-change cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-gutter-md w-full">
                        <span className="font-title text-title-md text-light-on-surface truncate">
                          {cleanMailText(t.subject)}
                        </span>
                        <time className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">
                          {t.time}
                        </time>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate w-full">
                        {cleanMailText(t.snippet)}
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center text-light-on-surface-variant">
            <span className="material-symbols-outlined text-display-sm opacity-45" aria-hidden="true">
              badge
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              同步企业通讯录，写信输入首字母即可联想
            </h2>
            <p className="font-body text-body-md max-w-md">
              支持通过 CardDAV 一键拉取企业微信 / 腾讯企业邮、网易企业邮等组织通讯录，也支持直接导入 Foxmail / 企业微信导出的 .vcf 或 .csv 通讯录文件。
            </p>
            <button
              type="button"
              onClick={() =>
                onComposeToContact({
                  recipients: [],
                  subject: '',
                  body: '',
                })
              }
              className="mt-1 inline-flex items-center justify-center gap-gutter-sm h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change whitespace-nowrap cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                edit_square
              </span>
              <span className="font-label text-label-md font-medium">写邮件</span>
            </button>
          </div>
        )}
      </article>
    </main>
  );
};
