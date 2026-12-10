import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type Provider = { name: string; url: string; model: string; key?: string };
function providers(): Provider[] {
  const lovable = Deno.env.get("LOVABLE_API_KEY");
  const groq = Deno.env.get("GROQ_API_KEY");
  const together = Deno.env.get("TOGETHER_API_KEY");
  const list: Provider[] = [];
  // Lovable Gateway keys must use the sk_ format; skip misconfigured credentials.
  if (lovable?.startsWith("sk_")) list.push({ name: "lovable", url: "https://ai.gateway.lovable.dev/v1/chat/completions", model: "google/gemini-3-flash-preview", key: lovable });
  if (groq) list.push({ name: "groq", url: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile", key: groq });
  if (together) list.push({ name: "together", url: "https://api.together.xyz/v1/chat/completions", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo", key: together });
  return list;
}
async function callProvider(p: Provider, systemPrompt: string, userPrompt: string): Promise<{ content: string; provider: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch(p.url, {
      method: "POST",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: p.model,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
        response_format: { type: "json_object" },
        temperature: 0.7,
      }),
    });
    if (!resp.ok) {
      const detail = (await resp.text()).slice(0, 240);
      throw new Error(`${p.name} returned HTTP ${resp.status}: ${detail}`);
    }
    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error(`${p.name} returned an empty response`);
    return { content, provider: p.name };
  } finally {
    clearTimeout(timeout);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const body = await req.json();
    const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 500) : "";
    if (!topic) return json({ error: "topic required" }, 400);
    const format = body.format === "long" ? "long" : "short";
    const tone = typeof body.tone === "string" ? body.tone.slice(0, 120) : "engaging, informative";

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Supabase function is not configured" }, 503);
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: usage, error: usageError } = await admin.rpc("check_and_increment_usage_v2", {
      p_user_id: user.id, p_tool_id: "faceless-video-studio", p_required_plan: "pro",
    });
    if (usageError) {
      console.error("[faceless-script] usage check failed", usageError.message);
      return json({ error: "Usage check failed" }, 500);
    }
    if (usage && !usage.allowed) {
      return json({
        error: usage.error || "Upgrade required",
        code: usage.code || "UPGRADE_REQUIRED",
        tier: usage.tier, required: usage.required, trial_available: usage.trial_available,
      }, usage.code === "UPGRADE_REQUIRED" ? 403 : 429);
    }

    const isShort = format === "short";
    const targetDuration = isShort ? "45 seconds" : "5 minutes";
    const sceneCount = isShort ? "6-8" : "18-24";
    const sceneLen = isShort ? "5-8" : "12-18";
    const systemPrompt = `You write faceless video scripts split into short scenes. Return strict JSON only.
Schema: {"title":"string","hook":"string","format":"short|long","total_seconds":number,"scenes":[{"narration":"1-3 spoken sentences","visual_query":"2-5 concrete searchable footage words","duration_sec":number,"caption":"short caption"}]}
Rules: Target about ${targetDuration}; produce ${sceneCount} scenes, each ${sceneLen} seconds. Narration only, no camera notes. Visual queries must be concrete filmable nouns. Captions max 60 characters. Output pure JSON.`;
    const userPrompt = `Topic: ${topic}\nFormat: ${isShort ? "TikTok/Shorts vertical" : "YouTube long-form horizontal"}\nTone: ${tone}\nWrite the full script now as JSON.`;

    const available = providers();
    if (!available.length) {
      console.error("[faceless-script] no valid AI provider key configured");
      return json({ error: "No valid AI provider is configured in Supabase. Add a valid LOVABLE_API_KEY (sk_...), GROQ_API_KEY, or TOGETHER_API_KEY to Edge Function secrets.", code: "AI_PROVIDER_NOT_CONFIGURED" }, 503);
    }
    let raw = "";
    const failures: string[] = [];
    let selected = "";
    for (const provider of available) {
      try {
        const result = await callProvider(provider, systemPrompt, userPrompt);
        raw = result.content;
        selected = result.provider;
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(message);
        console.error("[faceless-script] provider failed", provider.name, message);
      }
    }
    if (!raw) return json({ error: "All configured AI providers failed. Check Supabase function logs and provider secrets.", code: "AI_PROVIDERS_FAILED", providers_tried: available.map(p => p.name), details: failures }, 502);

    let parsed: any;
    try { parsed = JSON.parse(raw); } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return json({ error: "AI returned invalid script JSON", code: "AI_INVALID_RESPONSE" }, 502);
      parsed = JSON.parse(match[0]);
    }
    if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
      return json({ error: "AI returned no scenes", code: "AI_EMPTY_SCENES" }, 502);
    }
    parsed.scenes = parsed.scenes.slice(0, isShort ? 10 : 26).map((scene: any) => ({
      narration: String(scene.narration || "").slice(0, 800),
      visual_query: String(scene.visual_query || "b-roll").slice(0, 80),
      duration_sec: Math.min(20, Math.max(3, Number(scene.duration_sec) || (isShort ? 6 : 15))),
      caption: String(scene.caption || "").slice(0, 90),
    }));
    parsed.title = String(parsed.title || topic).slice(0, 140);
    parsed.hook = String(parsed.hook || parsed.title).slice(0, 180);
    parsed.format = format;
    parsed.total_seconds = parsed.scenes.reduce((sum: number, scene: any) => sum + scene.duration_sec, 0);
    return json({ ...parsed, provider: selected });
  } catch (error) {
    console.error("[faceless-script] unexpected error", error);
    return json({ error: "Script generation failed. Check Supabase function logs.", code: "SCRIPT_GENERATION_FAILED" }, 500);
  }
});