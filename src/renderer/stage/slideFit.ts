/**
 * 实测幻灯片 Markdown 内容是否超出逻辑画布，并计算有限度缩放比例。
 * 只测量内容本身（不含自由标注元素），用于预览、放映与导出共用同一套适配规则。
 */
import {
  computeOverflowFit,
  NO_OVERFLOW_FIT,
  type OverflowFit,
} from '@/core/layout/overflow';

export function measureSlideOverflow(
  contentEl: HTMLElement,
  frozen: boolean,
): OverflowFit {
  const availableW = contentEl.clientWidth;
  const availableH = contentEl.clientHeight;
  if (availableW <= 0 || availableH <= 0) return NO_OVERFLOW_FIT;

  let contentW = Math.max(availableW, contentEl.scrollWidth);
  let contentH = Math.max(availableH, contentEl.scrollHeight);

  if (frozen) {
    // 冻结页的块是绝对定位，用布局偏移（不受外层 transform 缩放影响）测量边界
    const hosts = new Set<HTMLElement>();
    contentEl.querySelectorAll<HTMLElement>('[data-block-id]').forEach((blockEl) => {
      if (blockEl.closest('.block-hidden')) return;
      const host = blockEl.closest<HTMLElement>('.frozen-block') ?? blockEl;
      hosts.add(host);
    });
    let maxRight = 0;
    let maxBottom = 0;
    hosts.forEach((host) => {
      const left = host.offsetLeft;
      const top = host.offsetTop;
      maxRight = Math.max(maxRight, left + host.offsetWidth);
      maxBottom = Math.max(maxBottom, top + host.offsetHeight);
    });
    contentW = Math.max(contentW, maxRight);
    contentH = Math.max(contentH, maxBottom);
  }

  return computeOverflowFit(availableW, availableH, contentW, contentH);
}
