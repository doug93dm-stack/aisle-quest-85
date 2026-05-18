
-- Allow any authenticated user to edit store layouts and mappings
DROP POLICY IF EXISTS "Store owner can insert aisle map" ON public.aisle_map;
DROP POLICY IF EXISTS "Store owner can delete aisle map" ON public.aisle_map;
DROP POLICY IF EXISTS "Store owner can insert aisle positions" ON public.aisle_positions;
DROP POLICY IF EXISTS "Store owner can update aisle positions" ON public.aisle_positions;
DROP POLICY IF EXISTS "Store owner can delete aisle positions" ON public.aisle_positions;

CREATE POLICY "Authenticated can insert aisle map"
ON public.aisle_map FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated can delete aisle map"
ON public.aisle_map FOR DELETE TO authenticated USING (true);

CREATE POLICY "Authenticated can update aisle map"
ON public.aisle_map FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated can insert aisle positions"
ON public.aisle_positions FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated can update aisle positions"
ON public.aisle_positions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated can delete aisle positions"
ON public.aisle_positions FOR DELETE TO authenticated USING (true);
