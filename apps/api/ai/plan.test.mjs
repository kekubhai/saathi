import { test } from "node:test";
import assert from "node:assert/strict";
import { interpret, languageModel, streamReply } from "./plan.mjs";

const input = {
  text: "Why is the sky blue?",
  language: "en-IN",
  now: "",
  pending: "",
};
const plan = {
  tool: "answer",
  detail: "Air scatters blue light.",
  target: "",
  at: "",
  language: "en-IN",
};
const config = { key: "fixture", model: "gpt-4.1-mini", provider: "openai" };

test("construct provider models without sending the key to a fallback", () => {
  for (const provider of [
    "openai",
    "google",
    "anthropic",
    "gateway",
    "openrouter",
    "sarvam",
    "compatible",
  ]) {
    const model = languageModel({
      ...config,
      provider,
      baseURL: "https://example.invalid/v1",
    });
    assert.equal(model.modelId, config.model);
  }
  assert.throws(() => languageModel({ ...config, provider: "bad" }));
});

test("SDK structured generation includes schema, transcript and token usage", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(init.body);
    assert.equal(body.store, false);
    assert.equal(body.response_format.type, "json_schema");
    assert.deepEqual(JSON.parse(body.messages.at(-1).content), input);
    return Response.json({
      id: "fixture",
      model: config.model,
      created: 1,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(plan) },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
    });
  });
  assert.deepEqual(await interpret(config, input), { plan, tokens: 12 });
});

const stream = async (t, deltas, finish = "stop") => {
  const chunk = (delta, finish_reason = null) =>
    "data: " +
    JSON.stringify({
      id: "1",
      created: 1,
      model: "m",
      choices: [{ index: 0, delta, finish_reason }],
    }) +
    "\n\n";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        deltas.map((d) => chunk(d)).join("") +
          chunk({}, finish) +
          "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  const spoken = [];
  const { plan } = await streamReply(
    { ...config, provider: "sarvam", baseURL: "https://example.invalid/v2" },
    { ...input, language: "hi-IN" },
    (s) => spoken.push(s),
  );
  return { plan, spoken: spoken.join("") };
};
const action = {
  tool_calls: [
    {
      index: 0,
      id: "p",
      type: "function",
      function: {
        name: "propose",
        arguments: JSON.stringify({
          ...plan,
          tool: "open_app",
          target: "maps",
        }),
      },
    },
  ],
};

test("a long Hindi answer ends at a full sentence within the server limits", async (t) => {
  const sentence = "दिल्ली भारत की राजधानी है और यहाँ लाल किला है। ";
  const { plan, spoken } = await stream(
    t,
    Array(12).fill({ content: sentence }),
  );
  assert.equal(plan.tool, "answer");
  assert.equal(plan.detail, spoken);
  assert.ok(spoken.endsWith("।"));
  assert.ok(Buffer.byteLength(spoken) <= 900 && spoken.length > 150);
});

test("an action after speech is dropped, never proposed", async (t) => {
  const { plan, spoken } = await stream(
    t,
    [{ content: "Here is an answer." }, action],
    "tool_calls",
  );
  assert.equal(plan.tool, "answer");
  assert.equal(plan.target, "");
  assert.equal(spoken, "Here is an answer.");
});

test("an action on its own is proposed", async (t) => {
  const { plan, spoken } = await stream(t, [action], "tool_calls");
  assert.equal(plan.target, "maps");
  assert.equal(spoken, "");
});

test("a shared screen image is sent as an image, never inside the text", async (t) => {
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = JSON.parse(init.body);
    const content = body.messages.at(-1).content;
    assert.deepEqual(
      content.map((part) => part.type),
      ["text", "image_url"],
    );
    assert.ok(!content[0].text.includes("/9j/"));
    return Response.json({
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(plan) },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });
  const result = await interpret(
    { ...config, provider: "openrouter", baseURL: "https://example.invalid" },
    { ...input, frame: "/9j/4AAQ" },
  );
  assert.equal(result.plan.tool, "answer");
});
