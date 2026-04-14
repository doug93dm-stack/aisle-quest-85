
-- Table to track "This Map is Accurate" votes
CREATE TABLE public.store_verifications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, store_id)
);

ALTER TABLE public.store_verifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read verifications"
ON public.store_verifications FOR SELECT TO authenticated
USING (true);

CREATE POLICY "Users can insert verifications"
ON public.store_verifications FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND NOT EXISTS (SELECT 1 FROM public.stores WHERE id = store_id AND created_by = auth.uid())
);
