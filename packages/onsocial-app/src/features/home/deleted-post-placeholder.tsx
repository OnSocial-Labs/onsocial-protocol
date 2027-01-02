import { THIS_POST_WAS_DELETED } from '@/features/home/personal-post-delete';

/** Quiet UI-only seat when a thread ancestor or quoted post is gone. */
export function DeletedPostPlaceholder(props: {
  variant?: 'thread' | 'quote';
  label?: string;
}) {
  const variant = props.variant ?? 'thread';
  return (
    <p
      className={
        variant === 'quote'
          ? 'post-card-quote-inset-deleted'
          : 'post-thread-deleted'
      }
    >
      {props.label ?? THIS_POST_WAS_DELETED}
    </p>
  );
}
