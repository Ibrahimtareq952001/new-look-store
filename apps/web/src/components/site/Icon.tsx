/**
 * Site icons: Tabler Outline, stroke 1.5 (spec §5), imported one by one so only these ship.
 * Decorative by default (aria-hidden); the control around an icon carries the label.
 */
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowsSort,
  IconBook,
  IconBrandWhatsapp,
  IconClock,
  IconHanger,
  IconHome,
  IconMapPin,
  IconMenu2,
  IconScissors,
  IconSearch,
  IconShare,
  IconUser,
  IconX,
} from '@tabler/icons-react';

const ICONS = {
  back: IconArrowRight,
  backLtr: IconArrowLeft,
  story: IconBook,
  whatsapp: IconBrandWhatsapp,
  clock: IconClock,
  collection: IconHanger,
  home: IconHome,
  map: IconMapPin,
  menu: IconMenu2,
  alterations: IconScissors,
  search: IconSearch,
  sort: IconArrowsSort,
  share: IconShare,
  styling: IconUser,
  close: IconX,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  const C = ICONS[name];
  return <C size={size} stroke={1.5} aria-hidden="true" focusable="false" className={className} />;
}
