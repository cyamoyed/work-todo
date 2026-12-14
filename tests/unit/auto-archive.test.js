/* Unit — 自动归档：候选挑选（core 纯函数）+ 偏好持久化与批量扫描（store）。
 *
 * 自动归档 = 已完成任务 completedAt 超过保留时长（默认 30 天）后由扫描批量
 * 盖 archivedAt 戳。偏好存 work-todo.archive.v1（仅本机，默认关闭）；归档
 * 动作复用 tasks.archiveTasks，幂等（已归档不重复盖章）。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { pickAutoArchiveTasks, createTaskData } from '../../src/core/tasks.js';
import { useTaskStore } from '../../src/store/tasks.js';
import { useUiStore } from '../../src/store/ui.js';
import { useAutoArchiveStore } from '../../src/store/autoArchive.js';
import { ARCHIVE_KEY, ARCHIVE_DAYS_DEFAULT, ARCHIVE_DAY_OPTIONS } from '../../src/constants.js';

const NOW = '2026-10-29T06:00:00.000Z';
const daysAgo = (n) => new Date(new Date(NOW).getTime() - n * 86400000).toISOString();

const mkDone = (id, completedAt, over = {}) => ({
  ...createTaskData({ title: `任务-${id}`, status: 'done' }, { id, now: daysAgo(100) }),
  completedAt,
  ...over,
});

describe('core/tasks — pickAutoArchiveTasks 截止线', () => {
  it('完成超过 days 天的未归档 done 任务被选中', () => {
    const list = [mkDone('old', daysAgo(40))];
    expect(pickAutoArchiveTasks(list, { now: NOW, days: 30 }).map((t) => t.id)).toEqual(['old']);
  });

  it('恰好到达截止线的任务被选中（completedAt <= cutoff）', () => {
    const list = [mkDone('edge', daysAgo(30))];
    expect(pickAutoArchiveTasks(list, { now: NOW, days: 30 }).length).toBe(1);
  });

  it('保留期内、已归档、非 done、缺 completedAt 的都不选', () => {
    const list = [
      mkDone('recent', daysAgo(29)),
      mkDone('archived', daysAgo(40), { archivedAt: NOW }),
      mkDone('todo', daysAgo(40), { status: 'todo', completedAt: null }),
      mkDone('wip', daysAgo(40), { status: 'in-progress', completedAt: null }),
      mkDone('nostamp', null),
    ];
    expect(pickAutoArchiveTasks(list, { now: NOW, days: 30 })).toEqual([]);
  });

  it('days 非法回退默认 30 天', () => {
    const list = [mkDone('a', daysAgo(40)), mkDone('b', daysAgo(20))];
    expect(ARCHIVE_DAY_OPTIONS).toContain(ARCHIVE_DAYS_DEFAULT);
    for (const bad of [0, -3, 'x', undefined]) {
      const picked = pickAutoArchiveTasks(list, { now: NOW, days: bad });
      expect(picked.map((t) => t.id)).toEqual(['a']);
    }
  });

  it('缩短保留时长会让更多任务进入候选', () => {
    const list = [mkDone('a', daysAgo(40)), mkDone('b', daysAgo(20))];
    expect(pickAutoArchiveTasks(list, { now: NOW, days: 7 }).map((t) => t.id)).toEqual(['a', 'b']);
  });
});

describe('store/autoArchive — 偏好持久化', () => {
  const store = useTaskStore();
  const ui = useUiStore();
  const aa = useAutoArchiveStore();

  beforeEach(() => {
    localStorage.clear();
    store.load();
    ui.hideToast();
    aa.__resetForTests();
    aa.init();
  });

  it('默认关闭、默认 30 天', () => {
    expect(aa.state.enabled).toBe(false);
    expect(aa.state.days).toBe(ARCHIVE_DAYS_DEFAULT);
  });

  it('configure 合并写入并持久化 JSON 形状 { enabled, days }', () => {
    aa.configure({ enabled: true, days: 7 });
    expect(JSON.parse(localStorage.getItem(ARCHIVE_KEY))).toEqual({ enabled: true, days: 7 });
    aa.configure({ days: 90 });
    expect(JSON.parse(localStorage.getItem(ARCHIVE_KEY))).toEqual({ enabled: true, days: 90 });
  });

  it('configure 忽略不在预设内的天数', () => {
    aa.configure({ days: 15 });
    expect(aa.state.days).toBe(ARCHIVE_DAYS_DEFAULT);
    expect(JSON.parse(localStorage.getItem(ARCHIVE_KEY)).days).toBe(ARCHIVE_DAYS_DEFAULT);
  });

  it('init 读回已持久化的偏好', () => {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify({ enabled: true, days: 90 }));
    aa.__resetForTests();
    aa.init();
    expect(aa.state.enabled).toBe(true);
    expect(aa.state.days).toBe(90);
  });

  it('损坏/缺字段的存储回退默认值', () => {
    localStorage.setItem(ARCHIVE_KEY, '{oops');
    aa.__resetForTests();
    aa.init();
    expect(aa.state.enabled).toBe(false);
    expect(aa.state.days).toBe(ARCHIVE_DAYS_DEFAULT);

    localStorage.setItem(ARCHIVE_KEY, JSON.stringify({ enabled: 'yes', days: 15 }));
    aa.__resetForTests();
    aa.init();
    expect(aa.state.enabled).toBe(false); // 仅显式 true 视为开
    expect(aa.state.days).toBe(ARCHIVE_DAYS_DEFAULT);
  });
});

describe('store/autoArchive — sweep 扫描', () => {
  const store = useTaskStore();
  const ui = useUiStore();
  const aa = useAutoArchiveStore();

  const seed = (...tasks) => {
    store.setTasks(tasks);
  };

  beforeEach(() => {
    localStorage.clear();
    store.load();
    ui.hideToast();
    aa.__resetForTests();
    aa.init();
  });

  it('关闭时 sweep 是 no-op', () => {
    seed(mkDone('old', daysAgo(40)));
    expect(aa.sweep({ now: NOW })).toBe(0);
    expect(store.getTask('old').archivedAt).toBe(null);
    expect(ui.state.toast.open).toBe(false);
  });

  it('开启后 sweep 盖 archivedAt 戳、bump updatedAt 并落盘', () => {
    seed(mkDone('old', daysAgo(40)), mkDone('fresh', daysAgo(2)));
    aa.configure({ enabled: true, days: 30 });
    const before = store.getTask('fresh').updatedAt;
    expect(aa.sweep({ now: NOW })).toBe(1);
    expect(store.getTask('old').archivedAt).toBe(NOW);
    expect(store.getTask('old').updatedAt).toBe(NOW);
    expect(store.getTask('fresh').archivedAt).toBe(null);
    expect(store.getTask('fresh').updatedAt).toBe(before);
    const saved = JSON.parse(localStorage.getItem('work-todo.tasks.v1'));
    expect(saved.find((x) => x.id === 'old').archivedAt).toBe(NOW);
    expect(ui.state.toast.message).toBe('已自动归档 1 项');
  });

  it('重复 sweep 幂等：已归档的不再盖章', () => {
    seed(mkDone('old', daysAgo(40)));
    aa.configure({ enabled: true, days: 30 });
    expect(aa.sweep({ now: NOW })).toBe(1);
    expect(aa.sweep({ now: '2026-10-29T07:00:00.000Z' })).toBe(0);
    expect(store.getTask('old').archivedAt).toBe(NOW);
    expect(store.getTask('old').updatedAt).toBe(NOW);
  });

  it('toast 可用 opts.toast === false 静默', () => {
    seed(mkDone('old', daysAgo(40)));
    aa.configure({ enabled: true, days: 30 });
    expect(aa.sweep({ now: NOW, toast: false })).toBe(1);
    expect(ui.state.toast.open).toBe(false);
  });

  it('保留期内的已完成任务不会被误归档', () => {
    seed(mkDone('fresh', daysAgo(2)), mkDone('todo', daysAgo(40), { status: 'todo', completedAt: null }));
    aa.configure({ enabled: true, days: 30 });
    expect(aa.sweep({ now: NOW })).toBe(0);
    expect(ui.state.toast.open).toBe(false);
  });
});
