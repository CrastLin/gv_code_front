<template>
  <transition name="idc-fade">
    <div v-if="visible" class="idc-mask" @keydown.tab="trapFocus">
      <div
        ref="dialog"
        class="idc-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titleId"
        tabindex="-1"
      >
        <button type="button" class="idc-close" :disabled="submitting" aria-label="关闭验证" @click="handleClose">&times;</button>

        <header class="idc-header">
          <p class="idc-eyebrow">安全验证</p>
          <h2 :id="titleId" class="idc-title">{{ title }}</h2>
          <p v-if="phase !== 'success'" class="idc-subtitle">
            <template v-if="challenge">请按「<strong>{{ challenge.prompt }}</strong>」的顺序，依次点选对应的字</template>
            <template v-else>按成语顺序依次点选，完成后即可发送验证码</template>
          </p>
        </header>

        <p v-if="notice" :key="noticeKey" class="idc-notice" :class="'is-' + notice.type" role="alert">{{ notice.text }}</p>

        <section v-if="phase === 'success'" class="idc-success" aria-live="polite">
          <span class="idc-success-icon" aria-hidden="true"></span>
          <p class="idc-success-title">验证通过</p>
          <p class="idc-success-text">{{ successText }}</p>
        </section>

        <section v-else-if="loadFailed" class="idc-state">
          <p class="idc-state-text">{{ lastError.message }}</p>
          <button type="button" class="idc-button is-primary" @click="loadChallenge">重新加载</button>
        </section>

        <section v-else-if="loading || !challenge" class="idc-grid is-loading" aria-label="正在加载题目">
          <div v-for="n in 6" :key="n" class="idc-skeleton"></div>
        </section>

        <section v-else class="idc-board">
          <div class="idc-grid" :class="'has-' + challenge.tiles.length">
            <button
              v-for="tile in challenge.tiles"
              :key="tile.tileId"
              type="button"
              class="idc-tile"
              :class="{ 'is-selected': orderOf(tile.tileId) > 0, 'is-broken': brokenImages[tile.tileId] }"
              :disabled="tilesLocked"
              :aria-pressed="orderOf(tile.tileId) > 0"
              :aria-label="tileLabel(tile.tileId)"
              @click="selectTile(tile.tileId)"
            >
              <img v-show="!brokenImages[tile.tileId]" class="idc-tile-image" :src="tile.image" :alt="tile.alt" draggable="false" @error="markBroken(tile.tileId)" />
              <span v-if="brokenImages[tile.tileId]" class="idc-tile-fallback">图片加载失败</span>
              <span v-if="orderOf(tile.tileId) > 0" class="idc-order" aria-hidden="true">{{ orderOf(tile.tileId) }}</span>
            </button>
          </div>

          <div class="idc-progress" aria-hidden="true">
            <span :style="{ width: progressPercent + '%' }"></span>
          </div>
          <p class="idc-hint">{{ stepHint }}</p>

          <div class="idc-actions">
            <div class="idc-meta">
              <span>已选 {{ selectedIds.length }} / {{ expectedCount }}</span>
              <span class="idc-countdown">剩余 {{ remainingSeconds }} 秒</span>
            </div>
            <button type="button" class="idc-button" :disabled="tilesLocked || selectedIds.length === 0" @click="resetSelection">清空重选</button>
            <button type="button" class="idc-button" :disabled="tilesLocked" @click="loadChallenge">换一题</button>
            <button type="button" class="idc-button is-primary" :disabled="!canSubmit" @click="submit">
              {{ submitting ? '正在验证…' : (waitSeconds > 0 ? '请等待 ' + waitSeconds + ' 秒' : '确认并发送') }}
            </button>
          </div>
        </section>
      </div>
    </div>
  </transition>
</template>

