import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { handler } from "./deal-assistant.mjs";

const originalKey = process.env.OPENAI_API_KEY;
const originalOrigin = process.env.APP_ORIGIN;
const originalModel = process.env.OPENAI_MODEL;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  if (originalOrigin === undefined) delete process.env.APP_ORIGIN;
  else process.env.APP_ORIGIN = originalOrigin;
  if (originalModel === undefined) delete process.env.OPENAI_MODEL;
  else process.env.OPENAI_MODEL = originalModel;
  globalThis.fetch = originalFetch;
});

function event(payload, overrides = {}) {
  return {
    httpMethod: "POST",
    headers: { origin: "https://smart-buyer.example", "content-type": "application/json" },
    body: JSON.stringify(payload),
    ...overrides
  };
}

test("rejects requests from an unconfigured origin", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  delete process.env.APP_ORIGIN;
  const result = await handler(event({ mode: "chat", messages: [{ role: "user", content: "Hi" }] }, {
    headers: { origin: "https://untrusted.example", "content-type": "application/json" }
  }));
  assert.equal(result.statusCode, 403);
});

test("forwards valid chat to the provider without exposing the key", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.APP_ORIGIN = "https://smart-buyer.example";
  process.env.OPENAI_MODEL = "test-model";
  let providerRequest;
  globalThis.fetch = async (url, options) => {
    providerRequest = { url, options };
    return new Response(JSON.stringify({
      output: [{ content: [{ type: "output_text", text: "Compare the full price." }] }]
    }), { status: 200 });
  };

  const result = await handler(event({ mode: "chat", messages: [{ role: "user", content: "How do I compare?" }] }), { ip: "test-ip" });
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).reply, "Compare the full price.");
  assert.equal(providerRequest.url, "https://api.openai.com/v1/responses");
  assert.equal(providerRequest.options.headers.authorization, "Bearer test-key");
  assert.equal(JSON.parse(providerRequest.options.body).model, "test-model");
});

test("rejects oversized or malformed quote images before provider access", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.APP_ORIGIN = "https://smart-buyer.example";
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("{}", { status: 200 });
  };
  const result = await handler(event({ mode: "quote-audit", imageDataUrl: "data:image/svg+xml;base64,PHN2Zy8+" }), { ip: "image-test-ip" });
  assert.equal(result.statusCode, 400);
  assert.equal(called, false);
});
