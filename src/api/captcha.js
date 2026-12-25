/**
 * 成语点选验证码的 HTTP 适配器；契约见 docs/CONTRACT.md。
 *
 * http 入参需提供 axios 风格的 get(url, config) / post(url, data, config)，
 * 返回 { status, data }；没有 axios 的页面可用 createFetchHttp()。
 */

const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_BASE_URL = '/api/captcha/idiom';
const CANONICAL_PREFIX = 'CAPTCHA_V1';

export const ERROR_NETWORK = 'NETWORK_ERROR';
export const ERROR_BAD_RESPONSE = 'BAD_RESPONSE';
export const ERROR_HTTP = 'HTTP_ERROR';

export class CaptchaApiError extends Error {
  constructor(code, message, status, data) {
    super(message);
    this.name = 'CaptchaApiError';
    this.code = code;
    this.status = status;
    this.action = (data && data.action) || 'none';
    this.data = data || {};
  }
}

/** 规范化串：CAPTCHA_V1|{challengeId}|{nonce}|{orderedTileIds.join(',')} */
export function buildCanonicalString(challengeId, nonce, orderedTileIds) {
  return [CANONICAL_PREFIX, challengeId, nonce, orderedTileIds.join(',')].join('|');
}

/** 无密钥的 SHA-256 回显；运行环境不支持 Web Crypto 时返回 null。 */
export async function computeClientHash(challengeId, nonce, orderedTileIds) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) {
    return null;
  }
  const bytes = new TextEncoder().encode(buildCanonicalString(challengeId, nonce, orderedTileIds));
  const digest = await subtle.digest('SHA-256', bytes).catch(() => null);
  if (!digest) {
    return null;
  }
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** 用 fetch 构造适配器需要的 http 对象。 */
export function createFetchHttp(fetchFn = globalThis.fetch) {
  if (typeof fetchFn !== 'function') {
    throw new TypeError('createFetchHttp 需要可用的 fetch 函数');
  }

  async function request(url, init) {
    const response = await fetchFn(url, init);
    const text = await response.text();
    let data = null;
    if (text && response.headers && /json/i.test(response.headers.get('content-type') || '')) {
      data = JSON.parse(text);
    }
    return { status: response.status, data };
  }

  return {
    get(url, config) {
      return request(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: config && config.signal });
    },
    post(url, body, config) {
      return request(url, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: config && config.signal,
      });
    },
  };
}

function isEnvelope(body) {
  if (!body || typeof body !== 'object') {
    return false;
  }
  const code = body.code;
  return (code === 0 || typeof code === 'string') && (body.data === undefined || body.data === null || typeof body.data === 'object');
}

function retryAfterOf(response) {
  const header = response && response.headers && response.headers['retry-after'];
  const seconds = parseInt(header, 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 5;
}

async function unwrap(request) {
  let response;
  try {
    response = await request;
  } catch (cause) {
    throw new CaptchaApiError(ERROR_NETWORK, '网络异常，请检查网络后重试', 0, { action: 'retry', cause });
  }

  const status = response.status;
  if (isEnvelope(response.data)) {
    const body = response.data;
    if (body.code === 0) {
      return body.data;
    }
    throw new CaptchaApiError(body.code, body.message, status, body.data);
  }
  if (status === 429) {
    throw new CaptchaApiError('RATE_LIMITED', '操作过于频繁，请稍后再试', status, { action: 'wait', retryAfter: retryAfterOf(response) });
  }

  const serverError = status >= 500;
  throw new CaptchaApiError(
    serverError ? ERROR_HTTP : ERROR_BAD_RESPONSE,
    serverError ? '验证服务暂时不可用，请稍后重试' : '服务返回了无法识别的数据',
    status,
    { action: serverError ? 'retry' : 'none' },
  );
}

/**
 * @param {{ get: Function, post: Function }} http
 * @param {{ baseUrl?: string, timeoutMs?: number }} [options]
 */
export function createCaptchaApi(http, options = {}) {
  const baseUrl = options.baseUrl || DEFAULT_BASE_URL;
  const config = { timeout: options.timeoutMs || DEFAULT_TIMEOUT_MS };

  return {
    fetchChallenge() {
      return unwrap(http.get(baseUrl, config));
    },

    /** @param {{ challengeId: string, nonce: string, selectedTileIds: string[], phone?: string }} payload */
    async verifyAndSend(payload) {
      const clientHash = await computeClientHash(payload.challengeId, payload.nonce, payload.selectedTileIds);
      const body = {
        challengeId: payload.challengeId,
        nonce: payload.nonce,
        selectedTileIds: payload.selectedTileIds,
        clientHash,
        phone: payload.phone || null,
      };
      return unwrap(http.post(`${baseUrl}/verify-send`, body, config));
    },
  };
}
