# Security Policy

## Reporting a vulnerability

请优先通过 GitHub 仓库的 **Security → Report a vulnerability** 私下报告安全问题。不要在公开 Issue、Discussion、截图或测试数据中粘贴以下内容：

- Refresh Token 或 Access Token；
- Client Secret；
- 邮箱登录密码；
- 含访问密钥的完整接码 URL；
- 真实邮件正文或个人信息。

报告时请提供不含真实凭据的复现步骤、受影响版本和预期行为。

## If a secret was exposed

1. 立即在原服务中撤销或轮换凭据。
2. 删除本地文件和 Git 历史中的敏感内容。
3. 检查 GitHub Actions 日志、Issue、Release 和 Fork 是否存在副本。
4. 使用无权限的测试凭据重新验证修复。

删除文件或重写 Git 历史不能替代凭据轮换。

## Supported versions

当前仅维护最新的 `main` 分支和最新 Release。
