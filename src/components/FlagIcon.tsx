import type { Locale } from '@/i18n';

/** 彩色国旗图标：Windows 的 emoji 字体不合成区域指示符，会显示成缩写字母，因此用 SVG 绘制 */
function starPoints(cx: number, cy: number, r: number): string {
  const points: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    const angle = (Math.PI / 5) * index - Math.PI / 2;
    const radius = index % 2 === 0 ? r : r * 0.382;
    points.push(
      `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`,
    );
  }
  return points.join(' ');
}

export function FlagIcon({ locale, size = 18 }: { locale: Locale; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 16"
      width={size}
      height={(size * 2) / 3}
      className="flag-icon"
      aria-hidden="true"
    >
      {locale === 'zh' && (
        <>
          <rect width="24" height="16" fill="#de2910" />
          <polygon points={starPoints(4.6, 4.6, 2.6)} fill="#ffde00" />
          <polygon points={starPoints(9.2, 1.9, 0.9)} fill="#ffde00" />
          <polygon points={starPoints(10.9, 4.1, 0.9)} fill="#ffde00" />
          <polygon points={starPoints(10.9, 6.9, 0.9)} fill="#ffde00" />
          <polygon points={starPoints(9.2, 9.1, 0.9)} fill="#ffde00" />
        </>
      )}
      {locale === 'en' && (
        <>
          <rect width="24" height="16" fill="#012169" />
          <path d="M0 0 24 16M24 0 0 16" stroke="#fff" strokeWidth="3.2" />
          <path d="M0 0 24 16M24 0 0 16" stroke="#c8102e" strokeWidth="1.6" />
          <path d="M12 0v16M0 8h24" stroke="#fff" strokeWidth="5.4" />
          <path d="M12 0v16M0 8h24" stroke="#c8102e" strokeWidth="3.2" />
        </>
      )}
      {locale === 'ja' && (
        <>
          <rect width="24" height="16" fill="#fff" />
          <circle cx="12" cy="8" r="4.8" fill="#bc002d" />
        </>
      )}
      <rect x="0.4" y="0.4" width="23.2" height="15.2" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth="0.8" rx="0.8" />
    </svg>
  );
}
