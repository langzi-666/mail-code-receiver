# Outlook 本地接码适配器

这是一个只监听 `127.0.0.1` 的本地服务，兼容教程中的 `/api/GetLastEmails` 格式。它会返回最近邮件历史，并提供单封邮件正文接口。它不会把 Refresh Token 写入磁盘，也不会把 Token 打到日志中。

## 使用前提

- Node.js 18 或更高版本。
- Client ID 对应的 Microsoft 应用已由邮箱所有者合法授权。
- 授权包含 `Mail.Read` 和离线访问能力。
- 只使用本人拥有或已获授权的邮箱。

## 启动

在本目录运行：

```powershell
Copy-Item .env.example .env
node --env-file=.env server.js
```

也可以双击 `start-adapter.cmd`。启动后健康检查地址是 `http://127.0.0.1:9000/health`。

然后在 `index.html` 的“接码 API 域名”填写：

```text
http://127.0.0.1:9000
```

页面使用 POST 请求。旧式 GET 接口默认关闭，因为它会把 Token 放进 URL、浏览器历史或代理日志。如确有旧项目兼容需求，可在 `.env` 设置 `ALLOW_LEGACY_GET=true`；不要将适配器暴露到公网。

适配器会在内存中缓存短期 Access Token，轮询时不会每 3 秒重复兑换 Token。默认返回最近 50 封邮件，可用 `.env` 中的 `MAX_MESSAGES` 调整，最大为 50。

## 完整接码 URL 格式

前端也支持以下两种导入格式：

```text
邮箱----完整接码URL
邮箱----可选兼容字段----完整接码URL
```

此模式由浏览器直接向完整 URL 发起 GET 请求，不经过本 Outlook 适配器。目标服务必须返回 HTTP 200，在 JSON、文本或 HTML 中包含六位验证码，并允许页面来源进行 CORS 请求。完整 URL 可能包含访问密钥，只应使用本人控制或完全信任的服务。

## 可选过滤

在 `.env` 中设置 `MAIL_SENDER_ALLOW` 或 `MAIL_SUBJECT_ALLOW`，以减少广告、订单号或其他邮件中的六位数字被误识别。例如：

```text
MAIL_SENDER_ALLOW=no-reply@example.com
MAIL_SUBJECT_ALLOW=verification,security code
```

修改 `.env` 后需要重启适配器。适配器只监听回环地址，不提供跨机器公网服务。
