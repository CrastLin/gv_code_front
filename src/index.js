import IdiomClickCaptcha from './components/IdiomClickCaptcha.vue';
import {
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
  normalizeSmsError,
  ERROR_BAD_RESPONSE,
  ERROR_HTTP,
  ERROR_NETWORK,
} from './api/captcha.js';
import { buildSceneLayout, createSeededRandom, DEFAULT_SCENE_IMAGE } from './utils/scene.js';
import './styles/idiom-captcha.css';

export {
  IdiomClickCaptcha,
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
  normalizeSmsError,
  buildSceneLayout,
  createSeededRandom,
  DEFAULT_SCENE_IMAGE,
  ERROR_BAD_RESPONSE,
  ERROR_HTTP,
  ERROR_NETWORK,
};

/**
 * Vue 2 插件：
 * - Vue.use(GvCodeFront, { api })：直接传入已创建的适配器
 * - Vue.use(GvCodeFront, { http, baseUrl, timeoutMs, sendSms })：内部用 createCaptchaApi 创建适配器（sendSms 为开发者自定义短信函数）
 * - Vue.use(GvCodeFront, { name: 'MyCaptcha' })：自定义全局组件名称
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