<script>
export default {
  name: 'IdiomClickCaptcha',
  props: {
    /** 与 .sync 配合：visible 变为 true 时加载题目，关闭时回写 false。 */
    visible: { type: Boolean, default: false },
    /** 由 createCaptchaApi(http) 创建：fetchChallenge()、verifyAndSend(payload)。 */
    api: { type: Object, required: true },
    phone: { type: String, default: '' },
    title: { type: String, default: '请完成安全验证' },
    /** 验证成功后自动关闭的延迟（毫秒），0 表示不自动关闭。 */
    autoCloseDelay: { type: Number, default: 800 },
  },
  data() {
    return {
      titleId: `idc-title-${this._uid}`,
      phase: 'ready',
      loading: false,
      submitting: false,
      loadFailed: false,
      challenge: null,
      selectedIds: [],
      brokenImages: {},
      notice: null,
      noticeKey: 0,
      lastError: { message: '' },
      smsStatus: '',
      remainingSeconds: 0,
      waitSeconds: 0,
      progressPercent: 0,
      requestSeq: 0,
    };
  },
  computed: {
    expectedCount() {
      return this.challenge ? this.challenge.selectCount : 0;
    },
    canSubmit() {
      return this.isComplete() && !this.submitting && !this.loading && this.waitSeconds === 0;
    },
    tilesLocked() {
      return this.submitting || this.waitSeconds > 0 || !this.challenge;
    },
    successText() {
      if (this.smsStatus === 'skipped') {
        return '你已通过本次验证';
      }
      return this.smsStatus ? '验证码已发送，请注意查收' : '验证通过，正在为你继续';
    },
    stepHint() {
      if (!this.challenge) {
        return '';
      }
      const count = this.selectedIds.length;
      if (count === 0) {
        return '请点击成语的第一个字';
      }
      if (count >= this.expectedCount) {
        return '已选完，请点击“确认并发送”';
      }
      const numerals = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
      return '已选 ' + count + ' 个，请继续点击第' + (numerals[count] || count + 1) + '个字';
    },
  },
  watch: {
    visible(shown) {
      if (shown) {
        this.open();
      } else {
        this.clearTimers();
        this.removeDocumentListener();
      }
    },
  },
  created() {
    // 计时器与焦点引用不参与渲染，故意不放进 data 以避免无谓的响应式开销。
    this.timers = {};
    this.previouslyFocused = null;
  },
  mounted() {
    if (this.visible) {
      this.open();
    }
  },
  beforeDestroy() {
    this.clearTimers();
    this.removeDocumentListener();
  },
  deactivated() {
    this.clearTimers();
    this.removeDocumentListener();
  },
  methods: {
    open() {
      this.previouslyFocused = typeof document !== 'undefined' ? document.activeElement : null;
      this.addDocumentListener();
      this.loadChallenge();
    },
    handleClose() {
      if (this.submitting) {
        return;
      }
      this.clearTimers();
      this.removeDocumentListener();
      this.$emit('update:visible', false);
      this.$emit('close');
      const target = this.previouslyFocused;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    },
    addDocumentListener() {
      if (typeof document === 'undefined') {
        return;
      }
      this.removeDocumentListener();
      document.addEventListener('keydown', this.onDocumentKeydown);
    },
    removeDocumentListener() {
      if (typeof document !== 'undefined') {
        document.removeEventListener('keydown', this.onDocumentKeydown);
      }
    },
    onDocumentKeydown(event) {
      if (this.visible && (event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27)) {
        this.handleClose();
      }
    },
    /** 焦点只在弹窗内循环，Tab 不会跑到遮罩后面的页面。 */
    trapFocus(event) {
      const dialog = this.$refs.dialog;
      if (!dialog || typeof dialog.querySelectorAll !== 'function') {
        return;
      }
      const focusables = Array.from(dialog.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const outside = !active || active !== dialog && !dialog.contains(active);
      if (event.shiftKey ? (active === first || outside) : (active === last || outside)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    },
    async loadChallenge() {
      if (this.submitting) {
        return;
      }
      this.clearTimers();
      this.requestSeq += 1;
      const seq = this.requestSeq;
      this.phase = 'ready';
      this.loading = true;
      this.loadFailed = false;
      this.challenge = null;
      this.resetSelection();
      this.notice = null;
      this.waitSeconds = 0;
      try {
        const challenge = await this.api.fetchChallenge();
        if (seq !== this.requestSeq) {
          return;
        }
        this.challenge = challenge;
        this.startCountdown(challenge.ttl);
        this.$nextTick(this.focusDialog);
      } catch (error) {
        if (seq !== this.requestSeq) {
          return;
        }
        this.lastError = error;
        this.loadFailed = true;
        this.$emit('error', this.errorPayload(error));
      } finally {
        if (seq === this.requestSeq) {
          this.loading = false;
        }
      }
    },
    selectTile(tileId) {
      if (this.tilesLocked) {
        return;
      }
      const index = this.selectedIds.indexOf(tileId);
      if (index !== -1) {
        this.selectedIds.splice(index, 1);
      } else if (this.selectedIds.length < this.expectedCount) {
        this.selectedIds.push(tileId);
      }
      this.progressPercent = this.expectedCount ? (this.selectedIds.length / this.expectedCount) * 100 : 0;
    },
    resetSelection() {
      this.selectedIds = [];
      this.progressPercent = 0;
    },
    orderOf(tileId) {
      const index = this.selectedIds.indexOf(tileId);
      return index === -1 ? 0 : index + 1;
    },
    tileLabel(tileId) {
      const tile = this.challenge.tiles.find((item) => item.tileId === tileId);
      const order = this.orderOf(tileId);
      if (!tile) {
        return '候选图块';
      }
      return order > 0 ? `${tile.alt}，已选第 ${order} 个` : `${tile.alt}，未选择`;
    },
    isComplete() {
      return this.expectedCount > 0 && this.selectedIds.length === this.expectedCount;
    },
    async submit() {
      if (!this.canSubmit) {
        return;
      }
      const challenge = this.challenge;
      const payload = {
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        selectedTileIds: this.selectedIds.slice(),
        phone: this.phone,
      };
      this.submitting = true;
      this.notice = null;
      try {
        const data = await this.api.verifyAndSend(payload);
        this.smsStatus = data && data.sms ? data.sms.status : '';
        this.phase = 'success';
        this.stopCountdown();
        this.$emit('success', { sms: data && data.sms, challengeId: challenge.challengeId });
        if (this.autoCloseDelay > 0) {
          this.timers.autoClose = setTimeout(() => this.handleClose(), this.autoCloseDelay);
        }
      } catch (error) {
        this.handleVerifyError(error);
        this.$emit('error', this.errorPayload(error));
      } finally {
        this.submitting = false;
      }
    },
    handleVerifyError(error) {
      const action = (error && error.action) || 'none';
      const data = (error && error.data) || {};
      const message = (error && error.message) || '验证失败，请重试';
      if (action === 'wait') {
        this.notice = { type: 'info', text: message };
        this.waitSeconds = data.retryAfter || 5;
        this.timers.wait = setInterval(() => {
          this.waitSeconds -= 1;
          if (this.waitSeconds <= 0) {
            this.waitSeconds = 0;
            clearInterval(this.timers.wait);
          }
        }, 1000);
        return;
      }
      this.resetSelection();
      this.noticeKey += 1;
      if (action === 'retry') {
        const left = typeof data.attemptsRemaining === 'number' ? '，还可尝试 ' + data.attemptsRemaining + ' 次' : '';
        this.notice = { type: 'error', text: message + left };
      } else if (action === 'reload') {
        this.notice = { type: 'error', text: message };
        this.timers.reload = setTimeout(this.loadChallenge, 1200);
      } else {
        this.notice = { type: 'error', text: message };
      }
    },
    errorPayload(error) {
      return {
        code: (error && error.code) || '',
        message: (error && error.message) || '',
        action: (error && error.action) || 'none',
        status: (error && error.status) || 0,
        data: (error && error.data) || {},
      };
    },
    markBroken(tileId) {
      this.$set(this.brokenImages, tileId, true);
    },
    startCountdown(ttl) {
      this.stopCountdown();
      this.remainingSeconds = ttl;
      this.timers.countdown = setInterval(() => {
        this.remainingSeconds -= 1;
        if (this.remainingSeconds <= 0) {
          this.stopCountdown();
          this.notice = { type: 'info', text: '验证已过期，正在换一题' };
          this.resetSelection();
          this.timers.reload = setTimeout(() => this.loadChallenge(), 800);
        }
      }, 1000);
    },
    stopCountdown() {
      if (this.timers.countdown) {
        clearInterval(this.timers.countdown);
        this.timers.countdown = null;
      }
    },
    clearTimers() {
      this.stopCountdown();
      ['wait', 'reload', 'autoClose'].forEach((name) => {
        if (this.timers[name]) {
          clearTimeout(this.timers[name]);
          clearInterval(this.timers[name]);
          this.timers[name] = null;
        }
      });
    },
    focusDialog() {
      const dialog = this.$refs.dialog;
      if (dialog && typeof dialog.focus === 'function') {
        dialog.focus();
      }
    },
  },
};
</script>

<style src="../styles/idiom-captcha.css"></style>
