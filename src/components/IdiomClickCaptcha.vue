<template>
  <transition name="idc-fade">
    <div v-if="visible" class="idc-mask" @keydown.tab="trapFocus">
      <div
        ref="dialog"
        class="idc-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
      >
        <svg v-if="transparentTilePaper" width="0" height="0" style="position:absolute;pointer-events:none;" aria-hidden="true" focusable="false">
          <defs>
            <filter :id="paperFilterId" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
              <feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 -1.4 -1.4 -1.4 0 2.95" result="colored" />
              <feComposite in="colored" in2="SourceAlpha" operator="in" />
            </filter>
          </defs>
        </svg>
        <header class="idc-header">
          <h2 :id="titleId" class="idc-title">{{ title }}</h2>
          <div class="idc-header-actions">
            <button
              v-if="phase !== 'success' && !loadFailed"
              type="button"
              class="idc-icon-button"
              title="换一题"
              aria-label="换一题"
              :disabled="submitting || loading"
              @click="loadChallenge"
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
            <button type="button" class="idc-close" :disabled="submitting" aria-label="关闭验证" @click="handleClose">&times;</button>
          </div>
        </header>

        <div class="idc-body">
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

          <section v-else-if="loading || !challenge" class="idc-scene is-loading" aria-label="正在加载题目">
            <div class="idc-scene-shimmer"></div>
          </section>

          <template v-else>
            <div class="idc-scene" :class="{ 'is-busy': submitting }">
              <img
                class="idc-scene-bg"
                :src="sceneSrc"
                alt=""
                aria-hidden="true"
                draggable="false"
                @error="onSceneError"
              />

              <button
                v-for="tile in challenge.tiles"
                :key="tile.tileId"
                type="button"
                class="idc-tile"
                :class="{ 'is-selected': orderOf(tile.tileId) > 0, 'is-broken': brokenImages[tile.tileId] }"
                :style="tileStyle(tile.tileId)"
                :disabled="tilesLocked"
                :aria-pressed="orderOf(tile.tileId) > 0"
                :aria-label="tileLabel(tile.tileId)"
                @click="selectTile(tile.tileId)"
              >
                <img
                  v-show="!brokenImages[tile.tileId]"
                  class="idc-tile-image"
                  :src="tile.image"
                  :alt="tile.alt"
                  :style="transparentTilePaper ? { filter: 'url(#' + paperFilterId + ')' } : null"
                  draggable="false"
                  @error="markBroken(tile.tileId)"
                />
                <svg
                  v-if="layoutById[tile.tileId]"
                  class="idc-char-noise"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    v-for="(line, li) in layoutById[tile.tileId].charLines"
                    :key="li"
                    :d="line.d"
                    :stroke="line.stroke"
                    :stroke-width="line.width"
                    fill="none"
                    stroke-linecap="round"
                    opacity="0.82"
                  />
                </svg>
                <span v-if="brokenImages[tile.tileId]" class="idc-tile-fallback">{{ tile.alt }}</span>
                <span v-if="orderOf(tile.tileId) > 0" class="idc-order" aria-hidden="true">{{ orderOf(tile.tileId) }}</span>
              </button>

              <svg
                class="idc-noise-layer"
                viewBox="0 0 400 180"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  v-for="(p, i) in sceneLayout.noisePaths"
                  :key="'p' + i"
                  :d="p.d"
                  :stroke="p.stroke"
                  :stroke-width="p.width"
                  :opacity="p.opacity"
                  fill="none"
                  stroke-linecap="round"
                />
                <circle
                  v-for="(d, i) in sceneLayout.noiseDots"
                  :key="'d' + i"
                  :cx="d.cx"
                  :cy="d.cy"
                  :r="d.r"
                  :fill="d.fill"
                  :opacity="d.opacity"
                />
              </svg>
            </div>

            <button
              v-if="!autoSubmit"
              type="button"
              class="idc-prompt-bar is-button is-primary"
              :class="{ 'is-ready': canSubmit }"
              :disabled="!canSubmit"
              @click="submit"
            >{{ promptBarText }}</button>
            <div v-else class="idc-prompt-bar" :class="'is-' + barTone" aria-live="polite">
              <span v-if="barTone === 'normal'" class="idc-prompt-dots" aria-hidden="true">
                <i v-for="n in expectedCount" :key="n" :class="{ 'is-on': n <= selectedIds.length }"></i>
              </span>
              <span>{{ promptBarText }}</span>
            </div>

            <div class="idc-actions">
              <div class="idc-meta">
                <span>已选 {{ selectedIds.length }} / {{ expectedCount }}</span>
                <span class="idc-countdown">剩余 {{ remainingSeconds }} 秒</span>
              </div>
              <div class="idc-action-links">
                <button type="button" class="idc-link-button" :disabled="tilesLocked || selectedIds.length === 0" @click="resetSelection">清空重选</button>
                <button type="button" class="idc-link-button" :disabled="submitting || loading" @click="loadChallenge">换一题</button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
