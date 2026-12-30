import type { MouseEvent, ReactNode } from 'react';

export type IconName =
  | 'undo'
  | 'redo'
  | 'square'
  | 'circle'
  | 'arrow'
  | 'divider'
  | 'text'
  | 'trash'
  | 'crop'
  | 'resetImage'
  | 'layerBack'
  | 'layerBackward'
  | 'layerForward'
  | 'layerFront'
  | 'inlineCode'
  | 'link'
  | 'body'
  | 'quote'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'codeBlock'
  | 'eye'
  | 'eyeOff'
  | 'grid'
  | 'list'
  | 'pencil'
  | 'search'
  | 'history'
  | 'prev'
  | 'next'
  | 'exit'
  | 'play'
  | 'stepForward'
  | 'stop'
  | 'moveUp'
  | 'moveDown'
  | 'close'
  | 'newDeck'
  | 'pageMd'
  | 'pagePptx'
  | 'upload'
  | 'download'
  | 'swap'
  | 'refresh'
  | 'layoutFlow'
  | 'notes'
  | 'animation'
  | 'assets'
  | 'theme'
  | 'duplicate'
  | 'chevronUp'
  | 'chevronDown'
  | 'zoom'
  | 'fitWidth'
  | 'bringHome'
  | 'info';

const ICONS: Record<IconName, ReactNode> = {
  undo: <path d="M7 6H3V2M3.5 6.5A7 7 0 1 1 3 12" />,
  redo: <path d="M13 6h4V2M16.5 6.5A7 7 0 1 0 17 12" />,
  square: <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" />,
  circle: <circle cx="10" cy="10" r="6.5" />,
  arrow: <path d="M3 10h13m-5-5 5 5-5 5" />,
  divider: <path d="M2 10h16" />,
  text: <path d="M4 5h12M10 5v11M7 16h6" />,
  trash: <path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11M8.5 9v5M11.5 9v5" />,
  crop: <path d="M6 2v11a1 1 0 0 0 1 1h11M2 6h11a1 1 0 0 1 1 1v11" />,
  resetImage: <path d="M4 10a6 6 0 1 0 2-4.5M4 3v3.5h3.5" />,
  layerBack: <path d="M3 15h14M3 11h14M3 6h14M10 8V3M7.5 5.5 10 3l2.5 2.5" />,
  layerBackward: <path d="M3 13h14M3 8h14M10 11V4M7.5 6.5 10 4l2.5 2.5" />,
  layerForward: <path d="M3 7h14M3 12h14M10 9v7M7.5 13.5 10 16l2.5-2.5" />,
  layerFront: <path d="M3 5h14M3 9h14M3 14h14M10 12v5M7.5 14.5 10 17l2.5-2.5" />,
  inlineCode: <path d="M7 6 3 10l4 4M13 6l4 4-4 4M11.5 4.5l-3 11" />,
  link: <><circle cx="7.4" cy="10" r="4.4" /><circle cx="12.6" cy="10" r="4.4" /></>,
  body: <path d="M3 5h14M3 10h14M3 15h9" />,
  quote: (
    <>
      <path d="M1.6 4.5h2v2c0 .9-.4 1.6-1.3 1.9M4.2 4.5h2v2c0 .9-.4 1.6-1.3 1.9" />
      <path d="m8.5 5.5 3.6 4.5-3.6 4.5" />
      <path d="M14.2 4.5h2v2c0 .9-.4 1.6-1.3 1.9M16.8 4.5h2v2c0 .9-.4 1.6-1.3 1.9" />
    </>
  ),
  bulletList: <path d="M3 5.5h1M7 5.5h10M3 10h1M7 10h10M3 14.5h1M7 14.5h10" />,
  orderedList: <path d="M3 4.5h1.5V8M3 8h2M7 5.5h10M3 12.5h1.5l-1.5 2h2M7 14.5h10" />,
  taskList: (
    <>
      <rect x="3" y="4" width="6" height="6" rx="1" />
      <path d="M12 7h5" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <path d="M12 14h5" />
    </>
  ),
  codeBlock: <><rect x="2.5" y="3.5" width="15" height="13" rx="1.5" /><path d="M7.5 8 5 10l2.5 2M12.5 8 15 10l-2.5 2" /></>,
  eye: <><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5Z" /><circle cx="10" cy="10" r="2.2" /></>,
  eyeOff: <><path d="M3 3l14 14M8 5.3A8.7 8.7 0 0 1 10 5c5 0 8 5 8 5a13 13 0 0 1-2.4 2.9M5.2 6.8A13 13 0 0 0 2 10s3 5 8 5a8.4 8.4 0 0 0 2.7-.4" /><path d="M8.2 8.2a2.5 2.5 0 0 0 3.6 3.6" /></>,
  grid: <><rect x="2.5" y="2.5" width="6" height="6" rx="1" /><rect x="11.5" y="2.5" width="6" height="6" rx="1" /><rect x="2.5" y="11.5" width="6" height="6" rx="1" /><rect x="11.5" y="11.5" width="6" height="6" rx="1" /></>,
  list: <path d="M3 5h14M3 10h14M3 15h14" />,
  pencil: <path d="M13.5 3.5 16.5 6.5 6.5 16.5H3.5v-3L13.5 3.5ZM12 5l3 3" />,
  search: <><circle cx="8.8" cy="8.8" r="5.3" /><path d="m12.8 12.8 4.2 4.2" /></>,
  history: <path d="M3 10a7 7 0 1 0 2-4.9M3 3v3.5h3.5M10 6v4.3l3 1.7" />,
  prev: <path d="M12.5 4 6.5 10l6 6" />,
  next: <path d="M7.5 4l6 6-6 6" />,
  exit: <path d="M12 3h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M8 6l-4 4 4 4M4 10h9" />,
  play: <path d="M6 3.5 16 10 6 16.5Z" />,
  stepForward: <path d="M4 4.5 11.5 10 4 15.5ZM14 4.5v11" />,
  stop: <rect x="5" y="5" width="10" height="10" rx="1" />,
  moveUp: <path d="M10 16V4M5.5 8.5 10 4l4.5 4.5" />,
  moveDown: <path d="M10 4v12M5.5 11.5 10 16l4.5-4.5" />,
  close: <path d="M5 5l10 10M15 5 5 15" />,
  newDeck: <><path d="M3 6.5h8M3 10h6M3 13.5h5" /><path d="m15 2.5 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1Z" /></>,
  pageMd: <><path d="M4 2.5h8.5l4 4V17.5H4Z" /><path d="M12.5 2.5v4h4" /><text x="10" y="14" textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="sans-serif" fill="currentColor" stroke="none">M</text></>,
  pagePptx: <><path d="M4 2.5h8.5l4 4V17.5H4Z" /><path d="M12.5 2.5v4h4" /><text x="10" y="14" textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="sans-serif" fill="currentColor" stroke="none">P</text></>,
  upload: <path d="M10 13V3M6.5 6.5 10 3l3.5 3.5M3.5 13v3a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-3" />,
  download: <path d="M10 3v10M6.5 9.5 10 13l3.5-3.5M3.5 13v3a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-3" />,
  swap: <path d="M3 7h13m-3.5-3.5L16 7l-3.5 3.5M17 13H4m3.5-3.5L4 13l3.5 3.5" />,
  refresh: (
    <>
      <path d="M4 2.5h8l4 4v11H4Z" />
      <path d="M12 2.5v4h4" />
      <path d="M7.2 12a2.8 2.8 0 0 1 5.6 0M11.2 10.8 12.8 12l-1.6 1.2" />
      <path d="M12.8 12a2.8 2.8 0 0 1-5.6 0M8.8 13.2 7.2 12l1.6-1.2" />
    </>
  ),
  layoutFlow: <><path d="M3 4.5h14M3 9h8M3 13.5h14" /><path d="M12 7.5h5m-2-2 2 2-2 2" /></>,
  notes: <path d="M4 3.5h12v13H4ZM7 7h6M7 10h6M7 13h4" />,
  animation: <path d="M3 5h9M3 10h14M3 15h7M14 4l3 2.5-3 2.5Z" />,
  assets: (
    <>
      <path d="M10 2.2v6.8" />
      <path d="M6.2 9h7.6" />
      <path d="M6.2 9 3.2 17.2h13.6L13.8 9" />
      <path d="M7.4 12v4.2M10 11.8v5.4M12.6 12v4.2" />
      <path d="M16.8 5.4v2.4M15.6 6.6h2.4M17.4 10v1.6M16.6 10.8h1.6" />
    </>
  ),
  theme: <><path d="M10 3a7 7 0 1 0 0 14h1.2a1.6 1.6 0 0 0 1.6-1.6c0-.5-.4-.9-.9-.9h-1.1a1.4 1.4 0 0 1 0-2.8h2.8A3.4 3.4 0 0 0 17 8.3C17 5.3 13.9 3 10 3Z" /><circle cx="6.5" cy="9" r="0.9" /><circle cx="8.5" cy="6" r="0.9" /><circle cx="12" cy="6" r="0.9" /></>,
  duplicate: <><rect x="6" y="6" width="11" height="11" rx="1.5" /><path d="M13 6V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2" /></>,
  chevronUp: <path d="M5 12.5 10 7.5l5 5" />,
  chevronDown: <path d="M5 7.5l5 5 5-5" />,
  zoom: <><circle cx="8.7" cy="8.7" r="5.2" /><path d="m12.5 12.5 4.5 4.5M6.4 8.7h4.6M8.7 6.4v4.6" /></>,
  fitWidth: <><path d="M3 4v12M17 4v12M3 10h14" /><path d="M5.5 7.5 3 10l2.5 2.5M14.5 7.5 17 10l-2.5 2.5" /></>,
  bringHome: <><rect x="2.5" y="2.5" width="15" height="15" rx="1.5" /><circle cx="10" cy="10" r="2.5" /><path d="M10 2.5v3M10 14.5v3M2.5 10h3M14.5 10h3" /></>,
  info: <><circle cx="10" cy="10" r="7.5" /><path d="M10 9v5" /><circle cx="10" cy="6.2" r="0.8" fill="currentColor" stroke="none" /></>,
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

export interface IconButtonProps {
  name: IconName;
  title: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
  size?: number;
  onMouseDown?: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function IconButton({
  name,
  title,
  onClick,
  disabled,
  active,
  className = '',
  size = 16,
  onMouseDown,
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={onMouseDown}
      onClick={onClick}
    >
      <Icon name={name} size={size} />
    </button>
  );
}
