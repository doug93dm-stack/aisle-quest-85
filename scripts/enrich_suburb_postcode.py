#!/usr/bin/env python3
"""Enrich ShopMap stores with suburb + postcode by point-in-polygon.

Sources (all free, official):
  - Suburbs: Geoscape Administrative Boundaries, Victoria localities
    (publicdata.au mirror of the data.gov.au release, version 2026-08-17).
    Follows the official locality boundaries in the Victorian cadastre.
  - Postcodes: ABS ASGS Edition 3 Postal Areas 2021 (POA), full-resolution
    layer (collection 0, NOT the generalised POA_GEN layer, whose
    simplified polygons leave real gaps), queried for the Victoria bbox
    via the ABS OGC FeatureServer (geo.abs.gov.au).
  - Stores: fresh live-DB export (Supabase REST, paginated) in /tmp.

Validation: computed values are compared against the suburb/postcode
already present in the DB (from the OSM seed). If agreement on either
field is below 95%, the script stops WITHOUT writing SQL.

Output: UPDATE chunk files under supabase/seed-parts/, max 120 rows
each, filling ONLY currently-NULL suburb/postcode values. Each UPDATE
is guarded (AND suburb IS NULL / AND postcode IS NULL) so re-runs are
safe. Matched by live DB id.

Usage:
  python3 enrich_suburb_postcode.py [--out-dir DIR] [--skip-sql]
"""
import argparse
import json
import sys
from pathlib import Path

from shapely.geometry import shape
from shapely.strtree import STRtree
from shapely import Point

WORKSPACE = Path.home() / "workspace" / "shopmap"
LIVE_FILES = [Path("/tmp/sm-live-0.json"), Path("/tmp/sm-live-1.json")]
LOCALITIES = WORKSPACE / "data" / "boundaries" / "vic_localities.geojson"
POSTCODES = WORKSPACE / "data" / "boundaries" / "abs_poa_vic_full.json"
DEFAULT_OUT = WORKSPACE / "aisle-quest-85" / "supabase" / "seed-parts"

AGREEMENT_THRESHOLD = 0.95
CHUNK_SIZE = 120


def esc(value: str) -> str:
    """Escape a string literal for SQL (single quotes doubled)."""
    return "'" + value.replace("'", "''") + "'"


def load_polys(path: Path, name_key: str):
    """Load (value, polygon) pairs from a GeoJSON FeatureCollection."""
    data = json.loads(path.read_text())
    out = []
    for feat in data["features"]:
        geom = feat["geometry"]
        if geom is None:
            continue
        props = feat["properties"]
        value = props.get(name_key)
        if value is None:
            continue
        try:
            poly = shape(geom)
        except Exception:
            continue
        if poly.is_empty:
            continue
        out.append((str(value), poly))
    return out


def build_index(pairs):
    polys = [p for _, p in pairs]
    tree = STRtree(polys)
    return pairs, tree


