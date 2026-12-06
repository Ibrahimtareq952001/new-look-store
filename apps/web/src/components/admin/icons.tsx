/** Admin icons from the frozen boards (Tabler Outline, stroke 2). */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export const SearchIcon = () => (
  <svg width={24} height={24} {...base}>
    <circle cx="10" cy="10" r="7" />
    <path d="M21 21l-6-6" />
  </svg>
);

export const WalkInIcon = () => (
  <svg width={22} height={22} {...base} stroke="var(--color-crimson)">
    <circle cx="9" cy="7" r="4" />
    <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 11h6M19 8v6" />
  </svg>
);

export const PlusIcon = () => (
  <svg width={24} height={24} {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const EditIcon = () => (
  <svg width={22} height={22} {...base}>
    <path d="M4 20h4L18.5 9.5a2.83 2.83 0 0 0-4-4L4 16v4M13.5 6.5l4 4" />
  </svg>
);

export const LockIcon = () => (
  <svg width={22} height={22} {...base} stroke="var(--color-crimson)">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** AdminAddPhotos' "بنجهّزلك…" and AdminAddReview's banner (P6). */
export const SparkleIcon = () => (
  <svg width={24} height={24} {...base} stroke="var(--color-crimson)">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
  </svg>
);

/** StateAIFailed's title (P6). */
export const AlertIcon = () => (
  <svg width={22} height={22} {...base} strokeWidth={1.5} stroke="var(--color-crimson-dark)">
    <path d="M12 9v4M12 16h.01" />
    <path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636-2.87l-8.106-13.536a1.914 1.914 0 0 0-3.274 0" />
  </svg>
);

/** StateAIFailed's "جرّب تاني" (P6). */
export const RetryIcon = () => (
  <svg width={20} height={20} {...base} strokeWidth={1.5}>
    <path d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
  </svg>
);
