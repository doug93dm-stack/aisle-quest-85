-- Insert the 8 batch 2-3 rows that never landed (paste dropped them). Guarded: safe to re-run.

INSERT INTO public.stores (name, suburb, postcode, address, latitude, longitude, published, created_by)
SELECT v.name, v.suburb, v.postcode, v.address, v.latitude, v.longitude, v.published, v.created_by::uuid
FROM (VALUES

  ($v$Foodworks$v$, NULL, NULL, $v$55 Dinah Parade$v$, -37.7445, 144.866787, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$87 Princes Highway$v$, -38.204131, 146.065569, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$24 Hamilton Street$v$, -37.487571, 144.590542, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$14-18 Dorothy Street$v$, -38.186963, 144.470767, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$259 Myers Street$v$, -38.154812, 144.371705, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$35-41 Theodore Street$v$, -37.734446, 144.805952, false, NULL),
  ($v$Foodworks$v$, NULL, $v$3031$v$, $v$306 Racecourse Road$v$, -37.78798, 144.930474, false, NULL),
  ($v$Foodworks$v$, NULL, NULL, $v$189 Victoria Avenue$v$, -37.847402, 144.949067, false, NULL)
) AS v(name, suburb, postcode, address, latitude, longitude, published, created_by)
WHERE NOT EXISTS (
  SELECT 1 FROM public.stores s
  WHERE s.name = v.name
    AND s.latitude IS NOT DISTINCT FROM v.latitude
    AND s.longitude IS NOT DISTINCT FROM v.longitude
)
ON CONFLICT DO NOTHING;
