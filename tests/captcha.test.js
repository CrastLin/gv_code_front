import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
  normalizeSmsError,
} from '../src/api/captcha.js';

if (!globalThis.crypto || !globalThis.crypto.subtle) {
  try {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  } catch {
    // jsdom 提供只读 crypto 时保持原样（Node 20 已内置 Web Crypto）。
  }
}

const vectors = JSON.parse(readFileSync(`${process.cwd()}/tests/hash-vectors.json`, 'utf8'));
const CHALLENGE = { challengeId: 'ch_abc123', nonce: '0f1e2d3c4b5a69788796a5b4c3d2e1f0', selectCount: 4, ttl: 300 };
const ENVELOPE_ERROR = {
  code: 'CAPTCHA_WRONG_ORDER',
  message: '顺序不正确，请按成语顺序重新点选',
  data: { action: 'retry', attemptsRemaining: 3 },
};
const OK_BODY = { code: 0, message: 'ok', data: CHALLENGE };

function mockHttp(responder) {
  const calls = [];
  return {
    calls,
    http: {
      get(url, config) {
        calls.push({ method: 'GET', url, config });
        return Promise.resolve(responder('GET', url));
      },
      post(url, body, config) {
        calls.push({ method: 'POST', url, body, config });
        return Promise.resolve(responder('POST', url, body));
      },
    },
  };
}

async function capture(fn) {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
}

