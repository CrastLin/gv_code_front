# 成语点选验证码：接口、hash 规范与验收口径

本文件是 PHP 后端、素材 CLI、Vue2 组件、Node/PHP 测试共用的唯一契约。
实现与本文冲突时以本文为准；修改契约必须同步修改 `tests/hash-vectors.json`（后端仓库为 `tests/Fixtures/hash-vectors.json`） 并重跑两侧测试。

## 1. 术语

| 术语 | 含义 |
| --- | --- |
| 挑战（challenge） | 一次点选题：提示成语 + 打乱后的候选图块 |
| 图块（tile） | 一个汉字图片，`tileId` 是稳定 ID，不是展示位置 |
| 有序图块 ID | 用户按点选顺序形成的 `tileId` 列表 |
| 预期 hash | CLI 生成素材时按正确顺序算出的 `expectedHash` |
| 候选 hash | 后端收到提交后，按用户顺序重算的值 |

## 2. Hash 规范（冻结）

- 规范化串：`CAPTCHA_V1|{challengeId}|{nonce}|{orderedTileIds.join(',')}`
- 算法：`HMAC-SHA256`，密钥为环境变量 `CAPTCHA_SECRET`
- 输出：64 位小写十六进制
- 编码：UTF-8，分隔符为 ASCII `|` 与 `,`，无结尾换行
- 校验：`hash_equals(expectedHash, candidateHash)`
- 字段字符集保证分隔符无歧义（见 5.1），大小写敏感

实现落点：PHP `CanonicalHasher::make()`、CLI `backend/bin/generate-materials.php`、测试向量 `tests/hash-vectors.json`（后端仓库为 `tests/Fixtures/hash-vectors.json`）。

`clientHash`（可选提交字段）是同一规范化串的 **无密钥** `SHA-256`，仅作提交完整性回显；
后端只校验其格式，不以其作为判定依据。

## 3. 素材清单格式

CLI 输出 `materials.json`：

```json
{
  "version": 1,
  "hashAlgorithm": "HMAC-SHA256",
  "items": [
    {
      "challengeId": "ch_5f1a9c2e7b3d4a68",
      "nonce": "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
      "prompt": "画蛇添足",
      "tiles": [
        { "tileId": "t_3fa9c2", "image": "/idioms/hua-she-tian-zu/1-hua.svg", "alt": "候选图块 1" }
      ],
      "selectCount": 4,
      "expectedHash": "<64 位小写十六进制>"
    }
  ]
}
```

约束：

- `items` 为 1 到 10000 条；`tiles` 为 4 到 9 个且 `tileId` 在单条内唯一
- `tiles` 的数组顺序即展示顺序（CLI 已打乱），不含“正确顺序”字段
- `image` 为以 `/` 开头的站点绝对路径（如 `/idioms/hua-she-tian-zu/1-hua.svg`），不含协议、主机、`..`
- 文件**必须放在 Web 根目录之外**，不得通过 HTTP 直接访问

## 4. 接口契约

统一响应包：`{ "code": 0, "message": "ok", "data": { ... } }`；失败时 `code` 为下表错误码。
`data.action` 指导前端下一步：`retry`（同一题重试）、`reload`（换一题）、`wait`（等待 `retryAfter` 秒）、`none`。

### 4.1 `GET /api/captcha/idiom`

领取一个未被使用过的挑战。每次调用会消耗一条素材，非幂等。

响应 `data`：

```json
{
  "challengeId": "ch_5f1a9c2e7b3d4a68",
  "nonce": "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
  "prompt": "画蛇添足",
  "tiles": [{ "tileId": "t_3fa9c2", "image": "/idioms/hua-she-tian-zu/1-hua.svg", "alt": "候选图块 1" }],
  "selectCount": 4,
  "ttl": 300,
  "maxAttempts": 5
}
```

响应中**不得出现** `expectedHash`、正确顺序、服务端密钥。

### 4.2 `POST /api/captcha/idiom/verify-send`

```json
{
  "challengeId": "ch_5f1a9c2e7b3d4a68",
  "nonce": "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
  "selectedTileIds": ["t_3fa9c2", "t_81be07", "t_c4d50e", "t_72a116"],
  "clientHash": "<可选，64 位小写十六进制>",
  "phone": "<可选>"
}
```

成功 `data`：`{ "verified": true, "sms": { "status": "stubbed", "provider": "null" } }`
`phone` 缺省时 `sms.status` 为 `skipped`，其余情况 `verified=true` 后才会调用短信发送。

## 5. 校验规则

### 5.1 输入

| 字段 | 规则 |
| --- | --- |
| `challengeId` | `/^[A-Za-z0-9_-]{1,64}$/` |
| `nonce` | `/^[0-9a-f]{32}$/` |
| `selectedTileIds` | 数组，1 到 9 个字符串，每个 `/^[A-Za-z0-9_-]{1,32}$/` |
| `clientHash` | 缺省或 `/^[0-9a-f]{64}$/` |
| `phone` | 缺省或 `/^\+?[0-9]{6,20}$/` |

### 5.2 判定顺序（后者不再执行）

