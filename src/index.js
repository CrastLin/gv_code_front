import IdiomClickCaptcha from './components/IdiomClickCaptcha.vue';
import {
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
  ERROR_BAD_RESPONSE,
  ERROR_HTTP,
  ERROR_NETWORK,
} from './api/captcha.js';
import './styles/idiom-captcha.css';

export {
  IdiomClickCaptcha,
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
  ERROR_BAD_RESPONSE,
  ERROR_HTTP,
  ERROR_NETWORK,
};

/**
 * Vue 2 插件：Vue.use(GvCodeFront, { api } | { http, baseUrl, timeoutMs } | { name, api })
 * - 全局注册组件（默认标签 <idiom-click-captcha>，可通过 name 自定义 PascalCase 名称）
 * - 若提供 api 或 http，则在 Vue.prototype.$gvCaptchaApi 注入接口适配器，组件可省略 api prop（需配合默认注入逻辑）
 */
const GvCodeFront = {
  install(Vue, options = {}) {
    const componentName = options.name || 'IdiomClickCaptcha';
    Vue.component(componentName, IdiomClickCaptcha);

    const api = options.api || (options.http ? createCaptchaApi(options.http, options) : null);
    if (api) {
      Vue.prototype.$gvCaptchaApi = api;
    }
  },
};

export default GvCodeFront;
