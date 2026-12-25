import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CaptchaApiError,
  buildCanonicalString,
  computeClientHash,
  createCaptchaApi,
  createFetchHttp,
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
        return responder('GET', url);
      },
      post(url, body, config) {
        calls.push({ method: 'POST', url, body, config });
        return responder('POST', url);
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

  it('fetchChallenge 与 verifyAndSend 按契约请求和解包', async () => {
    const { http, calls } = mockHttp(() => ({ status: 200, data: { code: 0, message: 'ok', data: { verified: true, sms: { status: 'stubbed' } } } }));
    const api = createCaptchaApi(http);
    const data = await api.verifyAndSend({ challengeId: vectors.cases[0].challengeId, nonce: vectors.cases[0].nonce, selectedTileIds: vectors.cases[0].orderedTileIds, phone: '13800138000' });
    expect(calls[0].url).toBe('/api/captcha/idiom/verify-send');
    expect(calls[0].body.clientHash).toBe(vectors.cases[0].sha256);
    expect(data.sms.status).toBe('stubbed');

    const issueMock = mockHttp(() => ({ status: 200, data: OK_BODY }));
    expect((await createCaptchaApi(issueMock.http).fetchChallenge()).challengeId).toBe(CHALLENGE.challengeId);
  });

  it('业务错误 / 429 限流 / 5xx / 非统一包 / 网络错误映射', async () => {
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

  it('createFetchHttp 发出 JSON 请求并解析响应', async () => {
    const seen = [];
    const http = createFetchHttp(async (url, init) => {
      seen.push({ url, init });
      return { status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(OK_BODY) };
    });
    const data = await createCaptchaApi(http).fetchChallenge();
    expect(data.challengeId).toBe(CHALLENGE.challengeId);
    expect(seen[0].init.method).toBe('GET');
    expect(seen[0].init.headers.Accept).toBe('application/json');
  });
});
