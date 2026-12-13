-- Save each member's name/email on their family_members row so the
-- Family tab can show who the members are (previously only user_id
-- was stored, so the app could count members but not name them).
-- Rows created before this migration have NULLs; the app backfills a
-- member's own row from their signed-in account next time they open it.
ALTER TABLE public.family_members ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.family_members ADD COLUMN IF NOT EXISTS email TEXT;

-- Allow a member to update their own row (used by the name backfill).
-- SELECT/INSERT/DELETE policies already exist; UPDATE did not.
CREATE POLICY "Users can update own membership"
  ON public.family_members FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
