import {
  AccountItem,
  AccountSeed,
  ContactAttachmentItem,
  ContactItem,
  ContactSeed,
  ContactThreadItem,
  EmailItem,
  EmailSeed,
  FilterRuleItem,
  LabelItem,
  LlmProfileItem,
  LlmProfileSeed,
  MailAttachment,
  NotifyStyleOption,
  ProviderPreset
} from '../model/LinenModels';

export function buildSeedEmails(): EmailItem[] {
  const seeds: EmailSeed[] = [
    {
      id: 'mail-1',
      accountId: 'acc-1',
      sender: '林晨曦',
      emailAddress: 'lin.chenxi@atelier.cn',
      initials: '林',
      subject: 'Q4 设计系统排版规范与暖色系组件库终稿确认',
      preview: '昨晚我们已经把 Q4 桌面端设计系统的排版尺度与暖白表面层级全部整理完毕...',
      timeLabel: '10:24',
      fullTime: '今天 10:24',
      unread: true,
      starred: true,
      folder: 'inbox',
      tag: '设计评审',
      attachment: new MailAttachment('Linen_Typography_Spec_v2.pdf', '2.4 MB', 'application/pdf', true),
      paragraphs: [
        '明远，早安：',
        '昨晚我们已经把 Q4 桌面端设计系统的排版尺度与暖白表面层级全部整理完毕。这次重构的核心目标是降低长文阅读时的视觉疲劳，同时保留足够清晰的信息层级。',
        '以下几个关键调整想请你最后确认一下：正文阅读栏宽统一限制在 64ch 以内；列表项去掉了多余的边框分割线，改用浅杏色 tonal hover 反馈；所有数字时间与未读计数启用等宽数字对齐。',
        '如果今天下午三点前没有其他修改意见，我们就正式同步给前端团队推进上线。'
      ],
      signoff: '祝好，晨曦'
    },
    {
      id: 'mail-2',
      accountId: 'acc-2',
      sender: '陈思远',
      emailAddress: 'siyuan.chen@nexuslab.io',
      initials: '陈',
      subject: '邮件同步引擎性能优化测试报告（冷启动缩短 42%）',
      preview: '本周我们对本地索引缓存和增量拉取策略做了一轮压测，结果比预期更理想...',
      timeLabel: '09:15',
      fullTime: '今天 09:15',
      unread: true,
      starred: true,
      folder: 'inbox',
      tag: '工程研发',
      attachment: new MailAttachment('Sync_Benchmark_Nov.csv', '680 KB', 'text/csv', true),
      paragraphs: [
        '明远：',
        '本周我们对本地索引缓存和增量拉取策略做了一轮压测，冷启动首屏渲染时间从 420ms 缩短到了 245ms，内存占用降低了 28%。',
        '附件里附上了完整的对比数据，周末发布预演时我们可以一起过一遍关键指标。'
      ],
      signoff: '思远'
    },
    {
      id: 'mail-3',
      accountId: 'acc-2',
      sender: '苏婉清',
      emailAddress: 'wanqing.su@monocle-studio.cn',
      initials: '苏',
      subject: '下周三品牌视觉工作坊议程与静物摄影参考',
      preview: '整理了几组偏暖色调纸张与自然光影的视觉参考，方便大家现场对齐审美方向...',
      timeLabel: '昨天',
      fullTime: '昨天 17:42',
      unread: true,
      starred: true,
      folder: 'inbox',
      tag: '品牌合作',
      attachment: null,
      paragraphs: [
        'Hi 明远，',
        '下周三的工作坊我们预留了 90 分钟讨论春季刊的视觉基调。我提前筛选了几组暖白纸张与自然光影的摄影参考，整体希望保持克制、温和且有呼吸感的调性。',
        '如果你有特别偏好的版式案例，欢迎提前发给我一并放进演示文稿里。'
      ],
      signoff: '婉清'
    },
    {
      id: 'mail-4',
      accountId: 'acc-1',
      sender: '知白周刊',
      emailAddress: 'digest@zhibai.press',
      initials: '知',
      subject: '第 142 期：为什么优秀效率工具都在做减法',
      preview: '当界面不再用红点和弹窗争夺注意力，用户反而能更专注地完成每日收件整理...',
      timeLabel: '昨天',
      fullTime: '昨天 08:00',
      unread: true,
      starred: false,
      folder: 'inbox',
      tag: '精选订阅',
      attachment: null,
      paragraphs: [
        '本期导读：',
        '过去十年，生产力软件习惯用越来越多的侧边栏、徽章和折叠面板来展示“功能丰富”。然而真正高频使用的工具，往往只保留了最核心的一条处理动线。',
        '把复杂的配置藏在快捷键与命令面板之后，让日常主视图回归纸张般的平静，正在成为新一代桌面应用的设计共识。'
      ],
      signoff: '知白编辑部'
    },
    {
      id: 'mail-5',
      accountId: 'acc-1',
      sender: '飞书日历',
      emailAddress: 'calendar@feishu-notice.cn',
      initials: '飞',
      subject: '日程提醒：产品周会与设计走查（明早 10:00）',
      preview: '会议室：B 座 402 梧桐室 · 参会人：周明远、林晨曦、陈思远...',
      timeLabel: '11月24日',
      fullTime: '11月24日 16:30',
      unread: false,
      starred: false,
      folder: 'inbox',
      tag: '日程通知',
      attachment: null,
      paragraphs: [
        '日程详情提醒：',
        '主题：产品周会与设计走查',
        '时间：11月27日 10:00 - 11:00（B 座 402 梧桐室）',
        '议程：确认主收件箱交互细节、键盘快捷键方案及首版发布节奏。'
      ],
      signoff: '飞书日历自动通知'
    },
    {
      id: 'mail-6',
      accountId: 'acc-1',
      sender: '云栖账单',
      emailAddress: 'billing@cloud-nest.cn',
      initials: '云',
      subject: '2026 年 11 月个人工作区订阅发票已开具',
      preview: '本月账单金额 ¥68.00 已完成自动续费，电子发票 PDF 可直接下载保存...',
      timeLabel: '11月22日',
      fullTime: '11月22日 11:05',
      unread: false,
      starred: false,
      folder: 'inbox',
      tag: '财务票据',
      attachment: new MailAttachment('Invoice_2026_11.pdf', '312 KB', 'application/pdf', false),
      paragraphs: [
        '尊敬的周明远：',
        '您订阅的「个人专业版工作区」已完成 11 月份自动续费，实付金额 ¥68.00。',
        '对应的增值税电子普通发票已附在本邮件中，您也可以随时在账户中心查看历史账单。'
      ],
      signoff: '云栖账单团队'
    },
    {
      id: 'mail-sent-1',
      accountId: 'acc-1',
      sender: '我 → 林晨曦',
      emailAddress: 'lin.chenxi@atelier.cn',
      initials: '林',
      subject: '回复：桌面端阅读视图留白比例讨论',
      preview: '正文栏宽限制在 64ch 后长文阅读的沉浸感明显更好了，暖白纸面对比度也很舒适。',
      timeLabel: '11月23日',
      fullTime: '11月23日 19:10',
      unread: false,
      starred: false,
      folder: 'sent',
      tag: '设计评审',
      attachment: new MailAttachment('Q4_Color_Tokens_Audit.pdf', '1.1 MB', 'application/pdf', true),
      paragraphs: [
        '晨曦：',
        '正文栏宽限制在 64ch 后长文阅读的沉浸感明显更好了，暖白纸面与浅杏色 hover 的对比度非常柔和。',
        '附件是最新一轮色彩令牌走查记录，供前端对齐参考。'
      ],
      signoff: '祝好，明远',
      to: 'lin.chenxi@atelier.cn'
    },
    {
      id: 'mail-archive-1',
      accountId: 'acc-2',
      sender: '周子昂',
      emailAddress: 'ziang.zhou@junhe-law.cn',
      initials: '周',
      subject: '企业版软件授权协议终稿审阅反馈',
      preview: '第 4.2 条数据本地加密条款已按贵司要求完成修订，附件为签署版 PDF。',
      timeLabel: '11月21日',
      fullTime: '11月21日 14:20',
      unread: false,
      starred: false,
      folder: 'archive',
      tag: '品牌合作',
      attachment: new MailAttachment('Software_License_Agreement_Final.pdf', '940 KB', 'application/pdf', true),
      paragraphs: [
        '周总您好：',
        '第 4.2 条数据本地加密与零知识凭证保存条款已按贵司产品定位完成修订，请查阅附件终稿。',
        '若无其他补充意见，下周即可安排盖章归档。'
      ],
      signoff: '周子昂 律师'
    },
    {
      id: 'mail-trash-1',
      accountId: 'acc-1',
      sender: '云栖推广',
      emailAddress: 'promo@cloud-nest.cn',
      initials: '云',
      subject: '限时福利：工作区年度套餐立减 30%',
      preview: '活动仅剩 3 天，升级年度套餐可额外获得 50GB 附件空间...',
      timeLabel: '11月20日',
      fullTime: '11月20日 09:00',
      unread: false,
      starred: false,
      folder: 'trash',
      tag: '推广',
      attachment: null,
      paragraphs: [
        '尊敬的用户：',
        '限时福利活动仅剩 3 天，升级年度套餐可额外获得 50GB 附件空间。',
        '本邮件为系统推广邮件，已自动归入回收站。'
      ],
      signoff: '云栖推广'
    },
    {
      id: 'mail-junk-1',
      accountId: 'acc-2',
      sender: 'Noisy Ads',
      emailAddress: 'promo@noisy-ads.example',
      initials: 'N',
      subject: 'You have 1 unread promotion waiting',
      preview: 'Open now to claim your limited coupon before it expires...',
      timeLabel: '11月19日',
      fullTime: '11月19日 21:12',
      unread: true,
      starred: false,
      folder: 'junk',
      tag: '推广',
      attachment: null,
      paragraphs: [
        'Hello,',
        'Open now to claim your limited coupon before it expires.',
        'This message was classified as junk by the local filter engine.'
      ],
      signoff: 'Noisy Ads'
    }
  ];
  return seeds.map((seed: EmailSeed): EmailItem => new EmailItem(seed));
}

