"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const { URL } = require("node:url");

const HOST = process.env.ADAPTER_HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 9000);
const TENANT = process.env.MS_TENANT || "consumers";
const SCOPE = process.env.MS_SCOPE || "https://graph.microsoft.com/Mail.Read offline_access";
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = Math.min(Math.max(Number(process.env.MAX_MESSAGES || 50), 1), 50);
const ALLOW_LEGACY_GET = /^(1|true|yes)$/i.test(String(process.env.ALLOW_LEGACY_GET || ""));
const MAIL_SENDER_ALLOW = listFromEnv(process.env.MAIL_SENDER_ALLOW);
const MAIL_SUBJECT_ALLOW = listFromEnv(process.env.MAIL_SUBJECT_ALLOW);

// OAuth tokens are cached in memory only. Restarting the adapter clears them.
const oauthSessions = new Map();

function listFromEnv(value) {
  return String(value || "")
    .split(",")
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

function safeTenant(value) {
  if (["common", "consumers", "organizations"].includes(value)) return value;
  if (/^[0-9a-f-]{20,}$/i.test(value)) return value;
  return "consumers";
}

function isAllowedOrigin(origin) {
  if (!origin || origin === "null") return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function sendJson(response, status, payload, origin) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    ...corsHeaders(origin),
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function sendText(response, status, body, origin) {
  response.writeHead(status, {
    ...corsHeaders(origin),
    "Cache-Control": "no-store",
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function publicError(error) {
  if (error && error.publicMessage) return error.publicMessage;
  return "邮件适配器暂时无法读取邮箱，请查看本地服务状态。";
}

function adapterError(publicMessage, status = 502) {
  const error = new Error(publicMessage);
  error.status = status;
  error.publicMessage = publicMessage;
  return error;
}

function parseRequestInput(input) {
  const email = String(input.email || "").trim();
  const clientId = String(input.clientId || "").trim();
  const refreshToken = String(input.refreshToken || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw adapterError("请求中的邮箱地址无效。", 400);
  }
  if (!clientId || clientId.length > 256) {
    throw adapterError("请求中的 Client ID 无效。", 400);
  }
  if (!refreshToken || refreshToken.length > 20000) {
    throw adapterError("请求中的 Refresh Token 无效。", 400);
  }
  return { email, clientId, refreshToken };
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(adapterError("请求体过大。", 413));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", () => reject(adapterError("读取请求失败。", 400)));
  });
}

async function readJsonBody(request) {
  const raw = await readBody(request);
  try {
    return JSON.parse(raw || "{}");
  } catch {
    throw adapterError("POST 请求必须是有效的 JSON。", 400);
  }
}

async function exchangeRefreshToken(clientId, refreshToken) {
  const tenant = safeTenant(TENANT);
  const tokenUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
  const form = new URLSearchParams({
    client_id: clientId,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    scope: SCOPE
  });

  let response;
  try {
    response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw adapterError("无法连接 Microsoft 登录服务。", 502);
  }

  let payload = {};
  try { payload = await response.json(); } catch { /* keep an empty payload */ }
  if (!response.ok || !payload.access_token) {
    const status = response.status === 400 || response.status === 401 ? 401 : 502;
    throw adapterError(
      status === 401
        ? "Microsoft 授权失败，请确认 Refresh Token、Client ID 和授权范围仍有效。"
        : "Microsoft 登录服务返回了无效响应。",
      status
    );
  }
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : "",
    expiresIn: Number(payload.expires_in || 3600)
  };
}

async function graphGetMessages(accessToken) {
  const params = new URLSearchParams({
    "$top": String(MAX_MESSAGES),
    "$select": "id,subject,bodyPreview,receivedDateTime,from,toRecipients,ccRecipients",
    "$orderby": "receivedDateTime desc"
  });
  const graphUrl = `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?${params}`;
  let response;
  try {
    response = await fetch(graphUrl, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw adapterError("无法连接 Microsoft Graph。", 502);
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw adapterError("Microsoft Graph 拒绝访问，请确认已授予 Mail.Read 权限。", response.status);
    }
    if (response.status === 429) throw adapterError("Microsoft Graph 暂时限流，请稍后再试。", 429);
    throw adapterError("Microsoft Graph 返回了错误响应。", 502);
  }
  let payload;
  try { payload = await response.json(); } catch { throw adapterError("Microsoft Graph 返回的数据无法解析。", 502); }
  return Array.isArray(payload.value) ? payload.value : [];
}

async function graphGetMessage(accessToken, messageId) {
  const select = "id,subject,body,bodyPreview,receivedDateTime,from,toRecipients,ccRecipients";
  const graphUrl = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}?$select=${select}`;
  let response;
  try {
    response = await fetch(graphUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        Prefer: 'outlook.body-content-type="text"'
      },
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw adapterError("无法连接 Microsoft Graph。", 502);
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw adapterError("Microsoft Graph 拒绝访问，请确认已授予 Mail.Read 权限。", response.status);
    }
    if (response.status === 404) throw adapterError("邮件不存在或已经被删除。", 404);
    throw adapterError("Microsoft Graph 返回了错误响应。", 502);
  }
  try { return await response.json(); } catch { throw adapterError("Microsoft Graph 返回的数据无法解析。", 502); }
}

function addressOf(recipient) {
  return String(recipient?.emailAddress?.address || "").trim().toLowerCase();
}

function nameOf(recipient) {
  return String(recipient?.emailAddress?.name || "").trim();
}

function messageMatchesMailbox(message, email) {
  const to = Array.isArray(message.toRecipients) ? message.toRecipients : [];
  const cc = Array.isArray(message.ccRecipients) ? message.ccRecipients : [];
  const recipients = [...to, ...cc].map(addressOf).filter(Boolean);
  return recipients.length > 0 && recipients.includes(email.toLowerCase());
}

function messageMatchesAllowList(message) {
  const sender = addressOf(message.from);
  const subject = String(message.subject || "").toLowerCase();
  if (MAIL_SENDER_ALLOW.length && !MAIL_SENDER_ALLOW.some(item => sender === item || sender.includes(item))) return false;
  if (MAIL_SUBJECT_ALLOW.length && !MAIL_SUBJECT_ALLOW.some(item => subject.includes(item))) return false;
  return true;
}

function extractCode(message) {
  const pattern = /(^|\D)(\d{6})(?!\d)/;
  const candidates = [message.subject, message.bodyPreview];
  for (const candidate of candidates) {
    const match = String(candidate || "").match(pattern);
    if (match) return match[2];
  }
  return "";
}

function normalizeMessage(message) {
  const to = Array.isArray(message.toRecipients) ? message.toRecipients.map(addressOf).filter(Boolean) : [];
  const cc = Array.isArray(message.ccRecipients) ? message.ccRecipients.map(addressOf).filter(Boolean) : [];
  return {
    id: String(message.id || ""),
    subject: String(message.subject || "(无主题)").slice(0, 300),
    preview: String(message.bodyPreview || "").slice(0, 1000),
    receivedAt: String(message.receivedDateTime || ""),
    from: addressOf(message.from),
    fromName: nameOf(message.from),
    to,
    cc,
    code: extractCode(message)
  };
}

function mailboxMessages(messages, email) {
  return messages
    .filter(message => messageMatchesMailbox(message, email))
    .filter(messageMatchesAllowList)
    .sort((a, b) => String(b.receivedDateTime || "").localeCompare(String(a.receivedDateTime || "")))
    .map(normalizeMessage);
}

function latestMailResult(messages, email) {
  const match = mailboxMessages(messages, email)[0];

  if (!match) return { code: "", receivedAt: "" };
  return {
    code: match.code,
    receivedAt: match.receivedAt,
    subject: match.subject,
    from: match.from
  };
}

function mailboxSnapshot(messages, email) {
  const history = mailboxMessages(messages, email);
  const newest = history[0];
  const newestWithCode = history.find(message => message.code);
  const selected = newestWithCode || newest;
  if (!selected) return { code: "", receivedAt: "", messages: [] };
  return {
    code: newestWithCode?.code || "",
    receivedAt: selected.receivedAt,
    subject: selected.subject,
    from: selected.from,
    messages: history
  };
}

function tokenCacheKey(email, clientId) {
  return crypto.createHash("sha256").update(`${email}\0${clientId}`).digest("hex");
}

function tokenFingerprint(refreshToken) {
  return crypto.createHash("sha256").update(refreshToken).digest("hex");
}

async function accessTokenFor(input, forceRefresh = false) {
  const cacheKey = tokenCacheKey(input.email, input.clientId);
  const sourceFingerprint = tokenFingerprint(input.refreshToken);
  let session = oauthSessions.get(cacheKey);
  if (session?.sourceFingerprint !== sourceFingerprint) {
    oauthSessions.delete(cacheKey);
    session = null;
  }
  if (!forceRefresh && session?.accessToken && session.expiresAt > Date.now() + 60000) {
    return session.accessToken;
  }

  let token = session?.refreshToken || input.refreshToken;
  let tokenResult;
  try {
    tokenResult = await exchangeRefreshToken(input.clientId, token);
  } catch (error) {
    if (session?.refreshToken && session.refreshToken !== input.refreshToken && error.status === 401) {
      token = input.refreshToken;
      tokenResult = await exchangeRefreshToken(input.clientId, token);
    } else {
      throw error;
    }
  }
  oauthSessions.set(cacheKey, {
    sourceFingerprint,
    accessToken: tokenResult.accessToken,
    refreshToken: tokenResult.refreshToken || token,
    expiresAt: Date.now() + Math.max(tokenResult.expiresIn, 300) * 1000
  });
  return tokenResult.accessToken;
}

async function withGraphAccess(input, operation) {
  let accessToken = await accessTokenFor(input);
  try {
    return await operation(accessToken);
  } catch (error) {
    if (error.status !== 401) throw error;
    accessToken = await accessTokenFor(input, true);
    return operation(accessToken);
  }
}

async function getLastEmails(input) {
  const messages = await withGraphAccess(input, graphGetMessages);
  return mailboxSnapshot(messages, input.email);
}

async function getMessage(input, messageId) {
  if (!messageId || messageId.length > 4096) throw adapterError("邮件 ID 无效。", 400);
  const message = await withGraphAccess(input, accessToken => graphGetMessage(accessToken, messageId));
  if (!messageMatchesMailbox(message, input.email)) throw adapterError("该邮件不属于目标邮箱。", 403);
  const normalized = normalizeMessage(message);
  return {
    ...normalized,
    body: String(message.body?.content || message.bodyPreview || "").slice(0, 200000),
    bodyType: String(message.body?.contentType || "text").toLowerCase()
  };
}

function healthPayload() {
  return {
    ok: true,
    service: "outlook-mail-adapter",
    version: "1.1.0",
    tenant: safeTenant(TENANT),
    filters: {
      senderConfigured: MAIL_SENDER_ALLOW.length > 0,
      subjectConfigured: MAIL_SUBJECT_ALLOW.length > 0
    },
    legacyGetEnabled: ALLOW_LEGACY_GET,
    routes: [
      "GET /health",
      ALLOW_LEGACY_GET ? "GET|POST /api/GetLastEmails" : "POST /api/GetLastEmails",
      "POST /api/GetMessage"
    ]
  };
}

async function handleRequest(request, response) {
  const origin = request.headers.origin || "";
  if (origin && !isAllowedOrigin(origin)) {
    sendJson(response, 403, { error: "只允许本机页面访问此适配器。" }, origin);
    return;
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204, corsHeaders(origin));
    response.end();
    return;
  }

  const requestUrl = new URL(request.url, `http://${HOST}:${PORT}`);
  if (request.method === "GET" && requestUrl.pathname === "/health") {
    sendJson(response, 200, healthPayload(), origin);
    return;
  }
  if (requestUrl.pathname === "/api/GetLastEmails" && request.method === "GET" && !ALLOW_LEGACY_GET) {
    sendJson(response, 405, { error: "旧式 GET 接口默认关闭，请使用 POST。" }, origin);
    return;
  }
  const isListRoute = requestUrl.pathname === "/api/GetLastEmails" &&
    (request.method === "POST" || (request.method === "GET" && ALLOW_LEGACY_GET));
  const isMessageRoute = requestUrl.pathname === "/api/GetMessage" && request.method === "POST";
  if (!isListRoute && !isMessageRoute) {
    sendJson(response, 404, { error: "Not found" }, origin);
    return;
  }

  try {
    let input;
    if (isListRoute && request.method === "GET") {
      input = {
        email: requestUrl.searchParams.get("email"),
        clientId: requestUrl.searchParams.get("clientId"),
        refreshToken: requestUrl.searchParams.get("refreshToken")
      };
    } else {
      input = await readJsonBody(request);
    }
    const parsed = parseRequestInput(input);
    const result = isMessageRoute
      ? await getMessage(parsed, String(input.messageId || ""))
      : await getLastEmails(parsed);
    sendJson(response, 200, result, origin);
  } catch (error) {
    const status = Number(error.status) || 502;
    if (status >= 500) console.error(`[adapter] ${request.method} ${requestUrl.pathname} failed: ${publicError(error)}`);
    sendJson(response, status, { error: publicError(error) }, origin);
  }
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch(error => {
    console.error(`[adapter] unhandled request error: ${publicError(error)}`);
    if (!response.headersSent) sendJson(response, 500, { error: "适配器内部错误。" }, request.headers.origin || "");
    else response.destroy();
  });
});

function start() {
  server.listen(PORT, HOST, () => {
    console.log(`[adapter] listening on http://${HOST}:${PORT}`);
    console.log(`[adapter] Microsoft tenant: ${safeTenant(TENANT)}`);
    if (!MAIL_SENDER_ALLOW.length && !MAIL_SUBJECT_ALLOW.length) {
      console.warn("[adapter] sender/subject filters are not configured; configure them to reduce false OTP matches.");
    }
  });
}

if (require.main === module) start();

module.exports = {
  extractCode,
  latestMailResult,
  mailboxSnapshot,
  mailboxMessages,
  messageMatchesAllowList,
  messageMatchesMailbox,
  parseRequestInput,
  safeTenant,
  healthPayload,
  getLastEmails,
  getMessage,
  server,
  start
};
