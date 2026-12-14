/* work-todo — pure task normalization / factories (no DOM / no Vue) */

import {
  ARCHIVE_DAYS_DEFAULT,
  NOTES_MAX,
  REPEAT_LABELS,
  STATUS_LABELS,
  PRIORITY_LABELS,
  TAGS_MAX,
  TAG_MAX,
  TITLE_MAX,
} from '../constants.js';
import { nextDueDate } from './dates.js';
import { normalizeBody, bodyFromNotes } from './body.js';

export function normalizeDueDate(v) {
  if (v == null || v === '') return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  return null;
}

export function normalizeDueTime(v) {
  if (v == null || v === '') return null;
  const s = String(v);
  return /^\d{2}:\d{2}$/.test(s) ? s : null;
}

export function normalizeNotes(v) {
  if (v == null) return '';
  const s = String(v).trim();
  return s.length > NOTES_MAX ? s.slice(0, NOTES_MAX) : s;
}

/** 外部拖入文字 → 任务内容：首行做标题（TITLE_MAX 截断），其余行进正文段落。
 *  无有效文字返回 null（调用方据此静默忽略）。 */
export function parseDroppedText(raw) {
  const lines = String(raw == null ? '' : raw)
    .trim()
    .split(/\r?\n/);
  const title = (lines[0] || '').trim().slice(0, TITLE_MAX);
  if (!title) return null;
  return { title, body: bodyFromNotes(lines.slice(1).join('\n')) };
}

/** 拖入图片文件 → 任务标题：去扩展名的文件名，TITLE_MAX 截断；空名兜底。 */
export function titleFromFile(name) {
  const base = String(name == null ? '' : name)
    .replace(/\.[a-z0-9]+$/i, '')
    .trim();
  return (base || '图片任务').slice(0, TITLE_MAX);
}

export function normalizeRepeat(v) {
  if (v == null || v === '') return null;
  return Object.hasOwn(REPEAT_LABELS, v) ? v : null;
}

export function normalizeTags(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const raw of v) {
    const s = String(raw == null ? '' : raw).trim().slice(0, TAG_MAX);
    if (!s) continue;
    if (!out.includes(s) && out.length < TAGS_MAX) out.push(s);
  }
  return out;
}

export function normalizeCompletedAt(status, v) {
  if (status !== 'done') return null;
  if (typeof v === 'string' && v) return v;
  return new Date().toISOString();
}

export function normalizeShelvedAt(v) {
  return typeof v === 'string' && v ? v : null;
}

export function normalizeArchivedAt(v) {
  return typeof v === 'string' && v ? v : null;
}

/** 搁置（shelved）= 暂缓推进：任务从今天/本周/日程/全部等视图与提醒中隐藏，
 *  只在「搁置」视图可见，直到用户恢复。旧数据/旧载荷读入自动补 null。 */
export function isShelved(t) {
  return !!(t && typeof t.shelvedAt === 'string' && t.shelvedAt);
}

/** shelvedAt 的 patch 语义：ISO 字符串原样保留；真值 → 记此刻；假值 → 清除。 */
export function applyShelvedPatch(value, now) {
  if (typeof value === 'string' && value) return value;
  return value ? now : null;
}

/** 归档（archived）= 收尾归档：任务从所有推进视图、统计与提醒中隐藏，
 *  只在「归档」视图可见，直到用户恢复。旧数据/旧载荷读入自动补 null。 */
export function isArchived(t) {
  return !!(t && typeof t.archivedAt === 'string' && t.archivedAt);
}

/** archivedAt 的 patch 语义与 shelvedAt 一致：字符串原样、真值记此刻、假值清除。 */
export function applyArchivedPatch(value, now) {
  if (typeof value === 'string' && value) return value;
  return value ? now : null;
}

/** 自动归档候选：已完成、未归档、completedAt 超过 days 天的任务（纯函数，
 *  now 可注入便于测试）。completedAt 由 normalize 保证 done 必有值，缺失按
 *  不可判龄处理（不选）。归档动作本身走 store 的 archiveTasks（盖戳/bump
 *  updatedAt/落盘/同步），这里只负责挑出集合。 */
export function pickAutoArchiveTasks(tasks, opts = {}) {
  const days = typeof opts.days === 'number' && opts.days > 0 ? opts.days : ARCHIVE_DAYS_DEFAULT;
  const now = opts.now || new Date().toISOString();
  const cutoff = new Date(new Date(now).getTime() - days * 86400000).toISOString();
  return tasks.filter(
    (t) => t && t.status === 'done' && !isArchived(t) && t.completedAt && t.completedAt <= cutoff
  );
}

export function isValidTask(t) {
  return (
    t &&
    typeof t === 'object' &&
    typeof t.id === 'string' &&
    typeof t.title === 'string' &&
    Object.hasOwn(STATUS_LABELS, t.status) &&
    Object.hasOwn(PRIORITY_LABELS, t.priority)
  );
}

/**
 * 备注迁移：body 为空且 notes 有值时移入正文首段。move 语义（notes 清空）：
 * 幂等，且用户在新版清空正文后旧备注不会复活；回退旧版的应用因 schema v4
 * 门禁本就无法再同步，notes 不再是可用通路。
 */
function resolveBodyAndNotes(rawBody, rawNotes) {
  const notes = normalizeNotes(rawNotes);
  const body = normalizeBody(rawBody);
  if (body.length) return { body, notes: '' };
  const migrated = bodyFromNotes(notes);
  return migrated.length ? { body: migrated, notes: '' } : { body, notes };
}

