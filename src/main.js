/* work-todo — app bootstrap: store load, router sync, facade, desktop restore, notifications */

import { createApp, watch } from 'vue';
import App from './App.vue';
import { createAppRouter } from './router/index.js';
import { useTaskStore, onPersisted } from './store/tasks.js';
import { useUiStore } from './store/ui.js';
import { useThemeStore } from './store/theme.js';
import { useAiStore } from './store/ai.js';
import { useAutoArchiveStore } from './store/autoArchive.js';
import { buildWorkTodoFacade } from './lib/facade.js';
import { createBackupNow } from './lib/backup.js';
import { isMac, isTauri } from './lib/tauri.js';
import { initSync, bootSync, scheduleSync } from './lib/sync/engine.js';
import {
  requestNotifyPermission,
  notifyOverdue,
  startReminderLoop,
} from './composables/useNotifications.js';
import { useUpdateCheck } from './composables/useUpdateCheck.js';
import { UPDATE_POLL_TICK_MS } from './constants.js';

useThemeStore().init();
const ai = useAiStore();
ai.init();
const autoArchive = useAutoArchiveStore();
autoArchive.init();

// macOS 原生红绿灯占位：挂载前给 <html> 打标，CSS 据此让位（styles.css .platform-mac）
document.documentElement.classList.toggle('platform-mac', isMac());

// 桌面包禁用 WebView 默认右键菜单（行内自定义菜单如状态右键自带 prevent.stop，不受影响）；浏览器形态保留默认
if (isTauri()) {
  window.addEventListener('contextmenu', (e) => e.preventDefault());
}

const tasks = useTaskStore();
const ui = useUiStore();

tasks.load();
ui.loadPrefs();

const router = createAppRouter();

// Router is the source of truth for viewMode/projectId — one-way sync into the store.
router.afterEach((to) => {
  ui.applyRouteSync(to);
});

// Unknown project id → fall back to the all view (legacy setView('all') behavior).
router.beforeEach((to) => {
  if (to.name === 'project' && !tasks.getProject(String(to.params.id))) {
    return '/all';
  }
  return true;
});

// Persist slim UI prefs whenever filter/sort state changes (legacy saveUiPrefs on render).
watch(
  () => [
    ui.state.filters.status,
    ui.state.filters.priority,
    ui.state.filters.range,
    ui.state.filters.search,
    ui.state.sortMode,
  ],
  () => ui.persistPrefs()
);

const app = createApp(App);
app.use(router);
app.mount('#app');

// Debug/compat surface (legacy window.workTodo).
window.workTodo = buildWorkTodoFacade();

// Desktop bootstrap + notifications (legacy init tail).
tasks.bootstrapDesktop().then(() => {
  // 自动归档开机扫描：浏览器/桌面两条数据路径（localStorage / 桌面文件恢复）
  // 在这里都已完成，基于最终数据扫一次；归档产生的变更随后随 scheduleSync 推送。
  autoArchive.sweep();
  // Rolling backup of the restored state (desktop only, best-effort).
  createBackupNow(tasks.exportPayload());
  // A restore is a local change worth pushing (no-op without a sync session).
  scheduleSync();
});

// Sync: wire engine ↔ store, then resume any saved session.
initSync({
  getPayload: () => tasks.exportPayload(),
  applyMerged: (tasksAll, projectsAll) => tasks.applySyncResult(tasksAll, projectsAll),
  // AI 配置 blob：「同步 AI 配置」开启时随载荷上传/下发（未开启返回 null = 不参与）
  getAiConfig: () => ai.exportSyncBlob(),
  applyAiConfig: (blob) => ai.applySyncBlob(blob),
});
onPersisted(() => scheduleSync());
bootSync();

setTimeout(requestNotifyPermission, 800);
setTimeout(() => notifyOverdue(tasks.state.tasks), 1200);
// 到期提醒循环：有时间的任务前一小时/准点各一次，无时间的任务当天 17:00 汇总一次
startReminderLoop(() => tasks.state.tasks);
// 自动归档常驻循环：应用常驻期间每小时扫一次（开机扫描在上面 bootstrap 之后）
autoArchive.startAutoArchiveLoop();

// Update check: silent startup check, then re-check while the app stays open
// (both windows in lib/update.js — success and failure alike reopen after
// 15min; the 60s poll tick only calls shouldAutoCheck, so the app notices a
// new release within ~15min of it being published). Re-check when the network
// comes back after being offline.
const updateCheck = useUpdateCheck();
setTimeout(() => updateCheck.autoCheck(), 1800);
setInterval(() => updateCheck.autoCheck(), UPDATE_POLL_TICK_MS);
window.addEventListener('online', () => updateCheck.autoCheck());
