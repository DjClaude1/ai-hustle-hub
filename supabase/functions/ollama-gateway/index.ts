import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const gatewayUrl = Deno.env.get("OLLAMA_GATEWAY_URL") ?? "";
const gatewayToken = Deno.env.get("OLLAMA_GATEWAY_TOKEN") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function sameSecret(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!serviceRoleKey || !sameSecret(bearer, serviceRoleKey)) {
    return json({ error: "forbidden" }, 403);
  }

  if (!gatewayUrl || !gatewayToken) return json({ error: "local_ai_gateway_not_configured" }, 503);

  let base: URL;
  try {
    base = new URL(gatewayUrl);
    if (base.protocol !== "https:" || base.username || base.password) throw new Error("https_required");
  } catch {
    return json({ error: "invalid_gateway_configuration" }, 503);
  }

  let input: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 100000) return json({ error: "request_too_large" }, 413);
    input = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const messages = input.messages;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 8) {
    return json({ error: "invalid_messages" }, 400);
  }
  for (const message of messages) {
    if (!message || !["system", "user", "assistant"].includes(String(message.role)) ||
      typeof message.content !== "string" || message.content.length > 30000) {
      return json({ error: "invalid_message" }, 400);
    }
  }

  const maxTokens = Math.max(32, Math.min(Number(input.max_tokens) || 1024, 8192));
  const temperature = Math.max(0, Math.min(Number(input.temperature) || 0.2, 1));
  const stream = input.stream === true;
  const requestBody: Record<string, unknown> = {
    model: "llama3.2:3b",
    messages,
    stream,
    max_tokens: maxTokens,
    temperature,
  };
  if (input.response_format && typeof input.response_format === "object") {
    requestBody.response_format = { type: "json_object" };
  }

  try {
    const upstream = await fetch(new URL("/v1/chat/completions", base), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + gatewayToken,
        "Accept": stream ? "text/event-stream" : "application/json",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(170000),
    });

    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 400);
      return json({ error: "local_model_error", status: upstream.status, detail }, upstream.status);
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": stream ? "text/event-stream" : "application/json",
        "Cache-Control": "no-store, no-transform",
        "X-AI-Provider": "ollama-local",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return json({ error: "local_ai_gateway_unreachable" }, 502);
  }
});