export function buildSeedContacts(): ContactItem[] {
  const seeds: ContactSeed[] = [
    {
      id: 'c-1',
      name: '林晨曦',
      role: '设计负责人 · Atelier Studio',
      emailAddress: 'lin.chenxi@atelier.cn',
      initials: '林',
      group: 'team',
      groupLabel: '团队协作',
      starred: true,
      lastActive: '今天 10:24',
      attachments: [
        new ContactAttachmentItem('Linen_Typography_Spec_v2.pdf', '2.4 MB', '今天 10:24', '对方发送', false),
        new ContactAttachmentItem('Q4_Color_Tokens_Audit.pdf', '1.1 MB', '11月23日', '我发送', false),
        new ContactAttachmentItem('Editorial_Grid_Reference.jpg', '3.8 MB', '11月19日', '对方发送', true)
      ],
      threads: [
        new ContactThreadItem('Q4 设计系统排版规范与暖色系组件库终稿确认', '今天 10:24', '昨晚我们已经把 Q4 桌面端设计系统的排版尺度与暖白表面层级全部整理完毕...', 'mail-1'),
        new ContactThreadItem('桌面端阅读视图留白比例讨论', '11月23日', '正文栏宽限制在 64ch 后长文阅读的沉浸感明显更好了。', 'mail-sent-1'),
        new ContactThreadItem('组件库视觉走查纪要', '11月12日', '附上了本次走查发现的 4 处圆角与间距微调建议。', 'mail-1')
      ]
    },
    {
      id: 'c-2',
      name: '陈思远',
      role: '系统架构师 · NexusLab',
      emailAddress: 'siyuan.chen@nexuslab.io',
      initials: '陈',
      group: 'team',
      groupLabel: '团队协作',
      starred: true,
      lastActive: '今天 09:15',
      attachments: [
        new ContactAttachmentItem('Sync_Benchmark_Nov.csv', '680 KB', '今天 09:15', '对方发送', false),
        new ContactAttachmentItem('IMAP_Cache_Architecture.pdf', '1.9 MB', '11月20日', '对方发送', false)
      ],
      threads: [
        new ContactThreadItem('邮件同步引擎性能优化测试报告（冷启动缩短 42%）', '今天 09:15', '本周我们对本地索引缓存和增量拉取策略做了一轮压测，结果比预期更理想...', 'mail-2'),
        new ContactThreadItem('IMAP 断线重连与本地索引策略', '11月20日', '弱网环境下会自动退避重试，不会阻塞主线程阅读。', 'mail-2')
      ]
    },
    {
      id: 'c-3',
      name: '苏婉清',
      role: '创意总监 · Monocle Studio',
      emailAddress: 'wanqing.su@monocle-studio.cn',
      initials: '苏',
      group: 'partner',
      groupLabel: '外部伙伴',
      starred: true,
      lastActive: '昨天 17:42',
      attachments: [
        new ContactAttachmentItem('Spring_Visual_Moodboard.pdf', '5.2 MB', '昨天 17:42', '对方发送', false),
        new ContactAttachmentItem('Paper_Texture_Samples.jpg', '4.1 MB', '11月15日', '对方发送', true)
      ],
      threads: [
        new ContactThreadItem('下周三品牌视觉工作坊议程与静物摄影参考', '昨天 17:42', '整理了几组偏暖色调纸张与自然光影的视觉参考...', 'mail-3')
      ]
    },
    {
      id: 'c-4',
      name: '周子昂',
      role: '法务顾问 · 君合事务所',
      emailAddress: 'ziang.zhou@junhe-law.cn',
      initials: '周',
      group: 'partner',
      groupLabel: '外部伙伴',
      starred: false,
      lastActive: '11月21日',
      attachments: [
        new ContactAttachmentItem('Software_License_Agreement_Final.pdf', '940 KB', '11月21日', '对方发送', false)
      ],
      threads: [
        new ContactThreadItem('企业版软件授权协议终稿审阅反馈', '11月21日', '第 4.2 条数据本地加密条款已按贵司要求完成修订。', 'mail-archive-1')
      ]
    },
    {
      id: 'c-5',
      name: '云栖账单中心',
      role: '财务与订阅服务',
      emailAddress: 'billing@cloud-nest.cn',
      initials: '云',
      group: 'partner',
      groupLabel: '外部伙伴',
      starred: false,
      lastActive: '11月22日',
      attachments: [
        new ContactAttachmentItem('Invoice_2026_11.pdf', '312 KB', '11月22日', '对方发送', false)
      ],
      threads: [
        new ContactThreadItem('2026 年 11 月个人工作区订阅发票已开具', '11月22日', '本月账单金额 ¥68.00 已完成自动续费。', 'mail-6')
      ]
    }
  ];
  return seeds.map((seed: ContactSeed): ContactItem => new ContactItem(seed));
}

