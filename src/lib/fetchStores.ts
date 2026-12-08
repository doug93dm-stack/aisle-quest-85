import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type StoreRow = Database["public"]["Tables"]["stores"]["Row"];

/**
 * The directory only keeps the major chains (Doug's call, 8 Dec 2026):
 * Woolworths, Coles, Aldi, IGA and Foodworks. The database still holds
 * all 1,456 rows, so this is reversible — remove the filter to bring
 * the independents back.
 *
 * Word-boundary matching matters: a plain substring check for "iga"
 * would also match "Alligator Brand Pasta". Variants like "Woolworths
 * Metro", "Coles Local", "Supa IGA" and "Ritchies IGA" all match as
 * whole words.
 */
const MAJOR_CHAIN = /\b(woolworths|coles|aldi|iga|foodworks)\b/i;

export function isMajorChainStore(name: string): boolean {
  return MAJOR_CHAIN.test(name);
}

/**
 * Fetch every major-chain store row, not just the first page.
 *
 * PostgREST (the API behind Supabase) caps a single response at 1,000
 * rows. The stores table holds 1,456 rows, so a plain
 * `.select(...).order("name")` silently drops every store alphabetically
 * after "Port Melbourne IGA" — including all 281 Woolworths rows — and
 * the directory search can never find them. Page through with .range()
 * until a short page comes back. (The majors alone are 1,041 rows, so
 * the filter does not remove the need to page.)
 *
 * Ordering by name then id keeps the page boundary deterministic:
 * names repeat (many stores share a name), so name alone could let a
 * row slip between pages or appear twice.
 */
const STORE_COLUMNS =
  "id, name, suburb, address, postcode, latitude, longitude, published, created_by, created_at";

const PAGE_SIZE = 1000;

export async function fetchMajorChainStores(): Promise<StoreRow[]> {
  const all: StoreRow[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("stores")
      .select(STORE_COLUMNS)
      .order("name")
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    all.push(...((data ?? []) as StoreRow[]));
    if (!data || data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all.filter((s) => isMajorChainStore(s.name));
}
