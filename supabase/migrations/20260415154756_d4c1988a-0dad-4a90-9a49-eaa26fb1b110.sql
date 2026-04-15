
-- Drop the overly permissive SELECT policy
DROP POLICY "Anyone can read verifications" ON public.store_verifications;

-- Users can only read their own verification records
CREATE POLICY "Users can read own verifications"
  ON public.store_verifications FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Security definer function to get store verification count (no user IDs exposed)
CREATE OR REPLACE FUNCTION public.get_store_verification_count(p_store_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*) FROM public.store_verifications WHERE store_id = p_store_id;
$$;

-- Security definer function to get a user's own verification count (for badges)
CREATE OR REPLACE FUNCTION public.get_user_verification_count(p_user_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*) FROM public.store_verifications WHERE user_id = p_user_id;
$$;