export function normalizeTask(raw) {
  if (!isValidTask(raw)) return null;
  const status = raw.status;
  const { body, notes } = resolveBodyAndNotes(raw.body, raw.notes);
  return {
    id: String(raw.id),
    title: String(raw.title),
    status,
    priority: raw.priority,
    dueDate: normalizeDueDate(raw.dueDate),
    dueTime: normalizeDueTime(raw.dueTime),
    notes,
    body,
    projectId: typeof raw.projectId === 'string' && raw.projectId ? raw.projectId : null,
    tags: normalizeTags(raw.tags),
    repeat: normalizeRepeat(raw.repeat),
    shelvedAt: normalizeShelvedAt(raw.shelvedAt),
    archivedAt: normalizeArchivedAt(raw.archivedAt),
    completedAt: normalizeCompletedAt(status, raw.completedAt),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    deletedAt: normalizeDeletedAt(raw.deletedAt),
  };
}

export function normalizeDeletedAt(v) {
  return typeof v === 'string' && v ? v : null;
}

/**
 * Last action timestamp used for LWW merge: a later delete beats an earlier
 * edit and vice versa.
 */
export function lastActionAt(e) {
  const updated = (e && e.updatedAt) || '';
  const deleted = (e && e.deletedAt) || '';
  return updated > deleted ? updated : deleted;
}

/** Soft-delete: keep the entity as a tombstone (sync-visible deletion). */
export function softDeleteEntity(e, opts = {}) {
  return { ...e, deletedAt: opts.now || new Date().toISOString() };
}

/** Revive a tombstone (undo). Bumps updatedAt so the revival wins LWW races. */
export function reviveEntity(e, opts = {}) {
  return {
    ...e,
    deletedAt: null,
    updatedAt: opts.now || new Date().toISOString(),
  };
}

/** Pure factory mirroring the original createTask payload shape. */
export function createTaskData(
  { title, status, priority, dueDate, dueTime, notes, projectId, tags, repeat, body },
  opts = {}
) {
  const now = opts.now || new Date().toISOString();
  const st = status || 'todo';
  const resolved = resolveBodyAndNotes(body, notes);
  return {
    id: opts.id || crypto.randomUUID(),
    title: title.trim(),
    status: st,
    priority: priority || 'medium',
    dueDate: normalizeDueDate(dueDate),
    dueTime: normalizeDueTime(dueTime),
    notes: resolved.notes,
    body: resolved.body,
    projectId: projectId || opts.defaultProjectId || null,
    tags: normalizeTags(tags),
    repeat: normalizeRepeat(repeat),
    shelvedAt: null,
    archivedAt: null,
    completedAt: normalizeCompletedAt(st, null),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

/** Pure patch application mirroring the original updateTask semantics. */
export function applyTaskPatch(prev, patch, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const status = Object.hasOwn(STATUS_LABELS, patch.status) ? patch.status : prev.status;
  let completedAt = prev.completedAt;
  if ('status' in patch || 'completedAt' in patch) {
    if (status === 'done') {
      completedAt =
        typeof patch.completedAt === 'string' && patch.completedAt
          ? patch.completedAt
          : prev.status === 'done' && prev.completedAt
            ? prev.completedAt
            : now;
    } else {
      completedAt = null;
    }
  }
  // 完成即离开搁置：搁置只用于暂缓推进的未完成任务（显式传入 shelvedAt 时以其为准）
  let shelvedAt =
    'shelvedAt' in patch
      ? applyShelvedPatch(patch.shelvedAt, now)
      : normalizeShelvedAt(prev.shelvedAt);
  if (status === 'done' && !('shelvedAt' in patch)) shelvedAt = null;
  // 归档与搁置互斥：归档是更强的收尾态，归档即脱离搁置；恢复不回搁置
  const archivedAt =
    'archivedAt' in patch ? applyArchivedPatch(patch.archivedAt, now) : normalizeArchivedAt(prev.archivedAt);
  if (archivedAt) shelvedAt = null;
  return {
    ...prev,
    title: typeof patch.title === 'string' ? patch.title.trim() : prev.title,
    status,
    priority: Object.hasOwn(PRIORITY_LABELS, patch.priority) ? patch.priority : prev.priority,
    dueDate: 'dueDate' in patch ? normalizeDueDate(patch.dueDate) : prev.dueDate,
    dueTime: 'dueTime' in patch ? normalizeDueTime(patch.dueTime) : prev.dueTime,
    notes: 'notes' in patch ? normalizeNotes(patch.notes) : prev.notes,
    body: 'body' in patch ? normalizeBody(patch.body) : prev.body,
    projectId: 'projectId' in patch
      ? (patch.projectId ? String(patch.projectId) : null)
      : prev.projectId,
    tags: 'tags' in patch ? normalizeTags(patch.tags) : prev.tags,
    repeat: 'repeat' in patch ? normalizeRepeat(patch.repeat) : prev.repeat,
    shelvedAt,
    archivedAt,
    completedAt,
    createdAt: prev.createdAt,
    updatedAt: now,
    deletedAt: normalizeDeletedAt(prev.deletedAt),
  };
}

/** Pure builder for the next recurring occurrence (does not mutate any list). */
export function buildNextOccurrence(task, opts = {}) {
  if (!task || !task.repeat) return null;
  const now = opts.now || new Date().toISOString();
  return {
    id: opts.id || crypto.randomUUID(),
    title: task.title,
    status: 'todo',
    priority: task.priority,
    dueDate: nextDueDate(task),
    dueTime: task.dueTime,
    notes: task.notes,
    body: normalizeBody(task.body),
    projectId: task.projectId,
    tags: task.tags ? task.tags.slice() : [],
    repeat: task.repeat,
    shelvedAt: null,
    archivedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
