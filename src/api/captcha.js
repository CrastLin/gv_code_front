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
    const headers = {};
    if (response.headers && typeof response.headers.forEach === 'function') {
      response.headers.forEach((value, key) => { headers[key] = value; });
    }
    return { status: response.status, data, headers };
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
  const headers = (response && response.headers) || {};
  let header = headers['retry-after'];
  if (header === undefined && typeof headers.get === 'function') {
    header = headers.get('retry-after') || headers.get('Retry-After');
  }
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

/** 把开发者 sendSms 抛出的异常统一成适配器/组件可识别的 CaptchaApiError。 */
export function normalizeSmsError(error) {
  if (error instanceof CaptchaApiError) {
    return error;
  }
  const source = (error && typeof error === 'object') ? error : {};
  const responseData = (source.response && source.response.data && typeof source.response.data === 'object') ? source.response.data : {};
  const responseDataBody = responseData.data && typeof responseData.data === 'object' ? responseData.data : {};
  const message = source.message || responseData.message || '验证码发送失败，请重新验证';
  const code = source.code || responseData.code || 'SMS_SEND_FAILED';
  const action = source.action || (source.data && source.data.action) || responseDataBody.action || 'reload';
  const data = {
    action,
    ...responseDataBody,
    ...(source.data || {}),
  };
  if (source.retryAfter && !data.retryAfter) {
    data.retryAfter = source.retryAfter;
  }
  return new CaptchaApiError(String(code), String(message), Number(source.status || (source.response && source.response.status)) || 0, data);
}

/** 把开发者 sendSms 的返回值归一为后端同构的 sms 元信息，同时保留原始结果供 success 事件透传。 */
function normalizeSmsMeta(result) {
  if (result && typeof result === 'object' && result.sms && typeof result.sms === 'object') {
    return result.sms;
  }
  if (result && typeof result === 'object' && typeof result.status === 'string') {
    return result;
  }
  return { status: 'sent', provider: 'custom' };
}

/**
 * 成语点选接口适配器：组件只负责人机校验，具体短信发送逻辑由开发者实现。
 *
 * 短信逻辑三种接入方式任选其一：
 * 1) createCaptchaApi(http, { sendSms })：注入开发者自己的异步短信发送函数；
 * 2) 组件传 :send-sms="mySendSms"（优先级高于适配器 sendSms）；
 * 3) 不注入 sendSms，监听组件 @verified / @success 事件自行调用业务发送接口。
 *
 * @param {{ get: Function, post: Function }} http axios 风格实例或 createFetchHttp() 返回值
 * @param {{ baseUrl?: string, verifyUrl?: string, timeoutMs?: number, sendSms?: (context: object) => Promise<any> }} [options]
 */
export function createCaptchaApi(http, options = {}) {
  const baseUrl = options.baseUrl || DEFAULT_BASE_URL;
  const verifyUrl = options.verifyUrl || `${baseUrl}/verify-send`;
  const config = { timeout: options.timeoutMs || DEFAULT_TIMEOUT_MS };
  const customSendSms = typeof options.sendSms === 'function' ? options.sendSms : null;

  async function buildBody(payload) {
    const clientHash = payload.clientHash !== undefined
      ? payload.clientHash
      : await computeClientHash(payload.challengeId, payload.nonce, payload.selectedTileIds);
    return {
      challengeId: payload.challengeId,
      nonce: payload.nonce,
      selectedTileIds: payload.selectedTileIds,
      clientHash,
    };
  }

  async function callCustomSms(context) {
    try {
      const result = await customSendSms(context);
      return { verified: true, sms: normalizeSmsMeta(result), result };
    } catch (error) {
      throw normalizeSmsError(error);
    }
  }

  return {
    fetchChallenge() {
      return unwrap(http.get(baseUrl, config));
    },

    /**
     * 纯人机验证：向验证码后端提交点选结果，不携带手机号，后端只校验不触发短信。
     * 成功后挑战在后端已消费，不要拿同一 challengeId 重复提交。
     */
    async verify(payload) {
      const body = await buildBody(payload);
      const data = await unwrap(http.post(verifyUrl, body, config));
      return { ...data, clientHash: body.clientHash };
    },

    /**
     * 调用开发者注入的 sendSms(context) 发送短信。
     * context 包含 { challengeId, nonce, selectedTileIds, clientHash, phone, verified: true, verifyData }。
     */
    async sendSms(context) {
      if (!customSendSms) {
        return { verified: true, sms: { status: 'skipped', provider: '' } };
      }
      return callCustomSms(context);
    },

    /**
     * 组合接口：先 verify() 人机验证，再由开发者 sendSms 逻辑发送（未配置 sendSms 则返回 skipped）。
     * 不再把 phone 直接交给验证码后端的默认 SmsSender。
     */
    async verifyAndSend(payload) {
      const verifiedData = await this.verify(payload);
      const context = {
        challengeId: payload.challengeId,
        nonce: payload.nonce,
        selectedTileIds: payload.selectedTileIds.slice(),
        clientHash: verifiedData.clientHash || null,
        phone: payload.phone || '',
        verified: true,
        verifyData: verifiedData,
      };
      if (!customSendSms) {
        return { verified: true, sms: { status: 'skipped', provider: '' }, verifyData: verifiedData };
      }
      const smsResult = await callCustomSms(context);
      return { ...smsResult, verifyData: verifiedData };
    },
  };
}
