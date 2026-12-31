/** Unread count for one launcher tile. Activity and Messages keep their own. */
export function launcherUnreadForApp(
  appId: string,
  activityUnread: number,
  messagesUnread = 0
): number {
  if (appId === 'activity') return activityUnread;
  if (appId === 'messages') return messagesUnread;
  return 0;
}