import { computeClientHash, normalizeSmsError } from '../api/captcha.js';
import { buildSceneLayout, DEFAULT_SCENE_IMAGE } from '../utils/scene.js';

export default {
  name: 'IdiomClickCaptcha',
  props: {
    /** 与 .sync 配合：visible 变为 true 时加载题目，关闭时回写 false。 */
    visible: { type: Boolean, default: false },
    /** createCaptchaApi() 返回的适配器（含 fetchChallenge、verify、可选 sendSms）。 */
    api: { type: Object, required: true },
    /** 开发者自己的短信发送函数：(context) => Promise<any>；传入后优先于适配器 sendSms。 */
    sendSms: { type: Function, default: null },
    /** 透传给 sendSms(context).phone 的参数，不会传给验证码后端。 */
    phone: { type: String, default: '' },
    title: { type: String, default: '请完成安全验证' },
    /** 验证成功后自动关闭的延迟（毫秒），0 表示不自动关闭。 */
    autoCloseDelay: { type: Number, default: 800 },
    /** 点满目标字数后自动提交验证（参考图交互），false 时显示手动确认按钮。 */
    autoSubmit: { type: Boolean, default: true },
    /** 场景横幅背景图 URL；为空时使用 sceneImages 随机选取或内置本地场景。 */
    sceneImage: { type: String, default: '' },
    /** 多张场景背景图 URL 池，每次换题随机选取一张。 */
    sceneImages: { type: Array, default: () => [] },
    /** 将浅色纸底字图透明化后直接融入场景（默认开启；深底或自带背景素材可传 false）。 */
    transparentTilePaper: { type: Boolean, default: true },
    /** 自定义验证通过提示文案（不传则按短信状态自动生成）。 */
    successMessage: { type: String, default: '' },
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
      smsFailed: false,
      smsAutoReload: false,
      remainingSeconds: 0,
      waitSeconds: 0,
      progressPercent: 0,
      requestSeq: 0,
      sceneFailed: false,
      scenePick: '',
    };
  },
  computed: {
    paperFilterId() {
      return `idc-paper-alpha-${this._uid}`;
    },
    expectedCount() {
      return this.challenge ? this.challenge.selectCount : 0;
    },
    canSubmit() {
      return this.isComplete() && !this.submitting && !this.loading && this.waitSeconds === 0 && !this.smsFailed;
    },
    tilesLocked() {
      return this.submitting || this.waitSeconds > 0 || !this.challenge || this.smsFailed;
    },
    hasCustomSms() {
      return typeof this.sendSms === 'function' || typeof (this.api && this.api.sendSms) === 'function';
    },
    successText() {
      if (this.successMessage) {
        return this.successMessage;
      }
      if (this.smsStatus === 'skipped' || this.smsStatus === '') {
        return '你已通过本次验证';
      }
      return '验证码已发送，请注意查收';
    },
    sceneLayout() {
      if (!this.challenge) {
        return { items: [], noisePaths: [], noiseDots: [] };
      }
      return buildSceneLayout(this.challenge.tiles, `${this.challenge.nonce}:${this.challenge.challengeId}`);
    },
    layoutById() {
      const map = {};
      for (const item of this.sceneLayout.items) {
        map[item.tileId] = item;
      }
      return map;
    },
    sceneSrc() {
      if (this.sceneFailed || (!this.sceneImage && !this.scenePick)) {
        return DEFAULT_SCENE_IMAGE;
      }
      return this.sceneImage || this.scenePick || DEFAULT_SCENE_IMAGE;
    },
    barTone() {
      if (this.submitting) {
        return 'submitting';
      }
      if (this.waitSeconds > 0) {
        return 'wait';
      }
      if (this.smsFailed) {
        return 'error';
      }
      return 'normal';
    },
    promptBarText() {
      if (this.submitting) {
        return '正在验证…';
      }
      if (this.waitSeconds > 0) {
        return '请等待 ' + this.waitSeconds + ' 秒';
      }
      if (this.smsFailed) {
        return this.smsAutoReload ? '短信发送失败，即将自动更换新题…' : '短信发送失败，请点击「换一题」重新验证';
      }
      if (!this.challenge) {
        return '正在加载题目…';
      }
      if (!this.autoSubmit && this.isComplete()) {
        return '确认并发送';
      }
      const count = this.selectedIds.length;
      if (count === 0) {
        return this.challenge.prompt ? `请按「${this.challenge.prompt}」语序依次点击文字` : '请按语序依次点击文字';
      }
      if (count >= this.expectedCount) {
        return '已选完，正在提交';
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
    pickScene() {
      this.sceneFailed = false;
      if (Array.isArray(this.sceneImages) && this.sceneImages.length > 0) {
        this.scenePick = this.sceneImages[Math.floor(Math.random() * this.sceneImages.length)];
      } else {
        this.scenePick = '';
      }
    },
    onSceneError() {
      if (this.sceneSrc !== DEFAULT_SCENE_IMAGE) {
        this.sceneFailed = true;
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
      this.smsFailed = false;
      this.smsAutoReload = false;
      this.smsStatus = '';
      this.challenge = null;
      this.resetSelection();
      this.notice = null;
      this.waitSeconds = 0;
      this.pickScene();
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
        this.$emit('error', this.errorPayload(error, 'fetch'));
      } finally {
        if (seq === this.requestSeq) {
          this.loading = false;
        }
      }
    },
    tileStyle(tileId) {
      const layout = this.layoutById[tileId];
      if (!layout) {
        return {};
      }
      return {
        left: layout.x + '%',
        top: layout.y + '%',
        width: layout.width + '%',
        transform: `translate(-50%, -50%) rotate(${layout.rotate}deg)`,
        '--idc-rot': `${layout.rotate}deg`,
      };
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
      if (this.autoSubmit && this.isComplete() && this.waitSeconds === 0) {
        if (this.timers.autoSubmit) {
          clearTimeout(this.timers.autoSubmit);
        }
        this.timers.autoSubmit = setTimeout(() => {
          this.timers.autoSubmit = null;
          this.submit();
        }, 160);
      }
    },
    resetSelection() {
      if (this.timers && this.timers.autoSubmit) {
        clearTimeout(this.timers.autoSubmit);
        this.timers.autoSubmit = null;
      }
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
    async runVerifyStage(basePayload) {
      if (typeof this.api.verify === 'function') {
        return { data: await this.api.verify(basePayload), legacy: false };
      }
      if (typeof this.api.verifyAndSend === 'function') {
        // 兼容旧版只提供 verifyAndSend 的自定义 api；显式传 phone: null 避免后端直接发短信。
        return { data: await this.api.verifyAndSend({ ...basePayload, phone: null }), legacy: true };
      }
      throw new Error('api 必须实现 verify(payload) 或 verifyAndSend(payload)');
    },
    async runSmsStage(context, verifyData, legacyComposite) {
      if (typeof this.sendSms === 'function') {
        try {
          const result = await this.sendSms(context);
          return this.wrapCustomSmsResult(result);
        } catch (error) {
          throw normalizeSmsError(error);
        }
      }
      if (legacyComposite) {
        // 旧版自定义 api 的 verifyAndSend 已自行完成发送流程，直接使用其结果。
        return verifyData;
      }
      if (typeof this.api.sendSms === 'function') {
        return await this.api.sendSms(context);
      }
      return { verified: true, sms: { status: 'skipped', provider: '' } };
    },
    wrapCustomSmsResult(result) {
      if (result && typeof result === 'object' && result.sms) {
        return result;
      }
      if (result && typeof result === 'object' && typeof result.status === 'string') {
        return { verified: true, sms: result, result };
      }
      return { verified: true, sms: { status: 'sent', provider: 'custom' }, result };
    },
    async submit() {
      if (!this.canSubmit || !this.challenge) {
        return;
      }
      const challenge = this.challenge;
      const basePayload = {
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        selectedTileIds: this.selectedIds.slice(),
      };
      this.submitting = true;
      this.notice = null;
      this.smsStatus = '';
      this.smsFailed = false;
      if (this.timers.autoSubmit) {
        clearTimeout(this.timers.autoSubmit);
        this.timers.autoSubmit = null;
      }

      let verifyData;
      let legacyComposite = false;
      try {
        const verified = await this.runVerifyStage(basePayload);
        verifyData = verified.data;
        legacyComposite = verified.legacy;
      } catch (error) {
        this.submitting = false;
        this.handleVerifyError(error, 'verify');
        this.$emit('error', this.errorPayload(error, 'verify'));
        return;
      }

      const needsSmsContext = legacyComposite || typeof this.sendSms === 'function' || typeof this.api.sendSms === 'function';
      let clientHash = (verifyData && verifyData.clientHash) || null;
      if (!clientHash && needsSmsContext) {
        clientHash = await computeClientHash(basePayload.challengeId, basePayload.nonce, basePayload.selectedTileIds);
      }
      const context = {
        challengeId: basePayload.challengeId,
        nonce: basePayload.nonce,
        selectedTileIds: basePayload.selectedTileIds.slice(),
        clientHash,
        phone: this.phone || '',
        verified: true,
        verifyData,
      };

      // 人机验证通过即抛出 verified，开发者可选择完全自行处理后续发送逻辑。
      this.$emit('verified', context);

      try {
        const smsResult = await this.runSmsStage(context, verifyData, legacyComposite);
        const smsMeta = (smsResult && smsResult.sms) || { status: 'skipped', provider: '' };
        this.smsStatus = smsMeta.status || (this.hasCustomSms ? 'sent' : 'skipped');
        this.phase = 'success';
        this.stopCountdown();
        this.submitting = false;
        this.$emit('success', {
          verified: true,
          challengeId: challenge.challengeId,
          nonce: challenge.nonce,
          selectedTileIds: basePayload.selectedTileIds,
          sms: smsMeta,
          result: smsResult,
        });
        if (this.autoCloseDelay > 0) {
          this.timers.autoClose = setTimeout(() => this.handleClose(), this.autoCloseDelay);
        }
      } catch (error) {
        this.submitting = false;
        this.handleVerifyError(error, 'sendSms');
        this.$emit('error', this.errorPayload(error, 'sendSms'));
      }
    },
    handleVerifyError(error, stage = 'verify') {
      const action = (error && error.action) || (error && error.data && error.data.action) || 'none';
      const data = (error && error.data) || {};
      const message = (error && error.message) || (stage === 'sendSms' ? '短信发送失败，请重试' : '验证失败，请重试');

      if (stage === 'sendSms') {
        // 人机验证通过后挑战已在后端消费，不能在旧 challengeId 上继续重试，必须换新题。
        this.resetSelection();
        this.smsFailed = true;
        const text = action === 'wait' && data.retryAfter ? `${message}（约 ${data.retryAfter} 秒后可再次发送）` : message;
        this.smsAutoReload = action !== 'none';
        this.noticeKey += 1;
        this.notice = { type: 'error', text };
        if (action === 'none') {
          return;
        }
        this.timers.reload = setTimeout(async () => {
          this.timers.reload = null;
          await this.loadChallenge();
          if (!this.loadFailed && this.challenge) {
            this.noticeKey += 1;
            this.notice = { type: 'error', text };
          }
        }, 1200);
        return;
      }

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
        this.timers.reload = setTimeout(() => { this.loadChallenge(); }, 1200);
      } else {
        this.notice = { type: 'error', text: message };
      }
    },
    errorPayload(error, stage = 'verify') {
      return {
        code: (error && error.code) || '',
        message: (error && error.message) || '',
        action: (error && error.action) || (error && error.data && error.data.action) || 'none',
        status: (error && error.status) || 0,
        data: (error && error.data) || {},
        stage,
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
      ['wait', 'reload', 'autoClose', 'autoSubmit'].forEach((name) => {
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
