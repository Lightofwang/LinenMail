import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emailBelongsToAccount,
  filterEmailsByAccount,
  filterImapFoldersByAccount,
  filterUnifiedDraftsByAccount,
  getAccountCompactLabel,
  getAccountInboxUnreadCount,
  getHeaderAccountContext,
  resolveComposeAccountId,
  resolveSelectedAccountId,
} from './accountScope';
import { ConnectedAccount, DraftItem, EmailItem, ImapFolderItem } from '../types/mail';

const ACCOUNTS: ConnectedAccount[] = [
  {
    id: 'acc-1',
    email: 'alice@qq.com',
    badgeChar: 'Q',
    description: 'QQ 邮箱',
    isDefault: true,
    provider: 'QQ 邮箱',
  },
  {
    id: 'acc-2',
    email: 'alice.work@gmail.com',
    badgeChar: 'G',
    description: 'Gmail',
    isDefault: false,
    provider: 'Gmail',
  },
];

const makeEmail = (overrides: Partial<EmailItem>): EmailItem => ({
  id: 'm-1',
  sender: 'Sender',
  email: 'sender@example.com',
  avatarImg: null,
  initials: 'S',
  subject: 'Subject',
  preview: 'Preview',
  time: '10:00',
  fullTime: '今天 10:00',
  unread: false,
  starred: false,
  folder: 'inbox',
  tag: '',
  attachment: null,
  paragraphs: ['Body'],
  signoff: '',
  ...overrides,
});

const IMAP_FOLDERS: ImapFolderItem[] = [
  {
    id: 'f-1',
    accountId: 'acc-1',
    accountEmail: 'alice@qq.com',
    rawName: 'Deleted Messages',
    displayName: '已删除',
    folderKey: 'imap:acc-1:Deleted Messages',
    delimiter: '/',
    kind: 'trash',
    lastUid: 10,
    emailCount: 1,
    unreadCount: 0,
  },
  {
    id: 'f-2',
    accountId: 'acc-1',
    accountEmail: 'alice@qq.com',
    rawName: 'Finance',
    displayName: '财务',
    folderKey: 'imap:acc-1:Finance',
    delimiter: '/',
    kind: 'custom',
    lastUid: 5,
    emailCount: 2,
    unreadCount: 1,
  },
  {
    id: 'f-3',
    accountId: 'acc-2',
    accountEmail: 'alice.work@gmail.com',
    rawName: 'Projects',
    displayName: '项目',
    folderKey: 'imap:acc-2:Projects',
    delimiter: '/',
    kind: 'custom',
    lastUid: 8,
    emailCount: 3,
    unreadCount: 0,
  },
];

test('emailBelongsToAccount handles all, specific account, and legacy null accountId', () => {
  const e1 = makeEmail({ id: 'm1', accountId: 'acc-1' });
  const e2 = makeEmail({ id: 'm2', accountId: 'acc-2' });
  const legacy = makeEmail({ id: 'm3', accountId: null });

  assert.equal(emailBelongsToAccount(e1, 'all', 'acc-1'), true);
  assert.equal(emailBelongsToAccount(e2, 'all', 'acc-1'), true);
  assert.equal(emailBelongsToAccount(legacy, 'all', 'acc-1'), true);

  assert.equal(emailBelongsToAccount(e1, 'acc-1', 'acc-1'), true);
  assert.equal(emailBelongsToAccount(e2, 'acc-1', 'acc-1'), false);
  assert.equal(emailBelongsToAccount(legacy, 'acc-1', 'acc-1'), true);

  assert.equal(emailBelongsToAccount(e2, 'acc-2', 'acc-1'), true);
  assert.equal(emailBelongsToAccount(e1, 'acc-2', 'acc-1'), false);
  assert.equal(emailBelongsToAccount(legacy, 'acc-2', 'acc-1'), false);
});

test('filterEmailsByAccount and getAccountInboxUnreadCount isolate accounts accurately', () => {
  const emails: EmailItem[] = [
    makeEmail({ id: 'm1', accountId: 'acc-1', unread: true, folder: 'inbox' }),
    makeEmail({ id: 'm2', accountId: 'acc-1', unread: true, folder: 'imap:acc-1:Deleted Messages' }),
    makeEmail({ id: 'm3', accountId: 'acc-1', unread: true, folder: 'inbox', archived: true }),
    makeEmail({ id: 'm4', accountId: 'acc-2', unread: true, folder: 'inbox' }),
    makeEmail({ id: 'm5', accountId: 'acc-2', unread: false, folder: 'inbox' }),
    makeEmail({ id: 'm6', accountId: null, unread: true, folder: 'inbox' }),
  ];

  assert.equal(filterEmailsByAccount(emails, 'acc-1', 'acc-1').length, 4);
  assert.equal(filterEmailsByAccount(emails, 'acc-2', 'acc-1').length, 2);

  assert.equal(getAccountInboxUnreadCount(emails, 'all', 'acc-1', IMAP_FOLDERS), 3);
  assert.equal(getAccountInboxUnreadCount(emails, 'acc-1', 'acc-1', IMAP_FOLDERS), 2);
  assert.equal(getAccountInboxUnreadCount(emails, 'acc-2', 'acc-1', IMAP_FOLDERS), 1);
});

