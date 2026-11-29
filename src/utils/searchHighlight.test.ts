import assert from 'node:assert/strict';
import { INITIAL_EMAILS } from '../data/initialData';
import { mailService } from '../services/mailService';
import { EmailItem } from '../types/mail';
import {
  evaluateEmailSearchMatch,
  extractBodyContextSnippet,
  splitTextByHighlightTerms,
  stripHtmlToSearchText,
  tokenizeSearchQuery,
} from './searchHighlight';

function makeEmail(overrides: Partial<EmailItem> = {}): EmailItem {
  return {
    id: 'mail-test-1',
    sender: '林晨曦',
    email: 'lin.chenxi@atelier.cn',
    avatarImg: null,
    initials: '林',
    subject: 'Q4 设计系统规范确认',
    preview: '昨晚已经整理好排版规范...',
    time: '10:24',
    fullTime: '今天 10:24',
    unread: true,
    starred: false,
    folder: 'inbox',
    tag: '设计评审',
    attachment: { name: 'Linen_Typography_Spec_v2.pdf', size: '2.4 MB' },
    paragraphs: [
      '明远，早安：',
      '正文阅读栏宽统一限制在 64ch 以内，列表项改用浅杏色 tonal hover 反馈，并开启等宽数字对齐。',
      '如果下午三点前没有补充意见，我们就同步给前端团队上线。',
    ],
    signoff: '祝好，晨曦',
    ...overrides,
  };
}

// 1. Tokenization deduplicates case-insensitively and splits whitespace
assert.deepEqual(tokenizeSearchQuery('  64ch   Tonal  64CH  '), ['64ch', 'Tonal']);
assert.deepEqual(tokenizeSearchQuery('   '), []);

// 2. Full-text body match finds terms that only appear deep in paragraphs (not in subject/preview)
{
  const mail = makeEmail();
  const match = evaluateEmailSearchMatch(mail, '64ch');
  assert.ok(match, 'should match keyword present only in body paragraph');
  assert.deepEqual(match.matchedFields, ['body']);
  assert.ok(match.bodySnippet && match.bodySnippet.includes('64ch'), 'should produce body snippet containing match');
  assert.equal(match.hitCount, 1);
}

// 3. Multi-keyword AND matching works across subject + body + attachment
{
  const mail = makeEmail();
  const match = evaluateEmailSearchMatch(mail, 'Q4 tonal Typography');
  assert.ok(match, 'should match when tokens span subject, body, and attachment');
  assert.ok(match.matchedFields.includes('subject'));
  assert.ok(match.matchedFields.includes('body'));
  assert.ok(match.matchedFields.includes('attachment'));
  assert.equal(match.matchedAttachmentName, 'Linen_Typography_Spec_v2.pdf');

  const miss = evaluateEmailSearchMatch(mail, 'Q4 不存在的关键词');
  assert.equal(miss, null, 'AND semantics should reject when any token is absent');
}

// 4. HTML stripping extracts readable text and ignores markup tags / styles / scripts
{
  const html =
    '<style>.box { color: red; }</style><div class="wrapper"><p>本地 <strong>SQLite</strong> 全文检索已就绪。</p><script>var secretToken = 1;</script></div>';
  const stripped = stripHtmlToSearchText(html);
  assert.equal(stripped, '本地 SQLite 全文检索已就绪。');

  const htmlMail = makeEmail({
    paragraphs: [],
    preview: '摘要内容',
    signoff: '',
    bodyHtml: html,
  });
  const tagMiss = evaluateEmailSearchMatch(htmlMail, 'wrapper');
  assert.equal(tagMiss, null, 'should not match HTML class/tag names');

  const styleMiss = evaluateEmailSearchMatch(htmlMail, 'color');
  assert.equal(styleMiss, null, 'should not match CSS inside <style>');

  const hit = evaluateEmailSearchMatch(htmlMail, 'sqlite');
  assert.ok(hit, 'should match case-insensitively inside HTML body text');
  assert.ok(hit.bodySnippet?.includes('SQLite'));
}

