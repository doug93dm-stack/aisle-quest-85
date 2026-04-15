ALTER TABLE public.stores DROP CONSTRAINT IF EXISTS stores_name_key;
ALTER TABLE public.stores ADD CONSTRAINT stores_name_suburb_unique UNIQUE (name, suburb);