test('filterImapFoldersByAccount scopes folders strictly to selected account', () => {
  assert.equal(filterImapFoldersByAccount(IMAP_FOLDERS, 'all').length, 3);
  assert.deepEqual(
    filterImapFoldersByAccount(IMAP_FOLDERS, 'acc-1').map((f) => f.id),
    ['f-1', 'f-2']
  );
  assert.deepEqual(
    filterImapFoldersByAccount(IMAP_FOLDERS, 'acc-2').map((f) => f.id),
    ['f-3']
  );
});

test('resolveSelectedAccountId falls back cleanly when account removed or single account', () => {
  assert.equal(resolveSelectedAccountId('acc-2', ACCOUNTS), 'acc-2');
  assert.equal(resolveSelectedAccountId('acc-missing', ACCOUNTS), 'all');
  assert.equal(resolveSelectedAccountId('acc-1', [ACCOUNTS[0]]), 'all');
  assert.equal(resolveSelectedAccountId(null, ACCOUNTS), 'all');
});

test('resolveComposeAccountId prioritizes preferred, then selected account, then default', () => {
  assert.equal(resolveComposeAccountId('all', ACCOUNTS), 'acc-1');
  assert.equal(resolveComposeAccountId('acc-2', ACCOUNTS), 'acc-2');
  assert.equal(resolveComposeAccountId('acc-2', ACCOUNTS, 'acc-1'), 'acc-1');
});

test('filterUnifiedDraftsByAccount keeps local drafts and scopes remote cloud drafts', () => {
  const drafts: DraftItem[] = [
    {
      id: 'd-local',
      recipients: [],
      cc: '',
      subject: 'Local Draft',
      body: '',
      attachments: [],
      updatedAt: '10:00',
      source: 'local',
    },
    {
      id: 'd-qq',
      recipients: [],
      cc: '',
      subject: 'QQ Cloud Draft',
      body: '',
      attachments: [],
      updatedAt: '10:05',
      source: 'remote',
      accountEmail: 'alice@qq.com',
    },
    {
      id: 'd-gmail',
      recipients: [],
      cc: '',
      subject: 'Gmail Cloud Draft',
      body: '',
      attachments: [],
      updatedAt: '10:10',
      source: 'remote',
      accountEmail: 'alice.work@gmail.com',
    },
  ];

  assert.deepEqual(
    filterUnifiedDraftsByAccount(drafts, 'acc-1', ACCOUNTS).map((d) => d.id),
    ['d-local', 'd-qq']
  );
  assert.deepEqual(
    filterUnifiedDraftsByAccount(drafts, 'acc-2', ACCOUNTS).map((d) => d.id),
    ['d-local', 'd-gmail']
  );
  assert.equal(filterUnifiedDraftsByAccount(drafts, 'all', ACCOUNTS).length, 3);
});

test('getAccountCompactLabel maps common domains cleanly', () => {
  assert.equal(getAccountCompactLabel(ACCOUNTS[0]), 'QQ 邮箱');
  assert.equal(getAccountCompactLabel(ACCOUNTS[1]), 'Gmail');
  assert.equal(
    getAccountCompactLabel({ email: 'me@atelier.cn', provider: 'IMAP', badgeChar: '工' }),
    'atelier.cn'
  );
});

test('getHeaderAccountContext resolves all mailboxes, specific account, and single account', () => {
  const allCtx = getHeaderAccountContext('all', ACCOUNTS);
  assert.equal(allCtx.mode, 'all');
  assert.equal(allCtx.label, '全部邮箱');
  assert.equal(allCtx.canSwitch, true);

  const acc2Ctx = getHeaderAccountContext('acc-2', ACCOUNTS);
  assert.equal(acc2Ctx.mode, 'account');
  assert.equal(acc2Ctx.label, 'alice.work@gmail.com');
  assert.equal(acc2Ctx.badgeChar, 'G');
  assert.equal(acc2Ctx.canSwitch, true);

  const singleCtx = getHeaderAccountContext('all', [ACCOUNTS[0]]);
  assert.equal(singleCtx.mode, 'account');
  assert.equal(singleCtx.label, 'alice@qq.com');
  assert.equal(singleCtx.badgeChar, 'Q');
  assert.equal(singleCtx.canSwitch, false);

  const emptyCtx = getHeaderAccountContext('all', []);
  assert.equal(emptyCtx.mode, 'none');
  assert.equal(emptyCtx.canSwitch, false);
});

