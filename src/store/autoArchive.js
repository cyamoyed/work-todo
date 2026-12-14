/* work-todo — 自动归档偏好（work-todo.archive.v1，localStorage-persisted）
 *
 * 已完成任务完成后超过 days 天自动移入「归档」视图。偏好仅存本机
 * （{ enabled, days }，不进导出/同步载荷，默认关闭——升级不改变既有行为）；
 * 归档动作复用 tasks store 的 archiveTasks（盖 archivedAt 戳、清 shelvedAt、
 * bump updatedAt），变更随 LWW 正常同步到其他设备。扫描时机：开机数据就绪
 * 后一次 + 常驻每小时一次（粒度是「天」，小时级节拍绰绰有余）。
 */

import { reactive } from 'vue';
import {
  ARCHIVE_KEY,
  ARCHIVE_DAYS_DEFAULT,
  ARCHIVE_DAY_OPTIONS,
  ARCHIVE_SWEEP_MS,
} from '../constants.js';
import { pickAutoArchiveTasks } from '../core/tasks.js';
import { useTaskStore } from './tasks.js';
import { useUiStore } from './ui.js';

const state = reactive({
  enabled: false,
  days: ARCHIVE_DAYS_DEFAULT,
});

let inited = false;

function readSetting() {
  try {
    const raw = JSON.parse(localStorage.getItem(ARCHIVE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (_) {
    return {};
  }
}

function persist() {
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify({ enabled: state.enabled, days: state.days }));
  } catch (_) {
    /* ignore — 偏好不持久化只影响下次启动 */
  }
}

export function useAutoArchiveStore() {
  const tasks = useTaskStore();
  const ui = useUiStore();

  return {
    state,

    /** Idempotent: 读入偏好。enabled 仅显式 true 视为开；days 不在预设内回退默认。 */
    init() {
      if (inited) return;
      inited = true;
      const raw = readSetting();
      state.enabled = raw.enabled === true;
      state.days = ARCHIVE_DAY_OPTIONS.includes(raw.days) ? raw.days : ARCHIVE_DAYS_DEFAULT;
    },

    /** 合并写入并持久化（只动偏好，不动任务；要立即生效由调用方接着 sweep()）。 */
    configure(patch = {}) {
      if ('enabled' in patch) state.enabled = patch.enabled === true;
      if ('days' in patch && ARCHIVE_DAY_OPTIONS.includes(patch.days)) state.days = patch.days;
      persist();
    },

    /**
     * 扫描一遍：把完成超过保留时长的已完成任务批量归档，返回本次归档条数。
     * opts 透传给 archiveTasks（now 注入便于测试）；opts.toast === false 静默。
     * 幂等：已归档的不会重复盖章（pickAutoArchiveTasks 只挑未归档的）。
     */
    sweep(opts = {}) {
      if (!state.enabled) return 0;
      const due = pickAutoArchiveTasks(tasks.state.tasks, { now: opts.now, days: state.days });
      if (!due.length) return 0;
      const { updated } = tasks.archiveTasks(due.map((t) => t.id), true, opts);
      if (updated && opts.toast !== false) ui.showToast(`已自动归档 ${updated} 项`);
      return updated;
    },

    /** 常驻扫描循环（应用挂载后调用；开机扫描由 main.js 在数据就绪后单独执行）。 */
    startAutoArchiveLoop() {
      const timer = setInterval(() => this.sweep(), ARCHIVE_SWEEP_MS);
      return () => clearInterval(timer);
    },

    /** Test hook: back to fresh-boot state (also re-arms init). Keeps the
     *  persisted setting — isolation comes from localStorage.clear(). */
    __resetForTests() {
      inited = false;
      state.enabled = false;
      state.days = ARCHIVE_DAYS_DEFAULT;
    },
  };
}
