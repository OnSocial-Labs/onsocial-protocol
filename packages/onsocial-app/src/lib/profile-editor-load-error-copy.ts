/** In-flow body under the fixed “Couldn’t load profile” title. */
export function profileEditorLoadErrorBody(message: string): string {
  const trimmed = message.trim();
  if (
    !trimmed ||
    trimmed === 'Could not load profile.' ||
    trimmed === "Couldn't load profile"
  ) {
    return 'Check your connection and try again.';
  }
  return trimmed;
}