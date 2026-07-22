"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  extractCode,
  latestMailResult,
  messageMatchesMailbox,
  parseRequestInput,
  safeTenant,
  getLastEmails,
  getMessage,
  server
} = require("./server");

test("extracts a six digit code from subject before body preview", () => {
  assert.equal(extractCode({ subject: "Your code is 123456", bodyPreview: "old 654321" }), "123456");
  assert.equal(extractCode({ subject: "No code", bodyPreview: "Use 987654 to continue" }), "987654");
  assert.equal(extractCode({ subject: "Order 1234567", bodyPreview: "none" }), "");
});

test("requires the four-segment request values used by the adapter", () => {
  assert.deepEqual(
    parseRequestInput({ email: "user@example.com", clientId: "client", refreshToken: "token" }),
    { email: "user@example.com", clientId: "client", refreshToken: "token" }
  );
  assert.throws(
    () => parseRequestInput({ email: "bad", clientId: "client", refreshToken: "token" }),
    /邮箱地址无效/
  );
});

test("matches the target mailbox and returns a safe result", () => {
  const messages = [
    {
      subject: "Code 123456",
      bodyPreview: "Use 123456",
      receivedDateTime: "2026-07-22T10:00:00Z",
      from: { emailAddress: { address: "no-reply@example.com" } },
      toRecipients: [{ emailAddress: { address: "user@example.com" } }]
    },
    {
      subject: "Other code 654321",
      bodyPreview: "Use 654321",
      receivedDateTime: "2026-07-22T10:01:00Z",
      from: { emailAddress: { address: "other@example.com" } },
      toRecipients: [{ emailAddress: { address: "someone@example.com" } }]
    }
  ];
  assert.equal(messageMatchesMailbox(messages[0], "user@example.com"), true);
  assert.equal(messageMatchesMailbox(messages[1], "user@example.com"), false);
  assert.deepEqual(latestMailResult(messages, "user@example.com"), {
    code: "123456",
    receivedAt: "2026-07-22T10:00:00Z",
    subject: "Code 123456",
    from: "no-reply@example.com"
  });
});

test("falls back to consumers for an unsafe tenant value", () => {
  assert.equal(safeTenant("consumers"), "consumers");
  assert.equal(safeTenant("not/a/path"), "consumers");
});

test("serves health and local-file CORS without contacting Microsoft", async t => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  const health = await fetch(`${base}/health`, { headers: { Origin: "null" } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), "null");
  assert.equal((await health.json()).service, "outlook-mail-adapter");

  const legacyGet = await fetch(`${base}/api/GetLastEmails?email=user@example.com`);
  assert.equal(legacyGet.status, 405);
  assert.equal((await legacyGet.json()).error, "旧式 GET 接口默认关闭，请使用 POST。");

  const preflight = await fetch(`${base}/api/GetLastEmails`, {
    method: "OPTIONS",
    headers: { Origin: "null", "Access-Control-Request-Method": "POST" }
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);

  const invalid = await fetch(`${base}/api/GetLastEmails`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "null" },
    body: JSON.stringify({ email: "bad", clientId: "client", refreshToken: "token" })
  });
  assert.equal(invalid.status, 400);
});

test("exchanges OAuth and reads a matching Graph message without real network", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("login.microsoftonline.com")) {
      return new Response(JSON.stringify({ access_token: "access-token", refresh_token: "rotated-token" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (String(url).includes("/me/messages/")) {
      return new Response(JSON.stringify({
        id: "message-id",
        subject: "Security verification code: 314159",
        bodyPreview: "Use 314159 to continue",
        body: { contentType: "text", content: "Full message body with code 314159" },
        receivedDateTime: "2026-07-22T12:00:00Z",
        from: { emailAddress: { address: "no-reply@example.com" } },
        toRecipients: [{ emailAddress: { address: "user@example.com" } }],
        ccRecipients: []
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ value: [{
      id: "message-id",
      subject: "Security verification code: 314159",
      bodyPreview: "Use 314159 to continue",
      receivedDateTime: "2026-07-22T12:00:00Z",
      from: { emailAddress: { address: "no-reply@example.com" } },
      toRecipients: [{ emailAddress: { address: "user@example.com" } }],
      ccRecipients: []
    }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await getLastEmails({
      email: "user@example.com",
      clientId: "client-id",
      refreshToken: "original-token"
    });
    assert.equal(result.code, "314159");
    assert.equal(result.receivedAt, "2026-07-22T12:00:00Z");
    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].preview, "Use 314159 to continue");
    assert.equal(calls.length, 2);
    assert.match(String(calls[0].options.body), /client_id=client-id/);

    await getLastEmails({
      email: "user@example.com",
      clientId: "client-id",
      refreshToken: "original-token"
    });
    assert.equal(calls.filter(call => call.url.includes("login.microsoftonline.com")).length, 1);
    assert.equal(calls.filter(call => call.url.includes("graph.microsoft.com")).length, 2);

    const detail = await getMessage({
      email: "user@example.com",
      clientId: "client-id",
      refreshToken: "original-token"
    }, "message-id");
    assert.equal(detail.body, "Full message body with code 314159");
    assert.equal(detail.code, "314159");
    assert.equal(calls.filter(call => call.url.includes("login.microsoftonline.com")).length, 1);
  } finally {
    global.fetch = originalFetch;
  }
});
