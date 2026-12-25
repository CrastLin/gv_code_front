# gv-code-front — 成语点选行为图形验证码（Vue 2 前端组件库）

`gv-code-front` 是成语点选行为图形验证码的 Vue 2 前端组件库：**场景背景横幅 + 错落旋转汉字 + 双层干扰线条 + 底部胶囊提示条**。组件只负责人机校验，**具体短信发送逻辑由开发者自己实现**。

- 适配框架：**Vue 2.x**（`^2.6.14 || ^2.7.16`，基于 Vue 2.7.16 实测构建与挂载测试）
- 配合后端包 [`CrastLin/gv_code`](https://github.com/CrastLin/gv_code)（Composer 包 `crastlin/gv-code`，`v1.0.0` 即可）完成人机校验；不强制绑定后端 `SmsSender`
- 短信逻辑三种接入方式：`createCaptchaApi(http, { sendSms })`、组件 `:send-sms` 属性，或监听 `@verified` / `@success` 事件完全自行处理
- 默认场景使用内置本地 SVG（离线可用、无外链请求），也可通过 `scene-image` / `scene-images` 传入自己的背景图池
- 干扰线分为两层：每个汉字上 2 条穿过笔画的曲线 + 场景顶层 6 条跨字贝塞尔曲线与噪点，由题目 `nonce` 确定性生成（重绘不闪动、换题自动变化），`pointer-events: none` 不影响点击
- 不依赖 axios、Element UI 等第三方库；图块与按钮均为 `<button>`，支持焦点陷阱与 Esc 关闭
- 已预构建 `dist/`（ESM + CommonJS + UMD + CSS），支持 npm 包管理安装、GitHub 直装或 `<script>` 直接引入

## 1. 安装

已从 npm registry 发布（公开包），推荐直接通过 npm 安装：

```bash
# 方式 A：从 npm registry 安装（推荐）
npm install gv-code-front

# 方式 B：直接从 GitHub 固定 tag 安装
npm install github:CrastLin/gv_code_front#v1.1.0

# 方式 C：本地路径 / 压缩包（联调时）
npm install ../path/to/gv_code_front
# 或 npm pack 后安装 tgz
```

包内已包含预构建产物 `dist/`（ESM + CommonJS + UMD + CSS），仓库同时配置了 `prepare` 脚本；从 GitHub 安装时即使无本地预构建也会自动执行构建。包内只把 `vue` 声明为 `peerDependencies`。

## 2. 快速接入（开发者自己发短信）

### 方式一：`send-sms` 回调（最直观，弹窗内闭环）

组件负责人机校验通过后，调用开发者传入的异步函数发送短信；函数 resolve 后弹窗才显示“验证通过”，reject 后弹窗提示原因并在 1.2 秒后自动换一道新题（不会让用户在已消费的旧题上重试）。

```vue
<template>
  <div>
    <input v-model.trim="phone" type="tel" maxlength="11" placeholder="手机号">
    <button type="button" @click="captchaVisible = true">发送验证码</button>
    <idiom-click-captcha
      :visible.sync="captchaVisible"
      :api="captchaApi"
      :send-sms="sendMySms"
      :phone="phone"
      @success="onSuccess"
      @error="onError"
    />
  </div>
</template>

<script>
import { IdiomClickCaptcha, createCaptchaApi, createFetchHttp } from 'gv-code-front';
import 'gv-code-front/dist/gv-code-front.css';

export default {
  components: { IdiomClickCaptcha },
  data() {
    return {
      phone: '',
      captchaVisible: false,
      // createCaptchaApi 只负责人机校验（GET 领取 + POST verify 纯验证）
      captchaApi: createCaptchaApi(createFetchHttp()),
      // 有 axios 时也可：createCaptchaApi(this.$axios)
    };
  },
  methods: {
    async sendMySms({ phone, challengeId, selectedTileIds }) {
      // 开发者自己的短信接口：由业务后端再次校验或记录验证凭证后发送验证码
      const res = await this.$axios.post('/api/my-sms/send', {
        phone,
        challengeId,
        selectedTileIds,
      });
      // 返回 { status, provider } 时组件据此显示“验证码已发送”；返回其他值视为已发送
      return { status: 'sent', provider: 'my-sms-service' };
    },
    onSuccess(info) {
      // { verified, challengeId, nonce, selectedTileIds, sms, result }
      console.log('验证及发送流程完成', info);
    },
    onError(err) {
      // { code, message, action, status, data, stage }；stage 为 fetch / verify / sendSms
      if (err.stage === 'sendSms' && err.data.retryAfter) {
        console.log('短信冷却秒数：', err.data.retryAfter);
      }
    },
  },
};
</script>
```

> `sendMySms` 若抛错，可抛出普通 `Error('手机号格式错误')`，也可抛出带 `action` / `retryAfter` 的对象（例如 `{ code: 'SMS_COOLDOWN', message: '发送太频繁', action: 'wait', retryAfter: 60 }`），组件会自动规整提示文案。

### 方式二：`createCaptchaApi(http, { sendSms })`（在适配器层注入）

适合同一页面多处复用同一个 `api` 实例（也可传给 `Vue.use` 插件）：

```js
import Vue from 'vue';
import GvCodeFront, { createCaptchaApi, createFetchHttp } from 'gv-code-front';
import 'gv-code-front/dist/gv-code-front.css';

const api = createCaptchaApi(createFetchHttp(), {
  baseUrl: '/api/captcha/idiom',
  sendSms: async (context) => {
    // context = { challengeId, nonce, selectedTileIds, clientHash, phone, verified: true, verifyData }
    return axios.post('/api/sms/send-code', {
      phone: context.phone,
      ticket: context.clientHash,
      challengeId: context.challengeId,
    }).then((r) => r.data);
  },
});

Vue.use(GvCodeFront, { api });
// 也可：Vue.use(GvCodeFront, { http: createFetchHttp(), baseUrl: '/api/captcha/idiom', sendSms })
```

组件只需传 `:api="$gvCaptchaApi"` 与 `:phone="phone"` 即可；组件上的 `send-sms` prop 优先级高于适配器 `sendSms`。

### 方式三：完全在组件外部处理（`@verified` / `@success`）

不传 `send-sms`、适配器也不配 `sendSms` 时，组件**只做人机验证**（请求体不带手机号，后端返回 `sms.status = 'skipped'`），并在验证通过瞬间抛出 `verified` 事件：

```vue
<idiom-click-captcha
  :visible.sync="captchaVisible"
  :api="captchaApi"
  :phone="phone"
  :auto-close-delay="0"
  @verified="onCaptchaVerified"
  @error="onError"
/>
```

```js
methods: {
  async onCaptchaVerified({ challengeId, nonce, selectedTileIds, clientHash, phone }) {
    // 这里完全由开发者控制：调用自己的后端发短信接口、关闭弹窗、启动按钮 60s 倒计时等
    await this.$axios.post('/api/my-sms/send', { phone, challengeId, nonce, selectedTileIds, clientHash });
    this.captchaVisible = false;
    this.startCountdown60s();
  },
}
```

### 浏览器 `<script>` 标签（UMD）

```html
<script src="https://unpkg.com/vue@2.7.16/dist/vue.js"></script>
<link rel="stylesheet" href="./dist/gv-code-front.css">
<script src="./dist/gv-code-front.umd.js"></script>
<script>
  Vue.use(window.GvCodeFront.default);
  // createCaptchaApi、normalizeSmsError 等均在 window.GvCodeFront 下
</script>
```

UMD 全局变量为 `window.GvCodeFront`（含 `default` 插件对象、`IdiomClickCaptcha`、`createCaptchaApi` 等导出）。

## 3. 组件接口

### Props

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `visible` | Boolean | `false` | 搭配 `.sync`；变为 `true` 时加载题目（首次挂载即为 `true` 也会加载），关闭回写 `false` |
| `api` | Object | 必填 | `createCaptchaApi()` 返回的适配器（含 `fetchChallenge()`、`verify(payload)`，可选 `sendSms(context)`）；兼容仅实现 `verifyAndSend` 的旧自定义对象 |
| `sendSms` | Function | `null` | 开发者自定义短信函数 `(context) => Promise<any>`，传入后优先于 `api.sendSms` |
| `phone` | String | `''` | 透传给 `sendSms(context).phone` 的业务参数，**不会传给验证码后端** |
| `title` | String | `请完成安全验证` | 弹窗标题 |
| `autoCloseDelay` | Number | `800` | 验证成功后自动关闭延迟（毫秒），`0` 为不自动关闭 |
| `autoSubmit` | Boolean | `true` | 点满目标字数后短暂停顿 160ms 自动提交验证（参考图交互）；设为 `false` 时底部胶囊条变为手动“确认并发送”按钮 |
| `sceneImage` | String | `''` | 场景横幅背景图 URL（如城市风景照）；为空时使用 `sceneImages` 或内置本地场景 |
| `sceneImages` | Array | `[]` | 多张背景图 URL 池，每次换题随机选取一张 |
| `transparentTilePaper` | Boolean | `true` | 通过 SVG `feColorMatrix` + `SourceAlpha` 透明键控将浅色纸底字图融入场景并去掉字图描边；若使用深底或自带完整背景的字图素材，可设为 `false` 直接显示原图 |
| `successMessage` | String | `''` | 自定义验证通过后的副标题文案（不传则按短信状态自动显示） |

### Events

| 事件 | 参数 | 说明 |
| --- | --- | --- |
| `update:visible` | `false` | 弹窗关闭时同步 `.sync` |
| `verified` | `{ verified: true, challengeId, nonce, selectedTileIds, clientHash, phone, verifyData }` | **人机验证通过后立即触发**（在 `sendSms` 执行之前），便于开发者自行接管后续流程 |
| `success` | `{ verified, challengeId, nonce, selectedTileIds, sms, result }` | 人机验证与配置的 `sendSms` 均完成后触发 |
| `error` | `{ code, message, action, status, data, stage }` | 领取（`fetch`）、人机验证（`verify`）或开发者短信（`sendSms`）失败 |
| `close` | — | 用户主动关闭（按钮或 Esc） |

### 行为说明

- **为什么短信阶段失败会自动换新题？** 人机验证通过后挑战在后端已被一次性消费（防重放）。因此开发者 `sendSms` 失败时组件不会让用户在旧 `challengeId` 上重试，而是 1.2 秒后自动拉取新题并保留错误提示（抛出 `action: 'none'` 时不自动换题，由用户手动点“换一题”）。
- **人机验证阶段错误**：`action` 驱动交互——`retry` 清空点选并提示剩余次数；`reload` 1.2 秒后自动换题；`wait` 按 `retryAfter` 秒倒计时锁定；`none` 仅提示错误。
- 无 `v-html`、支持 Tab / Shift+Tab 焦点循环、Esc 关闭、关闭后焦点归还触发元素；图块图片加载失败显示占位文字，场景背景图加载失败回退到内置场景。
- 以服务端 `ttl` 为准倒计时，归零自动换题。

## 4. 接口适配器 API

`createCaptchaApi(http, { baseUrl = '/api/captcha/idiom', verifyUrl, timeoutMs = 10000, sendSms })`：

- `http` 需为 axios 风格的 `{ get(url, config), post(url, body, config) }`，返回 `{ status, data, headers? }`（axios 原生响应即满足）。若你的 axios 响应拦截器只返回了 `data`，请包一层 `{ get: (u, c) => http.get(u, c).then(d => ({ status: 200, data: d })), post: (u, b, c) => http.post(u, b, c).then(d => ({ status: 200, data: d })) }`。
- 方法：
  - `fetchChallenge()`：`GET baseUrl` 领取题目并解包 `data`。
  - `verify(payload)`：计算无密钥 SHA-256 `clientHash`，`POST verifyUrl`（默认 `${baseUrl}/verify-send`），请求体仅含 `{ challengeId, nonce, selectedTileIds, clientHash }`（**不含 `phone`**），后端只校验人机挑战、不触发短信，返回验证结果（附带 `clientHash` 字段）。注意：成功后该 `challengeId` 即被消费。
  - `sendSms(context)`：调用开发者注入的 `sendSms(context)`，返回值归一为 `{ verified: true, sms, result }`；未配置时直接返回 `skipped`。
  - `verifyAndSend(payload)`：组合接口（先 `verify` 再执行开发者 `sendSms`），供非组件调用方一次性调用。
- `createFetchHttp(fetchFn = globalThis.fetch)`：用浏览器原生 `fetch` 构造兼容 `http` 对象（自动透传响应头，非信封 429 可读取 `Retry-After`）。
- 错误统一抛出 `CaptchaApiError`（属性 `code`、`message`、`status`、`action`、`data`）；业务错误码与契约一致，额外前端错误码为 `NETWORK_ERROR`、`BAD_RESPONSE`、`HTTP_ERROR`、`SMS_SEND_FAILED`。

## 5. 从 v1.0.0 升级到 v1.1.0 的变化

1. `createCaptchaApi` 默认不再把 `phone` 发给验证码后端的 `verify-send` 去触发默认短信，而是默认纯验证（`sms.status = 'skipped'`）。如需发送短信，请通过 `sendSms` 注入、`:send-sms` prop 或 `@verified` 事件接入你自己的短信逻辑（也可在业务上仍然调用旧接口的自定义适配器 `verifyAndSend`）。
2. 弹窗由“3×2 方格图块 + 大提交按钮”改为“场景横幅 + 错落旋转字图 + 干扰线 + 底部胶囊提示条”，默认点满自动验证；需要原来的手动点按钮确认方式请传 `:auto-submit="false"`。
3. `success` 事件参数在保留 `sms`、`challengeId` 的基础上新增 `verified`、`nonce`、`selectedTileIds`、`result`；新增 `@verified` 事件；`error` 参数新增 `stage`。

## 6. 开发与测试

```bash
npm install
npm test        # Vitest + jsdom + @vue/test-utils：hash 向量、适配器、开发者短信分支、布局干扰线、真实 Vue 2 挂载与插件测试
npm run build   # Vite 5 + @vitejs/plugin-vue2 输出 ESM / CJS / UMD 与 CSS 到 dist/
```

## License

MIT
