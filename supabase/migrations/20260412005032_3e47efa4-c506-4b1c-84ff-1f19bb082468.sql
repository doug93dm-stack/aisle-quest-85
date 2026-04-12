
ALTER TABLE public.stores ADD COLUMN published boolean NOT NULL DEFAULT false;

CREATE POLICY "Anyone can update stores published status"
ON public.stores
FOR UPDATE
USING (true)
WITH CHECK (true);
