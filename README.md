# Mail Code Receiver

一个本地优先的邮箱验证码接收面板，支持 Microsoft Graph OAuth 四段格式和完整接码 URL 两种数据源。前端使用原生 HTML、CSS、JavaScript，Microsoft 适配器使用 Node.js 标准库，无第三方运行时依赖。

> [!IMPORTANT]
> 仅处理本人拥有或已获得明确授权的邮箱。Refresh Token、完整接码 URL 都可能等同于账号访问凭据，请勿提交到 Git、Issue、截图或日志中。

## 功能

- Microsoft Graph OAuth：通过本机适配器读取 Outlook / Microsoft 365 收件箱。
- 完整接码 URL：直接 GET 用户提供的可信接口，支持 JSON、文本或 HTML 响应。
- 邮件历史：显示最近邮件、发件人、时间、正文预览和单封邮件详情。
- 验证码提取：从主题和正文中识别独立的六位数字。
- 轮询接收：每 3 秒检查一次新邮件，15 分钟内已到达的验证码可立即显示。
- 本地优先：账号配置仅保存在当前页面内存；刷新或关闭页面后清空。
- 安全默认值：适配器只监听 `127.0.0.1`，旧式 Token-in-URL GET 接口默认关闭。

## 工作方式

```text
Microsoft 模式
浏览器页面 ──POST──> 本机适配器 ──OAuth──> Microsoft Graph ──> 收件箱

完整 URL 模式
浏览器页面 ──GET──> 用户信任的接码 URL
```

目标账号密码不参与任何 API 请求。四段格式的第二段只是兼容占位字段，请使用 `NOT_USED` 等非敏感文本，不要填写真实邮箱密码。

## 快速开始

### 环境要求

- Node.js 18 或更高版本。
- 支持现代 JavaScript 的浏览器。
- Microsoft 模式需要由邮箱所有者合法授权的 OAuth Client ID 与 Refresh Token。

### 1. 运行测试

```bash
npm test
```

### 2. 启动 Microsoft Graph 适配器

```bash
npm run start:adapter
```

Windows 用户也可以双击 `adapter/start-adapter.cmd`。健康检查地址：

```text
http://127.0.0.1:9000/health
```

### 3. 打开前端

直接打开根目录的 `index.html`。Microsoft 模式的 API 地址已经预设为：

```text
http://127.0.0.1:9000
```

不要把本机适配器部署到公网。

## 支持的导入格式

### Microsoft Graph OAuth

```text
邮箱----NOT_USED----client-id----refresh-token
```

### 完整接码 URL

```text
邮箱----https://trusted.example/show/key/user@example.com
```

也兼容带一个中间占位字段的三段格式：

```text
邮箱----NOT_USED----https://trusted.example/show/key/user@example.com
```

完整 URL 模式要求目标服务：

- 返回 HTTP 200；
- 在 JSON、文本或 HTML 中包含独立的六位验证码；
- 允许浏览器跨域请求；直接打开本地 HTML 时通常需要允许 `Origin: null`；
- 由使用者本人控制或完全信任。

一个最小 JSON 响应示例：

```json
{
  "code": "123456",
  "subject": "Your verification code",
  "receivedAt": "2026-07-22T08:00:00Z"
}
```

## Microsoft OAuth 配置

本项目不会代替用户注册 Microsoft 应用，也不会生成或收集 Refresh Token。OAuth 应用至少需要：

- Microsoft Graph 委托权限 `Mail.Read`；
- `offline_access`；
- 邮箱所有者主动授权。

适配器的可选环境配置见 [`adapter/.env.example`](adapter/.env.example)，详细说明见 [`adapter/README.md`](adapter/README.md)。

## 安全设计

- Refresh Token 通过 POST 请求发送，不写入磁盘、不显示在运行日志中。
- Access Token 只缓存在适配器进程内存中，重启后清空。
- 适配器默认绑定回环地址，并限制可访问的浏览器来源。
- `ALLOW_LEGACY_GET=false` 是默认值，防止 Token 出现在 URL 和访问日志中。
- 前端配置在刷新或关闭页面时清空，不使用 LocalStorage。
- 仓库通过 `.gitignore` 排除 `.env`、`private/` 和本地账号数据。

请阅读 [`SECURITY.md`](SECURITY.md)。如果任何凭据曾经被公开，请立即撤销并重新生成；仅仅删除 Git 历史中的文本并不能使凭据恢复安全。

## 项目结构

```text
.
├── index.html                 # 前端页面与样式
├── app.js                     # 页面逻辑、轮询和响应解析
├── adapter/
│   ├── server.js              # 本机 Microsoft Graph 适配器
│   ├── server.test.js         # 适配器测试
│   ├── .env.example           # 可选环境配置模板
│   └── start-adapter.cmd      # Windows 启动脚本
├── tests/ui.test.js           # 前端静态结构测试
├── .github/workflows/test.yml # GitHub Actions
└── package.json               # 根目录开发命令
```

## 已知限制

- 当前只自动提取独立的六位数字验证码。
- 每次只轮询一个邮箱，避免并发请求大量占用 Graph 配额。
- 完整 URL 接口若未配置 CORS，浏览器无法直接读取响应。
- 邮件过滤依赖收件人字段；转发、隐藏收件人或特殊别名可能需要额外适配。

## 开发

```bash
npm run check
```

项目不需要 `npm install`，运行时只使用 Node.js 内置模块。欢迎先阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

## License

[MIT](LICENSE)
