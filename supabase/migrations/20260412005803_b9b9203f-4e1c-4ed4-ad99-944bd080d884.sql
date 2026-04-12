
CREATE TABLE public.aisle_positions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  aisle_number integer NOT NULL,
  x double precision NOT NULL DEFAULT 0,
  y double precision NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (store_id, aisle_number)
);

ALTER TABLE public.aisle_positions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read aisle positions" ON public.aisle_positions FOR SELECT USING (true);
CREATE POLICY "Anyone can insert aisle positions" ON public.aisle_positions FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update aisle positions" ON public.aisle_positions FOR UPDATE USING (true) WITH CHECK (true);
