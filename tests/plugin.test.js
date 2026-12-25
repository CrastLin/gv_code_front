import { describe, expect, it } from 'vitest';
import { createLocalVue } from '@vue/test-utils';
import GvCodeFront, { IdiomClickCaptcha, createCaptchaApi } from '../src/index.js';

describe('Vue.use 插件与包入口导出', () => {
  it('默认导出为可安装插件，注册全局组件与 $gvCaptchaApi', () => {
    const localVue = createLocalVue();
    const http = { get: async () => ({ status: 200, data: { code: 0, data: {} } }), post: async () => ({ status: 200, data: { code: 0, data: {} } }) };
    localVue.use(GvCodeFront, { http, baseUrl: '/api/captcha/idiom' });

    expect(localVue.options.components.IdiomClickCaptcha).toBeTruthy();
    const vm = new localVue({ template: '<idiom-click-captcha :visible="false" :api="$gvCaptchaApi" />' }).$mount();
    expect(vm.$gvCaptchaApi).toBeTypeOf('object');
    expect(vm.$children[0].$options.name).toBe('IdiomClickCaptcha');
    vm.$destroy();
  });

  it('支持自定义组件注册名与单独引入组件/适配器', () => {
    const localVue = createLocalVue();
    localVue.use(GvCodeFront, { name: 'GvCaptcha' });
    expect(localVue.options.components.GvCaptcha).toBeTruthy();
    expect(IdiomClickCaptcha.name).toBe('IdiomClickCaptcha');
    expect(typeof createCaptchaApi).toBe('function');
  });
});