export function buildSeedAccounts(): AccountItem[] {
  const seeds: AccountSeed[] = [
    {
      id: 'acc-1',
      emailAddress: 'zhou@linenmail.cn',
      badgeChar: '主',
      description: '主账户 · 实时推送同步中',
      isDefault: true,
      provider: 'LinenMail',
      imapHost: 'imap.linenmail.cn',
      imapPort: 993,
      smtpHost: 'smtp.linenmail.cn',
      smtpPort: 465
    },
    {
      id: 'acc-2',
      emailAddress: 'mingyuan.zhou@atelier.cn',
      badgeChar: '工',
      description: '工作邮箱 · IMAP/SMTP 已连接',
      isDefault: false,
      provider: '自定义 IMAP',
      imapHost: 'imap.atelier.cn',
      imapPort: 993,
      smtpHost: 'smtp.atelier.cn',
      smtpPort: 465
    }
  ];
  return seeds.map((seed: AccountSeed): AccountItem => new AccountItem(seed));
}

export function buildSeedLabels(): LabelItem[] {
  return [
    new LabelItem('lbl-1', '设计评审', 2, '#903F00'),
    new LabelItem('lbl-2', '工程研发', 1, '#006A61'),
    new LabelItem('lbl-3', '品牌合作', 2, '#7A4BB5'),
    new LabelItem('lbl-4', '财务票据', 1, '#C9770B'),
    new LabelItem('lbl-5', '精选订阅', 1, '#1F7A57')
  ];
}

