import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Expose-Headers": "content-length, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function requirePro(req: Request): Promise<Response | null> {
  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Media proxy is not configured." }, 503);

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Sign in required", code: "AUTH_REQUIRED" }, 401);

  const admin = createClient(url, serviceKey);
  const [{ data: profile }, { data: isAdmin }] = await Promise.all([
    admin.from("profiles").select("subscription_tier,is_premium,trial_active,trial_ends_at").eq("id", user.id).maybeSingle(),
    admin.rpc("has_role", { _user_id: user.id, _role: "admin" }),
  ]);
  const trialValid = Boolean(profile?.trial_active) &&
    (!profile?.trial_ends_at || new Date(profile.trial_ends_at).getTime() > Date.now());
  const allowed = Boolean(isAdmin) || Boolean(profile?.is_premium) ||
    ["pro", "business"].includes(profile?.subscription_tier ?? "") || trialValid;
  if (!allowed) return json({ error: "This media workflow is included with AI Hustle Hub Premium.", code: "UPGRADE_REQUIRED", required: "pro" }, 403);
  return null;
}

// CORS-safe Pexels MP4 passthrough for the authenticated Premium video workflow.
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "GET required" }, 405);

  const gate = await requirePro(req);
  if (gate) return gate;

  const target = new URL(req.url).searchParams.get("url");
  if (!target) return json({ error: "Missing media URL." }, 400);

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return json({ error: "Invalid media URL." }, 400);
  }
  const allowedHost = (hostname: string) =>
    /(^|\\.)pexels\\.com$/i.test(hostname) || /(^|\\.)videos\\.pexels\\.com$/i.test(hostname);
  if (parsed.protocol !== "https:" || !allowedHost(parsed.hostname)) {
    return json({ error: "Only HTTPS Pexels media URLs are allowed." }, 403);
  }

  try {
    const upstream = await fetch(parsed.toString(), { redirect: "follow" });
    if (upstream.url) {
      const finalUrl = new URL(upstream.url);
      if (finalUrl.protocol !== "https:" || !allowedHost(finalUrl.hostname)) {
        return json({ error: "The media provider redirected to an unsupported host." }, 502);
      }
    }
    if (!upstream.ok) return json({ error: "Pexels could not provide this clip." }, 502);

    const headers = new Headers(corsHeaders);
    headers.set("Content-Type", upstream.headers.get("content-type") || "video/mp4");
    const len = upstream.headers.get("content-length");
    if (len) {
      const size = Number(len);
      if (Number.isFinite(size) && size > 120 * 1024 * 1024) return json({ error: "This video clip is too large to process." }, 413);
      headers.set("Content-Length", len);
    }
    headers.set("Cache-Control", "private, max-age=900");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("[fetch-media] upstream request failed", error);
    return json({ error: "Could not download the selected stock footage." }, 502);
  }
});
