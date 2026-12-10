import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "X-AI-Provider",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const ALLOWED_DIMENSIONS = new Set([
  "1024x1024",
  "1792x1024",
  "1024x1792",
  "1280x720",
]);

async function rollbackUsage(userId: string) {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return;
    const admin = createClient(url, serviceKey);
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const { data: profile } = await admin
      .from("profiles")
      .select("generations_today,last_generation_date,generations_this_month,last_generation_month")
      .eq("id", userId)
      .maybeSingle();
    if (!profile) return;
    const updates: Record<string, number> = {};
    if (profile.last_generation_date === today && profile.generations_today > 0) {
      updates.generations_today = profile.generations_today - 1;
    }
    if (profile.last_generation_month === month && profile.generations_this_month > 0) {
      updates.generations_this_month = profile.generations_this_month - 1;
    }
    if (Object.keys(updates).length) {
      await admin.from("profiles").update(updates).eq("id", userId);
    }
  } catch (error) {
    console.error("[image-generate] usage rollback failed", error);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "Image service is not configured." }, 503);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Your session is invalid. Please sign in again." }, 401);

    const body = await req.json();
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const width = Number(body?.width);
    const height = Number(body?.height);
    const dimensions = width + "x" + height;
    const seed = Number(body?.seed);

    if (prompt.length < 8 || prompt.length > 1800) {
      return json({ error: "Image prompts must contain between 8 and 1,800 characters." }, 400);
    }
    if (!ALLOWED_DIMENSIONS.has(dimensions)) {
      return json({ error: "Choose one of the supported image sizes." }, 400);
    }
    if (!Number.isInteger(seed) || seed < 0 || seed > 999999) {
      return json({ error: "Invalid image seed." }, 400);
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) return json({ error: "Image service is not configured." }, 503);
    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: usage, error: usageError } = await adminClient.rpc("check_and_increment_usage_v2", {
      p_user_id: user.id,
      p_tool_id: "ai-image-generator",
      p_required_plan: "free",
    });
    if (usageError) {
      console.error("[image-generate] usage check failed", usageError.message);
      return json({ error: "Could not verify your generation allowance. Please try again." }, 500);
    }
    if (usage && !usage.allowed) {
      const code = usage.code || "DAILY_LIMIT";
      return json({ error: usage.error || "Your generation allowance has been reached.", code }, code === "UPGRADE_REQUIRED" ? 403 : 429);
    }

    const upstreamUrl = new URL("https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt));
    upstreamUrl.searchParams.set("width", String(width));
    upstreamUrl.searchParams.set("height", String(height));
    upstreamUrl.searchParams.set("seed", String(seed));
    upstreamUrl.searchParams.set("nologo", "true");
    upstreamUrl.searchParams.set("model", "flux");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    let upstream: Response;
    let imageBlob: Blob;
    try {
      upstream = await fetch(upstreamUrl, {
        headers: { Accept: "image/*" },
        signal: controller.signal,
      });
      const contentType = upstream.headers.get("content-type") || "";
      if (!upstream.ok || !contentType.startsWith("image/")) {
        await rollbackUsage(user.id);
        console.error("[image-generate] upstream rejected request", upstream.status, contentType);
        return json({ error: "The image provider could not complete this request. Please try again." }, 502);
      }
      imageBlob = await upstream.blob();
      if (imageBlob.size === 0 || imageBlob.size > 15 * 1024 * 1024) {
        await rollbackUsage(user.id);
        return json({ error: "The image provider returned an empty or oversized image. Please try again." }, 502);
      }
    } catch (error) {
      await rollbackUsage(user.id);
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    return new Response(imageBlob, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
        "Content-Length": String(imageBlob.size),
        "Cache-Control": "no-store",
        "X-AI-Provider": "pollinations",
      },
    });
  } catch (error) {
    console.error("[image-generate] request failed", error);
    return json({
      error: error instanceof Error && error.name === "AbortError"
        ? "Image generation timed out. Please try again."
        : "Image generation failed. Please try again.",
    }, 500);
  }
});