def lookup(point: Point, pairs, tree):
    """Return the value of the first polygon covering the point, or None.

    Returns (value, ambiguous) where ambiguous is True if more than one
    distinct polygon value covers the point.
    """
    idxs = tree.query(point, predicate="intersects")
    hits = []
    for i in idxs:
        poly = pairs[int(i)][1]
        if poly.covers(point):
            hits.append(pairs[int(i)][0])
    if not hits:
        return None, False
    uniq = sorted(set(hits))
    return uniq[0], len(uniq) > 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default=str(DEFAULT_OUT))
    ap.add_argument("--skip-sql", action="store_true",
                    help="Only validate, do not write SQL files")
    args = ap.parse_args()
    out_dir = Path(args.out_dir)

    live = []
    for f in LIVE_FILES:
        live.extend(json.loads(f.read_text()))
    print(f"live rows: {len(live)}")

    localities = load_polys(LOCALITIES, "locality_name")
    postcodes = load_polys(POSTCODES, "poa_code_2021")
    print(f"locality polygons: {len(localities)}")
    print(f"postcode polygons: {len(postcodes)}")
    loc_pairs, loc_tree = build_index(localities)
    pc_pairs, pc_tree = build_index(postcodes)

    results = []  # one dict per live row
    for row in live:
        lat, lng = row["latitude"], row["longitude"]
        rec = {"id": row["id"], "name": row["name"],
               "suburb_db": row["suburb"], "postcode_db": row["postcode"],
               "suburb_calc": None, "postcode_calc": None,
               "suburb_ambig": False, "postcode_ambig": False,
               "has_coords": lat is not None and lng is not None}
        if rec["has_coords"]:
            pt = Point(lng, lat)
            rec["suburb_calc"], rec["suburb_ambig"] = lookup(pt, loc_pairs, loc_tree)
            rec["postcode_calc"], rec["postcode_ambig"] = lookup(pt, pc_pairs, pc_tree)
        results.append(rec)

    # ---- Validation against existing DB values ----
    sub_total = sub_ok = 0
    sub_mismatch = []
    pc_total = pc_ok = 0
    pc_mismatch = []
    for r in results:
        if r["suburb_db"]:
            sub_total += 1
            if r["suburb_calc"] is not None and \
                    r["suburb_calc"].strip().lower() == r["suburb_db"].strip().lower():
                sub_ok += 1
            else:
                sub_mismatch.append(r)
        if r["postcode_db"]:
            pc_total += 1
            if r["postcode_calc"] is not None and \
                    r["postcode_calc"].strip() == str(r["postcode_db"]).strip():
                pc_ok += 1
            else:
                pc_mismatch.append(r)
    sub_rate = sub_ok / sub_total if sub_total else 1.0
    pc_rate = pc_ok / pc_total if pc_total else 1.0
    print(f"suburb validation: {sub_ok}/{sub_total} agree = {sub_rate:.1%}")
    print(f"postcode validation: {pc_ok}/{pc_total} agree = {pc_rate:.1%}")

    validation = {
        "suburb_agree": sub_ok, "suburb_total": sub_total,
        "suburb_rate": sub_rate,
        "postcode_agree": pc_ok, "postcode_total": pc_total,
        "postcode_rate": pc_rate,
        "suburb_mismatches": [
            {"id": r["id"], "name": r["name"], "db": r["suburb_db"],
             "calc": r["suburb_calc"]} for r in sub_mismatch],
        "postcode_mismatches": [
            {"id": r["id"], "name": r["name"], "db": r["postcode_db"],
             "calc": r["postcode_calc"]} for r in pc_mismatch],
    }
    (WORKSPACE / "data" / "boundaries" / "enrich-validation.json").write_text(
        json.dumps(validation, indent=2))
    if sub_mismatch:
        print("suburb mismatches (db -> calc):")
        for r in sub_mismatch[:20]:
            print(f"  {r['name']} | {r['suburb_db']} -> {r['suburb_calc']}")
    if pc_mismatch:
        print("postcode mismatches (db -> calc):")
        for r in pc_mismatch[:20]:
            print(f"  {r['name']} | {r['postcode_db']} -> {r['postcode_calc']}")

    if sub_rate < AGREEMENT_THRESHOLD or pc_rate < AGREEMENT_THRESHOLD:
        print(f"STOP: agreement below {AGREEMENT_THRESHOLD:.0%} on at least one "
              "field — no SQL generated.")
        return 1

    if args.skip_sql:
        print("--skip-sql: no SQL written.")
        return 0

    # ---- Generate UPDATE chunks for NULL values only ----
    updates = []  # (id, set_clause, guard_clause)
    unresolved = []
    still_missing_suburb = []
    still_missing_postcode = []
    for r in results:
        if not r["has_coords"]:
            unresolved.append((r, "no coordinates (legacy row)"))
            if not r["suburb_db"]:
                still_missing_suburb.append(r)
            if not r["postcode_db"]:
                still_missing_postcode.append(r)
            continue
        sets, guards = [], []
        if not r["suburb_db"] and r["suburb_calc"]:
            sets.append(f"suburb = {esc(r['suburb_calc'])}")
            guards.append("suburb IS NULL")
        if not r["postcode_db"] and r["postcode_calc"]:
            sets.append(f"postcode = {esc(str(r['postcode_calc']))}")
            guards.append("postcode IS NULL")
        if sets:
            updates.append((r["id"], ", ".join(sets), " AND ".join(guards)))
        else:
            missing = []
            if not r["suburb_db"] and not r["suburb_calc"]:
                missing.append("suburb")
            if not r["postcode_db"] and not r["postcode_calc"]:
                missing.append("postcode")
            if missing:
                unresolved.append((r, "outside all polygons: " + ",".join(missing)))
        # Track fields that stay NULL even after this run's updates.
        if not r["suburb_db"] and not r["suburb_calc"]:
            still_missing_suburb.append(r)
        if not r["postcode_db"] and not r["postcode_calc"]:
            still_missing_postcode.append(r)

    print(f"rows to update: {len(updates)}")
    print(f"rows unresolved: {len(unresolved)}")
    for r, why in unresolved:
        print(f"  UNRESOLVED {r['name']} ({r['id'][:8]}): {why}")

    out_dir.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(0, len(updates), CHUNK_SIZE):
        chunk = updates[i:i + CHUNK_SIZE]
        n = i // CHUNK_SIZE + 1
        fname = f"enrich-suburb-postcode-{n}.sql"
        lines = [
            "-- ShopMap store enrichment: fill NULL suburb/postcode by",
            "-- point-in-polygon (Geoscape VIC localities 2026-08-17; ABS POA 2021).",
            "-- Fills ONLY currently-NULL values; existing OSM values untouched.",
            "-- Guarded so re-runs insert nothing. Apply in file order.",
            f"-- Rows in this file: {len(chunk)}",
            "",
        ]
        for row_id, sets, guards in chunk:
            lines.append(
                f"UPDATE public.stores SET {sets} "
                f"WHERE id = '{row_id}'::uuid AND {guards};")
        (out_dir / fname).write_text("\n".join(lines) + "\n")
        files.append((fname, len(chunk)))
        print(f"wrote {fname}: {len(chunk)} rows")

    report = {
        "live_rows": len(live),
        "suburb_before": sum(1 for r in results if r["suburb_db"]),
        "postcode_before": sum(1 for r in results if r["postcode_db"]),
        "suburb_after": sum(1 for r in results
                             if r["suburb_db"] or r["suburb_calc"]),
        "postcode_after": sum(1 for r in results
                              if r["postcode_db"] or r["postcode_calc"]),
        "rows_updated": len(updates),
        "unresolved": [{"id": r["id"], "name": r["name"], "why": w}
                       for r, w in unresolved],
        "still_missing_suburb": [
            {"id": r["id"], "name": r["name"],
             "address": next((x["address"] for x in live if x["id"] == r["id"]), None)}
            for r in still_missing_suburb],
        "still_missing_postcode": [
            {"id": r["id"], "name": r["name"],
             "address": next((x["address"] for x in live if x["id"] == r["id"]), None)}
            for r in still_missing_postcode],
        "files": files,
        "ambiguous_suburb": sum(1 for r in results if r["suburb_ambig"]),
        "ambiguous_postcode": sum(1 for r in results if r["postcode_ambig"]),
    }
    (WORKSPACE / "data" / "boundaries" / "enrich-report.json").write_text(
        json.dumps(report, indent=2))
    print(f"suburb coverage: {report['suburb_before']} -> {report['suburb_after']} "
          f"of {len(live)}")
    print(f"postcode coverage: {report['postcode_before']} -> "
          f"{report['postcode_after']} of {len(live)}")
    print(f"ambiguous points (multiple polygons): suburb "
          f"{report['ambiguous_suburb']}, postcode {report['ambiguous_postcode']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
