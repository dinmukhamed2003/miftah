const PATHS = {
  home: <path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  decks: <path d="M5 8h14v12H5zM7 5h10M9 2h6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  practice: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  progress: <path d="M4 20h16M7 16v-4M12 16V6M17 16V9" />,
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />,
  gear: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" />,
  back: <path d="m15 5-7 7 7 7" />,
  go: <path d="m9 5 7 7-7 7" />,
  down: <path d="m5 9 7 7 7-7" />,
  menu: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.5" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  bulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.2 1.1 2.2h5c0-1 .4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />,
  check: <path d="m5 13 4.5 4.5L19 7" />,
  cross: <path d="M6 6l12 12M18 6 6 18" />,
  undo: <path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9" />,
  test: <path d="M5 4h14v17H5zM9 2.500h6v3H9zM8.500 13.500l2.500 2.500 4.500-5" />,
  exam: <path d="M3 7h12v13H3zM7 7V3.500h14V16h-6" />,
  pause: <path d="M8.500 5v14M15.500 5v14" />,
  timer: <path d="M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11v3.500l2.500 1.500M10 3h4" />,
  blocks: <path d="M3 6h8v5.500H3zM14 6h7v5.500h-7zM6.500 14.500h11V20h-11z" />,
  retry: <path d="M19 12a7 7 0 1 1-2.300-5.200M17.500 3v4.500H13" />,
  alert: <path d="M12 4 3 20h18zM12 10v4.500M12 17.300h.01" />,
  copy: <path d="M9 9h11v11H9zM5.500 15H4V4h11v1.500" />,
  play: <path d="M8 5.5v13l10-6.5z" />,
  folder: <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.500A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.500h-15A1.5 1.5 0 0 1 3 18z" />,
  table: <path d="M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14" />,
  photo: <path d="M4 6h16v13H4zM4 16l5-4.5 4 3.5 3-2.5 4 3.500M15.5 9.500h.01" />,
  target: <path d="M5 7h14M5 12h5M14 12h5M5 17h14" />,
  share: <path d="M12 15V3.500M8 7l4-3.500L16 7M7 11H5v9.500h14V11h-2" />,
  addHome: <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM12 8.500v7M8.5 12h7" />,
} as const

export type IconName = keyof typeof PATHS

export const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => (
  <svg className={`icon ${className}`} viewBox="0 0 24 24" aria-hidden="true">
    {PATHS[name]}
  </svg>
)

/** Ключ со значка приложения. Отверстие закрашено цветом того, на чём он лежит. */
export const KeyIcon = () => (
  <svg className="key" viewBox="0 0 100 100" aria-hidden="true">
    <g transform="rotate(45 50 50)">
      <rect x="35.5" y="8" width="29" height="29" rx="2" />
      <rect x="35.5" y="8" width="29" height="29" rx="2" transform="rotate(45 50 22.5)" />
      <rect x="45.5" y="36" width="9" height="54.5" rx="2" />
      <rect x="52" y="68" width="16" height="8.5" rx="1.5" />
      <rect x="52" y="82" width="12" height="8.5" rx="1.5" />
      <circle cx="50" cy="22.5" r="8.2" fill="var(--key-hole, var(--gold))" />
    </g>
  </svg>
)
