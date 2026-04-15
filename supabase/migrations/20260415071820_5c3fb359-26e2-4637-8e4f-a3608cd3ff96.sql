CREATE POLICY "Store owner can delete aisle map"
ON public.aisle_map
FOR DELETE
TO authenticated
USING (EXISTS (
  SELECT 1 FROM stores
  WHERE stores.id = aisle_map.store_id
  AND stores.created_by = auth.uid()
));

CREATE POLICY "Store owner can delete aisle positions"
ON public.aisle_positions
FOR DELETE
TO authenticated
USING (EXISTS (
  SELECT 1 FROM stores
  WHERE stores.id = aisle_positions.store_id
  AND stores.created_by = auth.uid()
));