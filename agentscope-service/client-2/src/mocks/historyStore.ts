import type { MockHistoryTask } from './historyTasks';
import { historyTaskSeeds } from './historyTasks';

let copied: MockHistoryTask[] = [];
const clone = <T,>(value: T): T => structuredClone(value);

export function getHistoryTasks(): MockHistoryTask[] { return [...historyTaskSeeds, ...copied].map(clone); }
export function getHistoryTask(id: string): MockHistoryTask | undefined { return getHistoryTasks().find((item) => item.id === id); }
export function copyHistoryTask(id: string): MockHistoryTask | undefined {
 const source = getHistoryTask(id); if (!source) return undefined;
 const suffix = Math.random().toString(36).slice(2, 8);
 const task = clone({ ...source, id: `copied-${suffix}`, sessionId: `session-history-${suffix}`, title: `${source.title}（副本）`, readonly: true as const });
 copied = [task, ...copied];
 return clone(task);
}
export function resetHistoryTasks() { copied = []; }
export function isCopiedSession(sessionId: string) { return copied.some((item) => item.sessionId === sessionId); }
export function getTaskBySession(sessionId: string) { return getHistoryTasks().find((item) => item.sessionId === sessionId); }
