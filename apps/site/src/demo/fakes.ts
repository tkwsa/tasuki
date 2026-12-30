import type { LlmClient } from "@tasuki/core/workflow/engine.ts";

/** デモの返答だと分かるよう、HTTP の応答に付ける印 */
export const SIMULATED = "simulated by the tasuki demo";

const SAMPLE_RESPONSES = new Map<string, unknown>(
  Object.entries({
    "https://www.githubstatus.com/api/v2/status.json": {
      status: { indicator: "none", description: "All Systems Operational" },
      page: { updated_at: "2026-12-15T09:00:00Z" },
      note: SIMULATED,
    },
    "https://www.githubstatus.com/api/v2/incidents/unresolved.json": {
      incidents: [
        {
          name: "Sample incident: delayed Actions runs",
          status: "investigating",
          impact: "minor",
          shortlink: "https://example.com/incidents/1",
          created_at: "2026-12-15T08:00:00Z",
        },
        {
          name: "Sample incident: slow Pages builds",
          status: "monitoring",
          impact: "minor",
          shortlink: "https://example.com/incidents/2",
          created_at: "2026-12-15T10:30:00Z",
        },
      ],
      note: SIMULATED,
    },
    "https://api.github.com/repos/example/app/actions/runs/1/jobs?per_page=100": {
      jobs: [
        {
          name: "lint",
          conclusion: "success",
          steps: [{ name: "Run lint", conclusion: "success" }],
        },
        {
          name: "test",
          conclusion: "failure",
          steps: [
            { name: "Install", conclusion: "success" },
            { name: "Run tests", conclusion: "failure" },
          ],
        },
      ],
      note: SIMULATED,
    },
  }),
);

/**
 * 外には出ず、決まった返答を返す fetch。
 * 同梱のワークフローが叩く URL にはそれらしい応答を、それ以外には呼ばれた内容を返す。
 */
export const demoFetch = async function (input: string | URL | Request, init?: RequestInit) {
  const url = input instanceof Request ? input.url : String(input);
  const body = SAMPLE_RESPONSES.get(url) ?? {
    note: SIMULATED,
    method: init?.method ?? "GET",
    url,
  };
  return Response.json(body);
} as typeof fetch;

/** 流すときの 1 語ごとの間（画面で途中経過が見えるように） */
const STREAM_DELAY_MS = 40;

/** Claude API を呼ばず、依頼の中身を短く返す LLM */
export const demoLlm: LlmClient = {
  async complete(request, onText) {
    const firstLine = request.prompt.trim().split("\n")[0] ?? "";
    const text =
      `(Simulated reply. In tasuki, ${request.model} answers here.)\n` +
      `First line of the prompt: ${firstLine.slice(0, 80)}`;
    // 流すときは 1 語ずつ間を空けて流す（画面で途中経過が見えるように）
    for (const word of onText === undefined ? [] : text.split(/(?<= )/)) {
      onText?.(word);
      await new Promise(function (done) {
        setTimeout(done, STREAM_DELAY_MS);
      });
    }
    return {
      text,
      model: request.model,
      stopReason: "end_turn",
      usage: { inputTokens: Math.ceil(request.prompt.length / 4), outputTokens: 0 },
    };
  },
};