export function buildSeedFilters(): FilterRuleItem[] {
  return [
    new FilterRuleItem(
      'flt-1',
      '核心研发急件',
      '发件人包含 "nexuslab.io" 或 主题包含 "性能"',
      '添加标签「工程研发」、星标重点标记、弹出专属「朱砂急件」提醒',
      14,
      true,
      'OR',
      '工程研发',
      true,
      'crimson',
      'urgent'
    ),
    new FilterRuleItem(
      'flt-2',
      '设计终稿评审',
      '发件人包含 "atelier.cn" 且包含附件',
      '添加标签「设计评审」',
      9,
      true,
      'AND',
      '设计评审',
      true,
      '',
      ''
    ),
    new FilterRuleItem(
      'flt-3',
      '周刊订阅静默归档',
      '发件人包含 "zhibai.press"',
      '添加标签「精选订阅」、静默免打扰',
      28,
      false,
      'OR',
      '精选订阅',
      false,
      '',
      ''
    )
  ];
}

export function buildSeedLlmProfiles(): LlmProfileItem[] {
  const seeds: LlmProfileSeed[] = [
    {
      id: 'llm-1',
      profileName: 'DeepSeek V3 · 个人工作区',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiFormat: 'openai',
      active: true
    },
    {
      id: 'llm-2',
      profileName: 'Claude Sonnet · Anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet-4-20250514',
      apiFormat: 'anthropic',
      active: false
    }
  ];
  return seeds.map((seed: LlmProfileSeed): LlmProfileItem => new LlmProfileItem(seed));
}

