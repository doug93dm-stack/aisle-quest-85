
-- Brand-to-category mapping (crowdsourced)
CREATE TABLE public.brand_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  brand_name text NOT NULL,
  category text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT brand_categories_brand_name_key UNIQUE (brand_name)
);

ALTER TABLE public.brand_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read brand categories"
  ON public.brand_categories FOR SELECT TO public USING (true);

CREATE POLICY "Authenticated users can insert brand categories"
  ON public.brand_categories FOR INSERT TO authenticated
  WITH CHECK (true);

-- Keyword-to-category mapping
CREATE TABLE public.keyword_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  keyword text NOT NULL,
  category text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT keyword_categories_keyword_key UNIQUE (keyword)
);

ALTER TABLE public.keyword_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read keyword categories"
  ON public.keyword_categories FOR SELECT TO public USING (true);

CREATE POLICY "Authenticated users can insert keyword categories"
  ON public.keyword_categories FOR INSERT TO authenticated
  WITH CHECK (true);

-- Indexes for fast lookups
CREATE INDEX idx_brand_categories_brand_name ON public.brand_categories (brand_name);
CREATE INDEX idx_keyword_categories_keyword ON public.keyword_categories (keyword);
