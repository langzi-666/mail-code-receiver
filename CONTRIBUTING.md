# Contributing

感谢参与 Mail Code Receiver。

## 开发流程

1. Fork 仓库并从 `main` 创建分支。
2. 不要提交真实邮箱、Token、完整接码 URL 或邮件内容。
3. 保持前端无构建依赖，适配器优先使用 Node.js 标准库。
4. 为行为变化补充测试。
5. 提交前运行：

```bash
npm run check
```

Pull Request 请说明变更目的、测试方法和安全影响。涉及 UI 的修改建议附上已脱敏截图。
