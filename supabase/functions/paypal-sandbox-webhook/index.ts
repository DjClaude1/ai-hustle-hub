import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, paypal-auth-algo, paypal-cert-url, paypal-transmission-id, paypal-transmission-sig, paypal-transmission-time",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: string, status = 200) => new Response(body, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply("Method not allowed", 405);

  try {
    const id = Deno.env.get("PAYPAL_SANDBOX_CLIENT_ID");
    const secret = Deno.env.get("PAYPAL_SANDBOX_CLIENT_SECRET");
    const webhookId = Deno.env.get("PAYPAL_SANDBOX_WEBHOOK_ID");
    if (!id || !secret || !webhookId) return reply("Sandbox webhook configuration incomplete", 503);

    const event = JSON.parse(await req.text());
    const payload = {
      auth_algo: req.headers.get("paypal-auth-algo"),
      cert_url: req.headers.get("paypal-cert-url"),
      transmission_id: req.headers.get("paypal-transmission-id"),
      transmission_sig: req.headers.get("paypal-transmission-sig"),
      transmission_time: req.headers.get("paypal-transmission-time"),
      webhook_id: webhookId,
      webhook_event: event,
    };
    if (Object.values(payload).some((value) => !value)) return reply("Missing PayPal signature headers", 400);

    const auth = await fetch("https://api-m.sandbox.paypal.com/v1/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(id + ":" + secret),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const authData = await auth.json();
    if (!auth.ok || !authData.access_token) return reply("Sandbox OAuth failed", 502);

    const verification = await fetch("https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature", {
      method: "POST",
      headers: { Authorization: "Bearer " + authData.access_token, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const verified = await verification.json();
    if (!verification.ok || verified.verification_status !== "SUCCESS") return reply("Invalid Sandbox webhook signature", 401);
    if (typeof event.id !== "string" || typeof event.event_type !== "string") return reply("Invalid PayPal event payload", 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return reply("Sandbox event storage is not configured", 503);

    const admin = createClient(supabaseUrl, serviceKey);
    const eventTime = typeof event.create_time === "string" && !Number.isNaN(Date.parse(event.create_time))
      ? event.create_time
      : null;
    const { error: storeError } = await admin.from("paypal_sandbox_events").upsert({
      event_id: event.id,
      event_type: event.event_type,
      resource_id: typeof event.resource?.id === "string" ? event.resource.id : null,
      resource_status: typeof event.resource?.status === "string" ? event.resource.status : null,
      event_time: eventTime,
    }, { onConflict: "event_id", ignoreDuplicates: true });

    if (storeError) {
      console.error("Could not store verified Sandbox event", storeError.message);
      return reply("Sandbox event storage failed", 500);
    }
    console.log("Verified and stored PayPal Sandbox event", JSON.stringify({
      id: event.id,
      type: event.event_type,
      resourceId: event.resource?.id,
    }));
    return reply("Sandbox webhook verified and stored");
  } catch (error) {
    console.error("paypal-sandbox-webhook", error);
    return reply("Sandbox webhook processing failed", 500);
  }
});
