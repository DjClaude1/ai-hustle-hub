import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function requirePro(req: Request): Promise<{ userId: string } | Response> {
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Supabase function is not configured" }, 503);
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error } = await userClient.auth.getUser();
  if (error || !user) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);
  const admin = createClient(url, serviceKey);
  const [{ data: profile }, { data: isAdmin }] = await Promise.all([
    admin.from("profiles").select("subscription_tier, is_premium, trial_active, trial_ends_at").eq("id", user.id).maybeSingle(),
    admin.rpc("has_role", { _user_id: user.id, _role: "admin" }),
  ]);
  const trialValid = Boolean(profile?.trial_active) && (!profile?.trial_ends_at || new Date(profile.trial_ends_at).getTime() > Date.now());
  const allowed = Boolean(isAdmin) || Boolean(profile?.is_premium) ||
    ["pro", "business"].includes(profile?.subscription_tier ?? "") || trialValid;
  if (!allowed) return json({ error: "This workflow is included with AI Hustle Hub Premium", code: "UPGRADE_REQUIRED", required: "pro" }, 403);
  return { userId: user.id };
}

type Provider = { name: string; url: string; model: string; key: string };
function getProviders(): Provider[] {
  const providers: Provider[] = [];
  const lovableKey = Deno.env.get("LOVABLE_API_KEY")?.trim();
  const openAiKey = Deno.env.get("OPENAI_API_KEY")?.trim();
  if (lovableKey?.startsWith("sk_")) providers.push({
    name: "lovable", url: "https://ai.gateway.lovable.dev/v1/audio/speech",
    model: "openai/gpt-4o-mini-tts", key: lovableKey,
  });
  if (openAiKey?.startsWith("sk-")) providers.push({
    name: "openai", url: "https://api.openai.com/v1/audio/speech",
    model: "gpt-4o-mini-tts", key: openAiKey,
  });
  return providers;
}
async function requestSpeech(provider: Provider, input: string, voice: string): Promise<Uint8Array> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(provider.url, {
      method: "POST", signal: controller.signal,
      headers: { Authorization: `Bearer ${provider.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: provider.model, input, voice, response_format: "mp3" }),
    });
    if (!response.ok) throw new Error(`${provider.name} TTS returned HTTP ${response.status}: ${(await response.text()).slice(0, 220)}`);
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("audio/") && !contentType.includes("application/octet-stream")) throw new Error(`${provider.name} returned unexpected audio content type`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 128 || bytes.length > 20 * 1024 * 1024) throw new Error(`${provider.name} returned invalid audio size`);
    return bytes;
  } finally { clearTimeout(timeout); }
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const gate = await requirePro(req);
    if (gate instanceof Response) return gate;
    const body = await req.json();
    if (typeof body.text !== "string" || !body.text.trim()) return json({ error: "text required" }, 400);
    const text = body.text.trim().slice(0, 2000);
    const voices = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
    const voice = voices.includes(body.voice) ? body.voice : "alloy";
    const providers = getProviders();
    if (!providers.length) return json({
      error: "No valid speech provider is configured in Supabase. Add a valid LOVABLE_API_KEY (sk_...) or OPENAI_API_KEY (sk-...) to Edge Function secrets.",
      code: "TTS_PROVIDER_NOT_CONFIGURED",
    }, 503);
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        const audio = await requestSpeech(provider, text, voice);
        return json({ audio_base64: toBase64(audio), mime: "audio/mpeg", provider: provider.name });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error("[tts-narrate] provider failed", provider.name, detail);
        failures.push(detail);
      }
    }
    return json({ error: "All configured speech providers failed. Check Supabase Edge Function logs and provider credentials.", code: "TTS_PROVIDERS_FAILED", details: failures }, 502);
  } catch (error) {
    console.error("[tts-narrate] request failed", error);
    return json({ error: error instanceof Error ? error.message : "Narration failed" }, 500);
  }
});
