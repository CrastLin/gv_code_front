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

describe('IdiomClickCaptcha.vue 真实 Vue 2 挂载测试', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('通过 .sync 从 visible=false 切到 true 打开弹窗，点选顺序正确后提交成功并自动关闭', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verifyAndSend: vi.fn().mockResolvedValue({ verified: true, sms: { status: 'stubbed' } }),
    };
    const wrapper = mount(IdiomClickCaptcha, {
      propsData: { visible: false, api, phone: '13800138000', autoCloseDelay: 500 },
      attachTo: document.body,
    });

    expect(wrapper.find('.idc-dialog').exists()).toBe(false);
    await wrapper.setProps({ visible: true });
    await flushAsync();

    expect(api.fetchChallenge).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.idc-title').text()).toBe('请完成安全验证');
    const tiles = wrapper.findAll('.idc-tile');
    expect(tiles.length).toBe(6);

    for (const id of ['a', 'b', 'c', 'd']) {
      const index = CHALLENGE.tiles.findIndex((t) => t.tileId === id);
      await tiles.at(index).trigger('click');
    }
    expect(wrapper.vm.selectedIds).toEqual(['a', 'b', 'c', 'd']);
    expect(wrapper.findAll('.idc-order').wrappers.map((w) => w.text())).toEqual(['1', '2', '3', '4']);

    const buttons = wrapper.findAll('button');
    const submitBtn = buttons.wrappers.find((w) => w.text().includes('确认并发送'));
    expect(submitBtn.attributes('disabled')).toBeUndefined();
    await submitBtn.trigger('click');
    await flushAsync();

    expect(api.verifyAndSend).toHaveBeenCalledWith(expect.objectContaining({
      challengeId: 'ch_test1',
      selectedTileIds: ['a', 'b', 'c', 'd'],
      phone: '13800138000',
    }));
    expect(wrapper.emitted('success')).toHaveLength(1);
    expect(wrapper.find('.idc-success').exists()).toBe(true);

    await flushAsync(600);
    expect(wrapper.emitted('update:visible').pop()).toEqual([false]);
    wrapper.destroy();
  });

  it('首次挂载 visible=true 也会加载题目；Esc 键关闭并清理 document 监听', async () => {
    const api = { fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE), verifyAndSend: vi.fn() };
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
      verifyAndSend: vi.fn().mockRejectedValue(Object.assign(new Error('顺序不正确，请按成语顺序重新点选'), { code: 'CAPTCHA_WRONG_ORDER', action: 'retry', data: { attemptsRemaining: 2 } })),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api, autoCloseDelay: 0 }, attachTo: document.body });
    await flushAsync();
    for (const id of ['a', 'b', 'c', 'd']) wrapper.vm.selectTile(id);
    await wrapper.vm.submit();
    await flushAsync();

    expect(wrapper.vm.selectedIds).toEqual([]);
    expect(wrapper.find('.idc-notice').text()).toContain('还可尝试 2 次');
    expect(wrapper.emitted('error')[0][0].code).toBe('CAPTCHA_WRONG_ORDER');
    wrapper.destroy();
  });

  it('冷却返回 action=wait：锁定提交并按 retryAfter 倒计时，结束后恢复', async () => {
    const api = {
      fetchChallenge: vi.fn().mockResolvedValue(CHALLENGE),
      verifyAndSend: vi.fn().mockRejectedValue(Object.assign(new Error('发送过于频繁'), { code: 'SMS_COOLDOWN', action: 'wait', data: { retryAfter: 5 } })),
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
      verifyAndSend: vi.fn(),
    };
    const wrapper = mount(IdiomClickCaptcha, { propsData: { visible: true, api }, attachTo: document.body });
    await flushAsync();
    expect(wrapper.find('.idc-state').exists()).toBe(true);

    const retryBtn = wrapper.findAll('button').wrappers.find((w) => w.text() === '重新加载');
    await retryBtn.trigger('click');
    await flushAsync();
    expect(wrapper.findAll('.idc-tile').length).toBe(6);

    await wrapper.findAll('img').at(0).trigger('error');
    expect(wrapper.find('.idc-tile-fallback').exists()).toBe(true);
    wrapper.destroy();
  });

  it('真实 new Vue 实例 + .sync + createCaptchaApi(fetch 适配器) 端到端联动', async () => {
    const responses = [
      { status: 200, body: { code: 0, message: 'ok', data: CHALLENGE } },
      { status: 200, body: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'stubbed', provider: 'null' } } } },
    ];
    const fetchFn = vi.fn(async () => {
      const next = responses.shift();
      return { status: next.status, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(next.body) };
    });
    const api = createCaptchaApi(createFetchHttp(fetchFn));
    const root = new Vue({
      data: () => ({ show: false, api }),
      components: { IdiomClickCaptcha },
      template: '<div><button id="open" @click="show = true">打开</button><idiom-click-captcha :visible.sync="show" :api="api" :auto-close-delay="0" @success="onOk" /></div>',
      methods: { onOk() { this.ok = true; } },
    }).$mount();
    document.body.appendChild(root.$el);

    root.show = true;
    await flushAsync();
    expect(root.$el.querySelectorAll('.idc-tile').length).toBe(6);
    root.$children[0].selectedIds = ['a', 'b', 'c', 'd'];
    await root.$nextTick();
    await root.$children[0].submit();
    await flushAsync();
    expect(root.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    root.$destroy();
  });
});
