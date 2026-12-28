import { cn } from './cn.js';
import { ArrowLeftIcon, ArrowUpRightIcon } from './mage-stroke-icons.js';

export type ProtocolMotionArrowDirection = 'up' | 'down' | 'in' | 'left';

export interface ProtocolMotionArrowProps {
  direction?: ProtocolMotionArrowDirection;
  className?: string;
  /**
   * Tailwind named group for hover (e.g. "card" uses group-hover/card).
   * Omit for the default unnamed `group` / `group-hover` pair.
   */
  groupName?: 'card';
  /**
   * When true, the arrow renders at full opacity with no hover animation.
   * Use in informational contexts (e.g. non-clickable metric strips) where the
   * arrow is a static glyph rather than an affordance.
   */
  static?: boolean;
  /**
   * When true, render the arrow in its expanded/hover pose — full opacity and
   * directional offset. Use for active flows (e.g. a live swap quote).
   */
  expanded?: boolean;
}

const CARD_HOVER_OPACITY = [
  'group-hover/card:opacity-100',
  'group-focus-visible/card:opacity-100',
] as const;

function motionClasses({
  direction,
  groupName,
  motionEnabled,
  expanded,
}: {
  direction: ProtocolMotionArrowDirection;
  groupName?: 'card';
  motionEnabled: boolean;
  expanded: boolean;
}): string[] {
  if (!motionEnabled) {
    return [];
  }

  if (groupName === 'card') {
    if (expanded) {
      if (direction === 'down') {
        return ['opacity-100', 'translate-x-0.5', 'translate-y-0.5'];
      }
      if (direction === 'in') {
        return ['opacity-100', '-translate-x-0.5', 'translate-y-0.5'];
      }
      if (direction === 'left') {
        return ['opacity-100', '-translate-x-0.5'];
      }
      return ['opacity-100', 'translate-x-0.5', '-translate-y-0.5'];
    }

    if (direction === 'down') {
      return [
        'opacity-40',
        ...CARD_HOVER_OPACITY,
        'group-hover/card:translate-x-0.5',
        'group-focus-visible/card:translate-x-0.5',
        'group-hover/card:translate-y-0.5',
        'group-focus-visible/card:translate-y-0.5',
      ];
    }
    if (direction === 'in') {
      return [
        'opacity-40',
        ...CARD_HOVER_OPACITY,
        'group-hover/card:-translate-x-0.5',
        'group-focus-visible/card:-translate-x-0.5',
        'group-hover/card:translate-y-0.5',
        'group-focus-visible/card:translate-y-0.5',
      ];
    }
    if (direction === 'left') {
      return [
        'opacity-40',
        ...CARD_HOVER_OPACITY,
        'group-hover/card:-translate-x-0.5',
        'group-focus-visible/card:-translate-x-0.5',
      ];
    }
    return [
      'opacity-40',
      ...CARD_HOVER_OPACITY,
      'group-hover/card:translate-x-0.5',
      'group-focus-visible/card:translate-x-0.5',
      'group-hover/card:-translate-y-0.5',
      'group-focus-visible/card:-translate-y-0.5',
    ];
  }

  if (expanded) {
    if (direction === 'down') {
      return ['opacity-100', 'translate-x-0.5', 'translate-y-0.5'];
    }
    if (direction === 'in') {
      return ['opacity-100', '-translate-x-0.5', 'translate-y-0.5'];
    }
    if (direction === 'left') {
      return ['opacity-100', '-translate-x-0.5'];
    }
    return ['opacity-100', 'translate-x-0.5', '-translate-y-0.5'];
  }

  if (direction === 'down') {
    return [
      'opacity-40',
      'group-hover:opacity-100',
      'group-focus-visible:opacity-100',
      'group-hover:translate-x-0.5',
      'group-focus-visible:translate-x-0.5',
      'group-hover:translate-y-0.5',
      'group-focus-visible:translate-y-0.5',
    ];
  }
  if (direction === 'in') {
    return [
      'opacity-40',
      'group-hover:opacity-100',
      'group-focus-visible:opacity-100',
      'group-hover:-translate-x-0.5',
      'group-focus-visible:-translate-x-0.5',
      'group-hover:translate-y-0.5',
      'group-focus-visible:translate-y-0.5',
    ];
  }
  if (direction === 'left') {
    return [
      'opacity-40',
      'group-hover:opacity-100',
      'group-focus-visible:opacity-100',
      'group-hover:-translate-x-0.5',
      'group-focus-visible:-translate-x-0.5',
    ];
  }
  return [
    'opacity-40',
    'group-hover:opacity-100',
    'group-focus-visible:opacity-100',
    'group-hover:translate-x-0.5',
    'group-focus-visible:translate-x-0.5',
    'group-hover:-translate-y-0.5',
    'group-focus-visible:-translate-y-0.5',
  ];
}

export function ProtocolMotionArrow({
  direction = 'up',
  className,
  groupName,
  static: isStatic = false,
  expanded = false,
}: ProtocolMotionArrowProps) {
  const Icon = direction === 'left' ? ArrowLeftIcon : ArrowUpRightIcon;
  const motionEnabled = !isStatic;

  return (
    <Icon
      aria-hidden
      className={cn(
        'shrink-0 motion-reduce:transform-none',
        motionEnabled && 'transition-all duration-200',
        ...motionClasses({
          direction,
          groupName,
          motionEnabled,
          expanded,
        }),
        direction === 'down' && 'rotate-90',
        direction === 'in' && 'rotate-180',
        className
      )}
    />
  );
}