describe('接口适配器与 hash 契约', () => {
  it.each(vectors.cases.map((v) => [v.name, v]))('向量 %s：规范化串与无密钥摘要', async (_name, vector) => {
    expect(buildCanonicalString(vector.challengeId, vector.nonce, vector.orderedTileIds)).toBe(vector.canonical);
    expect(await computeClientHash(vector.challengeId, vector.nonce, vector.orderedTileIds)).toBe(vector.sha256);
  });

  it('verify() 纯人机验证：请求体不含手机号，clientHash 按契约生成', async () => {
    const { http, calls } = mockHttp(() => ({
      status: 200,
      data: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'skipped', provider: '' } } },
    }));
    const api = createCaptchaApi(http);
    const data = await api.verify({
      challengeId: vectors.cases[0].challengeId,
      nonce: vectors.cases[0].nonce,
      selectedTileIds: vectors.cases[0].orderedTileIds,
    });
    expect(calls[0].url).toBe('/api/captcha/idiom/verify-send');
    expect(calls[0].body.clientHash).toBe(vectors.cases[0].sha256);
    expect('phone' in calls[0].body).toBe(false);
    expect(data.verified).toBe(true);
    expect(data.sms.status).toBe('skipped');
    expect(data.clientHash).toBe(vectors.cases[0].sha256);
  });

  it('未注入 sendSms 时 verifyAndSend 不触发短信发送，返回 skipped', async () => {
    const { http, calls } = mockHttp(() => ({
      status: 200,
      data: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'skipped', provider: '' } } },
    }));
    const api = createCaptchaApi(http);
    const data = await api.verifyAndSend({
      challengeId: vectors.cases[0].challengeId,
      nonce: vectors.cases[0].nonce,
      selectedTileIds: vectors.cases[0].orderedTileIds,
      phone: '13800138000',
    });
    expect(calls).toHaveLength(1);
    expect('phone' in calls[0].body).toBe(false);
    expect(data.sms.status).toBe('skipped');
  });

  it('注入开发者 sendSms：先 verify 后调用开发者函数，context 携带完整校验参数与 clientHash', async () => {
    const customSms = vi.fn(async (ctx) => ({ status: 'sent', provider: 'aliyun-dev', requestId: 'req-1', phoneEcho: ctx.phone }));
    const { http, calls } = mockHttp(() => ({
      status: 200,
      data: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'skipped' } } },
    }));
    const api = createCaptchaApi(http, { baseUrl: '/custom/captcha', sendSms: customSms });

    const data = await api.verifyAndSend({
      challengeId: 'ch_dev01',
      nonce: 'a'.repeat(32),
      selectedTileIds: ['t1', 't2', 't3', 't4'],
      phone: '13900139000',
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/custom/captcha/verify-send');
    expect('phone' in calls[0].body).toBe(false);
    expect(customSms).toHaveBeenCalledTimes(1);
    const ctx = customSms.mock.calls[0][0];
    expect(ctx).toMatchObject({
      challengeId: 'ch_dev01',
      nonce: 'a'.repeat(32),
      selectedTileIds: ['t1', 't2', 't3', 't4'],
      phone: '13900139000',
      verified: true,
    });
    expect(ctx.clientHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ctx.verifyData.verified).toBe(true);
    expect(data.verified).toBe(true);
    expect(data.sms).toMatchObject({ status: 'sent', provider: 'aliyun-dev', phoneEcho: '13900139000' });
  });

  it('开发者 sendSms 返回自定义状态/undefined 时归一为已发送，抛错时映射为 CaptchaApiError', async () => {
    const undefinedReturnApi = createCaptchaApi(mockHttp(() => ({ status: 200, data: { code: 0, data: { verified: true } } })).http, {
      sendSms: async () => undefined,
    });
    const res = await undefinedReturnApi.sendSms({ phone: '13800138000', challengeId: 'c' });
    expect(res.sms).toEqual({ status: 'sent', provider: 'custom' });

    const failApi = createCaptchaApi(mockHttp(() => ({ status: 200, data: { code: 0, data: { verified: true } } })).http, {
      sendSms: async () => { throw new Error('手机号未注册'); },
    });
    await expect(failApi.verifyAndSend({ challengeId: 'c', nonce: 'n', selectedTileIds: ['a'], phone: '138' })).rejects.toMatchObject({
      name: 'CaptchaApiError',
      code: 'SMS_SEND_FAILED',
      message: '手机号未注册',
      action: 'reload',
    });

    const cooldownApi = createCaptchaApi(mockHttp(() => ({ status: 200, data: { code: 0, data: { verified: true } } })).http, {
      sendSms: async () => { throw { code: 'SMS_COOLDOWN', message: '发送过频', action: 'wait', retryAfter: 45 }; },
    });
    await expect(cooldownApi.verifyAndSend({ challengeId: 'c', nonce: 'n', selectedTileIds: ['a'], phone: '138' })).rejects.toMatchObject({
      code: 'SMS_COOLDOWN',
      action: 'wait',
      data: { action: 'wait', retryAfter: 45 },
    });
  });

  it('normalizeSmsError 支持 axios 风格错误对象与 null 兜底', () => {
    const err = normalizeSmsError({ code: 'ECONNABORTED', message: 'timeout', response: { status: 502, data: { message: '网关异常' } } });
    expect(err).toBeInstanceOf(CaptchaApiError);
    expect(err.status).toBe(502);
    expect(err.code).toBe('ECONNABORTED');
    expect(normalizeSmsError(null).message).toBe('验证码发送失败，请重新验证');
  });

  it('业务错误 / 429 限流（含 Retry-After 透传） / 5xx / 非统一包 / 网络错误映射', async () => {
    const biz = await capture(() => createCaptchaApi(mockHttp(() => ({ status: 400, data: ENVELOPE_ERROR })).http).fetchChallenge());
    expect(biz).toBeInstanceOf(CaptchaApiError);
    expect(biz.code).toBe('CAPTCHA_WRONG_ORDER');
    expect(biz.action).toBe('retry');
    expect(biz.data.attemptsRemaining).toBe(3);

    const limited = await capture(() => createCaptchaApi(mockHttp(() => ({ status: 429, data: { message: 'Too Many Attempts.' }, headers: { 'retry-after': '30' } })).http).fetchChallenge());
    expect(limited.code).toBe('RATE_LIMITED');
    expect(limited.action).toBe('wait');
    expect(limited.data.retryAfter).toBe(30);

    const httpErr = await capture(() => createCaptchaApi(mockHttp(() => ({ status: 503, data: null })).http).fetchChallenge());
    expect(httpErr.code).toBe('HTTP_ERROR');
    expect(httpErr.action).toBe('retry');

    const bad = await capture(() => createCaptchaApi(mockHttp(() => ({ status: 200, data: '<html>' })).http).fetchChallenge());
    expect(bad.code).toBe('BAD_RESPONSE');
    expect(bad.action).toBe('none');

    const net = await capture(() => createCaptchaApi(mockHttp(() => Promise.reject(new TypeError('fetch failed'))).http).fetchChallenge());
    expect(net.code).toBe('NETWORK_ERROR');
    expect(net.action).toBe('retry');
  });

  it('createFetchHttp 发出 JSON 请求、解析响应并透传响应头（429 Retry-After）', async () => {
    const seen = [];
    let mode = 'ok';
    const http = createFetchHttp(async (url, init) => {
      seen.push({ url, init });
      if (mode === '429') {
        return {
          status: 429,
          headers: { get: (k) => (k === 'content-type' ? 'application/json' : null), forEach: (cb) => cb('42', 'retry-after') },
          text: async () => JSON.stringify({ message: 'Too Many Attempts.' }),
        };
      }
      return {
        status: 200,
        headers: { get: () => 'application/json', forEach: (cb) => cb('application/json', 'content-type') },
        text: async () => JSON.stringify(OK_BODY),
      };
    });
    const data = await createCaptchaApi(http).fetchChallenge();
    expect(data.challengeId).toBe(CHALLENGE.challengeId);
    expect(seen[0].init.method).toBe('GET');
    expect(seen[0].init.headers.Accept).toBe('application/json');

    mode = '429';
    const limited = await capture(() => createCaptchaApi(http).fetchChallenge());
    expect(limited.code).toBe('RATE_LIMITED');
    expect(limited.data.retryAfter).toBe(42);
  });
});
