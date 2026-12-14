<template>
  <div id="settings-backdrop" class="modal-backdrop" :hidden="!ui.state.settingsModalOpen" @click.self="close">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
      <div class="modal-header">
        <h2 id="settings-modal-title">设置</h2>
        <button type="button" class="modal-close" id="btn-close-settings" aria-label="关闭" @click="close">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </button>
      </div>

      <div class="settings-body">
        <section class="settings-sec" aria-label="外观">
      <h4 class="settings-sec-title">外观</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">主题</span>
          <span class="settings-desc">跟随系统、浅色或深色,立即生效</span>
        </div>
        <ThemeToggle :labels="true" />
      </div>
    </section>

    <section v-if="desktop" class="settings-sec" aria-label="通用">
      <h4 class="settings-sec-title">通用</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">开机自动启动</span>
          <span class="settings-desc">登录系统后自动打开工作待办</span>
        </div>
        <button
          type="button"
          id="btn-autostart"
          class="btn sm"
          :aria-pressed="autostartOn"
          :disabled="autostartBusy"
          @click="toggleAutostart"
        >{{ autostartLabel }}</button>
      </div>
    </section>

    <section class="settings-sec" aria-label="数据">
      <h4 class="settings-sec-title">数据</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">自动归档</span>
          <span class="settings-desc">已完成的任务超过保留时长后移入「归档」</span>
        </div>
        <button
          type="button"
          id="btn-archive-toggle"
          class="btn sm"
          :aria-pressed="archiveOn"
          @click="toggleAutoArchive"
        >{{ archiveOn ? '已开启' : '已关闭' }}</button>
      </div>
      <div v-if="archiveOn" class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">保留时长</span>
          <span class="settings-desc">完成后保留 N 天再自动归档</span>
        </div>
        <div class="theme-opts labeled" role="radiogroup" id="archive-days" aria-label="归档保留时长">
          <button
            v-for="d in ARCHIVE_DAY_OPTIONS"
            :key="d"
            type="button"
            class="theme-option"
            :data-value="d"
            role="radio"
            :aria-checked="archiveDays === d"
            :class="{ active: archiveDays === d }"
            @click="setArchiveDays(d)"
          >{{ d }} 天</button>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">导出数据</span>
          <span class="settings-desc">下载全部任务与项目的 JSON 文件</span>
        </div>
        <button type="button" id="btn-export" class="btn sm" @click="doExport">导出</button>
      </div>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">导入数据</span>
          <span class="settings-desc">从 JSON 文件导入,与现有数据按条目合并</span>
        </div>
        <button type="button" id="btn-import" class="btn sm" @click="triggerImport">导入</button>
      </div>
      <div v-if="desktop" class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">数据备份</span>
          <span class="settings-desc">桌面端本地滚动备份,保留最近 10 份</span>
        </div>
        <button type="button" id="btn-backup" class="btn sm" @click="openBackup">管理</button>
      </div>
    </section>

    <section class="settings-sec" aria-label="同步">
      <h4 class="settings-sec-title">同步</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">多设备同步</span>
          <span class="sync-status" id="sync-status" :title="syncState.lastError || ''">
            <i class="sync-dot" :class="syncDotClass" aria-hidden="true"></i>{{ syncText }}
          </span>
        </div>
        <button type="button" id="btn-sync-settings" class="btn sm" @click="openSync">配置</button>
      </div>
    </section>

    <section class="settings-sec" aria-label="AI 识别">
      <h4 class="settings-sec-title">AI 识别</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">拖入文字生成标题</span>
          <span class="settings-desc">拖入文本到窗口时 AI 拟标题，完整原文存入正文</span>
        </div>
        <button
          type="button"
          id="btn-ai-toggle"
          class="btn sm"
          :aria-pressed="aiOn"
          @click="toggleAi"
        >{{ aiOn ? '已开启' : '已关闭' }}</button>
      </div>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">服务配置</span>
          <span class="settings-desc">OpenAI 兼容接口地址、密钥与模型</span>
        </div>
        <button type="button" id="btn-ai-config" class="btn sm" @click="openAi">配置</button>
      </div>
    </section>

    <section class="settings-sec" aria-label="关于">
      <h4 class="settings-sec-title">关于</h4>
      <div class="settings-row">
        <div class="settings-row-main">
          <span class="settings-label">当前版本</span>
          <button
            type="button"
            id="app-version"
            class="settings-version"
            :class="{ 'has-update': hasUpdate }"
            :title="hasUpdate ? '发现新版本,点击查看' : '当前版本,点击检查更新'"
            @click="versionClick"
          >
            <i v-if="hasUpdate" class="version-dot" aria-hidden="true"></i>
            <span>v{{ updateState.currentVersion }}</span>
            <span v-if="hasUpdate"> · 有新版 v{{ updateState.latest.version }}</span>
          </button>
        </div>
        <button
          type="button"
          id="btn-check-update"
          class="btn sm"
          :disabled="updateState.status === 'checking'"
          @click="checkUpdate"
        >{{ checkLabel }}</button>
      </div>
    </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import ThemeToggle from '../components/ThemeToggle.vue';
