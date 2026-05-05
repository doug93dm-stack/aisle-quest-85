
-- Drop the restrictive select policy and replace with one that allows authenticated users to read families
-- (the invite_code lookup needs this; family data is not sensitive)
DROP POLICY "Members can view their family" ON public.families;

CREATE POLICY "Authenticated can view families"
  ON public.families FOR SELECT
  TO authenticated
  USING (true);
