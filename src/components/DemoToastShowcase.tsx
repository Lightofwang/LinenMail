import React from 'react';
import { FilterToastCard } from './FilterToastCard';
import { FilterToastItem } from '../types/mail';

interface ShowcaseEntry {
  caption: string;
  subcaption: string;
  item: FilterToastItem;
}

const SHOWCASE_TOASTS: ShowcaseEntry[] = [
  {
    caption: '素笺信封 · 赤陶朱印',
    subcaption: '全局默认新邮件提醒（未命中过滤规则）',
    item: {
      id: 'showcase-default-letterpress',
      emailId: 'mail-4',
      sender: '知白周刊',
      senderEmail: 'digest@zhibai.press',
      initials: '知',
      subject: '第 142 期：为什么优秀效率工具都在做减法',
      preview: '当界面不再用红点和弹窗争夺注意力，用户反而能更专注地完成每日收件整理…',
      timeLabel: '10:28',
      ruleId: null,
      ruleName: null,
      tag: null,
      folder: 'inbox',
      notifyColor: 'terracotta',
      notifyStyle: 'letterpress',
      hasAttachment: false,
      isPreview: true,
    },
  },
  {
    caption: '急件封条 · 朱砂急件',
    subcaption: '自动过滤规则专属样式 · 高优防挤出',
    item: {
      id: 'showcase-filter-urgent',
      emailId: 'mail-2',
      sender: '陈思远',
      senderEmail: 'siyuan.chen@nexuslab.io',
      initials: '陈',
      subject: '邮件同步引擎性能优化测试报告（冷启动缩短 42%）',
      preview: '本周我们对本地索引缓存和增量拉取策略做了一轮压测，冷启动首屏渲染缩短至 245ms…',
      timeLabel: '09:15',
      ruleId: 'flt-demo-1',
      ruleName: '核心研发急件',
      tag: '工程研发',
      folder: 'inbox',
      notifyColor: 'crimson',
      notifyStyle: 'urgent',
      hasAttachment: true,
      isPreview: true,
    },
  },
  {
    caption: '朱印请柬 · 靛青公函',
    subcaption: '自动过滤规则专属样式 · 仪式感蜡印徽章',
    item: {
      id: 'showcase-filter-wax-seal',
      emailId: 'mail-1',
      sender: '林晨曦',
      senderEmail: 'lin.chenxi@atelier.cn',
      initials: '林',
      subject: 'Q4 设计系统排版规范与暖色系组件库终稿确认',
      preview: '昨晚我们已经把 Q4 桌面端设计系统的排版尺度与暖白表面层级全部整理完毕…',
      timeLabel: '10:24',
      ruleId: 'flt-demo-2',
      ruleName: '设计终稿评审',
      tag: '设计评审',
      folder: 'inbox',
      notifyColor: 'cobalt',
      notifyStyle: 'wax-seal',
      hasAttachment: true,
      isPreview: true,
    },
  },
  {
    caption: '极简微笺 · 松烟青玉',
    subcaption: '自动过滤规则专属样式 · 轻量低打扰',
    item: {
      id: 'showcase-filter-minimal',
      emailId: 'mail-3',
      sender: '苏婉清',
      senderEmail: 'wanqing.su@monocle-studio.cn',
      initials: '苏',
      subject: '下周三品牌视觉工作坊议程与静物摄影参考',
      preview: '整理了几组偏暖色调纸张与自然光影的视觉参考，方便大家现场对齐审美方向…',
      timeLabel: '17:42',
      ruleId: 'flt-demo-3',
      ruleName: '品牌视觉工作坊',
      tag: '品牌合作',
      folder: 'inbox',
      notifyColor: 'jade',
      notifyStyle: 'minimal',
      hasAttachment: false,
      isPreview: true,
    },
  },
];

/**
 * Dev-only showcase canvas (`?demoView=toast-showcase`) for rendering all 4 real
 * `FilterToastCard` styles simultaneously in high-DPI screenshots.
 * Tree-shaken completely in production builds (`import.meta.env.DEV === false`).
 */
export const DemoToastShowcase: React.FC = () => {
  return (
    <div
      data-testid="demo-toast-showcase"
      className="min-h-[100dvh] w-full bg-light-surface flex flex-col items-center justify-center px-8 py-10"
    >
      <div className="w-full max-w-[920px] flex flex-col gap-7">
        <header className="flex flex-col gap-1.5 text-center">
          <p className="font-mono text-label-sm tracking-[0.14em] uppercase text-light-primary">
            LinenMail Desktop Toast System
          </p>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Windows 右下角新邮件提醒 · 四款纸感弹窗样式
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            全局默认新邮件样式与自动过滤规则「跟随默认 / 专属覆盖 / 静默免打扰」三态联动，不抢占输入焦点，点击直达信件。
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-7 items-start">
          {SHOWCASE_TOASTS.map((entry) => (
            <div key={entry.item.id} className="flex flex-col gap-2.5 items-center">
              <div className="w-full max-w-[400px] flex items-baseline justify-between gap-2 px-1">
                <span className="font-title text-title-sm text-light-on-surface">
                  {entry.caption}
                </span>
                <span className="font-body text-[12px] text-light-on-surface-variant">
                  {entry.subcaption}
                </span>
              </div>
              <div className="w-full max-w-[400px] pointer-events-none">
                <FilterToastCard
                  item={entry.item}
                  autoDismiss={false}
                  interactive={false}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
