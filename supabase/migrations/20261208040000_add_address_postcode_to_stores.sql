-- ShopMap / Aisle Navigator: add address and postcode to public.stores.
--
-- Why: the real Victorian store directory seed
-- (20261208043000_seed_vic_supermarkets.sql, source: OpenStreetMap via the
-- Geofabrik Victoria extract, 8 Dec 2026) carries a street address and a
-- postcode for many stores, and the store search UI already selects and
-- displays them (see src/components/StoreSearch.tsx and
-- src/integrations/supabase/types.ts, which were updated ahead of this
-- migration: `address text` and `postcode text`, both nullable).
--
-- Verified against the migration history before writing this file:
--   * latitude / longitude already exist on public.stores
--     (20260430025302_932e79b0-dd92-429b-b26f-40fb6bfb592b.sql,
--     double precision, nullable).
--   * address / postcode do NOT exist yet in any migration.
--   * The existing UNIQUE(name, suburb) constraint
--     (20260415065832_f930d320-eb0b-41b7-97ea-3c31a49ae22c.sql) is left
--     untouched. Consequence, already handled in the seed: the DB cannot
--     hold two stores of the same chain in the same suburb, so 6 genuinely
--     separate stores were left out of the seed (a second Coles in
--     Croydon/Mildura/Ringwood and a second Woolworths in Ferntree
--     Gully/Preston/Wendouree). Relaxing that constraint is a separate
--     decision, not part of this migration.
--   * No RLS policy is changed: community editing stays as Doug chose it.
--
-- Safe to re-run: ADD COLUMN IF NOT EXISTS. No default is set, so no
-- existing row is touched and no table rewrite happens.

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS postcode text;