1. 输入不合法 → `INVALID_PARAMS`
2. 挑战状态不存在（未领取、缓存被清、超过 30 天） → `CHALLENGE_NOT_FOUND`
3. 已消费：原因 `attempts` → `TOO_MANY_ATTEMPTS`，否则 → `CHALLENGE_CONSUMED`
4. 当前时间晚于 `issuedAt + ttl` → `CHALLENGE_EXPIRED`
5. `nonce` 与领取时不一致 → `NONCE_MISMATCH`（不计入尝试次数）
6. 重算候选 hash：
   - 一致 → 消费（`verified`）→ 返回成功
   - 不一致 → `attempts + 1`；达到 `maxAttempts` 则消费（`attempts`）并返回 `TOO_MANY_ATTEMPTS`，否则返回 `CAPTCHA_WRONG_ORDER`

### 5.3 短信

仅在判定成功后执行：手机号冷却检查（同一号码 `smsCooldown` 秒内只发一次）→ 生成 6 位数字验证码 →
写入缓存 `captcha.idiom.sms.code.{phone}`（`smsCodeTtl` 秒）→ 调用 `SmsSender::send($phone, $code)`。
短信验证码的“校验”接口不在本次范围。短信内容、签名模板由 `SmsSender` 的实现决定。

## 6. 错误码

| code | HTTP | `data.action` | 说明 |
| --- | --- | --- | --- |
| `INVALID_PARAMS` | 422 | `none` | 输入不合法，`data.errors` 仅含字段名 |
| `CHALLENGE_NOT_FOUND` | 404 | `reload` | 挑战不存在或缓存已失效 |
| `CHALLENGE_EXPIRED` | 410 | `reload` | 超过有效期 |
| `CHALLENGE_CONSUMED` | 409 | `reload` | 已验证成功后重复提交 |
| `TOO_MANY_ATTEMPTS` | 429 | `reload` | 错误次数耗尽 |
| `NONCE_MISMATCH` | 409 | `reload` | nonce 与领取时不一致 |
| `CAPTCHA_WRONG_ORDER` | 400 | `retry` | 顺序不正确，`data.attemptsRemaining` 大于 0 |
| `RATE_LIMITED` | 429 | `wait` | 触发接口限流，`data.retryAfter` |
| `SMS_COOLDOWN` | 429 | `wait` | 同一手机号发送过频，`data.retryAfter` |
| `SMS_SEND_FAILED` | 503 | `reload` | 验证已通过但短信发送失败，需重新验证 |
| `CAPTCHA_POOL_EXHAUSTED` | 503 | `none` | 素材池已用尽，需重新执行 CLI |
| `CAPTCHA_UNAVAILABLE` | 503 | `none` | 素材不可读或缓存锁获取失败 |

前端自造错误（非后端返回）：`NETWORK_ERROR`、`BAD_RESPONSE`、`HTTP_ERROR`。

错误消息统一为“模糊提示”，不得包含正确顺序、hash、密钥或内部异常。

## 7. 默认配置

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `secret` | 环境变量 `CAPTCHA_SECRET` | 少于 32 字节时拒绝启动 |
| `materials_path` | `storage_path('app/captcha/materials.json')` | 素材清单绝对路径 |
| `ttl` | 300 | 挑战有效期（秒） |
| `max_attempts` | 5 | 单挑战最大错误次数 |
| `claim_ttl` | 2592000 | 挑战状态保留（秒），默认 30 天 |
| `sms_code_ttl` | 300 | 短信验证码有效期（秒） |
| `sms_cooldown` | 60 | 同一手机号发送间隔（秒） |
| `cache_prefix` | `captcha.idiom` | 缓存键前缀 |

路由限流（Laravel `throttle`）：领取 30 次/分钟/IP，校验 20 次/分钟/IP，可由接入方在路由处调整。

## 8. 验收口径

1. 正确顺序提交返回成功，`SmsSender` 恰好被调用一次，`sms.status` 为 `stubbed`。
2. 错序、重放、过期、nonce 不匹配、次数耗尽均返回第 6 节对应错误码，且不调用 `SmsSender`。
3. 接口响应、日志、前端产物中不出现 `expectedHash`、正确顺序、`CAPTCHA_SECRET`；素材清单只保存在 Web 根目录之外。
4. CLI 输出满足第 3 节，且 `expectedHash` 与后端 `CanonicalHasher` 对同一输入结果一致（由 hash 向量保证）。
5. Vue2 组件具备加载、错误、重试、成功四态；图块与按钮为 `<button>`，可键盘操作；图片有 `alt`；不使用 `v-html`。
6. 无法在当前环境运行的验证项必须列为“未验证”，不得写成已通过。

## 9. 已知取舍

- 素材为预生成：同一题的多份副本答案相同，副本数不能增加题目多样性；生产应准备足量成语并配置干扰图块。
- 挑战状态默认存于 Laravel `file` 缓存：仅适合单节点；多节点或高并发需换 Redis/数据库驱动。
- 默认 `SmsSender` 不发送真实短信；接入真实短信服务时需自行补齐限流与审计。
- 默认占位图以 SVG 文本渲染汉字，可被 OCR 识别，仅用于联调；生产应换成手写/干扰图片。
