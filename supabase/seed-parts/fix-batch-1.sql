-- Fix 12 batch-1 rows that were inserted with wrong coordinates during the manual rebuild.
-- Deletes the 12 wrong rows by id, then inserts the 12 correct rows. Safe to re-run (guard + ON CONFLICT DO NOTHING).

DELETE FROM public.stores WHERE id = '210845de-d66d-4cae-ab90-ba2238dcb2d6';
DELETE FROM public.stores WHERE id = 'deda11e7-67fa-4fee-b905-05daa8ba2e7f';
DELETE FROM public.stores WHERE id = 'b2fc602c-493e-48a6-987b-0e12b04179be';
DELETE FROM public.stores WHERE id = '9d65f369-7dc2-4bcf-a3b5-682dcccac25f';
DELETE FROM public.stores WHERE id = '1bc98f5c-0e63-45f4-9594-eae29d7e4408';
DELETE FROM public.stores WHERE id = '0636b95d-1fdc-4c15-a4c2-d7cdb11a173f';
DELETE FROM public.stores WHERE id = '7927f31c-7d3a-47f5-95f6-de9f61581bfe';
DELETE FROM public.stores WHERE id = '6fe918bb-6a51-4953-9ddd-e7552ec1ac9c';
DELETE FROM public.stores WHERE id = '99e83e40-f588-4690-8b19-3d2477a651b4';
DELETE FROM public.stores WHERE id = '7a26b8e6-812d-4577-80be-1d32f132c902';
DELETE FROM public.stores WHERE id = 'ecdd6884-544b-4554-83cc-dc39a27c0ea4';
DELETE FROM public.stores WHERE id = '1bf9902c-47c3-4502-94ca-a960ae46571e';

INSERT INTO public.stores (name, suburb, postcode, address, latitude, longitude, published, created_by)
SELECT v.name, v.suburb, v.postcode, v.address, v.latitude, v.longitude, v.published, v.created_by::uuid
FROM (VALUES

  ($v$Cheaper Buy Miles$v$, NULL, NULL, $v$325-327 Racecourse Road$v$, -37.788389, 144.930164, false, NULL),
  ($v$Claremont Supermarket$v$, NULL, NULL, $v$3 - 7 Claremont Street$v$, -37.838311, 144.993572, false, NULL),
  ($v$Coburg International Food Mart$v$, NULL, NULL, $v$393 Sydney Road$v$, -37.744299, 144.965926, false, NULL),
  ($v$Cranbourne Fresh Food Centre$v$, NULL, NULL, NULL, -38.112285, 145.283277, false, NULL),
  ($v$Crown Asian Supermarket$v$, NULL, NULL, NULL, -37.814762, 144.951919, false, NULL),
  ($v$Crown Asian Supermarket$v$, NULL, NULL, NULL, -37.809741, 144.960871, false, NULL),
  ($v$Cường Phát$v$, NULL, NULL, $v$571 Springvale Road$v$, -37.971667, 145.14901, false, NULL),
  ($v$Campbellfield Welcome Mart$v$, $v$Campbellfield$v$, $v$3061$v$, $v$24 Waratah Street$v$, -37.675471, 144.964744, false, NULL),
  ($v$Coburg Pasal$v$, $v$Coburg$v$, $v$3058$v$, $v$57 Waterfield Street$v$, -37.741525, 144.965044, false, NULL),
  ($v$Clay Health and Organics$v$, $v$Collingwood$v$, $v$3066$v$, $v$372-374 Smith Street$v$, -37.797828, 144.984654, false, NULL),
  ($v$Cardamones Food and Wine$v$, $v$Fairfield$v$, $v$3078$v$, $v$143 Station Street$v$, -37.776563, 145.018759, false, NULL),
  ($v$Cheaper Buy Miles$v$, $v$Fitzroy$v$, $v$3065$v$, $v$125 Johnston Street$v$, -37.798272, 144.979108, false, NULL)
) AS v(name, suburb, postcode, address, latitude, longitude, published, created_by)
WHERE NOT EXISTS (
  SELECT 1 FROM public.stores s
  WHERE s.name = v.name
    AND s.latitude IS NOT DISTINCT FROM v.latitude
    AND s.longitude IS NOT DISTINCT FROM v.longitude
)
ON CONFLICT DO NOTHING;