// 5. Context snippet centers around hit with ellipsis for long text
{
  const longText = `${'前面有很多铺垫内容用于测试长正文窗口裁剪效果。'.repeat(4)}关键核心结论：冷启动耗时缩短 42%。${'后面还有补充说明与附录数据。'.repeat(4)}`;
  const snippet = extractBodyContextSnippet(longText, ['冷启动耗时'], 60);
  assert.ok(snippet);
  assert.ok(snippet.startsWith('…'), 'should prefix ellipsis when trimmed on left');
  assert.ok(snippet.endsWith('…'), 'should suffix ellipsis when trimmed on right');
  assert.ok(snippet.includes('冷启动耗时'), 'snippet must include matched term');
}

// 6. Highlight segmentation handles regex metacharacters and longest-token precedence
{
  const segments = splitTextByHighlightTerms('费用 $100 (v2) 与 C++64ch 对比', ['64', '64ch', 'C++', '$100', '(v2)']);
  const highlighted = segments.filter((s) => s.highlighted).map((s) => s.text);
  assert.deepEqual(highlighted, ['$100', '(v2)', 'C++', '64ch']);
}

// 7. mailService.searchEmails end-to-end verification (web fallback local full-text search)
async function runServiceTests() {
  // Body-only keyword "64ch" hits both inbox mail-1 (deep in paragraph 3) and sent mail-sent-1
  const res64 = await mailService.searchEmails('64ch', {
    fallbackEmails: INITIAL_EMAILS,
  });
  assert.equal(res64.source, 'memory');
  assert.equal(res64.total, 2);
  assert.deepEqual(
    res64.emails.map((e) => e.id),
    ['mail-1', 'mail-sent-1']
  );
  assert.ok(res64.matchesById['mail-1']?.bodySnippet?.includes('64ch'));

  // Body-only keyword "245ms" hits mail-2 (not in subject or preview)
  const res245 = await mailService.searchEmails('245ms', {
    fallbackEmails: INITIAL_EMAILS,
  });
  assert.equal(res245.total, 1);
  assert.equal(res245.emails[0].id, 'mail-2');
  assert.ok(res245.matchesById['mail-2']?.matchedFields.includes('body'));
  assert.ok(res245.matchesById['mail-2']?.bodySnippet?.includes('245ms'));

  // Account scoping excludes emails belonging to another account
  const scoped = await mailService.searchEmails('245ms', {
    accountId: 'acc-1',
    fallbackEmails: INITIAL_EMAILS,
  });
  assert.equal(scoped.total, 0);

  // Empty query returns empty result cleanly
  const empty = await mailService.searchEmails('   ', {
    fallbackEmails: INITIAL_EMAILS,
  });
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.terms, []);

  // 8. CSS preview & plain-text paragraph leakage (e.g. NetEase EDM `<style>.fix_media ...`) falls back to clean prose
  const { getCleanEmailPreview, getCleanEmailParagraphs, looksLikeCssOrHtmlText } = await import(
    './textClean'
  );
  assert.equal(
    looksLikeCssOrHtmlText('.fix_media, .netease_mail_readhtml .ntes-edm-desktop ...'),
    true
  );
  assert.equal(looksLikeCssOrHtmlText('您的网易邮箱已开启新设备安全提醒'), false);
  const cleanedPreview = getCleanEmailPreview({
    preview: '.fix_media, .netease_mail_readhtml .ntes-edm-desktop ...',
    paragraphs: ['.fix_media, .netease_mail_readhtml .ntes-edm-desktop { display: none; }'],
    bodyHtml:
      '<html><head><style type="text/css">.fix_media, .netease_mail_readhtml .ntes-edm-desktop > td { display: none; }</style></head><body><!-- comment --><div>尊敬的网易邮箱用户：您的账号已完成安全登录验证。</div></body></html>',
  });
  assert.equal(cleanedPreview, '尊敬的网易邮箱用户：您的账号已完成安全登录验证。');

  const dirtyNetEasePara =
    '.fix_media, .netease_mail_readhtml .ntes-edm-desktop { display: block !important; } .fix_media, .netease_mail_readhtml .ntes-edm-mobile { display: none !important; } .ms-outlook-html-content-root div.ntes-edm-mobile{ display: none !important; } 网易邮箱账号安全通知';
  const cleanedWithoutHtml = getCleanEmailParagraphs(
    [dirtyNetEasePara, '尊敬的网易邮箱用户：'],
    null,
    false
  );
  assert.deepEqual(cleanedWithoutHtml, ['网易邮箱账号安全通知', '尊敬的网易邮箱用户：']);

  console.log('All searchHighlight & mailService.searchEmails tests passed!');
}

void runServiceTests();

