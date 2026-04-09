
-- Create stores table
CREATE TABLE public.stores (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read stores" ON public.stores FOR SELECT USING (true);
CREATE POLICY "Anyone can insert stores" ON public.stores FOR INSERT WITH CHECK (true);

-- Seed stores
INSERT INTO public.stores (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'Aldi'),
  ('a0000000-0000-0000-0000-000000000002', 'Coles'),
  ('a0000000-0000-0000-0000-000000000003', 'Woolworths');

-- Add store_id to aisle_map (nullable first to handle existing rows)
ALTER TABLE public.aisle_map ADD COLUMN store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;

-- Drop the old unique constraint on item_name
ALTER TABLE public.aisle_map DROP CONSTRAINT aisle_map_item_name_key;

-- Assign existing rows to Aldi
UPDATE public.aisle_map SET store_id = 'a0000000-0000-0000-0000-000000000001';

-- Duplicate for Coles
INSERT INTO public.aisle_map (item_name, aisle_number, store_id)
SELECT item_name, aisle_number, 'a0000000-0000-0000-0000-000000000002' FROM public.aisle_map WHERE store_id = 'a0000000-0000-0000-0000-000000000001';

-- Duplicate for Woolworths
INSERT INTO public.aisle_map (item_name, aisle_number, store_id)
SELECT item_name, aisle_number, 'a0000000-0000-0000-0000-000000000003' FROM public.aisle_map WHERE store_id = 'a0000000-0000-0000-0000-000000000001';

-- Now make store_id NOT NULL
ALTER TABLE public.aisle_map ALTER COLUMN store_id SET NOT NULL;

-- Add unique constraint per store+item
ALTER TABLE public.aisle_map ADD CONSTRAINT aisle_map_store_item_unique UNIQUE (store_id, item_name);
