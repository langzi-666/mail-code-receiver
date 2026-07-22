(() => {
  "use strict";

  const POLL_INTERVAL = 3000;
  const MAX_WAIT = 120000;
  const REQUEST_TIMEOUT = 40000;
  const FRESH_CODE_WINDOW = 15 * 60 * 1000;
  const CODE_FIELDS = new Set([
    "mail_code", "latest_code", "current_code", "code", "otp",
    "verification_code", "passcode", "body", "text", "html",
    "content", "message", "subject"
  ]);

  const state = {
    accounts: [],
    inputMode: "oauth",
    selectedAccountId: null,
    selectedMessageId: null,
    activeId: null,
    runToken: 0,
    controller: null,
    detailController: null,
    mailFilter: "all"
  };

  const el = {
    form: document.getElementById("account-form"),
    apiBase: document.getElementById("api-base"),
    checkAdapter: document.getElementById("check-adapter"),
    modeOauth: document.getElementById("mode-oauth"),
    modeUrl: document.getElementById("mode-url"),
    oauthApiField: document.getElementById("oauth-api-field"),
    email: document.getElementById("email"),
    password: document.getElementById("target-password"),
    passwordStep: document.getElementById("password-step"),
    passwordRequired: document.getElementById("password-required"),
    directUrlField: document.getElementById("direct-url-field"),
    directUrl: document.getElementById("direct-url"),
    oauthClientField: document.getElementById("oauth-client-field"),
    oauthTokenField: document.getElementById("oauth-token-field"),
    clientId: document.getElementById("client-id"),
    refreshToken: document.getElementById("refresh-token"),
    formError: document.getElementById("form-error"),
    preview: document.getElementById("format-preview"),
    copyFormat: document.getElementById("copy-format"),
    openBatch: document.getElementById("open-batch"),
    demoMode: document.getElementById("demo-mode"),
    loadDemo: document.getElementById("load-demo"),
    startNext: document.getElementById("start-next"),
    stopAll: document.getElementById("stop-all"),
    clearCompleted: document.getElementById("clear-completed"),
    queueBody: document.getElementById("queue-body"),
    queueCount: document.getElementById("queue-count"),
    emptyState: document.getElementById("empty-state"),
    mailSearch: document.getElementById("mail-search"),
    mailList: document.getElementById("mail-list"),
    mailCount: document.getElementById("mail-count"),
    mailEmpty: document.getElementById("mail-empty"),
    refreshMailbox: document.getElementById("refresh-mailbox"),
    activeMailbox: document.getElementById("active-mailbox"),
    activeStatus: document.getElementById("active-status"),
    activeDot: document.getElementById("active-dot"),
    otpDisplay: document.getElementById("otp-display"),
    otpTime: document.getElementById("otp-time"),
    detailEmpty: document.getElementById("detail-empty"),
    detailContent: document.getElementById("detail-content"),
    detailSubject: document.getElementById("detail-subject"),
    detailFrom: document.getElementById("detail-from"),
    detailTo: document.getElementById("detail-to"),
    detailTime: document.getElementById("detail-time"),
    detailCodeBand: document.getElementById("detail-code-band"),
    detailCode: document.getElementById("detail-code"),
    detailBody: document.getElementById("detail-body"),
    copyCode: document.getElementById("copy-code"),
    logView: document.getElementById("log-view"),
    clearLog: document.getElementById("clear-log"),
    batchDialog: document.getElementById("batch-dialog"),
    batchInput: document.getElementById("batch-input"),
    batchResult: document.getElementById("batch-result"),
    closeBatch: document.getElementById("close-batch"),
    cancelBatch: document.getElementById("cancel-batch"),
    confirmBatch: document.getElementById("confirm-batch"),
    toastRegion: document.getElementById("toast-region")
  };

  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function maskSecret(value) {
    if (!value) return "未填写";
    if (value.length <= 8) return "*".repeat(Math.max(4, value.length));
    return value.slice(0, 4) + "..." + value.slice(-4);
  }

  function maskClient(value) {
    if (!value) return "--";
    if (value.length <= 12) return maskSecret(value);
    return value.slice(0, 8) + "..." + value.slice(-4);
  }

  function maskEmail(value) {
    const [name, domain] = String(value).split("@");
    if (!domain) return value;
    const visible = name.length <= 2 ? name[0] || "*" : name.slice(0, 2);
    return visible + "***@" + domain;
  }

  function accountInitial(email) {
    return String(email || "M").trim().charAt(0).toUpperCase();
  }

  function currentTime() {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    }).format(new Date());
  }

  function formatDate(value, compact = false) {
    if (!value) return "--";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    if (compact && sameDay) {
      return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
    }
    return new Intl.DateTimeFormat("zh-CN", {
      year: sameDay ? undefined : "numeric",
      month: sameDay ? undefined : "2-digit",
      day: sameDay ? undefined : "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: compact ? undefined : "2-digit",
      hour12: false
    }).format(date);
  }

  function addLog(level, message) {
    const line = document.createElement("div");
    line.className = "log-line";
    const label = level === "error" ? "错误" : level === "warn" ? "提示" : "信息";
    line.innerHTML =
      '<span class="log-time">' + currentTime() + '</span>' +
      '<span class="log-level ' + level + '">' + label + '</span>' +
      '<span class="log-message">' + escapeHtml(message) + '</span>';
    el.logView.appendChild(line);
    while (el.logView.children.length > 80) el.logView.firstElementChild.remove();
    el.logView.scrollTop = el.logView.scrollHeight;
  }

  function toast(message, type = "info") {
    const item = document.createElement("div");
    item.className = "toast" + (type === "error" ? " error" : "");
    item.textContent = message;
    el.toastRegion.appendChild(item);
    window.setTimeout(() => item.remove(), 3500);
  }

  function selectedAccount() {
    return state.accounts.find(account => account.id === state.selectedAccountId) || null;
  }

  function selectedMessage() {
    const account = selectedAccount();
    return account?.messages.find(message => message.id === state.selectedMessageId) || null;
  }

  function statusClass(status) {
    return ["baseline", "polling", "syncing"].includes(status) ? "running" : status;
  }

  function setActive(account, text, kind = "") {
    el.activeMailbox.textContent = account ? account.email : "尚未选择邮箱";
    el.activeStatus.textContent = text;
    el.activeDot.className = "status-dot" + (kind ? " " + kind : "");
  }

  function renderOtp(code = "", receivedAt = "") {
    const digits = /^\d{6}$/.test(code) ? code.split("") : Array(6).fill("-");
    el.otpDisplay.innerHTML = digits.map(digit =>
      '<div class="otp-cell' + (code ? "" : " empty") + '">' + escapeHtml(digit) + '</div>'
    ).join("");
    el.otpDisplay.setAttribute("aria-label", code ? "当前验证码 " + code : "当前没有验证码");
    el.otpTime.textContent = receivedAt ? formatDate(receivedAt) : "--";
  }

  function hydrateAccount(account) {
    return {
      ...account,
      type: account.type === "url" ? "url" : "oauth",
      endpoint: account.endpoint || "",
      password: account.password || "",
      clientId: account.clientId || "",
      refreshToken: account.refreshToken || "",
      status: account.status || "idle",
      statusText: account.statusText || "等待同步",
      code: account.code || "",
      receivedAt: account.receivedAt || "",
      messages: Array.isArray(account.messages) ? account.messages : [],
      lastSync: account.lastSync || ""
    };
  }

  function renderAccounts() {
    el.queueCount.textContent = state.accounts.length;
    el.emptyState.hidden = state.accounts.length > 0;
    el.queueBody.hidden = state.accounts.length === 0;
    el.queueBody.innerHTML = state.accounts.map(account => {
      const isSelected = account.id === state.selectedAccountId;
      const isActive = account.id === state.activeId;
      const canToggle = !state.activeId || isActive;
      return '<div class="account-row' + (isSelected ? " is-selected" : "") + '">' +
        '<button class="account-select" type="button" data-action="select" data-id="' + account.id + '">' +
          '<span class="account-avatar" aria-hidden="true">' + escapeHtml(accountInitial(account.email)) + '</span>' +
          '<span class="account-copy"><strong>' + escapeHtml(account.email) + '</strong>' +
          '<span>' + escapeHtml(account.statusText) + ' · ' + (account.type === "url" ? "URL 接码" : escapeHtml(maskClient(account.clientId))) + '</span></span>' +
          '<span class="account-count">' + account.messages.length + '</span>' +
        '</button>' +
        '<div class="account-tools">' +
          '<button class="btn btn-icon btn-small' + (isActive ? " btn-danger" : "") + '" type="button" data-action="toggle" data-id="' + account.id + '" aria-label="' + (isActive ? "停止轮询" : "接收邮件") + '" ' + (!canToggle ? "disabled" : "") + '>' + (isActive ? "停" : "收") + '</button>' +
          '<button class="btn btn-icon btn-small" type="button" data-action="remove" data-id="' + account.id + '" aria-label="移除邮箱" ' + (isActive ? "disabled" : "") + '>&times;</button>' +
        '</div>' +
      '</div>';
    }).join("");

    const account = selectedAccount();
    el.startNext.disabled = Boolean(state.activeId) || !account;
    el.stopAll.disabled = !state.activeId;
    el.clearCompleted.disabled = !state.accounts.some(item => item.status === "success") || Boolean(state.activeId);
    el.refreshMailbox.disabled = !account || Boolean(state.activeId);
  }

  function renderMessages() {
    const account = selectedAccount();
    const query = el.mailSearch.value.trim().toLowerCase();
    let messages = account ? account.messages : [];
    if (state.mailFilter === "code") messages = messages.filter(message => message.code);
    if (query) {
      messages = messages.filter(message =>
        [message.subject, message.preview, message.from, message.fromName, message.code]
          .some(value => String(value || "").toLowerCase().includes(query))
      );
    }
    el.mailCount.textContent = messages.length;
    el.mailEmpty.hidden = messages.length > 0;
    el.mailList.hidden = messages.length === 0;
    el.mailList.innerHTML = messages.map(message => {
      const sender = message.fromName || message.from || "未知发件人";
      return '<button class="message-item' + (message.id === state.selectedMessageId ? " is-selected" : "") + '" type="button" data-message-id="' + escapeHtml(message.id) + '">' +
        '<span class="message-topline"><span class="message-sender">' + escapeHtml(sender) + '</span><span class="message-time">' + escapeHtml(formatDate(message.receivedAt, true)) + '</span></span>' +
        '<span class="message-subject">' + escapeHtml(message.subject || "(无主题)") + '</span>' +
        '<span class="message-preview">' + escapeHtml(message.preview || "无正文预览") + '</span>' +
        (message.code ? '<span class="code-chip">验证码 ' + escapeHtml(message.code) + '</span>' : "") +
      '</button>';
    }).join("");
  }

  function renderDetail() {
    const account = selectedAccount();
    const message = selectedMessage();
    if (!message) {
      el.detailEmpty.hidden = false;
      el.detailContent.hidden = true;
      renderOtp(account?.code || "", account?.receivedAt || "");
      return;
    }
    el.detailEmpty.hidden = true;
    el.detailContent.hidden = false;
    el.detailSubject.textContent = message.subject || "(无主题)";
    el.detailFrom.textContent = message.fromName
      ? message.fromName + (message.from ? " <" + message.from + ">" : "")
      : message.from || "未知";
    el.detailTo.textContent = [...(message.to || []), ...(message.cc || [])].join(", ") || account.email;
    el.detailTime.textContent = formatDate(message.receivedAt);
    el.detailCodeBand.hidden = !message.code;
    el.detailCode.textContent = message.code || "";
    el.detailBody.textContent = message.detailLoading
      ? "正在加载完整邮件..."
      : message.body || message.preview || "邮件没有可显示的正文。";
    renderOtp(message.code || "", message.receivedAt || "");
  }

  function syncActivePanel() {
    const account = selectedAccount();
    if (!account) {
      setActive(null, "等待选择邮箱");
      return;
    }
    setActive(account, account.statusText, statusClass(account.status));
  }

  function renderAll() {
    renderAccounts();
    renderMessages();
    renderDetail();
    syncActivePanel();
  }

  function updatePreview() {
    const email = el.email.value.trim() || "邮箱";
    const password = el.password.value ? maskSecret(el.password.value) : "格式占位字段";
    if (state.inputMode === "url") {
      const endpoint = el.directUrl.value.trim() || "https://接码地址";
      el.preview.textContent = el.password.value
        ? [email, password, endpoint].join("----")
        : [email, endpoint].join("----");
      return;
    }
    const clientId = el.clientId.value ? maskClient(el.clientId.value.trim()) : "client-id";
    const token = el.refreshToken.value ? maskSecret(el.refreshToken.value.trim()) : "refresh-token";
    el.preview.textContent = [email, password, clientId, token].join("----");
  }

  function setInputMode(mode) {
    state.inputMode = mode === "url" ? "url" : "oauth";
    const isUrl = state.inputMode === "url";
    el.modeOauth.setAttribute("aria-pressed", String(!isUrl));
    el.modeUrl.setAttribute("aria-pressed", String(isUrl));
    el.oauthApiField.hidden = isUrl;
    el.oauthClientField.hidden = isUrl;
    el.oauthTokenField.hidden = isUrl;
    el.directUrlField.hidden = !isUrl;
    el.passwordStep.textContent = isUrl ? "可选：" : "2.";
    el.passwordRequired.hidden = isUrl;
    el.password.placeholder = isUrl ? "可留空，不参与接码请求" : "任意非敏感标记，例如 NOT_USED";
    el.formError.textContent = "";
    updatePreview();
  }

  function readForm() {
    return hydrateAccount({
      id: uid(),
      type: state.inputMode,
      endpoint: state.inputMode === "url" ? el.directUrl.value.trim() : "",
      email: el.email.value.trim(),
      password: el.password.value,
      clientId: state.inputMode === "oauth" ? el.clientId.value.trim() : "",
      refreshToken: state.inputMode === "oauth" ? el.refreshToken.value.trim() : ""
    });
  }

  function validateAccount(account) {
    if (!isEmail(account.email)) return "请填写有效的邮箱地址。";
    if (account.type === "url") {
      try { normalizeDirectUrl(account.endpoint); }
      catch (error) { return error.message; }
      return "";
    }
    if (!account.password) return "请填写格式占位字段（请勿使用真实邮箱密码）。";
    if (!account.clientId) return "请填写 Client ID。";
    if (!account.refreshToken) return "请填写 Refresh Token。";
    return "";
  }

  function parseLine(line, index) {
    const value = line.trim();
    const directMatch = value.match(/^([^\s-][^\r\n]*?)----(?:(.*?)----)?(https?:\/\/.+)$/i);
    let account;
    if (directMatch) {
      account = hydrateAccount({
        id: uid(), type: "url", endpoint: directMatch[3].trim(), email: directMatch[1].trim(), password: (directMatch[2] || "").trim(), clientId: "", refreshToken: ""
      });
    } else {
      const parts = value.split(/-{4,}/).map(part => part.trim());
      if (parts.length !== 4) {
        throw new Error("第 " + index + " 行无法识别（支持 2、3 段 URL 或 4 段 OAuth 格式）");
      }
      account = hydrateAccount({
        id: uid(), type: "oauth", endpoint: "", email: parts[0], password: parts[1], clientId: parts[2], refreshToken: parts[3]
      });
    }
    const error = validateAccount(account);
    if (error) throw new Error("第 " + index + " 行：" + error);
    return account;
  }

  function addAccounts(accounts) {
    let added = 0;
    let skipped = 0;
    for (const rawAccount of accounts) {
      const account = hydrateAccount(rawAccount);
      if (state.accounts.some(item => item.email.toLowerCase() === account.email.toLowerCase())) {
        skipped += 1;
        continue;
      }
      state.accounts.push(account);
      if (!state.selectedAccountId) state.selectedAccountId = account.id;
      added += 1;
    }
    renderAll();
    if (added) addLog("info", "已加入 " + added + " 个邮箱，敏感字段仅保存在当前页面内存中");
    return { added, skipped };
  }

  function selectAccount(id) {
    const account = state.accounts.find(item => item.id === id);
    if (!account) return;
    state.selectedAccountId = id;
    state.selectedMessageId = account.messages[0]?.id || null;
    renderAll();
  }

  function normalizeEndpoint(raw) {
    const value = raw.trim();
    if (!value) throw new Error("请先填写接码 API 域名。");
    let url;
    try { url = new URL(value); } catch { throw new Error("接码 API 域名必须是有效的 http 或 https 地址。"); }
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("接码 API 仅支持 http 或 https。");
    if (!/\/api\/GetLastEmails\/?$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/$/, "") + "/api/GetLastEmails";
    }
    return url;
  }

  function normalizeDirectUrl(raw) {
    const value = String(raw || "").trim();
    if (!value) throw new Error("请填写完整接码 URL。");
    let url;
    try { url = new URL(value); } catch { throw new Error("完整接码 URL 格式无效。"); }
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("完整接码 URL 仅支持 http 或 https。");
    return url;
  }

  function buildEndpointUrl(account) {
    return account?.type === "url" ? normalizeDirectUrl(account.endpoint) : normalizeEndpoint(el.apiBase.value);
  }

  function buildHealthUrl() {
    const url = normalizeEndpoint(el.apiBase.value);
    url.pathname = url.pathname.replace(/\/api\/GetLastEmails\/?$/i, "/health");
    url.search = "";
    return url;
  }

  function buildMessageUrl() {
    const url = normalizeEndpoint(el.apiBase.value);
    url.pathname = url.pathname.replace(/\/api\/GetLastEmails\/?$/i, "/api/GetMessage");
    url.search = "";
    return url;
  }

  function findCode(data) {
    const pattern = /(^|\D)(\d{6})(?!\d)/;
    const checked = new Set();
    function matchValue(value) {
      const match = String(value ?? "").match(pattern);
      return match ? match[2] : "";
    }
    function visit(value) {
      if (!value || typeof value !== "object" || checked.has(value)) return "";
      checked.add(value);
      for (const [key, item] of Object.entries(value)) {
        if (CODE_FIELDS.has(key.toLowerCase())) {
          const found = typeof item === "object" ? visit(item) : matchValue(item);
          if (found) return found;
        }
      }
      for (const item of Object.values(value)) {
        if (typeof item === "object") {
          const found = visit(item);
          if (found) return found;
        }
      }
      return "";
    }
    return typeof data === "object" && data !== null ? visit(data) || matchValue(JSON.stringify(data)) : matchValue(data);
  }

  function normalizeMessages(data) {
    if (Array.isArray(data?.messages)) {
      return data.messages.map((message, index) => ({
        id: String(message.id || "message-" + index + "-" + (message.receivedAt || "")),
        subject: String(message.subject || "(无主题)"),
        preview: String(message.preview || message.text || message.body || ""),
        receivedAt: String(message.receivedAt || ""),
        from: String(message.from || ""),
        fromName: String(message.fromName || ""),
        to: Array.isArray(message.to) ? message.to.map(String) : [],
        cc: Array.isArray(message.cc) ? message.cc.map(String) : [],
        code: String(message.code || findCode(message) || "")
      }));
    }
    if (data?.subject || data?.receivedAt || data?.code) {
      return [{
        id: "legacy-" + String(data.receivedAt || data.subject || Date.now()),
        subject: String(data.subject || "最新邮件"),
        preview: String(data.preview || data.text || ""),
        receivedAt: String(data.receivedAt || ""),
        from: String(data.from || ""),
        fromName: "",
        to: [],
        cc: [],
        code: String(data.code || findCode(data) || "")
      }];
    }
    return [];
  }

  function responsePreview(raw) {
    const source = String(raw || "");
    try {
      const documentNode = new DOMParser().parseFromString(source, "text/html");
      return String(documentNode.body?.textContent || source).replace(/\s+/g, " ").trim().slice(0, 4000);
    } catch {
      return source.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000);
    }
  }

  function responseFingerprint(raw) {
    let hash = 2166136261;
    for (const char of String(raw || "")) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  function normalizeDirectResponse(data, raw) {
    const now = new Date().toISOString();
    if (Array.isArray(data)) data = { messages: data };
    if (data && typeof data === "object" && Array.isArray(data.messages)) {
      const messages = normalizeMessages(data).map(message => ({
        ...message,
        receivedAt: message.receivedAt || (message.code ? now : "")
      }));
      const latest = messages.find(message => message.code);
      return {
        ...data,
        code: String(data.code || latest?.code || ""),
        receivedAt: String(data.receivedAt || latest?.receivedAt || ""),
        messages
      };
    }

    const code = findCode(data);
    const preview = responsePreview(typeof data === "string" ? data : raw);
    const subject = typeof data === "object" && data ? String(data.subject || "接码 URL 返回") : "接码 URL 返回";
    const receivedAt = typeof data === "object" && data && data.receivedAt
      ? String(data.receivedAt)
      : code ? now : "";
    return {
      code,
      receivedAt,
      subject,
      messages: [{
        id: "url-" + responseFingerprint(raw),
        subject,
        preview,
        receivedAt,
        from: typeof data === "object" && data ? String(data.from || "") : "",
        fromName: "",
        to: [],
        cc: [],
        code
      }]
    };
  }

  function updateMailboxData(account, data) {
    const existing = new Map(account.messages.map(message => [message.id, message]));
    account.messages = normalizeMessages(data).map(message => ({
      ...message,
      body: existing.get(message.id)?.body || "",
      bodyType: existing.get(message.id)?.bodyType || "",
      detailLoading: false
    }));
    account.code = String(data?.code || account.messages.find(message => message.code)?.code || "");
    account.receivedAt = String(data?.receivedAt || account.messages.find(message => message.code)?.receivedAt || "");
    account.lastSync = new Date().toISOString();
    if (account.id === state.selectedAccountId) {
      const selectedExists = account.messages.some(message => message.id === state.selectedMessageId);
      if (!selectedExists) state.selectedMessageId = account.messages[0]?.id || null;
    }
    renderAll();
  }

  function freshCodeMessage(data, cutoff) {
    const messages = normalizeMessages(data);
    return messages.find(message => {
      if (!message.code) return false;
      const time = new Date(message.receivedAt).getTime();
      return Number.isNaN(time) ? false : time >= cutoff;
    }) || null;
  }

  function demoSnapshot(attempt) {
    const now = Date.now();
    const messages = [
      {
        id: "demo-latest",
        subject: "你的临时登录代码",
        preview: "输入此临时验证码以继续：199257。若非本人操作，请忽略此邮件。",
        receivedAt: new Date(now - 4 * 60 * 1000).toISOString(),
        from: "noreply@example.com",
        fromName: "账户安全中心",
        to: ["demo.user@outlook.com"], cc: [], code: "199257"
      },
      {
        id: "demo-older",
        subject: "你的临时登录代码",
        preview: "输入此临时验证码以继续：044071。",
        receivedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
        from: "noreply@example.com",
        fromName: "账户安全中心",
        to: ["demo.user@outlook.com"], cc: [], code: "044071"
      },
      {
        id: "demo-news",
        subject: "产品更新通知",
        preview: "本月产品功能更新与服务说明。",
        receivedAt: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString(),
        from: "news@example.com",
        fromName: "产品团队",
        to: ["demo.user@outlook.com"], cc: [], code: ""
      }
    ];
    if (attempt > 2) {
      messages.unshift({
        id: "demo-new-" + attempt,
        subject: "新的安全验证码 638204",
        preview: "你的验证码是 638204，有效期 10 分钟。",
        receivedAt: new Date().toISOString(),
        from: "noreply@example.com",
        fromName: "账户安全中心",
        to: ["demo.user@outlook.com"], cc: [], code: "638204"
      });
    }
    const latestCode = messages.find(message => message.code);
    return { code: latestCode.code, receivedAt: latestCode.receivedAt, subject: latestCode.subject, from: latestCode.from, messages };
  }

  async function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        window.clearTimeout(timer);
        reject(new DOMException("已停止", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function requestMailbox(account, signal, attempt) {
    if (el.demoMode.checked) {
      await wait(250, signal);
      const data = demoSnapshot(attempt);
      return { raw: JSON.stringify(data), data };
    }
    const requestController = new AbortController();
    const abortRequest = () => requestController.abort();
    signal.addEventListener("abort", abortRequest, { once: true });
    const timeout = window.setTimeout(() => requestController.abort(), REQUEST_TIMEOUT);
    try {
      const isDirect = account.type === "url";
      const options = {
        method: isDirect ? "GET" : "POST",
        headers: isDirect
          ? { "Accept": "application/json, text/plain, text/html" }
          : { "Accept": "application/json", "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: requestController.signal
      };
      if (!isDirect) {
        options.body = JSON.stringify({
          email: account.email,
          clientId: account.clientId,
          refreshToken: account.refreshToken,
          num: 20,
          boxType: 1
        });
      }
      const response = await fetch(buildEndpointUrl(account), options);
      const raw = await response.text();
      let data = raw;
      try { data = JSON.parse(raw); } catch { /* keep text response */ }
      if (!response.ok) throw new Error(data?.error || "接码 API 返回 HTTP " + response.status);
      if (isDirect) data = normalizeDirectResponse(data, raw);
      return { raw, data };
    } catch (error) {
      if (signal.aborted) throw new DOMException("已停止", "AbortError");
      if (error.name === "AbortError") throw new Error("接码 API 请求超时（40 秒）");
      if (error instanceof TypeError) {
        throw new Error(account.type === "url"
          ? "浏览器无法访问完整接码 URL，请确认地址有效且服务已允许 CORS"
          : "无法访问接码 API，请检查适配器是否已重启以及 CORS 设置");
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abortRequest);
    }
  }

  async function requestMessage(account, messageId, signal) {
    if (el.demoMode.checked) {
      await wait(120, signal);
      const message = account.messages.find(item => item.id === messageId);
      return { ...message, body: message?.preview || "", bodyType: "text" };
    }
    if (account.type === "url") {
      const message = account.messages.find(item => item.id === messageId);
      return { ...message, body: message?.preview || "", bodyType: "text" };
    }
    const response = await fetch(buildMessageUrl(), {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        email: account.email,
        clientId: account.clientId,
        refreshToken: account.refreshToken,
        messageId
      }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "读取邮件正文失败（HTTP " + response.status + "）");
    return data;
  }

  function completeWithMessage(account, message) {
    account.status = "success";
    account.statusText = "已获取验证码";
    account.code = message.code;
    account.receivedAt = message.receivedAt;
    state.selectedAccountId = account.id;
    state.selectedMessageId = message.id;
    renderAll();
    addLog("info", maskEmail(account.email) + " 已获取验证码 " + message.code);
    toast("验证码已接收：" + message.code);
  }

  async function startReceiving(id) {
    if (state.activeId) return;
    const account = state.accounts.find(item => item.id === id);
    if (!account) return;
    if (!el.demoMode.checked) {
      try {
        if (account.type === "url") normalizeDirectUrl(account.endpoint);
        else normalizeEndpoint(el.apiBase.value);
      } catch (error) {
        toast(error.message, "error");
        if (account.type === "url") el.directUrl.focus(); else el.apiBase.focus();
        return;
      }
    }

    state.selectedAccountId = account.id;
    state.activeId = account.id;
    state.runToken += 1;
    const runToken = state.runToken;
    state.controller = new AbortController();
    account.status = "baseline";
    account.statusText = "同步最近邮件";
    renderAll();
    addLog("info", "开始同步 " + maskEmail(account.email) + "，当前并发 1");

    try {
      const baseline = await requestMailbox(account, state.controller.signal, 1);
      if (runToken !== state.runToken) return;
      updateMailboxData(account, baseline.data);
      const baselineFresh = freshCodeMessage(baseline.data, Date.now() - FRESH_CODE_WINDOW);
      if (baselineFresh) {
        completeWithMessage(account, baselineFresh);
        return;
      }

      const baselineIds = new Set(normalizeMessages(baseline.data).map(message => message.id));
      let lastFingerprint = baseline.raw;
      account.status = "polling";
      account.statusText = "等待新验证码";
      renderAll();
      addLog("info", maskEmail(account.email) + " 历史邮件已同步，等待新验证码");

      const startedAt = Date.now();
      let attempt = 1;
      while (Date.now() - startedAt < MAX_WAIT) {
        await wait(POLL_INTERVAL, state.controller.signal);
        attempt += 1;
        const result = await requestMailbox(account, state.controller.signal, attempt);
        updateMailboxData(account, result.data);
        const newCode = normalizeMessages(result.data).find(message => {
          if (!message.code) return false;
          const time = new Date(message.receivedAt).getTime();
          return !baselineIds.has(message.id) || (!Number.isNaN(time) && time >= startedAt - 60000);
        });
        if (newCode) {
          completeWithMessage(account, newCode);
          return;
        }
        const elapsed = Math.round((Date.now() - startedAt) / 1000);
        account.statusText = result.raw === lastFingerprint ? "等待新邮件 " + elapsed + "s" : "已同步，继续等待 " + elapsed + "s";
        lastFingerprint = result.raw;
        renderAll();
      }

      account.status = "timeout";
      account.statusText = "等待超时";
      renderAll();
      addLog("warn", maskEmail(account.email) + " 120 秒内没有新验证码");
    } catch (error) {
      if (error.name === "AbortError") {
        account.status = "idle";
        account.statusText = "已停止";
        addLog("warn", maskEmail(account.email) + " 轮询已停止");
      } else {
        account.status = "error";
        account.statusText = "同步失败";
        addLog("error", maskEmail(account.email) + "：" + error.message);
        toast(error.message, "error");
      }
      renderAll();
    } finally {
      if (runToken === state.runToken) {
        state.activeId = null;
        state.controller = null;
        renderAll();
      }
    }
  }

  function stopReceiving() {
    if (!state.controller) return;
    const account = state.accounts.find(item => item.id === state.activeId);
    state.runToken += 1;
    state.controller.abort();
    if (account) {
      account.status = "idle";
      account.statusText = "已停止";
    }
    state.activeId = null;
    state.controller = null;
    renderAll();
  }

  async function refreshSelectedMailbox() {
    const account = selectedAccount();
    if (!account || state.activeId) return;
    const controller = new AbortController();
    account.status = "syncing";
    account.statusText = "正在刷新";
    renderAll();
    try {
      const result = await requestMailbox(account, controller.signal, 1);
      updateMailboxData(account, result.data);
      const fresh = freshCodeMessage(result.data, Date.now() - FRESH_CODE_WINDOW);
      if (fresh) completeWithMessage(account, fresh);
      else {
        account.status = "idle";
        account.statusText = "已同步 " + account.messages.length + " 封";
        renderAll();
        toast("已同步最近邮件");
      }
      addLog("info", maskEmail(account.email) + " 手动刷新完成");
    } catch (error) {
      account.status = "error";
      account.statusText = "刷新失败";
      renderAll();
      addLog("error", maskEmail(account.email) + "：" + error.message);
      toast(error.message, "error");
    }
  }

  async function loadMessageDetail(account, message) {
    if (!account || !message || message.body || message.detailLoading) return;
    if (state.detailController) state.detailController.abort();
    state.detailController = new AbortController();
    message.detailLoading = true;
    renderDetail();
    try {
      const detail = await requestMessage(account, message.id, state.detailController.signal);
      message.body = String(detail.body || detail.preview || message.preview || "");
      message.bodyType = String(detail.bodyType || "text");
    } catch (error) {
      if (error.name !== "AbortError") {
        message.body = message.preview || "读取完整邮件失败：" + error.message;
        addLog("warn", "读取邮件正文失败：" + error.message);
      }
    } finally {
      message.detailLoading = false;
      state.detailController = null;
      renderDetail();
    }
  }

  async function copyText(value) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  el.form.addEventListener("submit", event => {
    event.preventDefault();
    const account = readForm();
    const error = validateAccount(account);
    el.formError.textContent = error;
    if (error) return;
    const result = addAccounts([account]);
    if (!result.added) { el.formError.textContent = "该邮箱已经在列表中。"; return; }
    el.email.value = "";
    el.password.value = "";
    el.directUrl.value = "";
    el.clientId.value = "";
    el.refreshToken.value = "";
    updatePreview();
    el.email.focus();
  });

  el.checkAdapter.addEventListener("click", async () => {
    if (state.inputMode === "url") {
      toast("完整接码 URL 模式不需要本机适配器");
      return;
    }
    let healthUrl;
    try { healthUrl = buildHealthUrl(); }
    catch (error) { toast(error.message, "error"); el.apiBase.focus(); return; }
    el.checkAdapter.disabled = true;
    try {
      const response = await fetch(healthUrl, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("适配器返回 HTTP " + response.status);
      const payload = await response.json();
      const version = payload.version ? " v" + payload.version : "";
      toast("本机适配器已连接" + version);
      addLog("info", "适配器健康检查通过" + version);
    } catch (error) {
      const message = error instanceof TypeError ? "无法访问适配器，请确认 127.0.0.1:9000 已启动" : error.message;
      toast(message, "error");
      addLog("error", message);
    } finally { el.checkAdapter.disabled = false; }
  });

  [el.email, el.password, el.directUrl, el.clientId, el.refreshToken].forEach(input => {
    input.addEventListener("input", () => { el.formError.textContent = ""; updatePreview(); });
  });

  [el.modeOauth, el.modeUrl].forEach(button => {
    button.addEventListener("click", () => setInputMode(button.dataset.inputMode));
  });

  document.querySelectorAll("[data-toggle-secret]").forEach(button => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.toggleSecret);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.textContent = show ? "隐藏" : "显示";
    });
  });

  el.copyFormat.addEventListener("click", async () => {
    const account = readForm();
    const error = validateAccount(account);
    el.formError.textContent = error;
    if (error) return;
    try {
      const parts = account.type === "url"
        ? [account.email, ...(account.password ? [account.password] : []), account.endpoint]
        : [account.email, account.password, account.clientId, account.refreshToken];
      await copyText(parts.join("----"));
      toast((account.type === "url" ? "完整接码 URL 格式" : "四段格式") + "已复制，请妥善保管剪贴板内容");
    } catch { toast("复制失败，请检查剪贴板权限", "error"); }
  });

  el.queueBody.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const id = button.dataset.id;
    if (button.dataset.action === "select") { selectAccount(id); return; }
    if (button.dataset.action === "toggle") {
      state.selectedAccountId = id;
      if (state.activeId === id) stopReceiving();
      else startReceiving(id);
      return;
    }
    if (button.dataset.action === "remove") {
      state.accounts = state.accounts.filter(account => account.id !== id);
      if (state.selectedAccountId === id) {
        state.selectedAccountId = state.accounts[0]?.id || null;
        state.selectedMessageId = state.accounts[0]?.messages[0]?.id || null;
      }
      renderAll();
    }
  });

  el.mailList.addEventListener("click", event => {
    const button = event.target.closest("button[data-message-id]");
    if (!button) return;
    state.selectedMessageId = button.dataset.messageId;
    renderMessages();
    renderDetail();
    loadMessageDetail(selectedAccount(), selectedMessage());
  });

  el.mailSearch.addEventListener("input", renderMessages);

  document.querySelectorAll("[data-mail-filter]").forEach(button => {
    button.addEventListener("click", () => {
      state.mailFilter = button.dataset.mailFilter;
      document.querySelectorAll("[data-mail-filter]").forEach(item => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      renderMessages();
    });
  });

  el.refreshMailbox.addEventListener("click", refreshSelectedMailbox);
  el.startNext.addEventListener("click", () => { const account = selectedAccount(); if (account) startReceiving(account.id); });
  el.stopAll.addEventListener("click", stopReceiving);
  el.copyCode.addEventListener("click", async () => {
    const code = selectedMessage()?.code;
    if (!code) return;
    try { await copyText(code); toast("验证码已复制"); }
    catch { toast("复制失败，请检查剪贴板权限", "error"); }
  });

  el.clearCompleted.addEventListener("click", () => {
    const completed = new Set(state.accounts.filter(account => account.status === "success").map(account => account.id));
    state.accounts = state.accounts.filter(account => !completed.has(account.id));
    if (!state.accounts.some(account => account.id === state.selectedAccountId)) {
      state.selectedAccountId = state.accounts[0]?.id || null;
      state.selectedMessageId = state.accounts[0]?.messages[0]?.id || null;
    }
    renderAll();
  });

  el.clearLog.addEventListener("click", () => { el.logView.innerHTML = ""; addLog("info", "日志已清空"); });

  el.loadDemo.addEventListener("click", () => {
    el.demoMode.checked = true;
    const account = hydrateAccount({
      id: uid(),
      email: "demo.user@outlook.com",
      password: "DEMO_ONLY",
      clientId: "00000000-0000-0000-0000-000000000000",
      refreshToken: "DEMO_REFRESH_TOKEN_NOT_REAL",
      status: "idle",
      statusText: "演示邮箱"
    });
    const result = addAccounts([account]);
    if (result.added) {
      updateMailboxData(account, demoSnapshot(1));
      account.statusText = "已同步 3 封";
      renderAll();
      toast("已载入历史邮件示例");
    } else toast("演示邮箱已在列表中");
  });

  function openBatch() {
    el.batchResult.textContent = "支持邮箱----URL、邮箱----可选兼容字段----URL，以及四段 OAuth 格式。";
    el.batchDialog.showModal();
    el.batchInput.focus();
  }

  function closeBatch() { el.batchDialog.close(); }
  el.openBatch.addEventListener("click", openBatch);
  el.closeBatch.addEventListener("click", closeBatch);
  el.cancelBatch.addEventListener("click", closeBatch);
  el.confirmBatch.addEventListener("click", () => {
    const lines = el.batchInput.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) { el.batchResult.textContent = "请先粘贴至少一行邮箱格式。"; return; }
    try {
      const result = addAccounts(lines.map((line, index) => parseLine(line, index + 1)));
      el.batchResult.textContent = "成功导入 " + result.added + " 行" + (result.skipped ? "，跳过 " + result.skipped + " 个重复邮箱" : "") + "。";
      if (result.added) { el.batchInput.value = ""; window.setTimeout(closeBatch, 650); }
    } catch (error) { el.batchResult.textContent = error.message; }
  });

  el.batchDialog.addEventListener("click", event => {
    const rect = el.batchDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeBatch();
  });

  window.addEventListener("beforeunload", () => {
    state.controller?.abort();
    state.detailController?.abort();
    state.accounts.length = 0;
  });

  setInputMode("oauth");
  renderAll();
  addLog("info", "邮箱接收中心已就绪");
})();
