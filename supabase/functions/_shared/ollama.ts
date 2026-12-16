export type OllamaMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type OllamaOptions = {
  stream?: boolean;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
};

export async function callOllamaGateway(
  messages: OllamaMessage[],
  options: OllamaOptions = {},
): Promise<Response | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const gatewayUrl = Deno.env.get("OLLAMA_GATEWAY_URL");
  const gatewayToken = Deno.env.get("OLLAMA_GATEWAY_TOKEN");

  if (!supabaseUrl || !serviceKey || !gatewayUrl || !gatewayToken) return null;

  return await fetch(supabaseUrl.replace(/\/+$/, "") + "/functions/v1/ollama-gateway", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + serviceKey,
      "apikey": serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "llama3.2:3b",
      messages,
      stream: options.stream ?? false,
      max_tokens: Math.max(32, Math.min(options.maxTokens ?? 1024, 8192)),
      temperature: Math.max(0, Math.min(options.temperature ?? 0.2, 1)),
      ...(options.jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 150000),
  });
}
