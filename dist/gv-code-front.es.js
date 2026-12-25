const $ = "/api/captcha/idiom", M = "CAPTCHA_V1", R = "NETWORK_ERROR", D = "BAD_RESPONSE", F = "HTTP_ERROR";
class f extends Error {
  constructor(t, s, n, i) {
    super(s), this.name = "CaptchaApiError", this.code = t, this.status = n, this.action = i && i.action || "none", this.data = i || {};
  }
}
function L(e, t, s) {
  return [M, e, t, s.join(",")].join("|");
}
async function E(e, t, s) {
  const n = globalThis.crypto && globalThis.crypto.subtle;
  if (!n)
    return null;
  const i = new TextEncoder().encode(L(e, t, s)), r = await n.digest("SHA-256", i).catch(() => null);
  return r ? Array.from(new Uint8Array(r)).map((l) => l.toString(16).padStart(2, "0")).join("") : null;
}
function W(e = globalThis.fetch) {
  if (typeof e != "function")
    throw new TypeError("createFetchHttp 需要可用的 fetch 函数");
  async function t(s, n) {
    const i = await e(s, n), r = await i.text();
    let l = null;
    r && i.headers && /json/i.test(i.headers.get("content-type") || "") && (l = JSON.parse(r));
    const c = {};
    return i.headers && typeof i.headers.forEach == "function" && i.headers.forEach((a, d) => {
      c[d] = a;
    }), { status: i.status, data: l, headers: c };
  }
  return {
    get(s, n) {
      return t(s, { method: "GET", headers: { Accept: "application/json" }, signal: n && n.signal });
    },
    post(s, n, i) {
      return t(s, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(n),
        signal: i && i.signal
      });
    }
  };
}
function O(e) {
  if (!e || typeof e != "object")
    return !1;
  const t = e.code;
  return (t === 0 || typeof t == "string") && (e.data === void 0 || e.data === null || typeof e.data == "object");
}
function P(e) {
  const t = e && e.headers || {};
  let s = t["retry-after"];
  s === void 0 && typeof t.get == "function" && (s = t.get("retry-after") || t.get("Retry-After"));
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n > 0 ? n : 5;
}
async function _(e) {
  let t;
  try {
    t = await e;
  } catch (i) {
    throw new f(R, "网络异常，请检查网络后重试", 0, { action: "retry", cause: i });
  }
  const s = t.status;
  if (O(t.data)) {
    const i = t.data;
    if (i.code === 0)
      return i.data;
    throw new f(i.code, i.message, s, i.data);
  }
  if (s === 429)
    throw new f("RATE_LIMITED", "操作过于频繁，请稍后再试", s, { action: "wait", retryAfter: P(t) });
  const n = s >= 500;
  throw new f(
    n ? F : D,
    n ? "验证服务暂时不可用，请稍后重试" : "服务返回了无法识别的数据",
    s,
    { action: n ? "retry" : "none" }
  );
}
function A(e) {
  if (e instanceof f)
    return e;
  const t = e && typeof e == "object" ? e : {}, s = t.response && t.response.data && typeof t.response.data == "object" ? t.response.data : {}, n = s.data && typeof s.data == "object" ? s.data : {}, i = t.message || s.message || "验证码发送失败，请重新验证", r = t.code || s.code || "SMS_SEND_FAILED", c = {
    action: t.action || t.data && t.data.action || n.action || "reload",
    ...n,
    ...t.data || {}
  };
  return t.retryAfter && !c.retryAfter && (c.retryAfter = t.retryAfter), new f(String(r), String(i), Number(t.status || t.response && t.response.status) || 0, c);
}
function H(e) {
  return e && typeof e == "object" && e.sms && typeof e.sms == "object" ? e.sms : e && typeof e == "object" && typeof e.status == "string" ? e : { status: "sent", provider: "custom" };
}
function j(e, t = {}) {
  const s = t.baseUrl || $, n = t.verifyUrl || `${s}/verify-send`, i = { timeout: t.timeoutMs || 1e4 }, r = typeof t.sendSms == "function" ? t.sendSms : null;
  async function l(a) {
    const d = a.clientHash !== void 0 ? a.clientHash : await E(a.challengeId, a.nonce, a.selectedTileIds);
    return {
      challengeId: a.challengeId,
      nonce: a.nonce,
      selectedTileIds: a.selectedTileIds,
      clientHash: d
    };
  }
  async function c(a) {
    try {
      const d = await r(a);
      return { verified: !0, sms: H(d), result: d };
    } catch (d) {
      throw A(d);
    }
  }
  return {
    fetchChallenge() {
      return _(e.get(s, i));
    },
    /**
     * 纯人机验证：向验证码后端提交点选结果，不携带手机号，后端只校验不触发短信。
     * 成功后挑战在后端已消费，不要拿同一 challengeId 重复提交。
     */
    async verify(a) {
      const d = await l(a);
      return { ...await _(e.post(n, d, i)), clientHash: d.clientHash };
    },
    /**
     * 调用开发者注入的 sendSms(context) 发送短信。
     * context 包含 { challengeId, nonce, selectedTileIds, clientHash, phone, verified: true, verifyData }。
     */
    async sendSms(a) {
      return r ? c(a) : { verified: !0, sms: { status: "skipped", provider: "" } };
    },
    /**
     * 组合接口：先 verify() 人机验证，再由开发者 sendSms 逻辑发送（未配置 sendSms 则返回 skipped）。
     * 不再把 phone 直接交给验证码后端的默认 SmsSender。
     */
    async verifyAndSend(a) {
      const d = await this.verify(a), g = {
        challengeId: a.challengeId,
        nonce: a.nonce,
        selectedTileIds: a.selectedTileIds.slice(),
        clientHash: d.clientHash || null,
        phone: a.phone || "",
        verified: !0,
        verifyData: d
      };
      return r ? { ...await c(g), verifyData: d } : { verified: !0, sms: { status: "skipped", provider: "" }, verifyData: d };
    }
  };
}
const k = ["#dc2626", "#2563eb", "#4f46e5", "#0f766e", "#7c3aed", "#b45309", "#be123c"], T = 400, B = 180, N = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 360" width="800" height="360">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#bfe0f7"/>
      <stop offset="65%" stop-color="#e6f1fa"/>
      <stop offset="100%" stop-color="#f6f2ea"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#9fc8e3"/>
      <stop offset="100%" stop-color="#c9e2f2"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#a8c8c4"/>
      <stop offset="100%" stop-color="#c8dcd8"/>
    </linearGradient>
  </defs>
  <rect width="800" height="360" fill="url(#sky)"/>
  <g fill="#ffffff" opacity="0.72">
    <ellipse cx="140" cy="62" rx="58" ry="16"/>
    <ellipse cx="176" cy="54" rx="36" ry="14"/>
    <ellipse cx="590" cy="50" rx="66" ry="15"/>
    <ellipse cx="636" cy="42" rx="38" ry="12"/>
  </g>
  <path d="M0 210 Q110 120 230 195 T470 178 T800 195 L800 290 L0 290 Z" fill="url(#hill1)" opacity="0.85"/>
  <path d="M0 238 Q150 170 310 228 T620 215 T800 232 L800 300 L0 300 Z" fill="#8fb5b8" opacity="0.45"/>
  <g fill="#7d95ad" opacity="0.72">
    <rect x="58" y="176" width="36" height="104"/>
    <rect x="102" y="152" width="28" height="128"/>
    <rect x="138" y="190" width="44" height="90"/>
    <rect x="205" y="134" width="32" height="146"/>
    <rect x="246" y="166" width="26" height="114"/>
    <rect x="286" y="112" width="38" height="168"/>
    <rect x="334" y="158" width="24" height="122"/>
    <rect x="376" y="126" width="44" height="154"/>
    <rect x="432" y="172" width="30" height="108"/>
    <rect x="474" y="142" width="36" height="138"/>
    <rect x="522" y="186" width="48" height="94"/>
    <rect x="586" y="120" width="30" height="160"/>
    <rect x="624" y="162" width="42" height="118"/>
    <rect x="678" y="138" width="34" height="142"/>
    <rect x="722" y="178" width="40" height="102"/>
  </g>
  <g fill="#5c7691" opacity="0.6">
    <rect x="72" y="198" width="30" height="90"/>
    <rect x="176" y="176" width="34" height="112"/>
    <rect x="262" y="188" width="32" height="100"/>
    <rect x="352" y="170" width="32" height="118"/>
    <rect x="452" y="186" width="34" height="102"/>
    <rect x="552" y="174" width="32" height="114"/>
    <rect x="652" y="192" width="34" height="96"/>
  </g>
  <rect x="0" y="286" width="800" height="74" fill="url(#water)"/>
  <g stroke="#ffffff" stroke-width="2" opacity="0.35">
    <path d="M40 308 H180 M240 322 H420 M500 306 H710 M120 338 H310 M560 334 H760"/>
  </g>
