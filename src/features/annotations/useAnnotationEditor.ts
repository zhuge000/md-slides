import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildFrozenBoxes, isFloatableBlock, updateBlockBox } from '@/core/layout/blockBox';
import { cropToElementBox, FULL_CROP, getImageBaseBox, isFullCrop } from '@/core/layout/imageCrop';
import { t } from '@/i18n';
import type { ImageCrop, ImageElement, SlideElement, SlidePatch } from '@/core/model/types';
import { savePastedAsset } from '@/services/project';
import { useDeckStore } from '@/stores/deckStore';
import { createDefaultElement, type ElementToolKind } from './createElement';

export type ZOrderAction = 'front' | 'forward' | 'backward' | 'back';
export type RectLike = { x: number; y: number; w: number; h: number };

function elementRect(element: SlideElement): RectLike {
  if (element.type === 'arrow' || element.type === 'divider') {
    const x = Math.min(element.from[0], element.to[0]);
    const y = Math.min(element.from[1], element.to[1]);
    return {
      x,
      y,
      w: Math.abs(element.to[0] - element.from[0]),
      h: Math.abs(element.to[1] - element.from[1]),
    };
  }
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

function translateElement(element: SlideElement, dx: number, dy: number): SlideElement {
  if (element.type === 'arrow' || element.type === 'divider') {
    return {
      ...element,
      from: [Math.round(element.from[0] + dx), Math.round(element.from[1] + dy)],
      to: [Math.round(element.to[0] + dx), Math.round(element.to[1] + dy)],
    };
  }
  return { ...element, x: Math.round(element.x + dx), y: Math.round(element.y + dy) };
}

function centerRect(rect: RectLike, size: { w: number; h: number }): { x: number; y: number } {
  return {
    x: Math.round((size.w - rect.w) / 2),
    y: Math.round((size.h - rect.h) / 2),
  };
}

let idSeq = 0;
function nextElementId(prefix: string): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq}`;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function loadImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth || 480, height: image.naturalHeight || 360 });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      resolve({ width: 480, height: 360 });
      URL.revokeObjectURL(url);
    };
    image.src = url;
  });
}

/**
 * 标注元素编辑状态：在预览画布上选择、添加、修改、删除 layout 自由元素，
 * 修改通过 store.setSlidePatch 自动写回同名 layout.json。
 */
export function useAnnotationEditor() {
  const currentSlide = useDeckStore((state) => state.currentSlide);
  const layout = useDeckStore((state) => state.layout);
  const deck = useDeckStore((state) => state.deck);
  const project = useDeckStore((state) => state.project);
  const slideSize = useDeckStore((state) => state.slideSize);
  const layoutWritable = useDeckStore((state) => state.layoutWritable);
  const setSlidePatch = useDeckStore((state) => state.setSlidePatch);
  const beginLayoutGesture = useDeckStore((state) => state.beginLayoutGesture);
  const endLayoutGesture = useDeckStore((state) => state.endLayoutGesture);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [cropElementId, setCropElementId] = useState<string | null>(null);
  const [cropDraft, setCropDraft] = useState<ImageCrop>(FULL_CROP);
  const editable = project !== null && layoutWritable;

  const patch = layout.slides[String(currentSlide)];
  const elements = useMemo(() => patch?.elements ?? [], [patch]);
  const selectedId = selectedIds[0] ?? null;
  const selected =
    selectedIds.length === 1
      ? elements.find((element) => element.id === selectedIds[0]) ?? null
      : null;
  const currentBlockIds = useMemo(
    () => (deck.slides[currentSlide]?.blocks ?? []).map((block) => block.id),
    [deck, currentSlide],
  );

  useEffect(() => {
    setSelectedIds([]);
    setSelectedBlockId(null);
    setCropElementId(null);
    setCropDraft(FULL_CROP);
  }, [currentSlide]);

  useEffect(() => {
    setSelectedIds((previous) => {
      const filtered = previous.filter((id) =>
        elements.some((element) => element.id === id),
      );
      return filtered.length === previous.length ? previous : filtered;
    });
  }, [elements]);

  useEffect(() => {
    if (cropElementId && !elements.some((element) => element.id === cropElementId)) {
      setCropElementId(null);
      setCropDraft(FULL_CROP);
    }
  }, [cropElementId, elements]);

  useEffect(() => {
    if (selectedBlockId && !currentBlockIds.includes(selectedBlockId)) {
      setSelectedBlockId(null);
    }
  }, [currentBlockIds, selectedBlockId]);

  const selectElement = useCallback((id: string | null) => {
    setSelectedIds(id ? [id] : []);
    setCropElementId(null);
    setCropDraft(FULL_CROP);
    if (id !== null) setSelectedBlockId(null);
  }, []);

  const toggleElement = useCallback((id: string) => {
    setCropElementId(null);
    setCropDraft(FULL_CROP);
    setSelectedBlockId(null);
    setSelectedIds((previous) =>
      previous.includes(id)
        ? previous.filter((candidate) => candidate !== id)
        : [...previous, id],
    );
  }, []);

  const selectTableBlock = useCallback((blockId: string | null) => {
    setSelectedBlockId(blockId);
    setCropElementId(null);
    setCropDraft(FULL_CROP);
    if (blockId !== null) setSelectedIds([]);
  }, []);

  const commit = useCallback(
    (updater: (current: SlideElement[]) => SlideElement[]) => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return;
      const index = state.currentSlide;
      const existing = state.layout.slides[String(index)];
      const previous = existing?.elements ?? [];
      const nextElements = updater(previous);
      if (existing?.elements && nextElements === existing.elements) return;
      const base: SlidePatch = existing ? { ...existing } : { mode: 'frozen' };
      if (nextElements.length > 0) base.elements = nextElements;
      else delete base.elements;
      if (
        !base.elements &&
        !base.boxes &&
        !base.blockAnims &&
        !base.hiddenBlocks?.length &&
        !base.notes
      ) {
        setSlidePatch(index, undefined);
      } else {
        setSlidePatch(index, base);
      }
    },
    [setSlidePatch],
  );

  const addElement = useCallback(
    (kind: ElementToolKind) => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return;
      const existing = state.layout.slides[String(state.currentSlide)]?.elements ?? [];
      const element = createDefaultElement(
        kind,
        state.slideSize,
        existing,
        t('annotate.defaultText'),
      );
      commit((current) => [...current, element]);
      setSelectedIds([element.id]);
      setCropElementId(null);
    },
    [commit],
  );

  const updateElement = useCallback(
    (id: string, next: SlideElement) => {
      commit((current) => current.map((element) => (element.id === id ? next : element)));
    },
    [commit],
  );

  const updateSelected = useCallback(
    (updater: (element: SlideElement) => SlideElement) => {
      if (!selectedId || selectedIds.length !== 1) return;
      const state = useDeckStore.getState();
      const current = state.layout.slides[String(state.currentSlide)]?.elements ?? [];
      const target = current.find((element) => element.id === selectedId);
      if (!target) return;
      const next = updater(target);
      commit((list) => list.map((element) => (element.id === selectedId ? next : element)));
    },
    [commit, selectedId, selectedIds.length],
  );

  const deleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const state = useDeckStore.getState();
    if (!state.project || !state.layoutWritable) return;
    const index = state.currentSlide;
    const existing = state.layout.slides[String(index)];
    if (!existing) {
      setSelectedIds([]);
      return;
    }
    const selectedSet = new Set(selectedIds);
    const removed = (existing.elements ?? []).filter((element) =>
      selectedSet.has(element.id),
    );
    const nextElements = (existing.elements ?? []).filter(
      (element) => !selectedSet.has(element.id),
    );
    let nextHidden = existing.hiddenBlocks;
    const restoredSources = new Set(
      removed
        .filter((element) => element.type === 'image' && element.sourceBlockId)
        .map((element) => (element as ImageElement).sourceBlockId as string),
    );
    if (restoredSources.size > 0 && nextHidden) {
      const filtered = nextHidden.filter((id) => !restoredSources.has(id));
      nextHidden = filtered.length > 0 ? filtered : undefined;
    }
    const next: SlidePatch = { ...existing };
    if (nextElements.length > 0) next.elements = nextElements;
    else delete next.elements;
    if (nextHidden && nextHidden.length > 0) next.hiddenBlocks = nextHidden;
    else delete next.hiddenBlocks;
    if (!next.elements && !next.boxes && !next.blockAnims && !next.hiddenBlocks && !next.notes) {
      setSlidePatch(index, undefined);
    } else {
      setSlidePatch(index, next);
    }
    setSelectedIds([]);
    setCropElementId(null);
    setCropDraft(FULL_CROP);
  }, [selectedIds, setSlidePatch]);

  /** 调整选中元素的上下层顺序（与元素重叠时的显示先后） */
  const reorderSelected = useCallback(
    (action: ZOrderAction) => {
      if (!selectedId || selectedIds.length !== 1) return;
      commit((current) => {
        const ordered = [...current].sort((a, b) => a.z - b.z);
        const index = ordered.findIndex((element) => element.id === selectedId);
        if (index < 0) return current;
        let target = index;
        if (action === 'front') target = ordered.length - 1;
        else if (action === 'back') target = 0;
        else if (action === 'forward') target = Math.min(ordered.length - 1, index + 1);
        else target = Math.max(0, index - 1);
        if (target === index) return current;
        const [moved] = ordered.splice(index, 1);
        ordered.splice(target, 0, moved);
        return ordered.map((element, order) => ({ ...element, z: order + 1 }));
      });
    },
    [commit, selectedId, selectedIds.length],
  );

  /** 完成裁切：按裁切区域缩小元素几何尺寸，保持原始比例而不是拉伸回原大小 */
  const finishCrop = useCallback(() => {
    if (!cropElementId) return;
    const id = cropElementId;
    const state = useDeckStore.getState();
    const target = state.layout.slides[String(state.currentSlide)]?.elements?.find(
      (element) => element.id === id,
    );
    if (!target || target.type !== 'image') {
      setCropElementId(null);
      setCropDraft(FULL_CROP);
      return;
    }
    if (!target.crop && isFullCrop(cropDraft)) {
      setCropElementId(null);
      setCropDraft(FULL_CROP);
      return;
    }
    const base = getImageBaseBox(target);
    const box = cropToElementBox(base, cropDraft);
    const rounded = {
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.max(1, Math.round(box.w)),
      h: Math.max(1, Math.round(box.h)),
    };
    commit((current) =>
      current.map((element) => {
        if (element.id !== id || element.type !== 'image') return element;
        if (isFullCrop(cropDraft)) {
          const { crop: _crop, ...rest } = element;
          return { ...rest, ...rounded };
        }
        return { ...element, ...rounded, crop: cropDraft };
      }),
    );
    setCropElementId(null);
    setCropDraft(FULL_CROP);
  }, [commit, cropDraft, cropElementId]);

  const toggleCrop = useCallback(() => {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    if (cropElementId === id) {
      finishCrop();
      return;
    }
    const target = elements.find((element) => element.id === id);
    if (!target || target.type !== 'image') return;
    setCropElementId(id);
    setCropDraft(target.crop ?? FULL_CROP);
  }, [cropElementId, elements, finishCrop, selectedIds]);

  const exitCrop = useCallback(() => {
    setCropElementId(null);
    setCropDraft(FULL_CROP);
  }, []);

  const updateImageCrop = useCallback(
    (id: string, crop: ImageCrop) => {
      if (id !== cropElementId) return;
      setCropDraft(crop);
    },
    [cropElementId],
  );

  const resetCrop = useCallback(() => {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    const state = useDeckStore.getState();
    const target = state.layout.slides[String(state.currentSlide)]?.elements?.find(
      (element) => element.id === id,
    );
    if (!target || target.type !== 'image') return;
    if (target.crop) {
      const base = getImageBaseBox(target);
      const rounded = {
        x: Math.round(base.x),
        y: Math.round(base.y),
        w: Math.max(1, Math.round(base.w)),
        h: Math.max(1, Math.round(base.h)),
      };
      commit((current) =>
        current.map((element) => {
          if (element.id !== id || element.type !== 'image') return element;
          const { crop: _crop, ...rest } = element;
          return { ...rest, ...rounded };
        }),
      );
    }
    setCropElementId(null);
    setCropDraft(FULL_CROP);
  }, [commit, selectedIds]);

  /** 把 Markdown 图片转为 layout 自由图片元素，原图由 src + 出现序号稳定隐藏 */
  const promoteFlowImage = useCallback(
    (
      blockId: string,
      rect: RectLike,
      src: string,
      occurrence = 0,
    ): ImageElement | null => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return null;
      const index = state.currentSlide;
      const existing = state.layout.slides[String(index)];
      const existingElements = existing?.elements ?? [];
      const already = existingElements.find(
        (element) =>
          element.type === 'image' &&
          element.src === src &&
          (element.sourceOccurrence ?? 0) === occurrence &&
          element.sourceBlockId !== undefined,
      );
      if (already && already.type === 'image') {
        setSelectedIds([already.id]);
        setCropElementId(null);
        return already;
      }
      const maxZ = existingElements.reduce((max, element) => Math.max(max, element.z), 0);
      const element: ImageElement = {
        id: nextElementId('el_img'),
        type: 'image',
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.max(8, Math.round(rect.w)),
        h: Math.max(8, Math.round(rect.h)),
        src,
        fit: 'contain',
        rotation: 0,
        z: maxZ + 1,
        sourceBlockId: blockId,
        sourceOccurrence: occurrence,
      };
      const next: SlidePatch = {
        ...(existing ?? { mode: 'frozen' }),
        mode: 'frozen',
        elements: [...existingElements, element],
      };
      setSlidePatch(index, next);
      setSelectedIds([element.id]);
      setCropElementId(null);
      return element;
    },
    [setSlidePatch],
  );

  /**
   * 首次拖动/缩放块时一次性固化本页所有可浮动块的实测坐标：
   * 这样同页的视频、引用、表格等块不会因其中一个脱离流式排版而互相复位；
   * 文字块仍按 Markdown 流式排版，已有坐标与样式全部保留。
   */
  const freezeTableBlock = useCallback(
    (blockId: string, rects: Record<string, RectLike>) => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return;
      const index = state.currentSlide;
      const existing = state.layout.slides[String(index)];
      const blocks = state.deck.slides[index]?.blocks ?? [];
      const hidden = new Set(existing?.hiddenBlocks ?? []);
      const floatableRects: Record<string, RectLike> = {};
      for (const block of blocks) {
        if (hidden.has(block.id) || !isFloatableBlock(block)) continue;
        const rect = rects[block.id];
        if (rect) floatableRects[block.id] = rect;
      }
      const boxes = buildFrozenBoxes(
        blocks.map((block) => block.id),
        floatableRects,
        existing?.boxes,
      );
      const next: SlidePatch = {
        ...(existing ?? { mode: 'frozen' }),
        mode: 'frozen',
        boxes,
      };
      setSlidePatch(index, next);
      setSelectedBlockId(blockId);
      setSelectedIds([]);
      setCropElementId(null);
    },
    [setSlidePatch],
  );

  const updateTableBox = useCallback(
    (blockId: string, rect: RectLike) => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return;
      const index = state.currentSlide;
      const existing = state.layout.slides[String(index)];
      if (!existing) return;
      setSlidePatch(index, updateBlockBox(existing, blockId, rect, 12));
    },
    [setSlidePatch],
  );

  /** 将剪贴板图片保存到 assets 目录并作为自由图片元素放到当前页中央 */
  const pasteImage = useCallback(
    async (file: Blob) => {
      const state = useDeckStore.getState();
      if (!state.project) {
        state.showNotice(t('notice.openMdToPaste'));
        return;
      }
      if (!state.layoutWritable) {
        state.showNotice(t('notice.layoutNotWritable'));
        return;
      }
      try {
        const dimensions = await loadImageDimensions(file);
        const relative = await savePastedAsset(state.project.dir, state.project.assetsDir, file);
        const latest = useDeckStore.getState();
        if (!latest.project) return;
        const maxW = 480;
        const maxH = 360;
        const scale = Math.min(1, maxW / dimensions.width, maxH / dimensions.height);
        const w = Math.max(40, Math.round(dimensions.width * scale));
        const h = Math.max(40, Math.round(dimensions.height * scale));
        const index = latest.currentSlide;
        const existing = latest.layout.slides[String(index)];
        const currentElements = existing?.elements ?? [];
        const maxZ = currentElements.reduce((max, element) => Math.max(max, element.z), 0);
        const element: ImageElement = {
          id: nextElementId('el_img'),
          type: 'image',
          x: Math.round((latest.slideSize.w - w) / 2),
          y: Math.round((latest.slideSize.h - h) / 2),
          w,
          h,
          src: relative,
          fit: 'contain',
          rotation: 0,
          z: maxZ + 1,
        };
        const next: SlidePatch = {
          ...(existing ?? { mode: 'frozen' }),
          mode: 'frozen',
          elements: [...currentElements, element],
        };
        setSlidePatch(index, next);
        setSelectedIds([element.id]);
        setCropElementId(null);
      } catch (error) {
        useDeckStore.getState().showNotice(t('notice.pasteFailed', { error: toMessage(error) }));
      }
    },
    [setSlidePatch],
  );

  /** 选中元素或冻结块是否越出画布（可一键移回画布中央） */
  const sticksOut = (rect: RectLike) =>
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.w > slideSize.w ||
    rect.y + rect.h > slideSize.h;
  const selectedBlockBox = selectedBlockId ? patch?.boxes?.[selectedBlockId] : undefined;
  const canBringToCanvas =
    (selected !== null && sticksOut(elementRect(selected))) ||
    (selectedBlockBox !== undefined && sticksOut(selectedBlockBox));

  const bringToCanvas = useCallback(() => {
    const state = useDeckStore.getState();
    if (!state.project || !state.layoutWritable) return;
    const size = state.slideSize;
    const index = state.currentSlide;
    const existing = state.layout.slides[String(index)];
    if (selectedBlockId && existing?.boxes?.[selectedBlockId]) {
      const box = existing.boxes[selectedBlockId];
      const target = centerRect(box, size);
      setSlidePatch(index, updateBlockBox(existing, selectedBlockId, { ...box, ...target }, 12));
      return;
    }
    if (selectedId) {
      const current = existing?.elements ?? [];
      const target = current.find((element) => element.id === selectedId);
      if (!target) return;
      const center = centerRect(elementRect(target), size);
      const rect = elementRect(target);
      const dx = center.x - rect.x;
      const dy = center.y - rect.y;
      commit((list) =>
        list.map((element) => (element.id === selectedId ? translateElement(element, dx, dy) : element)),
      );
    }
  }, [commit, selectedBlockId, selectedId, setSlidePatch]);

  return {
    editable,
    elements,
    selected,
    selectedId,
    selectedIds,
    selectedBlockId,
    cropElementId,
    cropDraft,
    selectElement,
    toggleElement,
    selectTableBlock,
    toggleCrop,
    exitCrop,
    updateImageCrop,
    resetCrop,
    addElement,
    updateElement,
    updateSelected,
    deleteSelected,
    reorderSelected,
    promoteFlowImage,
    freezeTableBlock,
    updateTableBox,
    canBringToCanvas,
    bringToCanvas,
    pasteImage,
    beginLayoutGesture,
    endLayoutGesture,
  };
}
