import { corsHeaders, json, requirePro } from "../_shared/proAccess.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { callOllamaGateway } from "../_shared/ollama.ts";

const PROMPTS = {
  landing: "Create one complete production-ready standalone HTML landing page from the business plan. Output ONLY raw HTML starting with <!DOCTYPE html>. Include responsive CSS, hero, problem/solution, benefits, product breakdown, pricing from the plan, clearly labelled non-fake social proof, 5+ FAQ, final CTA and footer. No placeholders, no external JS, no markdown fences.",
  product: "Create the actual digital product described by the business plan, not an outline. Output clean Markdown with title, introduction, at least 7 detailed chapters/modules, actionable sections, examples, worksheets/checklists where appropriate, and a final action plan. Aim for 3,500-6,000 useful words. No placeholders or filler.",
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const gate = await requirePro(req);
    if (gate instanceof Response) return gate;

    const { kind, plan } = await req.json();
    if (kind !== "landing" && kind !== "product") return json({ error: "kind must be landing or product" }, 400);
    if (typeof plan !== "string" || plan.trim().length < 100) return json({ error: "Generate the business plan first" }, 400);

    let resp: Response | null = null;
    try {
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: isOwnerAdmin } = await admin.rpc("has_role", { _user_id: gate.userId, _role: "admin" });
      if (isOwnerAdmin) {
        resp = await callOllamaGateway(
          [
            { role: "system", content: "You are the AI Hustle Hub execution engine. Produce finished, professional, customer-ready assets. Never return an outline or placeholders." },
            { role: "user", content: PROMPTS[kind] + "\n\nBUSINESS PLAN:\n" + plan.slice(0, 20000) },
          ],
          { stream: true, maxTokens: 8192, temperature: 0.25, timeoutMs: 150000 },
        );
        if (resp && !resp.ok) {
          console.warn("[business-execute][ollama-local] unavailable:", resp.status);
          resp = null;
        }
      }
    } catch (localError) {
      console.warn("[business-execute][ollama-local] failed; using hosted fallback:", localError);
      resp = null;
    }

    if (!resp) {
      const key = Deno.env.get("LOVABLE_API_KEY");
      if (!key) return json({ error: "AI is not configured" }, 500);
      resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-5-mini",
          stream: true,
          messages: [
            { role: "system", content: "You are the AI Hustle Hub execution engine. Produce finished, professional, customer-ready assets. Never return an outline or placeholders." },
            { role: "user", content: PROMPTS[kind] + "\n\nBUSINESS PLAN:\n" + plan.slice(0, 20000) },
          ],
        }),
      });
    }

    if (!resp.ok || !resp.body) {
      const t = await resp.text();
      return json({ error: resp.status === 402 ? "AI credits exhausted" : resp.status === 429 ? "Too many requests, please try again shortly." : t.slice(0, 300) || "Generation failed" }, resp.status || 502);
    }

    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let buf = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i: number;
            while ((i = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, i).trim();
              buf = buf.slice(i + 1);
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (payload === "[DONE]") continue;
              try {
                const event = JSON.parse(payload);
                const delta = event.choices?.[0]?.delta?.content;
                if (delta) controller.enqueue(enc.encode(delta));
              } catch { /* ignore incomplete SSE frame */ }
            }
          }
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" } });
  } catch (e) {
    console.error("business-execute error", e);
    return json({ error: e instanceof Error ? e.message : "Generation failed" }, 500);
  }
});