import { useUiStore } from '../store/ui.js';
import { useUpdateCheck } from '../composables/useUpdateCheck.js';
import { useTransfer } from '../composables/useTransfer.js';
import { updateState } from '../store/update.js';
import { isTauri, isAutostartEnabled, setAutostart } from '../lib/tauri.js';
import { syncState, syncStatusText } from '../store/sync.js';
import { useAiStore } from '../store/ai.js';
import { useAutoArchiveStore } from '../store/autoArchive.js';
import { ARCHIVE_DAY_OPTIONS } from '../constants.js';

const ui = useUiStore();
const ai = useAiStore();
ai.init();
const { doExport } = useTransfer();
const { checkNow } = useUpdateCheck();
const desktop = isTauri();

/* —— 自动归档：偏好存 work-todo.archive.v1（store/autoArchive.js 持有） —— */
const aa = useAutoArchiveStore();
aa.init(); // idempotent — main.js 已初始化，组件测试独立挂载时兜底
const archiveOn = computed(() => aa.state.enabled);
const archiveDays = computed(() => aa.state.days);

function toggleAutoArchive() {
  aa.configure({ enabled: !aa.state.enabled });
  if (aa.state.enabled) {
    const n = aa.sweep();
    ui.showToast(n > 0 ? `已开启，本次归档 ${n} 项` : '自动归档已开启');
  } else {
    ui.showToast('自动归档已关闭');
  }
}

function setArchiveDays(days) {
  if (days === aa.state.days) return;
  aa.configure({ days });
  const n = aa.sweep();
  if (n > 0) ui.showToast(`已自动归档 ${n} 项`);
}

/* —— 开机自启动：状态存在 OS（注册表 / LaunchAgent），这里只读写它 —— */
const autostartOn = ref(false);
const autostartBusy = ref(false);
const autostartLabel = computed(() => {
  if (autostartBusy.value) return '处理中…';
  return autostartOn.value ? '已开启' : '已关闭';
});

if (desktop) isAutostartEnabled().then((on) => { autostartOn.value = on; });

async function toggleAutostart() {
  if (autostartBusy.value) return;
  autostartBusy.value = true;
  const target = !autostartOn.value;
  await setAutostart(target);
  // Re-read the real OS state — the toggle may have been refused (e.g. Linux
  // without an installed .desktop entry).
  autostartOn.value = await isAutostartEnabled();
  autostartBusy.value = false;
  if (autostartOn.value !== target) ui.showToast('设置开机自启动失败');
}

function close() {
  ui.closeSettingsModal();
}

/* —— AI 识别：开关与配置入口（配置存在 work-todo.ai.v1，store/ai.js 持有） —— */
const aiOn = computed(() => ai.state.enabled);

function toggleAi() {
  ai.configure({ enabled: !ai.state.enabled });
  ui.showToast(ai.state.enabled ? 'AI 识别已开启' : 'AI 识别已关闭');
}

function openAi() {
  ui.openAiModal(document.getElementById('btn-ai-config'));
}

const hasUpdate = computed(() => updateState.status === 'available' && !!updateState.latest);
const checkLabel = computed(() => (updateState.status === 'checking' ? '检查中…' : '检查更新'));

const syncText = computed(() => syncStatusText());
const syncDotClass = computed(() => {
  if (!syncState.configured) return '';
  if (syncState.status === 'syncing') return 'syncing';
  if (syncState.status === 'ok') return 'ok';
  return 'error';
});

function triggerImport() {
  const input = document.getElementById('import-file');
  if (input) input.click();
}

function openBackup() {
  ui.openBackupModal(document.getElementById('btn-backup'));
}

function openSync() {
  ui.openSyncModal(document.getElementById('btn-sync-settings'));
}

function checkUpdate() {
  checkNow(document.getElementById('btn-check-update'));
}

function versionClick() {
  if (hasUpdate.value) ui.openUpdateModal(document.getElementById('app-version'));
  else checkNow(document.getElementById('app-version'));
}
</script>
