/* Component tests — 自动归档：设置面板开关/保留时长、开启即扫、归档视图可见可恢复。 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountApp, resetState, cleanup } from './helpers/mountApp.js';

let wrapper;
let router;
let tasks;
let ui;

beforeEach(async () => {
  resetState();
  ({ wrapper, router, tasks, ui } = await mountApp({ route: '/all' }));
});

afterEach(async () => {
  await cleanup();
});

const toast = () => wrapper.find('#toast');
const cards = () => wrapper.findAll('#task-list .task-card');

async function openSettings() {
  await wrapper.find('#btn-settings').trigger('click');
  await flushPromises();
  return wrapper.find('#btn-archive-toggle');
}

/** 种入一条很久前完成的任务（completedAt 固定为 2020，必然超过任何保留时长）。 */
async function seedOldDone(title = '很久前完成的') {
  const t = tasks.createTask({ title, status: 'done' });
  tasks.setTasks(
    tasks.state.tasks.map((x) => (x.id === t.id ? { ...x, completedAt: '2020-01-01T00:00:00.000Z' } : x))
  );
  await flushPromises();
  return t;
}

describe('设置面板 — 自动归档开关与保留时长', () => {
  it('默认关闭；开启后出现保留时长组并持久化偏好', async () => {
    const toggle = await openSettings();
    expect(toggle.attributes('aria-pressed')).toBe('false');
    expect(wrapper.find('#archive-days').exists()).toBe(false);

    await toggle.trigger('click');
    await flushPromises();

    expect(toggle.attributes('aria-pressed')).toBe('true');
    expect(toast().text()).toContain('自动归档已开启');
    expect(JSON.parse(localStorage.getItem('work-todo.archive.v1'))).toEqual({ enabled: true, days: 30 });

    const group = wrapper.find('#archive-days');
    expect(group.exists()).toBe(true);
    expect(group.findAll('button').length).toBe(3);
    expect(group.find('[data-value="30"]').classes()).toContain('active');
  });

  it('点选保留时长：aria-checked 切换并持久化', async () => {
    await openSettings();
    await wrapper.find('#btn-archive-toggle').trigger('click');
    await flushPromises();

    await wrapper.find('#archive-days [data-value="7"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('#archive-days [data-value="7"]').classes()).toContain('active');
    expect(wrapper.find('#archive-days [data-value="7"]').attributes('aria-checked')).toBe('true');
    expect(JSON.parse(localStorage.getItem('work-todo.archive.v1'))).toEqual({ enabled: true, days: 7 });
  });

  it('再次点击开关关闭并持久化', async () => {
    const toggle = await openSettings();
    await toggle.trigger('click');
    await flushPromises();
    await toggle.trigger('click');
    await flushPromises();
    expect(toggle.attributes('aria-pressed')).toBe('false');
    expect(toast().text()).toContain('自动归档已关闭');
    expect(JSON.parse(localStorage.getItem('work-todo.archive.v1'))).toEqual({ enabled: false, days: 30 });
    expect(wrapper.find('#archive-days').exists()).toBe(false);
  });
});

describe('开启即扫 — 超期已完成任务自动移入归档', () => {
  it('开启开关立刻归档超期任务：toast 汇报、计数变化、「已完成」消失', async () => {
    const old = await seedOldDone();
    tasks.createTask({ title: '刚完成的', status: 'done' });
    await flushPromises();

    const toggle = await openSettings();
    await toggle.trigger('click');
    await flushPromises();

    expect(toast().text()).toContain('已开启，本次归档 1 项');
    expect(tasks.getTask(old.id).archivedAt).toBeTruthy();
    expect(wrapper.find('#nav-count-archive').text()).toBe('1');
    expect(wrapper.find('#nav-count-done').text()).toBe('1');

    await router.push('/done');
    await flushPromises();
    const texts = cards().map((c) => c.text());
    expect(texts.length).toBe(1);
    expect(texts[0]).toContain('刚完成的');
  });

  it('归档后的任务在「归档」视图可见并可一键恢复', async () => {
    const old = await seedOldDone();
    const toggle = await openSettings();
    await toggle.trigger('click');
    await flushPromises();

    await router.push('/archive');
    await flushPromises();
    expect(wrapper.find('#list-title').text()).toBe('归档');
    expect(cards().length).toBe(1);
    expect(cards()[0].text()).toContain('很久前完成的');

    await cards()[0].find('[aria-label="取消归档"]').trigger('click');
    await flushPromises();
    expect(tasks.getTask(old.id).archivedAt).toBe(null);
  });

  it('缩短保留时长立即生效：开启时未超期、改 7 天后归档', async () => {
    // completedAt 20 天前：30 天保留不归档，7 天保留归档
    const t = tasks.createTask({ title: '二十天前完成的', status: 'done' });
    const twentyDaysAgo = new Date(Date.now() - 20 * 86400000).toISOString();
    tasks.setTasks(tasks.state.tasks.map((x) => (x.id === t.id ? { ...x, completedAt: twentyDaysAgo } : x)));
    await flushPromises();

    await openSettings();
    await wrapper.find('#btn-archive-toggle').trigger('click');
    await flushPromises();
    expect(toast().text()).toContain('自动归档已开启'); // 30 天内没有超期任务
    expect(tasks.getTask(t.id).archivedAt).toBe(null);

    await wrapper.find('#archive-days [data-value="7"]').trigger('click');
    await flushPromises();

    expect(toast().text()).toContain('已自动归档 1 项');
    expect(tasks.getTask(t.id).archivedAt).toBeTruthy();
  });
});
