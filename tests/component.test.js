import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import Vue from 'vue';
import IdiomClickCaptcha from '../src/components/IdiomClickCaptcha.vue';
import { createCaptchaApi, createFetchHttp } from '../src/api/captcha.js';

const CHALLENGE = {
  challengeId: 'ch_test1',
  nonce: '0f1e2d3c4b5a69788796a5b4c3d2e1f0',
  prompt: '画蛇添足',
  selectCount: 4,
  ttl: 300,
  tiles: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ tileId: id, image: `/idioms/${id}.svg`, alt: `候选图块 ${id}` })),
};

async function flushAsync(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
}

async function clickIds(wrapper, ids) {
  for (const id of ids) {
    const index = CHALLENGE.tiles.findIndex((t) => t.tileId === id);
    await wrapper.findAll('.idc-tile').at(index).trigger('click');
  }
}

describe('IdiomClickCaptcha.vue 真实 Vue 2 挂载测试', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('参考图布局：场景横幅、错落旋转字图、双层干扰线、底部胶囊提示条', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn(),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: true, api, autoSubmit: false, sceneImage: '/scenes/city-1.jpg' },
      attachTo: document.body,
    });
    await flushAsync();

    expect(wrapper.find('.idc-title').text()).toBe('请完成安全验证');
    expect(wrapper.find('.idc-scene-bg').attributes('src')).toBe('/scenes/city-1.jpg');
    expect(wrapper.findAll('.idc-tile').length).toBe(6);
    expect(wrapper.find('.idc-prompt-bar').text()).toContain('画蛇添足');

    // 每个字图有独立位置/旋转与 2 条单字干扰线；顶层另有 6 条跨字干扰曲线
    const positions = new Set(wrapper.findAll('.idc-tile').wrappers.map((w) => w.attributes('style')));
    expect(positions.size).toBe(6);
    expect(wrapper.findAll('.idc-tile').wrappers.every((w) => w.attributes('style').includes('rotate('))).toBe(true);
    expect(wrapper.findAll('.idc-char-noise path').length).toBe(12);
    expect(wrapper.findAll('.idc-noise-layer path').length).toBe(6);
    expect(wrapper.find('.idc-noise-layer').attributes('aria-hidden')).toBe('true');

    await clickIds(wrapper, ['a', 'b', 'c']);
    expect(wrapper.findAll('.idc-order').wrappers.map((w) => w.text())).toEqual(['1', '2', '3']);
    wrapper.destroy();
  });

  it('默认 autoSubmit=true：点满 4 字自动人机验证，并调用组件 sendSms 自定义发送逻辑', async () => {
    const devSendSms = vi.fn().mockResolvedValue({ status: 'sent', provider: 'developer-sms', bizId: 'B1' });
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockResolvedValue({ verified: true, sms: { status: 'skipped' }, clientHash: 'c'.repeat(64) }),
      sendSms: vi.fn(),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: false, api, sendSms: devSendSms, phone: '13800138000', autoCloseDelay: 500 },
      attachTo: document.body,
    });

    expect(wrapper.find('.idc-dialog').exists()).toBe(false);
    await wrapper.setProps({ visible: true });
    await flushAsync();

    await clickIds(wrapper, ['a', 'b', 'c', 'd']);
    expect(api.verify).not.toHaveBeenCalled();

    await flushAsync(200);
    await flushAsync(0);

    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(api.verify).toHaveBeenCalledWith({
      challengeId: 'ch_test1',
      nonce: CHALLENGE.nonce,
      selectedTileIds: ['a', 'b', 'c', 'd'],
    });
    // 组件级 sendSms 优先于适配器 sendSms
    expect(api.sendSms).not.toHaveBeenCalled();
    expect(devSendSms).toHaveBeenCalledTimes(1);
    expect(devSendSms.mock.calls[0][0]).toMatchObject({
      challengeId: 'ch_test1',
      phone: '13800138000',
      verified: true,
      clientHash: 'c'.repeat(64),
    });
    expect(wrapper.emitted('verified')).toHaveLength(1);
    expect(wrapper.emitted('success')).toHaveLength(1);
    expect(wrapper.emitted('success')[0][0].sms).toMatchObject({ status: 'sent', provider: 'developer-sms', bizId: 'B1' });
    expect(wrapper.find('.idc-success-text').text()).toBe('验证码已发送，请注意查收');

    await flushAsync(600);
    expect(wrapper.emitted('update:visible').pop()).toEqual([false]);
    wrapper.destroy();
  });

  it('不注入任何 sendSms 时：只做人机验证并返回 skipped，开发者可通过 @verified/@success 接管', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockResolvedValue({ verified: true, sms: { status: 'skipped', provider: '' }, clientHash: 'd'.repeat(64) }),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: true, api, phone: '13800138000', autoCloseDelay: 0 },
      attachTo: document.body,
    });
    await flushAsync();

    await clickIds(wrapper, ['a', 'b', 'c', 'd']);
    await flushAsync(200);
    await flushAsync(0);

    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('verified')[0][0]).toMatchObject({
      challengeId: 'ch_test1',
      selectedTileIds: ['a', 'b', 'c', 'd'],
      phone: '13800138000',
      verified: true,
    });
    expect(wrapper.emitted('success')[0][0].sms.status).toBe('skipped');
    expect(wrapper.find('.idc-success-text').text()).toBe('你已通过本次验证');
    wrapper.destroy();
  });

  it('autoSubmit=false 手动模式：点满后通过底部按钮提交', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockResolvedValue({ verified: true, sms: { status: 'skipped' }, clientHash: 'e'.repeat(64) }),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: true, api, autoSubmit: false, autoCloseDelay: 0 },
      attachTo: document.body,
    });
    await flushAsync();

    await clickIds(wrapper, ['a', 'b', 'c', 'd']);
    await flushAsync(500);
    expect(api.verify).not.toHaveBeenCalled();

    const bar = wrapper.find('button.idc-prompt-bar');
    expect(bar.text()).toBe('确认并发送');
    await bar.trigger('click');
    await flushAsync(0);
    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.idc-success').exists()).toBe(true);
    wrapper.destroy();
  });

  it('短信阶段失败（挑战已消费）：不显示成功，自动换一道新题并保留错误提示', async () => {
    const challenge2 = { ...CHALLENGE, challengeId: 'ch_test2' };
    const api = {
      fetchChallenge: vi.fn().mockResolvedValueOnce(CHALLENGE).mockResolvedValueOnce(challenge2),
      verify: vi.fn().mockResolvedValue({ verified: true, sms: { status: 'skipped' }, clientHash: 'e'.repeat(64) }),
      sendSms: vi.fn().mockRejectedValue(Object.assign(new Error('发送过于频繁'), { code: 'SMS_COOLDOWN', action: 'wait', data: { retryAfter: 60 } })),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: true, api, phone: '13800138000', autoCloseDelay: 0 },
      attachTo: document.body,
    });
    await flushAsync();

    await clickIds(wrapper, ['a', 'b', 'c', 'd']);
    await flushAsync(200);
    await flushAsync(0);

    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(api.sendSms).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.idc-success').exists()).toBe(false);
    expect(wrapper.vm.smsFailed).toBe(true);
    expect(wrapper.emitted('error')[0][0]).toMatchObject({ code: 'SMS_COOLDOWN', stage: 'sendSms' });
    expect(wrapper.find('.idc-notice').text()).toContain('发送过于频繁');
    expect(wrapper.find('.idc-prompt-bar').text()).toContain('即将自动更换新题');

    await flushAsync(1300);
    expect(api.fetchChallenge).toHaveBeenCalledTimes(2);
    expect(wrapper.vm.challenge.challengeId).toBe('ch_test2');
    expect(wrapper.vm.smsFailed).toBe(false);
    expect(wrapper.find('.idc-notice').text()).toContain('发送过于频繁');
    wrapper.destroy();
  });

  it('短信阶段失败且 action=none 时不自动换题，提示开发者手动换一题', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockResolvedValue({ verified: true, clientHash: 'f'.repeat(64) }),
      sendSms: vi.fn().mockRejectedValue(Object.assign(new Error('手机号格式不被开发者网关接受'), { code: 'DEV_INVALID_PHONE', action: 'none' })),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api, phone: '123', autoCloseDelay: 0 }, attachTo: document.body });
    await flushAsync();

    await clickIds(wrapper, ['a', 'b', 'c', 'd']);
    await flushAsync(200);
    await flushAsync(0);

    expect(wrapper.find('.idc-success').exists()).toBe(false);
    expect(wrapper.vm.smsFailed).toBe(true);
    expect(wrapper.find('.idc-notice').text()).toContain('手机号格式不被开发者网关接受');
    expect(wrapper.find('.idc-prompt-bar').text()).toContain('换一题');

    await flushAsync(1500);
    expect(api.fetchChallenge).toHaveBeenCalledTimes(1);

    await wrapper.findAll('button').wrappers.filter((w) => w.text().includes('换一题')).at(0).trigger('click');
    await flushAsync();
    expect(api.fetchChallenge).toHaveBeenCalledTimes(2);
    expect(wrapper.vm.smsFailed).toBe(false);
    wrapper.destroy();
  });

  it('首次挂载 visible=true 也会加载题目；Esc 键关闭并清理 document 监听', async () => {
    const api = { fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE), verify: vi.fn() };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: true, api, autoCloseDelay: 0 },
      attachTo: document.body,
    });
    await flushAsync();
    expect(api.fetchChallenge).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:visible').pop()).toEqual([false]);
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.destroy();
  });

  it('错序返回 action=retry：清空选择、提示剩余次数并 emit error', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockRejectedValue(Object.assign(new Error('顺序不正确，请按成语顺序重新点选'), { code: 'CAPTCHA_WRONG_ORDER', action: 'retry', data: { attemptsRemaining: 2 } })),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api, autoCloseDelay: 0 }, attachTo: document.body });
    await flushAsync();
    for (const id of ['a', 'b', 'c', 'd']) wrapper.vm.selectTile(id);
    await flushAsync(0); // 清除 160ms 自动提交定时器影响前直接调用 submit 需先清掉自动计时
    await wrapper.vm.submit();

    expect(wrapper.vm.selectedIds).toEqual([]);
    expect(wrapper.find('.idc-notice').text()).toContain('还可尝试 2 次');
    expect(wrapper.emitted('error')[0][0].code).toBe('CAPTCHA_WRONG_ORDER');
    wrapper.destroy();
  });

  it('action=wait：锁定提交并按 retryAfter 倒计时，结束后恢复', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verify: vi.fn().mockRejectedValue(Object.assign(new Error('操作过于频繁'), { code: 'RATE_LIMITED', action: 'wait', data: { retryAfter: 5 } })),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api, autoCloseDelay: 0 }, attachTo: document.body });
    await flushAsync();
    for (const id of ['a', 'b', 'c', 'd']) wrapper.vm.selectTile(id);
    await wrapper.vm.submit();

    expect(wrapper.vm.waitSeconds).toBe(5);
    expect(wrapper.vm.canSubmit).toBe(false);
    expect(wrapper.vm.selectedIds).toHaveLength(4);

    await flushAsync(5100);
    expect(wrapper.vm.waitSeconds).toBe(0);
    expect(wrapper.vm.canSubmit).toBe(true);
    wrapper.destroy();
  });

  it('加载失败进入失败态并可点击重新加载恢复；图片加载失败显示占位文本', async () => {
    let calls = 0;
    const api = {
      fetchChallenge: vi.fn().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error('服务不可用'), { code: 'CAPTCHA_UNAVAILABLE', action: 'none', status: 503 });
        return CHALLENGE;
      }),
      verify: vi.fn(),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api }, attachTo: document.body });
    await flushAsync();
    expect(wrapper.find('.is-loading').exists()).toBe(false);
    expect(wrapper.find('.idc-state').exists()).toBe(true);

    const retryBtn = wrapper.findAll('button').wrappers.find((w) => w.text() === '重新加载');
    await retryBtn.trigger('click');
    await flushAsync();
    expect(wrapper.findAll('.idc-tile').length).toBe(6);

    await wrapper.findAll('.idc-tile-image').at(0).trigger('error');
    expect(wrapper.find('.idc-tile-fallback').exists()).toBe(true);
    wrapper.destroy();
  });

  it('真实 new Vue 实例 + .sync + createCaptchaApi(fetch 适配器) 端到端联动（请求体不含手机号）', async () => {
    const responses = [
      { status: 200, body: { code: 0, message: 'ok', data: CHALLENGE } },
      { status: 200, body: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'skipped', provider: '' } } } },
    ];
    const fetchFn = vi.fn(async () => {
      const next = responses.shift();
      return {
        status: next.status,
        headers: { get: () => 'application/json', forEach: () => {} },
        text: async () => JSON.stringify(next.body),
      };
    });
    const api = createCaptchaApi(createFetchHttp(fetchFn));
    const root = new Vue({
      data: () => ({ show: false, api }),
      components: { IdiomClickCaptcha },
      template: '<div><button id="open" @click="show = true">打开</button><idiom-click-captcha :visible.sync="show" :api="api" :auto-submit="false" :auto-close-delay="0" @success="onOk" /></div>',
      methods: { onOk(payload) { this.ok = payload; } },
    }).$mount();
    document.body.appendChild(root.$el);

    root.show = true;
    await flushAsync();
    expect(root.$el.querySelectorAll('.idc-tile').length).toBe(6);
    root.$children[0].selectedIds = ['a', 'b', 'c', 'd'];
    await root.$nextTick();
    await root.$children[0].submit();
    await flushAsync();

    expect(root.ok).toBeTruthy();
    expect(root.ok.sms.status).toBe('skipped');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const verifyInit = fetchFn.mock.calls[1][1];
    const sentBody = JSON.parse(verifyInit.body);
    expect(sentBody.selectedTileIds).toEqual(['a', 'b', 'c', 'd']);
    expect('phone' in sentBody).toBe(false);
    expect(sentBody.clientHash).toMatch(/^[0-9a-f]{64}$/);
    root.$destroy();
  });

  it('浅色纸底透明化默认开启，transparentTilePaper=false 时不挂载滤镜', async () => {
    const api = {
      fetchChallenge: vi.fn(async () => CHALLENGE),
      verify: vi.fn(),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api }, attachTo: document.body });
    await flushAsync();
    expect(wrapper.find('filter[id^="idc-paper-alpha-"]').exists()).toBe(true);
    expect(wrapper.find('.idc-tile-image').vnode.data.style.filter).toContain('url(#idc-paper-alpha-');

    await wrapper.setProps({ transparentTilePaper: false });
    await flushAsync();
    expect(wrapper.find('filter[id^="idc-paper-alpha-"]').exists()).toBe(false);
    expect(wrapper.find('.idc-tile-image').vnode.data.style).toBeNull();
    wrapper.destroy();
  });
});
