/** Legacy items retain mandatory completion, optional photos and allowed notes. */
export type ExecutionTaskPolicy = {
  completed: boolean; completionRequired?: boolean; photoRequired?: boolean;
  photoStorageId?: unknown; photoUrl?: string | null; notesAllowed?: boolean;
};
export function taskNeedsCompletion(item: ExecutionTaskPolicy) { return item.completionRequired !== false && !item.completed; }
export function taskNeedsPhoto(item: ExecutionTaskPolicy) { return item.photoRequired === true && (!item.photoStorageId || item.photoUrl === null); }
export function remainingTaskRequirements(items: ExecutionTaskPolicy[]) {
  return items.filter(item => taskNeedsCompletion(item) || taskNeedsPhoto(item)).length;
}
export function groupExecutionSections<T extends { section: string; sectionKey?: string }>(items: T[]) {
  const groups = new Map<string, { key: string; label: string; sectionKey?: string; items: T[] }>();
  for (const item of items) {
    const key = item.sectionKey ? `key:${item.sectionKey}` : `legacy:${item.section}`;
    if (!groups.has(key)) groups.set(key, { key, label: item.section, sectionKey: item.sectionKey, items: [] });
    groups.get(key)!.items.push(item);
  }
  return [...groups.values()];
}
