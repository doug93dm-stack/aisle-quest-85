
-- Add created_by to stores
ALTER TABLE public.stores ADD COLUMN created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Drop old overly-permissive update policies
DROP POLICY IF EXISTS "Anyone can update stores published status" ON public.stores;
DROP POLICY IF EXISTS "Anyone can insert stores" ON public.stores;
DROP POLICY IF EXISTS "Anyone can update aisle positions" ON public.aisle_positions;
DROP POLICY IF EXISTS "Anyone can insert aisle positions" ON public.aisle_positions;
DROP POLICY IF EXISTS "Anyone can insert aisle map" ON public.aisle_map;

-- Stores: only authenticated users can create, only owner can update
CREATE POLICY "Authenticated users can insert stores"
ON public.stores FOR INSERT TO authenticated
WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Owner can update their store"
ON public.stores FOR UPDATE TO authenticated
USING (auth.uid() = created_by)
WITH CHECK (auth.uid() = created_by);

-- Aisle positions: only store owner can insert/update
CREATE POLICY "Store owner can insert aisle positions"
ON public.aisle_positions FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.stores WHERE id = store_id AND created_by = auth.uid())
);

CREATE POLICY "Store owner can update aisle positions"
ON public.aisle_positions FOR UPDATE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.stores WHERE id = store_id AND created_by = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.stores WHERE id = store_id AND created_by = auth.uid())
);

-- Aisle map: only store owner can insert
CREATE POLICY "Store owner can insert aisle map"
ON public.aisle_map FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.stores WHERE id = store_id AND created_by = auth.uid())
);
