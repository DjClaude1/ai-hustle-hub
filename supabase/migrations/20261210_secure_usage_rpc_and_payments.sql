-- Keep usage accounting and payment creation server-side only.
REVOKE ALL ON FUNCTION public.check_and_increment_usage_v2(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_usage_v2(uuid, text, text) TO service_role;

-- Payment rows must only be written by trusted Edge Functions and webhooks.
DROP POLICY IF EXISTS "Users can insert own payments" ON public.payments;
REVOKE INSERT ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.payments TO service_role;
