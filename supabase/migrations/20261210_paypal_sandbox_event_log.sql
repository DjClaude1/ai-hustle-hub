-- Store verified PayPal Sandbox webhook metadata only.
-- This table is deliberately separate from live payments and user entitlements.
CREATE TABLE IF NOT EXISTS public.paypal_sandbox_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  resource_id text,
  resource_status text,
  event_time timestamptz,
  received_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.paypal_sandbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.paypal_sandbox_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.paypal_sandbox_events TO service_role;
