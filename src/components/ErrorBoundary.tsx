import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message || error.name
        : typeof error === 'string'
        ? error
        : '页面渲染出现未知异常';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown) {
    console.error('[LinenMail ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#FAF6F0] text-[#2B241E] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#FFFDF9] border border-[#E8DED1] shadow-sm p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#2B241E]">
              素笺 LinenMail 遇到了一点问题
            </h1>
            <p className="text-sm text-[#6E6258] leading-relaxed">
              界面在加载时发生异常，您的本地邮件数据安全无损。请点击下方按钮重新载入界面。
            </p>
            {this.state.errorMessage && (
              <div className="rounded-xl bg-[#F5EFE6] px-3 py-2 text-xs text-[#7B4A1E] break-all font-mono">
                {this.state.errorMessage}
              </div>
            )}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-[#8B4A12] text-white text-sm font-medium hover:bg-[#733D0E] transition-colors cursor-pointer"
              >
                重新载入
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="px-4 py-2 rounded-xl border border-[#DDD2C4] text-[#5B4F45] text-sm font-medium hover:bg-[#F5EFE6] transition-colors cursor-pointer"
              >
                尝试恢复
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
