import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccountSwitcher } from '../components/AccountSwitcher';
import { EmailBodyRenderer } from '../components/EmailBodyRenderer';
import { MailFolderStrip } from '../components/MailFolderStrip';
import { ConnectedAccount, DraftItem, ImapFolderItem, MailFolder } from '../types/mail';
import { AccountScope, getAccountCompactLabel } from '../utils/accountScope';
import { hydrateCidHtmlForPreview } from '../utils/composeRichText';
import { useMobileBackHandler } from '../utils/mobileBackHandler';

interface DraftsViewProps {
  drafts: DraftItem[];
  accounts: ConnectedAccount[];
  selectedAccountId: AccountScope;
  totalUnreadCount: number;
  unreadByAccountId: Record<string, number>;
  searchQuery: string;
  onSearchChange?: (query: string) => void;
  onClearSearch?: () => void;
  activeFolder: MailFolder;
  inboxUnreadCount: number;
  trashCount?: number;
  junkCount?: number;
  imapFolders: ImapFolderItem[];
  refreshingFolders?: boolean;
  canSyncDrafts?: boolean;
  syncingDrafts?: boolean;
  onSelectAccount: (accountId: AccountScope) => void;
  onManageAccounts?: () => void;
  onSelectFolder: (folder: MailFolder) => void;
  onSelectDrafts: () => void;
  onSelectImapFolder: (folder: ImapFolderItem) => void;
  onRefreshFolders?: () => void;
  onSyncDrafts?: () => void;
  onCreateFolder?: (folderName: string) => Promise<void>;
  onEditDraft: (draft: DraftItem) => void;
  onDeleteDraft: (draft: DraftItem) => void;
  onNewCompose: () => void;
  mobileDetailOpen?: boolean;
  onOpenMobileDetail?: () => void;
  onCloseMobileDetail?: () => void;
}

