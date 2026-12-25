# gv-code-front — 成语点选行为图形验证码（Vue 2 前端组件库）

`gv-code-front` 是成语点选图形验证码的 Vue 2 前端实现：弹出成语点选验证窗，用户按成语顺序依次点选汉字图片，配合后端包 [`CrastLin/gv_code`](https://github.com/CrastLin/gv_code)（Composer 包 `crastlin/gv-code`）完成验证并在通过后发送短信。

- 适配框架：**Vue 2.x**（`^2.6.14 || ^2.7.16`，基于 Vue 2.7.16 实测构建与挂载测试）
- 不依赖 axios、Element UI 等第三方 UI 库；可使用项目自带 axios 或内置 `fetch` 适配器
- 无 `v-html`、图块与按钮全部为可键盘操作的 `<button>`、支持焦点陷阱与 Esc 关闭
- 已预构建 `dist/`（ESM + CommonJS + UMD + CSS），支持 npm 包管理安装、GitHub 直装或 `<script>` 直接引入

## 1. 安装

安装方式任选其一：

```bash
# 方式 A：直接从 GitHub 安装（推荐固定 tag）
npm install github:CrastLin/gv_code_front#v1.0.0

# 方式 B：若已发布到 npm registry
npm install gv-code-front

# 方式 C：本地相对路径（与后端联调时）
npm install ../path/to/gv_code_front
```

仓库已提交构建产物 `dist/`，且配置了 `prepare` 脚本；从 GitHub 安装时即使无本地预构建也会自动执行构建。包内只把 `vue` 声明为 `peerDependencies`。

## 2. 三种使用方式

### 方式一：单组件按需引入（推荐，兼容 Vue CLI / Vite / Nuxt 2）

```vue
<template>
  <div>
    <input v-model.trim="phone" type="tel" maxlength="11" placeholder="手机号">
    <button type="button" @click="captchaVisible = true">发送验证码</button>
    <idiom-click-captcha
      :visible.sync="captchaVisible"
      :api="captchaApi"
      :phone="phone"
      @success="onSuccess"
      @error="onError"
    />
  </div>
</template>

<script>
import { IdiomClickCaptcha, createCaptchaApi, createFetchHttp } from 'gv-code-front';
import 'gv-code-front/dist/gv-code-front.css';
// 使用项目自己的 axios 实例：createCaptchaApi(this.$axios) 或 createCaptchaApi(this.$http)

export default {
  components: { IdiomClickCaptcha },
  data() {
    return {
      phone: '',
      captchaVisible: false,
      // 无 axios 时使用 fetch 适配器；有 axios 则直接 createCaptchaApi(axios实例)
      captchaApi: createCaptchaApi(createFetchHttp()),
    };
  },
  methods: {
    onSuccess({ sms }) {
      // 后端已验证通过并触发 SmsSender：sms.status 为 stubbed / sent / skipped
      console.log('验证成功', sms);
    },
    onError(payload) {
      // { code, message, action, status, data }
    },
  },
};
</script>
```

> `main` 入口 `dist/gv-code-front.cjs` 与 `module` 入口 `dist/gv-code-front.es.js` 已包含样式引用；单独引入 `dist/gv-code-front.css` 可确保任何打包器（含 webpack 4 对 `sideEffects` 的配置差异）下样式都生效。

### 方式二：`Vue.use` 全局插件

```js
import Vue from 'vue';
import GvCodeFront, { createCaptchaApi, createFetchHttp } from 'gv-code-front';
import 'gv-code-front/dist/gv-code-front.css';

const api = createCaptchaApi(createFetchHttp(), { baseUrl: '/api/captcha/idiom' });

Vue.use(GvCodeFront, {
  // api,                    // 直接传已创建的适配器
  http: createFetchHttp(),    // 或传 axios 实例 / fetch 适配器对象，由插件内部创建 api
  baseUrl: '/api/captcha/idiom',
  name: 'IdiomClickCaptcha',  // 可选，自定义全局组件注册名
});
```

注册后模板中可直接使用 `<idiom-click-captcha>`，并通过 `this.$gvCaptchaApi` 获取适配器（组件的 `api` prop 也可写 `:api="$gvCaptchaApi"`）。

### 方式三：浏览器 `<script>` 标签（无需构建工具）

页面已加载 Vue 2（全局变量 `Vue`）后：

```html
<script src="https://unpkg.com/vue@2.7.16/dist/vue.js"></script>
<script src="./dist/gv-code-front.umd.js"></script>
<link rel="stylesheet" href="./dist/gv-code-front.css">
```

UMD 全局变量为 `window.GvCodeFront`（含 `default` 插件对象、`IdiomClickCaptcha`、`createCaptchaApi` 等导出），可通过 `Vue.use(window.GvCodeFront.default, ...)` 安装插件。

## 3. 组件接口

### Props

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `visible` | Boolean | `false` | 搭配 `.sync`；变为 `true` 时加载题目（首次挂载即为 `true` 也会加载），关闭回写 `false` |
| `api` | Object | 必填 | `createCaptchaApi()` 返回的对象（含 `fetchChallenge()`、`verifyAndSend(payload)`） |
| `phone` | String | `''` | 传给后端 `verify-send` 的手机号，可为空 |
| `title` | String | `请完成安全验证` | 弹窗标题 |
| `autoCloseDelay` | Number | `800` | 验证成功后自动关闭延迟（毫秒），`0` 为不自动关闭 |

### Events

| 事件 | 参数 | 说明 |
| --- | --- | --- |
| `update:visible` | `false` | 弹窗关闭时同步 `.sync` |
| `success` | `{ sms, challengeId }` | 后端返回验证通过 |
| `error` | `{ code, message, action, status, data }` | 领取或验证失败 |
| `close` | — | 用户主动关闭（按钮或 Esc） |

### 行为与无障碍

- `action` 驱动交互：`retry` 清空点选并提示剩余次数；`reload` 1.2 秒后自动换题；`wait` 保留选择并按 `retryAfter` 秒倒计时锁定提交；`none` 仅提示错误。
- 图块、关闭、操作按钮均为 `<button>`；支持 Tab / Shift+Tab 焦点循环、Esc 关闭、关闭后焦点归还触发元素。
- 图片加载失败显示占位文案；内置 300 秒倒计时（以服务端 `ttl` 为准），归零自动换题。

## 4. 接口适配器 API

`createCaptchaApi(http, { baseUrl = '/api/captcha/idiom', timeoutMs = 10000 })`：

- `http` 需为 axios 风格的 `{ get(url, config), post(url, body, config) }`，返回 `{ status, data }`（axios 原生响应即满足）。若你的 axios 响应拦截器只返回了 `data`，请包一层 `{ get: (u, c) => http.get(u, c).then(d => ({ status: 200, data: d })), ... }`。
- `createFetchHttp(fetchFn = globalThis.fetch)`：用浏览器原生 `fetch` 构造兼容的 `http` 对象。
- 错误统一抛出 `CaptchaApiError`（属性 `code`、`message`、`status`、`action`、`data`）；业务错误码与契约第 6 节一致，额外前端错误码为 `NETWORK_ERROR`、`BAD_RESPONSE`、`HTTP_ERROR`。
- 无 Web Crypto 的环境下 `clientHash` 自动回退为 `null`（后端仅校验可选字段格式，不影响主流程）。

## 5. 开发与测试

```bash
npm install
npm test        # Vitest + jsdom + @vue/test-utils：hash 向量、适配器、真实 Vue 2 挂载组件测试、插件测试
npm run build   # Vite 5 + @vitejs/plugin-vue2 输出 ESM / CJS / UMD 与 CSS 到 dist/
```

## License

MIT
