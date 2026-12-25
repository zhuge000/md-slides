/**
 * PPTX 基础动画映射：将 layout 动效写为 PresentationML 时间轴。
 * 支持 fade / appear / wipe；flyIn / zoom 降级为 fade（导出前给出提示）。
 */
import type { AnimEffect, AnimEffectType, AnimSpec } from '@/core/model/types';

export interface PptxAnimationTarget {
  /** slide XML 中 cNvPr 的形状 id */
  shapeId: string;
  anim: AnimSpec;
}

export type PptxExportEffect = 'appear' | 'fade' | 'wipe';

export function mapEffectForPptx(effect: AnimEffectType): PptxExportEffect {
  if (effect === 'appear' || effect === 'wipe' || effect === 'fade') return effect;
  return 'fade';
}

export function isEffectDowngraded(effect: AnimEffectType): boolean {
  return effect === 'flyIn' || effect === 'zoom';
}

function wipeFilter(effect: AnimEffect): string {
  const direction = effect.direction ?? 'left';
  return `wipe(${direction})`;
}

function wipeSubtype(effect: AnimEffect): string {
  switch (effect.direction ?? 'left') {
    case 'right':
      return '2';
    case 'up':
      return '1';
    case 'down':
      return '4';
    default:
      return '8';
  }
}

interface FlatEffect {
  shapeId: string;
  phase: 'in' | 'out';
  effect: AnimEffect;
  trigger: AnimEffect['trigger'];
}

function buildGroups(targets: PptxAnimationTarget[]): FlatEffect[][] {
  const groups: FlatEffect[][] = [];
  const append = (item: FlatEffect) => {
    if (item.trigger === 'click' || groups.length === 0) {
      groups.push([item]);
      return;
    }
    const last = groups[groups.length - 1];
    let delayMs = item.effect.delayMs ?? 0;
    if (item.trigger === 'after') {
      const end = Math.max(
        ...last.map((existing) => (existing.effect.delayMs ?? 0) + existing.effect.durationMs),
        0,
      );
      delayMs += end;
    }
    last.push({
      ...item,
      effect: { ...item.effect, delayMs, trigger: item.trigger },
    });
  };

  for (const target of targets) {
    if (target.anim.in) {
      append({
        shapeId: target.shapeId,
        phase: 'in',
        effect: target.anim.in,
        trigger: target.anim.in.trigger,
      });
    }
    if (target.anim.out) {
      append({
        shapeId: target.shapeId,
        phase: 'out',
        effect: target.anim.out,
        trigger: target.anim.out.trigger,
      });
    }
  }
  return groups;
}

function buildEffectNodeXml(
  item: FlatEffect,
  nodeType: string,
  nextId: () => number,
): string {
  const mapped = mapEffectForPptx(item.effect.effect);
  const duration = Math.max(1, Math.round(item.effect.durationMs));
  const delay = Math.max(0, Math.round(item.effect.delayMs ?? 0));
  const phase = item.phase;
  const presetClass = phase === 'in' ? 'entr' : 'exit';
  let presetId = 10;
  if (mapped === 'appear') presetId = 1;
  else if (mapped === 'wipe') presetId = 22;
  const presetSubtype = mapped === 'wipe' ? wipeSubtype(item.effect) : '0';
  const effectId = nextId();
  const setVisibilityId = nextId();
  const setDuration = mapped === 'appear' ? duration : 1;
  const visibilityTarget = phase === 'in' ? 'visible' : 'hidden';

  let animationXml = '';
  if (mapped === 'fade') {
    animationXml = `
<p:animEffect transition="${phase}" filter="fade">
  <p:cBhvr>
    <p:cTn id="${nextId()}" dur="${duration}"/>
    <p:tgtEl><p:spTgt spid="${item.shapeId}"/></p:tgtEl>
  </p:cBhvr>
</p:animEffect>`;
  } else if (mapped === 'wipe') {
    animationXml = `
<p:animEffect transition="${phase}" filter="${wipeFilter(item.effect)}">
  <p:cBhvr>
    <p:cTn id="${nextId()}" dur="${duration}"/>
    <p:tgtEl><p:spTgt spid="${item.shapeId}"/></p:tgtEl>
  </p:cBhvr>
</p:animEffect>`;
  }

  return `
<p:par>
  <p:cTn id="${effectId}" presetID="${presetId}" presetClass="${presetClass}" presetSubtype="${presetSubtype}" fill="hold" grpId="0" nodeType="${nodeType}">
    <p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>
    <p:childTnLst>
      <p:set>
        <p:cBhvr>
          <p:cTn id="${setVisibilityId}" dur="${setDuration}" fill="hold">
            <p:stCondLst><p:cond delay="0"/></p:stCondLst>
          </p:cTn>
          <p:tgtEl><p:spTgt spid="${item.shapeId}"/></p:tgtEl>
          <p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>
        </p:cBhvr>
        <p:to><p:strVal val="${visibilityTarget}"/></p:to>
      </p:set>${animationXml}
    </p:childTnLst>
  </p:cTn>
</p:par>`;
}

/** 生成单页 `<p:timing>...</p:timing>`；没有动效时返回 null */
export function buildAnimationTimingXml(targets: PptxAnimationTarget[]): string | null {
  const valid = targets.filter((target) => target.shapeId && (target.anim.in || target.anim.out));
  if (valid.length === 0) return null;
  const groups = buildGroups(valid);
  if (groups.length === 0) return null;

  let counter = 2;
  const nextId = () => {
    counter += 1;
    return counter;
  };

  const groupXml = groups
    .map((group) => {
      const groupId = nextId();
      const wrapperId = nextId();
      const effectsXml = group
        .map((item, index) => {
          const nodeType =
            index === 0 && (item.trigger === 'click' || group.length === 1)
              ? 'clickEffect'
              : item.trigger === 'after'
                ? 'afterEffect'
                : 'withEffect';
          return buildEffectNodeXml(item, nodeType, nextId);
        })
        .join('');
      return `
<p:par>
  <p:cTn id="${groupId}" fill="hold">
    <p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>
    <p:childTnLst>
      <p:par>
        <p:cTn id="${wrapperId}" fill="hold">
          <p:stCondLst><p:cond delay="0"/></p:stCondLst>
          <p:childTnLst>${effectsXml}</p:childTnLst>
        </p:cTn>
      </p:par>
    </p:childTnLst>
  </p:cTn>
</p:par>`;
    })
    .join('');

  return `
<p:timing>
  <p:tnLst>
    <p:par>
      <p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">
        <p:childTnLst>
          <p:seq concurrent="1" nextAc="seek">
            <p:cTn id="2" dur="indefinite" nodeType="mainSeq">
              <p:childTnLst>${groupXml}</p:childTnLst>
            </p:cTn>
            <p:prevCondLst>
              <p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>
            </p:prevCondLst>
            <p:nextCondLst>
              <p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>
            </p:nextCondLst>
          </p:seq>
        </p:childTnLst>
      </p:cTn>
    </p:par>
  </p:tnLst>
</p:timing>`;
}

/** 检查场景中是否存在需要降级提示的动效 */
export function collectDowngradeEffects(targets: PptxAnimationTarget[]): AnimEffectType[] {
  const result: AnimEffectType[] = [];
  for (const target of targets) {
    if (target.anim.in && isEffectDowngraded(target.anim.in.effect)) {
      result.push(target.anim.in.effect);
    }
    if (target.anim.out && isEffectDowngraded(target.anim.out.effect)) {
      result.push(target.anim.out.effect);
    }
  }
  return result;
}
