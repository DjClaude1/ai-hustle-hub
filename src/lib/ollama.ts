export const OLLAMA_MODEL = "llama3.2:3b";
const OLLAMA_CHAT_URL = "http://127.0.0.1:11434/v1/chat/completions";

type OllamaOptions = {
  system: string;
  user: string;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
};

async function requestOllama(options: OllamaOptions, stream: boolean): Promise<Response> {
  const response = await fetch(OLLAMA_CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options.signal,
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages: [
        { role: "system", content: options.system },
        { role: "user", content: options.user },
      ],
      stream,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 4096,
      ...(options.jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new Error("Local Ollama request failed (" + response.status + ")" + (detail ? ": " + detail : ""));
  }
  return response;
}

export async function ollamaChatStream(options: OllamaOptions): Promise<Response> {
  return requestOllama(options, true);
}

export async function ollamaChatText(options: OllamaOptions): Promise<string> {
  const response = await requestOllama(options, false);
  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Ollama returned an empty response");
  }
  return content.trim();
}

export function parseOllamaJson<T = Record<string, unknown>>(raw: string): T {
  const cleaned = raw.replace(/\x60{3}(?:json)?\s*/gi, "").replace(/\x60{3}\s*/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Ollama did not return a JSON object");
  return JSON.parse(match[0]) as T;
}