export function buildNotifyStyles(): NotifyStyleOption[] {
  return [
    new NotifyStyleOption('letterpress', '素笺信封', '暖杏纸底 · 柔光描边', '#B45309'),
    new NotifyStyleOption('urgent', '急件封条', '朱砂封条 · 高优先提醒', '#BA1A1A'),
    new NotifyStyleOption('wax-seal', '朱印请柬', '朱泥封印 · 礼遇感', '#96322A'),
    new NotifyStyleOption('minimal', '极简微笺', '无边框 · 低干扰', '#564338')
  ];
}

export function buildNotifyColors(): NotifyStyleOption[] {
  return [
    new NotifyStyleOption('terracotta', '陶土', '', '#B45309'),
    new NotifyStyleOption('crimson', '朱砂', '', '#BA1A1A'),
    new NotifyStyleOption('jade', '青瓷', '', '#0F7B6C'),
    new NotifyStyleOption('cobalt', '靛蓝', '', '#1B5FA8'),
    new NotifyStyleOption('amber', '琥珀', '', '#C9770B'),
    new NotifyStyleOption('obsidian', '墨石', '', '#3A2E28')
  ];
}

export function buildProviderPresets(): ProviderPreset[] {
  return [
    new ProviderPreset('qq', 'QQ 邮箱', 'imap.qq.com', 'smtp.qq.com', 465, '需在网页端开启 IMAP/SMTP 并生成 16 位授权码'),
    new ProviderPreset('163', '网易 163', 'imap.163.com', 'smtp.163.com', 465, '需开启 IMAP/SMTP 并使用客户端授权密码'),
    new ProviderPreset('gmail', 'Gmail', 'imap.gmail.com', 'smtp.gmail.com', 465, '需开启两步验证并生成应用专用密码'),
    new ProviderPreset('outlook', 'Outlook', 'outlook.office365.com', 'smtp.office365.com', 587, '587 端口自动启用 STARTTLS 加密'),
    new ProviderPreset('exmail', '腾讯企业邮', 'imap.exmail.qq.com', 'smtp.exmail.qq.com', 465, '企业管理员需开放客户端收发权限'),
    new ProviderPreset('custom', '自定义', '', '', 465, '填写任意标准 IMAP/SMTP 服务器地址')
  ];
}
