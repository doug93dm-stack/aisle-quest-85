-- ShopMap / Aisle Navigator: relax the UNIQUE(name, suburb) constraint on
-- public.stores so the directory can hold two stores of the same chain in
-- the same suburb when they are genuinely separate locations.
--
-- Background: migration 20260415065832 added
--   ALTER TABLE public.stores ADD CONSTRAINT stores_name_suburb_unique UNIQUE (name, suburb);
-- That blocks the seed from including a second Coles in Croydon, Mildura
-- and Ringwood, and a second Woolworths in Ferntree Gully, Preston and
-- Wendouree (0.8-3 km apart from the existing same-name store in each
-- suburb). Owner approved relaxing it on 8 Dec 2026.
--
-- Replacement: UNIQUE (name, latitude, longitude). Same name at the same
-- coordinates is still a duplicate; same name at different coordinates is
-- a genuinely separate store.
--
-- Safety, checked before writing this file:
--   * The 10 existing rows all have NULL latitude/longitude, so no two of
--     them can violate the new constraint: Postgres treats NULLs as
--     distinct in a unique index, so (name, NULL, NULL) never conflicts
--     with another (name, NULL, NULL).
--   * The seed (20261208043000_seed_vic_supermarkets.sql, 1,446 rows) has
--     0 duplicate (name, latitude, longitude) pairs, so adding the
--     constraint cannot fail on seed data.
--   * The seed's guard (WHERE NOT EXISTS on (name, latitude, longitude)
--     plus bare ON CONFLICT DO NOTHING) works unchanged with the new
--     constraint: ON CONFLICT DO NOTHING without an explicit target
--     applies to whichever unique index is violated.
--   * Must run AFTER 20261208040000 (schema: address/postcode columns)
--     and BEFORE 20261208043000 (seed) -- this file's timestamp
--     20261208041500 sorts between them.
--   * No RLS policy is changed: community editing stays as Doug chose it.
--
-- Safe to re-run: both steps are guarded by IF EXISTS / IF NOT EXISTS
-- checks inside a DO block.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'stores_name_suburb_unique'
      AND conrelid = 'public.stores'::regclass
  ) THEN
    ALTER TABLE public.stores DROP CONSTRAINT stores_name_suburb_unique;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'stores_name_lat_lng_unique'
      AND conrelid = 'public.stores'::regclass
  ) THEN
    ALTER TABLE public.stores ADD CONSTRAINT stores_name_lat_lng_unique UNIQUE (name, latitude, longitude);
  END IF;
END $$;
