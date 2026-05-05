
-- Create families table
CREATE TABLE public.families (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  invite_code TEXT NOT NULL UNIQUE DEFAULT substr(md5(random()::text), 1, 8),
  created_by UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;

-- Create family_members table
CREATE TABLE public.family_members (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(family_id, user_id)
);

ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;

-- Create shopping_items table
CREATE TABLE public.shopping_items (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  aisle INTEGER,
  checked BOOLEAN NOT NULL DEFAULT false,
  added_by UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.shopping_items ENABLE ROW LEVEL SECURITY;

-- Helper function: get user's family_id
CREATE OR REPLACE FUNCTION public.get_user_family_id(p_user_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT family_id FROM public.family_members WHERE user_id = p_user_id LIMIT 1;
$$;

-- RLS: families
CREATE POLICY "Members can view their family"
  ON public.families FOR SELECT
  TO authenticated
  USING (id = public.get_user_family_id(auth.uid()));

CREATE POLICY "Authenticated users can create families"
  ON public.families FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Creator can update family"
  ON public.families FOR UPDATE
  TO authenticated
  USING (auth.uid() = created_by);

-- RLS: family_members
CREATE POLICY "Members can view family members"
  ON public.family_members FOR SELECT
  TO authenticated
  USING (family_id = public.get_user_family_id(auth.uid()));

CREATE POLICY "Users can join families"
  ON public.family_members FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can leave families"
  ON public.family_members FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- RLS: shopping_items
CREATE POLICY "Family members can view items"
  ON public.shopping_items FOR SELECT
  TO authenticated
  USING (family_id = public.get_user_family_id(auth.uid()));

CREATE POLICY "Family members can add items"
  ON public.shopping_items FOR INSERT
  TO authenticated
  WITH CHECK (family_id = public.get_user_family_id(auth.uid()) AND auth.uid() = added_by);

CREATE POLICY "Family members can update items"
  ON public.shopping_items FOR UPDATE
  TO authenticated
  USING (family_id = public.get_user_family_id(auth.uid()));

CREATE POLICY "Family members can delete items"
  ON public.shopping_items FOR DELETE
  TO authenticated
  USING (family_id = public.get_user_family_id(auth.uid()));

-- Enable realtime for shopping_items
ALTER PUBLICATION supabase_realtime ADD TABLE public.shopping_items;
