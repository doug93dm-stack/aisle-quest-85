import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface AisleMapEntry {
  aisle_number: number;
  item_name: string;
}

/**
 * Resolves an item name to an aisle number using:
 * 1. Direct aisle_map match (exact item name)
 * 2. Brand → category → aisle_map match
 * 3. Keyword → category → aisle_map match
 */
export function useCategoryLookup(aisleMap: AisleMapEntry[] | undefined) {
  const { data: brandCategories } = useQuery({
    queryKey: ["brand-categories"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("brand_categories")
        .select("brand_name, category");
      if (error) throw error;
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: keywordCategories } = useQuery({
    queryKey: ["keyword-categories"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("keyword_categories")
        .select("keyword, category");
      if (error) throw error;
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const findCategoryForItem = (itemName: string): string | null => {
    const normalized = itemName.toLowerCase().trim();

    // 1. Check brand match (longest match first to handle "v energy" vs "v")
    if (brandCategories) {
      const sorted = [...brandCategories].sort(
        (a, b) => b.brand_name.length - a.brand_name.length
      );
      for (const brand of sorted) {
        if (normalized === brand.brand_name || normalized.startsWith(brand.brand_name + " ") || normalized.includes(" " + brand.brand_name)) {
          return brand.category;
        }
      }
    }

    // 2. Check keyword match (longest keyword first)
    if (keywordCategories) {
      const sorted = [...keywordCategories].sort(
        (a, b) => b.keyword.length - a.keyword.length
      );
      for (const kw of sorted) {
        if (normalized.includes(kw.keyword)) {
          return kw.category;
        }
      }
    }

    return null;
  };

  const findAisleByCategory = (category: string): number | null => {
    if (!aisleMap) return null;
    // Look for the category name in aisle_map
    const match = aisleMap.find((a) => a.item_name === category.toLowerCase());
    return match ? match.aisle_number : null;
  };

  /**
   * Smart lookup: direct match → brand category → keyword category
   * Returns aisle number or null
   */
  const smartLookupAisle = (itemName: string): number | null => {
    if (!aisleMap) return null;
    const normalized = itemName.toLowerCase().trim();

    // Direct match first
    const direct = aisleMap.find((a) => a.item_name === normalized);
    if (direct) return direct.aisle_number;

    // Category-based lookup
    const category = findCategoryForItem(itemName);
    if (category) {
      const aisleFromCategory = findAisleByCategory(category);
      if (aisleFromCategory !== null) return aisleFromCategory;
    }

    return null;
  };

  /**
   * Save a brand mapping when user manually assigns an aisle.
   * Extracts the first word as a potential brand if multi-word.
   */
  const learnBrandCategory = async (
    itemName: string,
    category: string
  ) => {
    const normalized = itemName.toLowerCase().trim();
    // Only learn if it's not already known
    const existing = findCategoryForItem(normalized);
    if (existing) return;

    // Save the full item name as a brand mapping
    await supabase
      .from("brand_categories")
      .insert({ brand_name: normalized, category: category.toLowerCase() })
      .select();
  };

  return {
    smartLookupAisle,
    findCategoryForItem,
    findAisleByCategory,
    learnBrandCategory,
    brandCategories,
    keywordCategories,
  };
}
