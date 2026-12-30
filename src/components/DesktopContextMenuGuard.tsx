import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isSafeExternalUrl } from '../services/mailService';
import { isMobileUserAgent } from '../utils/mobileSync';

export interface DesktopContextMenuGuardProps {
  /**
   * When true (e.g. for the bottom-right ToastOverlayApp window),
   * silently blocks default WebView context menus without showing custom menus.
   */
  silentOnly?: boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'image',
  'hidden',
]);

type EditableContext =
  | {
      kind: 'input';
      element: HTMLInputElement | HTMLTextAreaElement;
      canCut: boolean;
      canCopy: boolean;
      canPaste: boolean;
      canSelectAll: boolean;
    }
  | {
      kind: 'contenteditable';
      host: HTMLElement;
      savedRange: Range | null;
      canCut: boolean;
      canCopy: boolean;
      canPaste: boolean;
      canSelectAll: boolean;
    };

type ContextMenuState =
  | {
      mode: 'editable';
      x: number;
      y: number;
      editable: EditableContext;
    }
  | {
      mode: 'readonly';
      x: number;
      y: number;
      selectedText: string;
      linkHref: string | null;
      canOpenInBrowser: boolean;
    };

function isTouchOrMobileEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  if (isMobileUserAgent()) return true;
  try {
    if (window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch {
    // Ignore matchMedia failures in non-standard environments
  }
  return false;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|Macintosh|MacIntel/i.test(navigator.platform || navigator.userAgent);
}

function getElementFromEventTarget(target: EventTarget | null): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

function findEditableContext(targetEl: HTMLElement | null): EditableContext | null {
  if (!targetEl) return null;

  const inputOrTextarea = targetEl.closest('input, textarea');
  if (inputOrTextarea instanceof HTMLTextAreaElement) {
    const isLocked = inputOrTextarea.disabled || inputOrTextarea.readOnly;
    const hasSelection =
      typeof inputOrTextarea.selectionStart === 'number' &&
      typeof inputOrTextarea.selectionEnd === 'number'
        ? inputOrTextarea.selectionEnd > inputOrTextarea.selectionStart
        : (window.getSelection()?.toString() ?? '').length > 0;
    return {
      kind: 'input',
      element: inputOrTextarea,
      canCut: !isLocked && hasSelection,
      canCopy: hasSelection,
      canPaste: !isLocked,
      canSelectAll: inputOrTextarea.value.length > 0,
    };
  }

  if (inputOrTextarea instanceof HTMLInputElement) {
    const inputType = (inputOrTextarea.type || 'text').toLowerCase();
    if (!NON_TEXT_INPUT_TYPES.has(inputType)) {
      const isLocked = inputOrTextarea.disabled || inputOrTextarea.readOnly;
      const isPassword = inputType === 'password';
      const hasSelection =
        typeof inputOrTextarea.selectionStart === 'number' &&
        typeof inputOrTextarea.selectionEnd === 'number'
          ? inputOrTextarea.selectionEnd > inputOrTextarea.selectionStart
          : (window.getSelection()?.toString() ?? '').length > 0;
      return {
        kind: 'input',
        element: inputOrTextarea,
        canCut: !isPassword && !isLocked && hasSelection,
        canCopy: !isPassword && hasSelection,
        canPaste: !isLocked,
        canSelectAll: inputOrTextarea.value.length > 0,
      };
    }
  }

  if (targetEl.isContentEditable) {
    let host: HTMLElement = targetEl;
    while (host.parentElement?.isContentEditable) {
      host = host.parentElement;
    }

    const selection = window.getSelection();
    let savedRange: Range | null = null;
    if (selection && selection.rangeCount > 0) {
      const candidate = selection.getRangeAt(0);
      if (host.contains(candidate.commonAncestorContainer)) {
        savedRange = candidate.cloneRange();
      }
    }

    const selectedText = selection?.toString() ?? '';
    const hasSelection = selectedText.length > 0;
    const isLocked =
      host.getAttribute('aria-readonly') === 'true' ||
      host.getAttribute('aria-disabled') === 'true';
    const hasContent =
      (host.textContent ?? '').length > 0 ||
      host.querySelector('img, hr, table, br') !== null;

    return {
      kind: 'contenteditable',
      host,
      savedRange,
      canCut: !isLocked && hasSelection,
      canCopy: hasSelection,
      canPaste: !isLocked,
      canSelectAll: hasContent,
    };
  }

  return null;
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  caretStart: number,
  caretEnd: number = caretStart
): void {
  const prototype =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.focus();
  try {
    el.setSelectionRange(caretStart, caretEnd);
  } catch {
    // Ignore for input types that do not support selection ranges
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function copyTextToClipboard(
  text: string,
  allowExecCommandOnCurrentSelection = false
): Promise<boolean> {
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallbacks
    }
  }

  if (allowExecCommandOnCurrentSelection) {
    try {
      if (document.execCommand('copy')) {
        return true;
      }
    } catch {
      // Fall through to hidden textarea fallback
    }
  }

  try {
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', 'true');
    temp.style.position = 'fixed';
    temp.style.left = '-9999px';
    temp.style.top = '-9999px';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(temp);
    return copied;
  } catch {
    return false;
  }
}

function openValidatedExternalUrl(rawHref: string): void {
  if (!isSafeExternalUrl(rawHref)) return;
  try {
    const parsed = new URL(rawHref);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    const anchor = document.createElement('a');
    anchor.href = parsed.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Ignore malformed URLs
  }
}

function restoreContentEditableSelection(host: HTMLElement, savedRange: Range | null): void {
  host.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const isAlreadyInside =
    sel.rangeCount > 0 && host.contains(sel.getRangeAt(0).commonAncestorContainer);
  if (isAlreadyInside) return;

  if (savedRange && host.contains(savedRange.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(savedRange);
    return;
  }

  const range = document.createRange();
  range.selectNodeContents(host);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export const DesktopContextMenuGuard: React.FC<DesktopContextMenuGuardProps> = ({
  silentOnly = false,
}) => {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [clampedPos, setClampedPos] = useState<{ x: number; y: number } | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isMac = isMacPlatform();
  const modLabel = isMac ? '⌘' : 'Ctrl+';

  const showPasteFallbackHint = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setPasteHint(`请按 ${modLabel}V 粘贴`);
    toastTimerRef.current = window.setTimeout(() => {
      setPasteHint(null);
      toastTimerRef.current = null;
    }, 2000);
  }, [modLabel]);

  const closeMenu = useCallback(() => {
    setMenu(null);
    setClampedPos(null);
  }, []);

  // Cleanup paste fallback timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Global bubbling-phase contextmenu router + production desktop shortcut guard
  useEffect(() => {
    if (isTouchOrMobileEnvironment()) return;

    const handleContextMenu = (e: MouseEvent) => {
      // 1. Respect existing business context menus (e.g. MailFolderStrip, MainInboxView)
      if (e.defaultPrevented) {
        setMenu(null);
        return;
      }

      // 2. Re-check mobile/touch environment defensively
      if (isTouchOrMobileEnvironment()) return;

      // 3. Always suppress WebView default menu on desktop
      e.preventDefault();

      // ToastOverlayApp or clicks inside our own context menu stay silent
      if (silentOnly) {
        setMenu(null);
        return;
      }

      const targetEl = getElementFromEventTarget(e.target);
      if (targetEl && menuRef.current?.contains(targetEl)) {
        return;
      }

      // 4. Editable input / textarea / contentEditable area
      const editable = findEditableContext(targetEl);
      if (editable) {
        setClampedPos({ x: e.clientX, y: e.clientY });
        setMenu({
          mode: 'editable',
          x: e.clientX,
          y: e.clientY,
          editable,
        });
        return;
      }

      // 5. Read-only text selection or valid <a href> link
      const selectedText = window.getSelection()?.toString() ?? '';
      const hasSelectedText = selectedText.trim().length > 0;
      const anchor = targetEl?.closest('a[href]') as HTMLAnchorElement | null;
      const rawHref = anchor?.getAttribute('href')?.trim() ?? '';

      let linkHref: string | null = null;
      let canOpenInBrowser = false;
      if (rawHref && isSafeExternalUrl(rawHref)) {
        try {
          const parsed = new URL(rawHref);
          linkHref = parsed.href;
          canOpenInBrowser = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          linkHref = null;
          canOpenInBrowser = false;
        }
      }

      if (hasSelectedText || linkHref) {
        setClampedPos({ x: e.clientX, y: e.clientY });
        setMenu({
          mode: 'readonly',
          x: e.clientX,
          y: e.clientY,
          selectedText,
          linkHref,
          canOpenInBrowser,
        });
        return;
      }

      // 6. Blank areas, buttons, headers, settings: silently intercepted
      setMenu(null);
      setClampedPos(null);
    };

    // High-risk browser shortcut guard (production desktop only; dev keeps F5/Ctrl+R/F12)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (import.meta.env.DEV) return;
      if (isTouchOrMobileEnvironment()) return;

      const key = e.key;
      const lowerKey = key.toLowerCase();
      const hasPrimaryMod = e.ctrlKey || e.metaKey;

      const shouldBlock =
        key === 'F5' ||
        key === 'F7' ||
        (hasPrimaryMod && !e.altKey && (lowerKey === 'r' || lowerKey === 'p' || lowerKey === 's' || lowerKey === 'u')) ||
        (e.altKey && !hasPrimaryMod && (key === 'ArrowLeft' || key === 'ArrowRight'));

      if (shouldBlock) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu, false);
    document.addEventListener('keydown', handleKeyDown, false);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, false);
      document.removeEventListener('keydown', handleKeyDown, false);
    };
  }, [silentOnly]);

  // Dismiss open context menu on outside click, Escape, scroll, resize, or window blur
  useEffect(() => {
    if (!menu) return;

    const handleMouseDown = (e: MouseEvent) => {
      const targetEl = getElementFromEventTarget(e.target);
      if (targetEl && menuRef.current?.contains(targetEl)) return;
      closeMenu();
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenu();
      }
    };

    const handleScroll = (e: Event) => {
      const targetEl = getElementFromEventTarget(e.target);
      if (targetEl && menuRef.current?.contains(targetEl)) return;
      closeMenu();
    };

    const handleViewportChange = () => {
      closeMenu();
    };

    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('keydown', handleEscape, false);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('blur', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('keydown', handleEscape, false);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('blur', handleViewportChange);
    };
  }, [menu, closeMenu]);

  // Viewport edge overflow clamping after render measurement
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxX = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxY = Math.max(margin, window.innerHeight - rect.height - margin);
    const nextX = Math.min(Math.max(margin, menu.x), maxX);
    const nextY = Math.min(Math.max(margin, menu.y), maxY);
    setClampedPos((prev) =>
      prev && prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }
    );
  }, [menu]);

  const preventFocusSteal = useCallback((ev: React.MouseEvent<HTMLButtonElement>) => {
    ev.preventDefault();
  }, []);

  const handleCut = useCallback(async () => {
    if (!menu || menu.mode !== 'editable') return;
    const editable = menu.editable;
    closeMenu();
    if (!editable.canCut) return;

    if (editable.kind === 'input') {
      const el = editable.element;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && end > start) {
        const selected = el.value.slice(start, end);
        await copyTextToClipboard(selected, true);
        const nextValue = el.value.slice(0, start) + el.value.slice(end);
        setNativeInputValue(el, nextValue, start, start);
      } else {
        el.focus();
        try {
          document.execCommand('cut');
        } catch {
          // Ignore unsupported cut fallback
        }
      }
      return;
    }

    restoreContentEditableSelection(editable.host, editable.savedRange);
    const selectedText = window.getSelection()?.toString() ?? '';
    if (!selectedText) return;
    await copyTextToClipboard(selectedText, true);
    restoreContentEditableSelection(editable.host, editable.savedRange);
    try {
      document.execCommand('delete');
    } catch {
      // Ignore if delete command is blocked
    }
  }, [menu, closeMenu]);

  const handleCopy = useCallback(async () => {
    if (!menu) return;
    const snapshot = menu;
    closeMenu();

    if (snapshot.mode === 'readonly') {
      if (snapshot.selectedText) {
        await copyTextToClipboard(snapshot.selectedText, true);
      }
      return;
    }

    const editable = snapshot.editable;
    if (!editable.canCopy) return;

    if (editable.kind === 'input') {
      const el = editable.element;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && end > start) {
        await copyTextToClipboard(el.value.slice(start, end), true);
      } else {
        const fallbackSel = window.getSelection()?.toString() ?? '';
        if (fallbackSel) {
          await copyTextToClipboard(fallbackSel, true);
        }
      }
      return;
    }

    restoreContentEditableSelection(editable.host, editable.savedRange);
    const selectedText = window.getSelection()?.toString() ?? '';
    if (selectedText) {
      await copyTextToClipboard(selectedText, true);
    }
  }, [menu, closeMenu]);

  const handlePaste = useCallback(async () => {
    if (!menu || menu.mode !== 'editable') return;
    const editable = menu.editable;
    closeMenu();
    if (!editable.canPaste) return;

    let clipboardText: string | null = null;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        clipboardText = await navigator.clipboard.readText();
      } catch {
        clipboardText = null;
      }
    }

    if (editable.kind === 'input') {
      const el = editable.element;
      if (clipboardText !== null) {
        if (clipboardText.length === 0) return;
        const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
        const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
        const nextValue = el.value.slice(0, start) + clipboardText + el.value.slice(end);
        const nextCaret = start + clipboardText.length;
        setNativeInputValue(el, nextValue, nextCaret, nextCaret);
        return;
      }

      el.focus();
      let pasted = false;
      try {
        pasted = document.execCommand('paste');
      } catch {
        pasted = false;
      }
      if (!pasted) {
        showPasteFallbackHint();
      }
      return;
    }

    restoreContentEditableSelection(editable.host, editable.savedRange);
    if (clipboardText !== null) {
      if (clipboardText.length === 0) return;
      try {
        const inserted = document.execCommand('insertText', false, clipboardText);
        if (inserted) return;
      } catch {
        // Fall through to execCommand('paste') fallback
      }
    }

    let pasted = false;
    try {
      pasted = document.execCommand('paste');
    } catch {
      pasted = false;
    }
    if (!pasted) {
      showPasteFallbackHint();
    }
  }, [menu, closeMenu, showPasteFallbackHint]);

  const handleSelectAll = useCallback(() => {
    if (!menu || menu.mode !== 'editable') return;
    const editable = menu.editable;
    closeMenu();
    if (!editable.canSelectAll) return;

    if (editable.kind === 'input') {
      editable.element.focus();
      editable.element.select();
      return;
    }

    editable.host.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(editable.host);
    sel.removeAllRanges();
    sel.addRange(range);
  }, [menu, closeMenu]);

  const handleCopyLink = useCallback(async () => {
    if (!menu || menu.mode !== 'readonly' || !menu.linkHref) return;
    const href = menu.linkHref;
    closeMenu();
    await copyTextToClipboard(href, false);
  }, [menu, closeMenu]);

  const handleOpenLink = useCallback(() => {
    if (!menu || menu.mode !== 'readonly' || !menu.linkHref || !menu.canOpenInBrowser) return;
    const href = menu.linkHref;
    closeMenu();
    openValidatedExternalUrl(href);
  }, [menu, closeMenu]);

  if (typeof document === 'undefined' || (!menu && !pasteHint)) {
    return null;
  }

  return createPortal(
    <>
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menu.mode === 'editable' ? '文本编辑菜单' : '内容快捷操作菜单'}
          style={{
            left: clampedPos ? clampedPos.x : menu.x,
            top: clampedPos ? clampedPos.y : menu.y,
          }}
          className="fixed z-[70] min-w-[192px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/35 p-1.5 shadow-[0_14px_36px_-8px_rgba(35,25,20,0.22)] flex flex-col gap-0.5 select-none"
        >
          {menu.mode === 'editable' ? (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={!menu.editable.canCut}
                onMouseDown={preventFocusSteal}
                onClick={() => void handleCut()}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <span
                  className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  content_cut
                </span>
                <span className="flex-1">剪切</span>
                <span className="ml-4 font-mono text-[11px] text-light-on-surface-variant/75">
                  {modLabel}X
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!menu.editable.canCopy}
                onMouseDown={preventFocusSteal}
                onClick={() => void handleCopy()}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <span
                  className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  content_copy
                </span>
                <span className="flex-1">复制</span>
                <span className="ml-4 font-mono text-[11px] text-light-on-surface-variant/75">
                  {modLabel}C
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!menu.editable.canPaste}
                onMouseDown={preventFocusSteal}
                onClick={() => void handlePaste()}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <span
                  className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  content_paste
                </span>
                <span className="flex-1">粘贴</span>
                <span className="ml-4 font-mono text-[11px] text-light-on-surface-variant/75">
                  {modLabel}V
                </span>
              </button>

              <div className="my-1 border-t border-light-outline-variant/20" role="separator" />

              <button
                type="button"
                role="menuitem"
                disabled={!menu.editable.canSelectAll}
                onMouseDown={preventFocusSteal}
                onClick={handleSelectAll}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <span
                  className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  select_all
                </span>
                <span className="flex-1">全选</span>
                <span className="ml-4 font-mono text-[11px] text-light-on-surface-variant/75">
                  {modLabel}A
                </span>
              </button>
            </>
          ) : (
            <>
              {menu.selectedText.trim().length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  onMouseDown={preventFocusSteal}
                  onClick={() => void handleCopy()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                >
                  <span
                    className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                    aria-hidden="true"
                  >
                    content_copy
                  </span>
                  <span className="flex-1">复制</span>
                  <span className="ml-4 font-mono text-[11px] text-light-on-surface-variant/75">
                    {modLabel}C
                  </span>
                </button>
              )}

              {menu.selectedText.trim().length > 0 && menu.linkHref && (
                <div className="my-1 border-t border-light-outline-variant/20" role="separator" />
              )}

              {menu.linkHref && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={preventFocusSteal}
                    onClick={() => void handleCopyLink()}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                  >
                    <span
                      className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                      aria-hidden="true"
                    >
                      link
                    </span>
                    <span className="flex-1">复制链接地址</span>
                  </button>

                  {menu.canOpenInBrowser && (
                    <button
                      type="button"
                      role="menuitem"
                      onMouseDown={preventFocusSteal}
                      onClick={handleOpenLink}
                      className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors text-left cursor-pointer"
                    >
                      <span
                        className="material-symbols-outlined text-[17px] text-light-on-surface-variant"
                        aria-hidden="true"
                      >
                        open_in_new
                      </span>
                      <span className="flex-1">在浏览器中打开</span>
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {pasteHint && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[75] px-3.5 py-2 rounded-xl bg-light-on-surface text-light-surface-container-lowest font-label text-label-sm shadow-[0_10px_28px_-6px_rgba(35,25,20,0.32)] pointer-events-none select-none"
        >
          {pasteHint}
        </div>
      )}
    </>,
    document.body
  );
};