</svg>`, x = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(N)}`;
function q(e) {
  let t = 2166136261;
  const s = String(e || "");
  for (let n = 0; n < s.length; n++)
    t ^= s.charCodeAt(n), t = Math.imul(t, 16777619) >>> 0;
  return function() {
    t = t + 1831565813 >>> 0;
    let i = t;
    return i = Math.imul(i ^ i >>> 15, i | 1), i ^= i + Math.imul(i ^ i >>> 7, i | 61), ((i ^ i >>> 14) >>> 0) / 4294967296;
  };
}
function o(e) {
  return Math.round(e * 10) / 10;
}
function U(e, t) {
  const s = Array.isArray(e) ? e : [], n = s.length, i = q(t || "gv-code-default"), r = () => k[Math.floor(i() * k.length)];
  if (n === 0)
    return { items: [], noisePaths: [], noiseDots: [] };
  const l = n <= 2 ? n : n <= 4 ? 2 : 3, c = Math.ceil(n / l), a = [];
  for (let h = 0; h < c; h++)
    for (let u = 0; u < l; u++)
      a.push({
        cx: (u + 0.5) / l * 100,
        cy: (h + 0.5) / c * 100
      });
  for (let h = a.length - 1; h > 0; h--) {
    const u = Math.floor(i() * (h + 1));
    [a[h], a[u]] = [a[u], a[h]];
  }
  const d = s.map((h, u) => {
    const m = a[u % a.length], p = (i() - 0.5) * (24 / l), y = (i() - 0.5) * (22 / c), b = Math.min(88, Math.max(12, m.cx + p)), S = Math.min(80, Math.max(20, m.cy + y)), w = (l >= 3 ? 12.5 : 16) + (i() - 0.5) * 2.4, v = o(i() * 46 - 23), C = [
      {
        d: `M ${o(-6 + i() * 14)} ${o(18 + i() * 64)} Q ${o(30 + i() * 40)} ${o(i() * 100)} ${o(90 + i() * 14)} ${o(18 + i() * 64)}`,
        stroke: r(),
        width: o(2.2 + i() * 1.4)
      },
      {
        d: `M ${o(12 + i() * 20)} ${o(-6 + i() * 14)} Q ${o(20 + i() * 60)} ${o(35 + i() * 30)} ${o(76 + i() * 20)} ${o(88 + i() * 14)}`,
        stroke: r(),
        width: o(1.8 + i() * 1.2)
      }
    ];
    return {
      tileId: h.tileId,
      x: o(b),
      y: o(S),
      width: o(w),
      rotate: v,
      charLines: C
    };
  }), g = Array.from({ length: 6 }, (h, u) => {
    const m = u % 2 === 0, p = m ? 10 + i() * 70 : 100 + i() * 75, y = m ? 110 + i() * 65 : 5 + i() * 65, b = (p + y) / 2, S = 60 + i() * 100, w = 240 + i() * 100, v = Math.max(-15, Math.min(195, p + (i() - 0.5) * 140)), C = Math.max(-15, Math.min(195, y + (i() - 0.5) * 140));
    return {
      d: `M -12 ${o(p + (i() - 0.5) * 20)} C ${o(S)} ${o(v)}, ${o(w)} ${o(C)}, ${T + 12} ${o(y)}`,
      stroke: r(),
      width: o(1.1 + i() * 1.2),
      opacity: o(0.34 + i() * 0.26 + (b > -100, 0))
    };
  }), I = Array.from({ length: 18 }, () => ({
    cx: o(i() * T),
    cy: o(i() * B),
    r: o(1 + i() * 1.8),
    fill: r(),
    opacity: o(0.35 + i() * 0.3)
  }));
  return { items: d, noisePaths: g, noiseDots: I };
}
function G(e, t, s, n, i, r, l, c) {
  var a = typeof e == "function" ? e.options : e;
  return t && (a.render = t, a.staticRenderFns = s, a._compiled = !0), {
    exports: e,
    options: a
  };
}
const K = {
  name: "IdiomClickCaptcha",
  props: {
    /** 与 .sync 配合：visible 变为 true 时加载题目，关闭时回写 false。 */
    visible: { type: Boolean, default: !1 },
    /** createCaptchaApi() 返回的适配器（含 fetchChallenge、verify、可选 sendSms）。 */
    api: { type: Object, required: !0 },
    /** 开发者自己的短信发送函数：(context) => Promise<any>；传入后优先于适配器 sendSms。 */
    sendSms: { type: Function, default: null },
    /** 透传给 sendSms(context).phone 的参数，不会传给验证码后端。 */
    phone: { type: String, default: "" },
    title: { type: String, default: "请完成安全验证" },
    /** 验证成功后自动关闭的延迟（毫秒），0 表示不自动关闭。 */
    autoCloseDelay: { type: Number, default: 800 },
    /** 点满目标字数后自动提交验证（参考图交互），false 时显示手动确认按钮。 */
    autoSubmit: { type: Boolean, default: !0 },
    /** 场景横幅背景图 URL；为空时使用 sceneImages 随机选取或内置本地场景。 */
    sceneImage: { type: String, default: "" },
    /** 多张场景背景图 URL 池，每次换题随机选取一张。 */
    sceneImages: { type: Array, default: () => [] },
    /** 将浅色纸底字图透明化后直接融入场景（默认开启；深底或自带背景素材可传 false）。 */
    transparentTilePaper: { type: Boolean, default: !0 },
    /** 自定义验证通过提示文案（不传则按短信状态自动生成）。 */
    successMessage: { type: String, default: "" }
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
      smsFailed: !1,
      smsAutoReload: !1,
      remainingSeconds: 0,
      waitSeconds: 0,
      progressPercent: 0,
      requestSeq: 0,
      sceneFailed: !1,
      scenePick: ""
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
      return typeof this.sendSms == "function" || typeof (this.api && this.api.sendSms) == "function";
    },
    successText() {
      return this.successMessage ? this.successMessage : this.smsStatus === "skipped" || this.smsStatus === "" ? "你已通过本次验证" : "验证码已发送，请注意查收";
    },
    sceneLayout() {
      return this.challenge ? U(this.challenge.tiles, `${this.challenge.nonce}:${this.challenge.challengeId}`) : { items: [], noisePaths: [], noiseDots: [] };
    },
    layoutById() {
      const e = {};
      for (const t of this.sceneLayout.items)
        e[t.tileId] = t;
      return e;
    },
    sceneSrc() {
      return this.sceneFailed || !this.sceneImage && !this.scenePick ? x : this.sceneImage || this.scenePick || x;
    },
    barTone() {
      return this.submitting ? "submitting" : this.waitSeconds > 0 ? "wait" : this.smsFailed ? "error" : "normal";
    },
    promptBarText() {
      if (this.submitting)
        return "正在验证…";
      if (this.waitSeconds > 0)
        return "请等待 " + this.waitSeconds + " 秒";
      if (this.smsFailed)
        return this.smsAutoReload ? "短信发送失败，即将自动更换新题…" : "短信发送失败，请点击「换一题」重新验证";
      if (!this.challenge)
        return "正在加载题目…";
      if (!this.autoSubmit && this.isComplete())
        return "确认并发送";
      const e = this.selectedIds.length;
      if (e === 0)
        return this.challenge.prompt ? `请按「${this.challenge.prompt}」语序依次点击文字` : "请按语序依次点击文字";
      if (e >= this.expectedCount)
        return "已选完，正在提交";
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
    trapFocus(e) {
      const t = this.$refs.dialog;
      if (!t || typeof t.querySelectorAll != "function")
        return;
      const s = Array.from(t.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (s.length === 0)
        return;
      const n = s[0], i = s[s.length - 1], r = typeof document < "u" ? document.activeElement : null, l = !r || r !== t && !t.contains(r);
      (e.shiftKey ? r === n || l : r === i || l) && (e.preventDefault(), (e.shiftKey ? i : n).focus());
    },
    pickScene() {
      this.sceneFailed = !1, Array.isArray(this.sceneImages) && this.sceneImages.length > 0 ? this.scenePick = this.sceneImages[Math.floor(Math.random() * this.sceneImages.length)] : this.scenePick = "";
    },
    onSceneError() {
      this.sceneSrc !== x && (this.sceneFailed = !0);
    },
    async loadChallenge() {
      if (this.submitting)
        return;
      this.clearTimers(), this.requestSeq += 1;
      const e = this.requestSeq;
      this.phase = "ready", this.loading = !0, this.loadFailed = !1, this.smsFailed = !1, this.smsAutoReload = !1, this.smsStatus = "", this.challenge = null, this.resetSelection(), this.notice = null, this.waitSeconds = 0, this.pickScene();
      try {
        const t = await this.api.fetchChallenge();
        if (e !== this.requestSeq)
          return;
        this.challenge = t, this.startCountdown(t.ttl), this.$nextTick(this.focusDialog);
      } catch (t) {
        if (e !== this.requestSeq)
          return;
        this.lastError = t, this.loadFailed = !0, this.$emit("error", this.errorPayload(t, "fetch"));
      } finally {
        e === this.requestSeq && (this.loading = !1);
      }
    },
    tileStyle(e) {
      const t = this.layoutById[e];
      return t ? {
        left: t.x + "%",
        top: t.y + "%",
        width: t.width + "%",
        transform: `translate(-50%, -50%) rotate(${t.rotate}deg)`,
        "--idc-rot": `${t.rotate}deg`
      } : {};
    },
    selectTile(e) {
      if (this.tilesLocked)
        return;
      const t = this.selectedIds.indexOf(e);
      t !== -1 ? this.selectedIds.splice(t, 1) : this.selectedIds.length < this.expectedCount && this.selectedIds.push(e), this.progressPercent = this.expectedCount ? this.selectedIds.length / this.expectedCount * 100 : 0, this.autoSubmit && this.isComplete() && this.waitSeconds === 0 && (this.timers.autoSubmit && clearTimeout(this.timers.autoSubmit), this.timers.autoSubmit = setTimeout(() => {
        this.timers.autoSubmit = null, this.submit();
      }, 160));
    },
    resetSelection() {
      this.timers && this.timers.autoSubmit && (clearTimeout(this.timers.autoSubmit), this.timers.autoSubmit = null), this.selectedIds = [], this.progressPercent = 0;
    },
    orderOf(e) {
      const t = this.selectedIds.indexOf(e);
      return t === -1 ? 0 : t + 1;
    },
    tileLabel(e) {
      const t = this.challenge.tiles.find((n) => n.tileId === e), s = this.orderOf(e);
      return t ? s > 0 ? `${t.alt}，已选第 ${s} 个` : `${t.alt}，未选择` : "候选图块";
    },
    isComplete() {
      return this.expectedCount > 0 && this.selectedIds.length === this.expectedCount;
    },
    async runVerifyStage(e) {
      if (typeof this.api.verify == "function")
        return { data: await this.api.verify(e), legacy: !1 };
      if (typeof this.api.verifyAndSend == "function")
        return { data: await this.api.verifyAndSend({ ...e, phone: null }), legacy: !0 };
      throw new Error("api 必须实现 verify(payload) 或 verifyAndSend(payload)");
    },
    async runSmsStage(e, t, s) {
      if (typeof this.sendSms == "function")
        try {
          const n = await this.sendSms(e);
          return this.wrapCustomSmsResult(n);
        } catch (n) {
          throw A(n);
        }
      return s ? t : typeof this.api.sendSms == "function" ? await this.api.sendSms(e) : { verified: !0, sms: { status: "skipped", provider: "" } };
    },
    wrapCustomSmsResult(e) {
      return e && typeof e == "object" && e.sms ? e : e && typeof e == "object" && typeof e.status == "string" ? { verified: !0, sms: e, result: e } : { verified: !0, sms: { status: "sent", provider: "custom" }, result: e };
    },
    async submit() {
      if (!this.canSubmit || !this.challenge)
        return;
      const e = this.challenge, t = {
        challengeId: e.challengeId,
        nonce: e.nonce,
        selectedTileIds: this.selectedIds.slice()
      };
      this.submitting = !0, this.notice = null, this.smsStatus = "", this.smsFailed = !1, this.timers.autoSubmit && (clearTimeout(this.timers.autoSubmit), this.timers.autoSubmit = null);
      let s, n = !1;
      try {
        const c = await this.runVerifyStage(t);
        s = c.data, n = c.legacy;
      } catch (c) {
        this.submitting = !1, this.handleVerifyError(c, "verify"), this.$emit("error", this.errorPayload(c, "verify"));
        return;
      }
      const i = n || typeof this.sendSms == "function" || typeof this.api.sendSms == "function";
      let r = s && s.clientHash || null;
      !r && i && (r = await E(t.challengeId, t.nonce, t.selectedTileIds));
      const l = {
        challengeId: t.challengeId,
        nonce: t.nonce,
        selectedTileIds: t.selectedTileIds.slice(),
        clientHash: r,
        phone: this.phone || "",
        verified: !0,
        verifyData: s
      };
      this.$emit("verified", l);
      try {
        const c = await this.runSmsStage(l, s, n), a = c && c.sms || { status: "skipped", provider: "" };
        this.smsStatus = a.status || (this.hasCustomSms ? "sent" : "skipped"), this.phase = "success", this.stopCountdown(), this.submitting = !1, this.$emit("success", {
          verified: !0,
          challengeId: e.challengeId,
          nonce: e.nonce,
          selectedTileIds: t.selectedTileIds,
          sms: a,
          result: c
        }), this.autoCloseDelay > 0 && (this.timers.autoClose = setTimeout(() => this.handleClose(), this.autoCloseDelay));
      } catch (c) {
        this.submitting = !1, this.handleVerifyError(c, "sendSms"), this.$emit("error", this.errorPayload(c, "sendSms"));
      }
    },
    handleVerifyError(e, t = "verify") {
      const s = e && e.action || e && e.data && e.data.action || "none", n = e && e.data || {}, i = e && e.message || (t === "sendSms" ? "短信发送失败，请重试" : "验证失败，请重试");
      if (t === "sendSms") {
        this.resetSelection(), this.smsFailed = !0;
        const r = s === "wait" && n.retryAfter ? `${i}（约 ${n.retryAfter} 秒后可再次发送）` : i;
        if (this.smsAutoReload = s !== "none", this.noticeKey += 1, this.notice = { type: "error", text: r }, s === "none")
          return;
        this.timers.reload = setTimeout(async () => {
          this.timers.reload = null, await this.loadChallenge(), !this.loadFailed && this.challenge && (this.noticeKey += 1, this.notice = { type: "error", text: r });
        }, 1200);
        return;
      }
      if (s === "wait") {
        this.notice = { type: "info", text: i }, this.waitSeconds = n.retryAfter || 5, this.timers.wait = setInterval(() => {
          this.waitSeconds -= 1, this.waitSeconds <= 0 && (this.waitSeconds = 0, clearInterval(this.timers.wait));
        }, 1e3);
        return;
      }
      if (this.resetSelection(), this.noticeKey += 1, s === "retry") {
        const r = typeof n.attemptsRemaining == "number" ? "，还可尝试 " + n.attemptsRemaining + " 次" : "";
        this.notice = { type: "error", text: i + r };
      } else s === "reload" ? (this.notice = { type: "error", text: i }, this.timers.reload = setTimeout(() => {
        this.loadChallenge();
      }, 1200)) : this.notice = { type: "error", text: i };
    },
    errorPayload(e, t = "verify") {
      return {
        code: e && e.code || "",
        message: e && e.message || "",
        action: e && e.action || e && e.data && e.data.action || "none",
        status: e && e.status || 0,
        data: e && e.data || {},
        stage: t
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
      this.stopCountdown(), ["wait", "reload", "autoClose", "autoSubmit"].forEach((e) => {
        this.timers[e] && (clearTimeout(this.timers[e]), clearInterval(this.timers[e]), this.timers[e] = null);
      });
    },
    focusDialog() {
      const e = this.$refs.dialog;
      e && typeof e.focus == "function" && e.focus();
    }
  }
};
var V = function() {
  var t = this, s = t._self._c;
  return s("transition", { attrs: { name: "idc-fade" } }, [t.visible ? s("div", { staticClass: "idc-mask", on: { keydown: function(n) {
    return !n.type.indexOf("key") && t._k(n.keyCode, "tab", 9, n.key, "Tab") ? null : t.trapFocus.apply(null, arguments);
  } } }, [s("div", { ref: "dialog", staticClass: "idc-dialog", attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": t.titleId, tabindex: "-1" } }, [t.transparentTilePaper ? s("svg", { staticStyle: { position: "absolute", "pointer-events": "none" }, attrs: { width: "0", height: "0", "aria-hidden": "true", focusable: "false" } }, [s("defs", [s("filter", { attrs: { id: t.paperFilterId, x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" } }, [s("feColorMatrix", { attrs: { type: "matrix", values: "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 -1.4 -1.4 -1.4 0 2.95", result: "colored" } }), s("feComposite", { attrs: { in: "colored", in2: "SourceAlpha", operator: "in" } })], 1)])]) : t._e(), s("header", { staticClass: "idc-header" }, [s("h2", { staticClass: "idc-title", attrs: { id: t.titleId } }, [t._v(t._s(t.title))]), s("div", { staticClass: "idc-header-actions" }, [t.phase !== "success" && !t.loadFailed ? s("button", { staticClass: "idc-icon-button", attrs: { type: "button", title: "换一题", "aria-label": "换一题", disabled: t.submitting || t.loading }, on: { click: t.loadChallenge } }, [s("svg", { attrs: { viewBox: "0 0 24 24", width: "17", height: "17", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" } }, [s("path", { attrs: { d: "M21 12a9 9 0 1 1-2.64-6.36" } }), s("path", { attrs: { d: "M21 3v6h-6" } })])]) : t._e(), s("button", { staticClass: "idc-close", attrs: { type: "button", disabled: t.submitting, "aria-label": "关闭验证" }, on: { click: t.handleClose } }, [t._v("×")])])]), s("div", { staticClass: "idc-body" }, [t.notice ? s("p", { key: t.noticeKey, staticClass: "idc-notice", class: "is-" + t.notice.type, attrs: { role: "alert" } }, [t._v(t._s(t.notice.text))]) : t._e(), t.phase === "success" ? s("section", { staticClass: "idc-success", attrs: { "aria-live": "polite" } }, [s("span", { staticClass: "idc-success-icon", attrs: { "aria-hidden": "true" } }), s("p", { staticClass: "idc-success-title" }, [t._v("验证通过")]), s("p", { staticClass: "idc-success-text" }, [t._v(t._s(t.successText))])]) : t.loadFailed ? s("section", { staticClass: "idc-state" }, [s("p", { staticClass: "idc-state-text" }, [t._v(t._s(t.lastError.message))]), s("button", { staticClass: "idc-button is-primary", attrs: { type: "button" }, on: { click: t.loadChallenge } }, [t._v("重新加载")])]) : t.loading || !t.challenge ? s("section", { staticClass: "idc-scene is-loading", attrs: { "aria-label": "正在加载题目" } }, [s("div", { staticClass: "idc-scene-shimmer" })]) : [s("div", { staticClass: "idc-scene", class: { "is-busy": t.submitting } }, [s("img", { staticClass: "idc-scene-bg", attrs: { src: t.sceneSrc, alt: "", "aria-hidden": "true", draggable: "false" }, on: { error: t.onSceneError } }), t._l(t.challenge.tiles, function(n) {
    return s("button", { key: n.tileId, staticClass: "idc-tile", class: { "is-selected": t.orderOf(n.tileId) > 0, "is-broken": t.brokenImages[n.tileId] }, style: t.tileStyle(n.tileId), attrs: { type: "button", disabled: t.tilesLocked, "aria-pressed": t.orderOf(n.tileId) > 0, "aria-label": t.tileLabel(n.tileId) }, on: { click: function(i) {
      return t.selectTile(n.tileId);
    } } }, [s("img", { directives: [{ name: "show", rawName: "v-show", value: !t.brokenImages[n.tileId], expression: "!brokenImages[tile.tileId]" }], staticClass: "idc-tile-image", style: t.transparentTilePaper ? { filter: "url(#" + t.paperFilterId + ")" } : null, attrs: { src: n.image, alt: n.alt, draggable: "false" }, on: { error: function(i) {
      return t.markBroken(n.tileId);
    } } }), t.layoutById[n.tileId] ? s("svg", { staticClass: "idc-char-noise", attrs: { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" } }, t._l(t.layoutById[n.tileId].charLines, function(i, r) {
      return s("path", { key: r, attrs: { d: i.d, stroke: i.stroke, "stroke-width": i.width, fill: "none", "stroke-linecap": "round", opacity: "0.82" } });
    }), 0) : t._e(), t.brokenImages[n.tileId] ? s("span", { staticClass: "idc-tile-fallback" }, [t._v(t._s(n.alt))]) : t._e(), t.orderOf(n.tileId) > 0 ? s("span", { staticClass: "idc-order", attrs: { "aria-hidden": "true" } }, [t._v(t._s(t.orderOf(n.tileId)))]) : t._e()]);
  }), s("svg", { staticClass: "idc-noise-layer", attrs: { viewBox: "0 0 400 180", preserveAspectRatio: "none", "aria-hidden": "true" } }, [t._l(t.sceneLayout.noisePaths, function(n, i) {
    return s("path", { key: "p" + i, attrs: { d: n.d, stroke: n.stroke, "stroke-width": n.width, opacity: n.opacity, fill: "none", "stroke-linecap": "round" } });
  }), t._l(t.sceneLayout.noiseDots, function(n, i) {
    return s("circle", { key: "d" + i, attrs: { cx: n.cx, cy: n.cy, r: n.r, fill: n.fill, opacity: n.opacity } });
  })], 2)], 2), t.autoSubmit ? s("div", { staticClass: "idc-prompt-bar", class: "is-" + t.barTone, attrs: { "aria-live": "polite" } }, [t.barTone === "normal" ? s("span", { staticClass: "idc-prompt-dots", attrs: { "aria-hidden": "true" } }, t._l(t.expectedCount, function(n) {
    return s("i", { key: n, class: { "is-on": n <= t.selectedIds.length } });
  }), 0) : t._e(), s("span", [t._v(t._s(t.promptBarText))])]) : s("button", { staticClass: "idc-prompt-bar is-button is-primary", class: { "is-ready": t.canSubmit }, attrs: { type: "button", disabled: !t.canSubmit }, on: { click: t.submit } }, [t._v(t._s(t.promptBarText))]), s("div", { staticClass: "idc-actions" }, [s("div", { staticClass: "idc-meta" }, [s("span", [t._v("已选 " + t._s(t.selectedIds.length) + " / " + t._s(t.expectedCount))]), s("span", { staticClass: "idc-countdown" }, [t._v("剩余 " + t._s(t.remainingSeconds) + " 秒")])]), s("div", { staticClass: "idc-action-links" }, [s("button", { staticClass: "idc-link-button", attrs: { type: "button", disabled: t.tilesLocked || t.selectedIds.length === 0 }, on: { click: t.resetSelection } }, [t._v("清空重选")]), s("button", { staticClass: "idc-link-button", attrs: { type: "button", disabled: t.submitting || t.loading }, on: { click: t.loadChallenge } }, [t._v("换一题")])])])]], 2)])]) : t._e()]);
}, Q = [], Y = /* @__PURE__ */ G(
  K,
  V,
  Q
);
const z = Y.exports, J = {
  install(e, t = {}) {
    const s = t.name || "IdiomClickCaptcha";
    e.component(s, z);
    const n = t.api || (t.http ? j(t.http, t) : null);
    n && (e.prototype.$gvCaptchaApi = n);
  }
};
export {
  f as CaptchaApiError,
  x as DEFAULT_SCENE_IMAGE,
  D as ERROR_BAD_RESPONSE,
  F as ERROR_HTTP,
  R as ERROR_NETWORK,
  z as IdiomClickCaptcha,
  L as buildCanonicalString,
  U as buildSceneLayout,
  E as computeClientHash,
  j as createCaptchaApi,
  W as createFetchHttp,
  q as createSeededRandom,
  J as default,
  A as normalizeSmsError
};
//# sourceMappingURL=gv-code-front.es.js.map