export const DraftsView: React.FC<DraftsViewProps> = ({
  drafts,
  accounts,
  selectedAccountId,
  totalUnreadCount,
  unreadByAccountId,
  searchQuery,
  onSearchChange,
  onClearSearch,
  activeFolder,
  inboxUnreadCount,
  trashCount = 0,
  junkCount = 0,
  imapFolders,
  refreshingFolders = false,
  canSyncDrafts = false,
  syncingDrafts = false,
  onSelectAccount,
  onManageAccounts,
  onSelectFolder,
  onSelectDrafts,
  onSelectImapFolder,
  onRefreshFolders,
  onSyncDrafts,
  onCreateFolder,
  onEditDraft,
  onDeleteDraft,
  onNewCompose,
  mobileDetailOpen = false,
  onOpenMobileDetail,
  onCloseMobileDetail,
}) => {
  const [activeDraftId, setActiveDraftId] = useState<string>(drafts[0]?.id || '');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const contentPanRef = useRef<HTMLDivElement | null>(null);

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

  const activeAccount = useMemo(
    () =>
      selectedAccountId === 'all'
        ? null
        : accounts.find((acc) => acc.id === selectedAccountId) || null,
    [accounts, selectedAccountId]
  );

  const filteredDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return drafts;
    return drafts.filter(
      (d) =>
        d.subject.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        d.recipients.some((r) => r.toLowerCase().includes(q)) ||
        d.cc.toLowerCase().includes(q)
    );
  }, [drafts, searchQuery]);

  const activeDraft = useMemo(() => {
    return (
      filteredDrafts.find((d) => d.id === activeDraftId) ||
      filteredDrafts[0] ||
      null
    );
  }, [filteredDrafts, activeDraftId]);

  const activeDraftPreviewHtml = useMemo(() => {
    if (!activeDraft?.bodyHtml?.trim()) return null;
    const hydrated = hydrateCidHtmlForPreview(
      activeDraft.bodyHtml,
      activeDraft.inlineImages ?? []
    );
    return hydrated || null;
  }, [activeDraft]);

  return (
    <main className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 lg:gap-4 overflow-hidden">
      {/* Desktop Left Column: Vertical Collapsible Folder Sidebar */}
      <MailFolderStrip
        layout="sidebar"
        contentPanRef={contentPanRef}
        activeFolder={activeFolder}
        isDraftsActive={true}
        inboxUnreadCount={inboxUnreadCount}
        draftCount={drafts.length}
        trashCount={trashCount}
        junkCount={junkCount}
        imapFolders={imapFolders}
        refreshingFolders={refreshingFolders}
        onCompose={onNewCompose}
        onSelectFolder={onSelectFolder}
        onSelectDrafts={onSelectDrafts}
        onSelectImapFolder={onSelectImapFolder}
        onRefreshFolders={onRefreshFolders}
        onCreateFolder={onCreateFolder}
      />

      {/* Right Content Pan Wrapper (GPU translate3d target during sidebar collapse/expand) */}
      <div
        ref={contentPanRef}
        className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row gap-3 lg:gap-4"
      >
      {/* Middle Column: Account Switcher + Drafts List */}
      <section
        aria-label="草稿列表"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } w-full md:w-[290px] lg:w-[320px] xl:w-[370px] 2xl:w-[410px] shrink-0 flex-col gap-1.5 md:gap-3 min-h-0 h-full`}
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
          isDraftsActive={true}
          inboxUnreadCount={inboxUnreadCount}
          draftCount={drafts.length}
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

        {/* Mobile Unified 44px Header (< md only) */}
        <div className="md:hidden shrink-0 flex flex-col gap-1.5 px-0.5">
          {mobileSearchOpen || isSearching ? (
            <div className="h-11 flex items-center gap-1.5">
              <div className="flex-1 min-w-0 h-10 bg-light-surface-container-low rounded-full px-3 flex items-center gap-1.5 focus-within:ring-1 focus-within:ring-light-primary/60">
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
                  placeholder="搜索草稿收件人、主题或正文..."
                  aria-label="搜索草稿"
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
                className="linen-touch-compact h-9 px-2 rounded-full font-label text-label-md text-light-primary active:bg-light-surface-container-low shrink-0 cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <div className="h-11 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={mobileNavOpen}
                aria-label="切换邮箱账户或文件夹"
                onClick={() => setMobileNavOpen(true)}
                className="linen-touch-compact flex-1 min-w-0 h-10 -ml-1.5 px-1.5 rounded-xl flex items-center gap-2 text-left active:bg-light-surface-container-low transition-colors cursor-pointer"
              >
                <span
                  className="material-symbols-outlined text-[20px] text-light-primary material-symbols-filled shrink-0"
                  aria-hidden="true"
                >
                  drafts
                </span>
                <span className="font-headline text-title-lg text-light-on-surface truncate">
                  草稿箱
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant -ml-1 shrink-0"
                  aria-hidden="true"
                >
                  expand_more
                </span>
                {drafts.length > 0 && (
                  <span className="shrink-0 font-mono text-label-sm tabular-nums text-light-on-surface-variant">
                    {drafts.length}
                  </span>
                )}
                {accounts.length > 1 && activeAccount && (
                  <span className="shrink-0 max-w-[78px] truncate px-1.5 py-0.5 rounded bg-light-surface-container-high text-light-on-surface-variant font-label text-[10px] leading-none">
                    {getAccountCompactLabel(activeAccount)}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  aria-label="搜索草稿"
                  onClick={() => setMobileSearchOpen(true)}
                  className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                    search
                  </span>
                </button>
                {canSyncDrafts && onSyncDrafts && (
                  <button
                    type="button"
                    aria-label={syncingDrafts ? '正在同步云端草稿' : '同步云端草稿'}
                    disabled={syncingDrafts}
                    onClick={onSyncDrafts}
                    className="linen-touch-compact inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant active:bg-light-surface-container-low cursor-pointer disabled:opacity-50"
                  >
                    <span
                      className={`material-symbols-outlined text-[21px] ${
                        syncingDrafts ? 'animate-spin text-light-primary' : ''
                      }`}
                      aria-hidden="true"
                    >
                      sync
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Desktop Title Bar (>= md untouched) */}
        <div className="hidden md:flex shrink-0 items-center justify-between gap-gutter-sm px-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface">草稿箱</h1>
          <div className="flex items-center gap-gutter-sm">
            {canSyncDrafts && onSyncDrafts && (
              <button
                type="button"
                disabled={syncingDrafts}
                onClick={onSyncDrafts}
                title="静默同步服务器草稿箱"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-body-md ${
                    syncingDrafts ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  sync
                </span>
                <span>{syncingDrafts ? '同步中' : '同步云端'}</span>
              </button>
            )}
            <span className="font-label text-label-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
              共 {drafts.length} 封草稿
            </span>
          </div>
        </div>

        <ul
          className="flex-1 min-h-0 overflow-y-auto pr-0.5 md:pr-1.5 pb-24 md:pb-0 linen-scroll flex flex-col gap-1 md:gap-1.5"
          role="listbox"
          aria-label="草稿列表"
        >
          {filteredDrafts.length === 0 ? (
            <li className="py-14 px-gutter-lg text-center rounded-xl bg-light-surface-container-low/60 flex flex-col items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-display-lg text-light-on-surface-variant"
                aria-hidden="true"
              >
                drafts
              </span>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {searchQuery.trim() ? '未找到匹配的草稿' : '草稿箱空空如也'}
              </p>
              {!searchQuery.trim() && (
                <button
                  type="button"
                  onClick={onNewCompose}
                  className="mt-1 inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    edit_square
                  </span>
                  <span>写一封新邮件</span>
                </button>
              )}
            </li>
          ) : (
            filteredDrafts.map((draft) => {
              const isActive = draft.id === activeDraft?.id;
              const rcptText =
                draft.recipients.length > 0
                  ? draft.recipients.join(', ')
                  : '（未填写收件人）';
              const subjectText = draft.subject.trim() || '（无主题）';
              const hasInlineImages = (draft.inlineImages?.length ?? 0) > 0;
              const previewText =
                draft.body
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .find(Boolean) || (hasInlineImages ? '[图片]' : '（暂无正文内容）');

              return (
                <li
                  key={draft.id}
                  role="option"
                  aria-selected={isActive}
                  onClick={() => {
                    setActiveDraftId(draft.id);
                    onOpenMobileDetail?.();
                  }}
                  onDoubleClick={() => onEditDraft(draft)}
                  className={`group relative flex items-start gap-2.5 md:gap-gutter-md px-2.5 py-2 md:p-gutter-md rounded-lg cursor-pointer transition-colors duration-state-change ${
                    isActive
                      ? 'bg-light-surface-container-lowest shadow-[0_4px_16px_-4px_rgba(35,25,20,0.06)]'
                      : 'hover:bg-light-surface-container-low active:bg-light-surface-container-low'
                  }`}
                >
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-low text-light-primary shrink-0">
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      edit_note
                    </span>
                  </span>

                  <div className="flex-1 min-w-0 flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-title text-title-md text-light-on-surface truncate">
                        {rcptText}
                      </span>
                      <div className="relative flex items-center justify-end shrink-0 min-w-[58px] h-6">
                        <time className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums transition-opacity duration-150 group-hover:opacity-0">
                          {draft.updatedAt}
                        </time>
                        <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150">
                          <button
                            type="button"
                            aria-label="继续编辑"
                            title="继续编辑"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditDraft(draft);
                            }}
                            className="w-6 h-6 rounded-full inline-flex items-center justify-center text-light-primary hover:bg-light-surface-container cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                              edit
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label="删除草稿"
                            title="删除草稿"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteDraft(draft);
                            }}
                            className="w-6 h-6 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                              delete_outline
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <p className="font-body text-body-md font-medium text-light-on-surface truncate">
                      {subjectText}
                    </p>

                    <div className="flex items-center justify-between gap-gutter-sm">
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {draft.source === 'remote' ? '云端草稿 · ' : ''}
                        {previewText}
                      </p>
                      <div className="flex items-center gap-1 shrink-0">
                        {hasInlineImages && (
                          <span
                            className="material-symbols-outlined text-body-md text-light-on-surface-variant shrink-0"
                            aria-label="含内联图片"
                            title="含内联图片"
                          >
                            image
                          </span>
                        )}
                        {draft.attachments.length > 0 && (
                          <span
                            className="material-symbols-outlined text-body-md text-light-on-surface-variant shrink-0"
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
        </ul>
      </section>

      {/* Right Column: Draft Preview & Action Sheet */}
      <article
        aria-label="草稿详情预览"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full min-h-0 bg-light-surface-container-lowest rounded-none md:rounded-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex-col overflow-hidden`}
      >
        {!activeDraft ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-gutter-sm text-center p-8">
            <span className="material-symbols-outlined text-display-lg text-light-on-surface-variant">
              drafts
            </span>
            <p className="font-body text-body-md text-light-on-surface-variant">
              选择左侧草稿预览，或点击「写邮件」开始起草新信件
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Sticky Back Bar (< md) */}
            <div className="flex md:hidden shrink-0 items-center justify-between gap-2 px-2 pt-[calc(0.375rem+env(safe-area-inset-top,0px))] pb-1.5 border-b border-light-surface-container-high">
              <button
                type="button"
                onClick={() => onCloseMobileDetail?.()}
                aria-label="返回草稿列表"
                className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-full text-light-on-surface active:bg-light-surface-container-low font-label text-label-lg cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  arrow_back
                </span>
                <span>返回</span>
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onEditDraft(activeDraft)}
                  className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-md cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    edit
                  </span>
                  <span>继续编辑</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteDraft(activeDraft);
                    onCloseMobileDetail?.();
                  }}
                  aria-label="删除此草稿"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant active:bg-light-error-container cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                    delete_outline
                  </span>
                </button>
              </div>
            </div>

            {/* Pinned Draft Header */}
            <div className="shrink-0 px-4 pt-4 pb-3.5 md:px-8 md:pt-6 md:pb-5 border-b border-light-surface-container-high">
              <div className="w-full max-w-[840px] mx-auto flex flex-col gap-3 md:gap-4">
              <div className="hidden md:flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm font-label text-label-md text-light-on-surface-variant">
                  <span className="font-medium text-light-primary">
                    {activeDraft.source === 'remote' ? '云端草稿' : '本地草稿'}
                  </span>
                  {activeDraft.source === 'remote' && activeDraft.accountEmail && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[200px]">{activeDraft.accountEmail}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-mono-sm tabular-nums">
                    保存于 {activeDraft.updatedAt}
                  </span>
                </div>

                <div className="flex items-center gap-gutter-sm">
                  <button
                    type="button"
                    onClick={() => onEditDraft(activeDraft)}
                    className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-xs rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      edit
                    </span>
                    <span>继续编辑</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteDraft(activeDraft)}
                    aria-label="删除此草稿"
                    title="删除草稿"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors duration-state-change cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                      delete_outline
                    </span>
                  </button>
                </div>
              </div>

              <h2 className="font-headline text-headline-lg text-light-on-surface text-balance">
                {activeDraft.subject.trim() || '（无主题）'}
              </h2>

              <dl className="flex flex-col gap-1 text-body-sm">
                <div className="flex items-baseline gap-3">
                  <dt className="w-12 shrink-0 font-label text-label-md text-light-on-surface-variant">
                    收件人
                  </dt>
                  <dd className="text-light-on-surface">
                    {activeDraft.recipients.length > 0
                      ? activeDraft.recipients.join(', ')
                      : '（尚未填写收件人）'}
                  </dd>
                </div>
                {activeDraft.cc.trim() && (
                  <div className="flex items-baseline gap-3">
                    <dt className="w-12 shrink-0 font-label text-label-md text-light-on-surface-variant">
                      抄送
                    </dt>
                    <dd className="text-light-on-surface">{activeDraft.cc}</dd>
                  </div>
                )}
              </dl>
              </div>
            </div>

            {/* Scrollable Draft Body & Attachments */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 md:px-8 md:py-7 linen-scroll">
              <div className="w-full max-w-[840px] mx-auto flex flex-col gap-6">
              {activeDraftPreviewHtml ? (
                <EmailBodyRenderer
                  emailId={activeDraft.id}
                  subject={activeDraft.subject}
                  paragraphs={
                    activeDraft.body
                      ? activeDraft.body
                          .split(/\r?\n/)
                          .map((l) => l.trim())
                          .filter(Boolean)
                      : []
                  }
                  bodyHtml={activeDraftPreviewHtml}
                />
              ) : activeDraft.body.trim() ? (
                <div className="w-full font-body text-body-lg text-light-on-surface leading-relaxed whitespace-pre-wrap">
                  {activeDraft.body}
                </div>
              ) : (
                <p className="font-body text-body-md text-light-on-surface-variant italic">
                  （暂无正文内容，点击右上角「继续编辑」开始撰写）
                </p>
              )}

              {activeDraft.attachments.length > 0 && (
                <div className="pt-5 border-t border-light-outline-variant/25 flex flex-col gap-2.5">
                  <div className="flex items-center gap-2 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                    <span>附件</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeDraft.attachments.length} 个</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    {activeDraft.attachments.map((att, idx) => (
                      <div
                        key={att.id || `${att.name}-${idx}`}
                        className="inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-low/80 border border-light-outline-variant/25 text-light-on-surface"
                      >
                        <span
                          className="material-symbols-outlined text-title-lg text-light-primary shrink-0"
                          aria-hidden="true"
                        >
                          description
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-label text-label-md text-light-on-surface truncate max-w-[260px]">
                            {att.name}
                          </span>
                          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                            {att.size}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </div>
          </>
        )}
      </article>
      </div>

      {/* Mobile Floating Compose FAB (< md list view only) */}
      {!mobileDetailOpen && !mobileNavOpen && !mobileSearchOpen && !isSearching && (
        <button
          type="button"
          onClick={onNewCompose}
          aria-label="写信"
          title="写信"
          className="md:hidden fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-30 w-13 h-13 rounded-full bg-light-primary text-light-on-primary shadow-[0_8px_24px_-4px_rgba(144,63,0,0.42)] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
        >
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
            edit_square
          </span>
        </button>
      )}
    </main>
  );
};
