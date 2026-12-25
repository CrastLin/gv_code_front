function d(e, t, s, i, n, a, o, E) {
  var c = typeof e == "function" ? e.options : e;
  return t && (c.render = t, c.staticRenderFns = s, c._compiled = !0), {
    exports: e,
    options: c
  };
}
const u = {
  name: "IdiomClickCaptcha",
  props: {
    /** 与 .sync 配合：visible 变为 true 时加载题目，关闭时回写 false。 */
    visible: { type: Boolean, default: !1 },
    /** 由 createCaptchaApi(http) 创建：fetchChallenge()、verifyAndSend(payload)。 */
    api: { type: Object, required: !0 },
    phone: { type: String, default: "" },
    title: { type: String, default: "请完成安全验证" },
    /** 验证成功后自动关闭的延迟（毫秒），0 表示不自动关闭。 */
    autoCloseDelay: { type: Number, default: 800 }
  },
  data() {
    return {
      titleId: `idc-title-${this._uid}`,
      phase: "ready",
      loading: !1,
      submitting: !1,
      loadFailed: !1,
      challenge: null,
      selectedIds: [],
      brokenImages: {},
      notice: null,
      noticeKey: 0,
      lastError: { message: "" },
      smsStatus: "",
      remainingSeconds: 0,
      waitSeconds: 0,
      progressPercent: 0,
      requestSeq: 0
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
      return this.smsStatus === "skipped" ? "你已通过本次验证" : this.smsStatus ? "验证码已发送，请注意查收" : "验证通过，正在为你继续";
    },
    stepHint() {
      if (!this.challenge)
        return "";
      const e = this.selectedIds.length;
      if (e === 0)
        return "请点击成语的第一个字";
      if (e >= this.expectedCount)
        return "已选完，请点击“确认并发送”";
      const t = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
      return "已选 " + e + " 个，请继续点击第" + (t[e] || e + 1) + "个字";
    }
  },
  watch: {
    visible(e) {
      e ? this.open() : (this.clearTimers(), this.removeDocumentListener());
    }
  },
  created() {
    this.timers = {}, this.previouslyFocused = null;
  },
  mounted() {
    this.visible && this.open();
  },
  beforeDestroy() {
    this.clearTimers(), this.removeDocumentListener();
  },
  deactivated() {
    this.clearTimers(), this.removeDocumentListener();
  },
  methods: {
    open() {
      this.previouslyFocused = typeof document < "u" ? document.activeElement : null, this.addDocumentListener(), this.loadChallenge();
    },
    handleClose() {
      if (this.submitting)
        return;
      this.clearTimers(), this.removeDocumentListener(), this.$emit("update:visible", !1), this.$emit("close");
      const e = this.previouslyFocused;
      e && typeof e.focus == "function" && e.focus();
    },
    addDocumentListener() {
      typeof document > "u" || (this.removeDocumentListener(), document.addEventListener("keydown", this.onDocumentKeydown));
    },
    removeDocumentListener() {
      typeof document < "u" && document.removeEventListener("keydown", this.onDocumentKeydown);
    },
    onDocumentKeydown(e) {
      this.visible && (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) && this.handleClose();
    },
    /** 焦点只在弹窗内循环，Tab 不会跑到遮罩后面的页面。 */
    trapFocus(e) {
      const t = this.$refs.dialog;
      if (!t || typeof t.querySelectorAll != "function")
        return;
      const s = Array.from(t.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (s.length === 0)
        return;
      const i = s[0], n = s[s.length - 1], a = typeof document < "u" ? document.activeElement : null, o = !a || a !== t && !t.contains(a);
      (e.shiftKey ? a === i || o : a === n || o) && (e.preventDefault(), (e.shiftKey ? n : i).focus());
    },
    async loadChallenge() {
      if (this.submitting)
        return;
      this.clearTimers(), this.requestSeq += 1;
      const e = this.requestSeq;
      this.phase = "ready", this.loading = !0, this.loadFailed = !1, this.challenge = null, this.resetSelection(), this.notice = null, this.waitSeconds = 0;
      try {
        const t = await this.api.fetchChallenge();
        if (e !== this.requestSeq)
          return;
        this.challenge = t, this.startCountdown(t.ttl), this.$nextTick(this.focusDialog);
      } catch (t) {
        if (e !== this.requestSeq)
          return;
        this.lastError = t, this.loadFailed = !0, this.$emit("error", this.errorPayload(t));
      } finally {
        e === this.requestSeq && (this.loading = !1);
      }
    },
    selectTile(e) {
      if (this.tilesLocked)
        return;
      const t = this.selectedIds.indexOf(e);
      t !== -1 ? this.selectedIds.splice(t, 1) : this.selectedIds.length < this.expectedCount && this.selectedIds.push(e), this.progressPercent = this.expectedCount ? this.selectedIds.length / this.expectedCount * 100 : 0;
    },
    resetSelection() {
      this.selectedIds = [], this.progressPercent = 0;
    },
    orderOf(e) {
      const t = this.selectedIds.indexOf(e);
      return t === -1 ? 0 : t + 1;
    },
    tileLabel(e) {
      const t = this.challenge.tiles.find((i) => i.tileId === e), s = this.orderOf(e);
      return t ? s > 0 ? `${t.alt}，已选第 ${s} 个` : `${t.alt}，未选择` : "候选图块";
    },
    isComplete() {
      return this.expectedCount > 0 && this.selectedIds.length === this.expectedCount;
    },
    async submit() {
      if (!this.canSubmit)
        return;
      const e = this.challenge, t = {
        challengeId: e.challengeId,
        nonce: e.nonce,
        selectedTileIds: this.selectedIds.slice(),
        phone: this.phone
      };
      this.submitting = !0, this.notice = null;
      try {
        const s = await this.api.verifyAndSend(t);
        this.smsStatus = s && s.sms ? s.sms.status : "", this.phase = "success", this.stopCountdown(), this.$emit("success", { sms: s && s.sms, challengeId: e.challengeId }), this.autoCloseDelay > 0 && (this.timers.autoClose = setTimeout(() => this.handleClose(), this.autoCloseDelay));
      } catch (s) {
        this.handleVerifyError(s), this.$emit("error", this.errorPayload(s));
      } finally {
        this.submitting = !1;
      }
    },
    handleVerifyError(e) {
      const t = e && e.action || "none", s = e && e.data || {}, i = e && e.message || "验证失败，请重试";
      if (t === "wait") {
        this.notice = { type: "info", text: i }, this.waitSeconds = s.retryAfter || 5, this.timers.wait = setInterval(() => {
          this.waitSeconds -= 1, this.waitSeconds <= 0 && (this.waitSeconds = 0, clearInterval(this.timers.wait));
        }, 1e3);
        return;
      }
      if (this.resetSelection(), this.noticeKey += 1, t === "retry") {
        const n = typeof s.attemptsRemaining == "number" ? "，还可尝试 " + s.attemptsRemaining + " 次" : "";
        this.notice = { type: "error", text: i + n };
      } else t === "reload" ? (this.notice = { type: "error", text: i }, this.timers.reload = setTimeout(this.loadChallenge, 1200)) : this.notice = { type: "error", text: i };
    },
    errorPayload(e) {
      return {
        code: e && e.code || "",
        message: e && e.message || "",
        action: e && e.action || "none",
        status: e && e.status || 0,
        data: e && e.data || {}
      };
    },
    markBroken(e) {
      this.$set(this.brokenImages, e, !0);
    },
    startCountdown(e) {
      this.stopCountdown(), this.remainingSeconds = e, this.timers.countdown = setInterval(() => {
        this.remainingSeconds -= 1, this.remainingSeconds <= 0 && (this.stopCountdown(), this.notice = { type: "info", text: "验证已过期，正在换一题" }, this.resetSelection(), this.timers.reload = setTimeout(() => this.loadChallenge(), 800));
      }, 1e3);
    },
    stopCountdown() {
      this.timers.countdown && (clearInterval(this.timers.countdown), this.timers.countdown = null);
    },
    clearTimers() {
      this.stopCountdown(), ["wait", "reload", "autoClose"].forEach((e) => {
        this.timers[e] && (clearTimeout(this.timers[e]), clearInterval(this.timers[e]), this.timers[e] = null);
      });
    },
    focusDialog() {
      const e = this.$refs.dialog;
      e && typeof e.focus == "function" && e.focus();
    }
  }
};
var h = function() {
  var t = this, s = t._self._c;
  return s("transition", { attrs: { name: "idc-fade" } }, [t.visible ? s("div", { staticClass: "idc-mask", on: { keydown: function(i) {
    return !i.type.indexOf("key") && t._k(i.keyCode, "tab", 9, i.key, "Tab") ? null : t.trapFocus.apply(null, arguments);
  } } }, [s("div", { ref: "dialog", staticClass: "idc-dialog", attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": "titleId", tabindex: "-1" } }, [s("button", { staticClass: "idc-close", attrs: { type: "button", disabled: t.submitting, "aria-label": "关闭验证" }, on: { click: t.handleClose } }, [t._v("×")]), s("header", { staticClass: "idc-header" }, [s("p", { staticClass: "idc-eyebrow" }, [t._v("安全验证")]), s("h2", { staticClass: "idc-title", attrs: { id: t.titleId } }, [t._v(t._s(t.title))]), t.phase !== "success" ? s("p", { staticClass: "idc-subtitle" }, [t.challenge ? [t._v("请按「"), s("strong", [t._v(t._s(t.challenge.prompt))]), t._v("」的顺序，依次点选对应的字")] : [t._v("按成语顺序依次点选，完成后即可发送验证码")]], 2) : t._e()]), t.notice ? s("p", { key: t.noticeKey, staticClass: "idc-notice", class: "is-" + t.notice.type, attrs: { role: "alert" } }, [t._v(t._s(t.notice.text))]) : t._e(), t.phase === "success" ? s("section", { staticClass: "idc-success", attrs: { "aria-live": "polite" } }, [s("span", { staticClass: "idc-success-icon", attrs: { "aria-hidden": "true" } }), s("p", { staticClass: "idc-success-title" }, [t._v("验证通过")]), s("p", { staticClass: "idc-success-text" }, [t._v(t._s(t.successText))])]) : t.loadFailed ? s("section", { staticClass: "idc-state" }, [s("p", { staticClass: "idc-state-text" }, [t._v(t._s(t.lastError.message))]), s("button", { staticClass: "idc-button is-primary", attrs: { type: "button" }, on: { click: t.loadChallenge } }, [t._v("重新加载")])]) : t.loading || !t.challenge ? s("section", { staticClass: "idc-grid is-loading", attrs: { "aria-label": "正在加载题目" } }, t._l(6, function(i) {
    return s("div", { key: i, staticClass: "idc-skeleton" });
  }), 0) : s("section", { staticClass: "idc-board" }, [s("div", { staticClass: "idc-grid", class: "has-" + t.challenge.tiles.length }, t._l(t.challenge.tiles, function(i) {
    return s("button", { key: i.tileId, staticClass: "idc-tile", class: { "is-selected": t.orderOf(i.tileId) > 0, "is-broken": t.brokenImages[i.tileId] }, attrs: { type: "button", disabled: t.tilesLocked, "aria-pressed": t.orderOf(i.tileId) > 0, "aria-label": t.tileLabel(i.tileId) }, on: { click: function(n) {
      return t.selectTile(i.tileId);
    } } }, [s("img", { directives: [{ name: "show", rawName: "v-show", value: !t.brokenImages[i.tileId], expression: "!brokenImages[tile.tileId]" }], staticClass: "idc-tile-image", attrs: { src: i.image, alt: i.alt, draggable: "false" }, on: { error: function(n) {
      return t.markBroken(i.tileId);
    } } }), t.brokenImages[i.tileId] ? s("span", { staticClass: "idc-tile-fallback" }, [t._v("图片加载失败")]) : t._e(), t.orderOf(i.tileId) > 0 ? s("span", { staticClass: "idc-order", attrs: { "aria-hidden": "true" } }, [t._v(t._s(t.orderOf(i.tileId)))]) : t._e()]);
  }), 0), s("div", { staticClass: "idc-progress", attrs: { "aria-hidden": "true" } }, [s("span", { style: { width: t.progressPercent + "%" } })]), s("p", { staticClass: "idc-hint" }, [t._v(t._s(t.stepHint))]), s("div", { staticClass: "idc-actions" }, [s("div", { staticClass: "idc-meta" }, [s("span", [t._v("已选 " + t._s(t.selectedIds.length) + " / " + t._s(t.expectedCount))]), s("span", { staticClass: "idc-countdown" }, [t._v("剩余 " + t._s(t.remainingSeconds) + " 秒")])]), s("button", { staticClass: "idc-button", attrs: { type: "button", disabled: t.tilesLocked || t.selectedIds.length === 0 }, on: { click: t.resetSelection } }, [t._v("清空重选")]), s("button", { staticClass: "idc-button", attrs: { type: "button", disabled: t.tilesLocked }, on: { click: t.loadChallenge } }, [t._v("换一题")]), s("button", { staticClass: "idc-button is-primary", attrs: { type: "button", disabled: !t.canSubmit }, on: { click: t.submit } }, [t._v(" " + t._s(t.submitting ? "正在验证…" : t.waitSeconds > 0 ? "请等待 " + t.waitSeconds + " 秒" : "确认并发送") + " ")])])])])]) : t._e()]);
}, f = [], p = /* @__PURE__ */ d(
  u,
  h,
  f
);
const m = p.exports, g = 1e4, y = "/api/captcha/idiom", C = "CAPTCHA_V1", b = "NETWORK_ERROR", _ = "BAD_RESPONSE", v = "HTTP_ERROR";
class r extends Error {
  constructor(t, s, i, n) {
    super(s), this.name = "CaptchaApiError", this.code = t, this.status = i, this.action = n && n.action || "none", this.data = n || {};
  }
}
function w(e, t, s) {
  return [C, e, t, s.join(",")].join("|");
}
async function I(e, t, s) {
  const i = globalThis.crypto && globalThis.crypto.subtle;
  if (!i)
    return null;
  const n = new TextEncoder().encode(w(e, t, s)), a = await i.digest("SHA-256", n).catch(() => null);
  return a ? Array.from(new Uint8Array(a)).map((o) => o.toString(16).padStart(2, "0")).join("") : null;
}
function x(e = globalThis.fetch) {
  if (typeof e != "function")
    throw new TypeError("createFetchHttp 需要可用的 fetch 函数");
  async function t(s, i) {
    const n = await e(s, i), a = await n.text();
    let o = null;
    return a && n.headers && /json/i.test(n.headers.get("content-type") || "") && (o = JSON.parse(a)), { status: n.status, data: o };
  }
  return {
    get(s, i) {
      return t(s, { method: "GET", headers: { Accept: "application/json" }, signal: i && i.signal });
    },
    post(s, i, n) {
      return t(s, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(i),
        signal: n && n.signal
      });
    }
  };
}
function S(e) {
  if (!e || typeof e != "object")
    return !1;
  const t = e.code;
  return (t === 0 || typeof t == "string") && (e.data === void 0 || e.data === null || typeof e.data == "object");
}
function k(e) {
  const t = e && e.headers && e.headers["retry-after"], s = parseInt(t, 10);
  return Number.isFinite(s) && s > 0 ? s : 5;
}
async function l(e) {
  let t;
  try {
    t = await e;
  } catch (n) {
    throw new r(b, "网络异常，请检查网络后重试", 0, { action: "retry", cause: n });
  }
  const s = t.status;
  if (S(t.data)) {
    const n = t.data;
    if (n.code === 0)
      return n.data;
    throw new r(n.code, n.message, s, n.data);
  }
  if (s === 429)
    throw new r("RATE_LIMITED", "操作过于频繁，请稍后再试", s, { action: "wait", retryAfter: k(t) });
  const i = s >= 500;
  throw new r(
    i ? v : _,
    i ? "验证服务暂时不可用，请稍后重试" : "服务返回了无法识别的数据",
    s,
    { action: i ? "retry" : "none" }
  );
}
function T(e, t = {}) {
  const s = t.baseUrl || y, i = { timeout: t.timeoutMs || g };
  return {
    fetchChallenge() {
      return l(e.get(s, i));
    },
    /** @param {{ challengeId: string, nonce: string, selectedTileIds: string[], phone?: string }} payload */
    async verifyAndSend(n) {
      const a = await I(n.challengeId, n.nonce, n.selectedTileIds), o = {
        challengeId: n.challengeId,
        nonce: n.nonce,
        selectedTileIds: n.selectedTileIds,
        clientHash: a,
        phone: n.phone || null
      };
      return l(e.post(`${s}/verify-send`, o, i));
    }
  };
}
const A = {
  install(e, t = {}) {
    const s = t.name || "IdiomClickCaptcha";
    e.component(s, m);
    const i = t.api || (t.http ? T(t.http, t) : null);
    i && (e.prototype.$gvCaptchaApi = i);
  }
};
export {
  r as CaptchaApiError,
  _ as ERROR_BAD_RESPONSE,
  v as ERROR_HTTP,
  b as ERROR_NETWORK,
  m as IdiomClickCaptcha,
  w as buildCanonicalString,
  I as computeClientHash,
  T as createCaptchaApi,
  x as createFetchHttp,
  A as default
};
//# sourceMappingURL=gv-code-front.es.js.map
