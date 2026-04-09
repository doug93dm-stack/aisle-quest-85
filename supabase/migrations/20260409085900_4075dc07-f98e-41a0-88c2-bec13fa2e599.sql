
-- Create aisle_map table
CREATE TABLE public.aisle_map (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  item_name TEXT NOT NULL UNIQUE,
  aisle_number INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.aisle_map ENABLE ROW LEVEL SECURITY;

-- Everyone can read the aisle map
CREATE POLICY "Anyone can read aisle map" ON public.aisle_map FOR SELECT USING (true);

-- Anyone can insert into aisle map
CREATE POLICY "Anyone can insert aisle map" ON public.aisle_map FOR INSERT WITH CHECK (true);

-- Seed with common grocery items
INSERT INTO public.aisle_map (item_name, aisle_number) VALUES
  ('milk', 1), ('eggs', 1), ('butter', 1), ('yogurt', 1), ('cheese', 1), ('cream cheese', 1), ('sour cream', 1),
  ('bread', 2), ('tortillas', 2), ('bagels', 2), ('english muffins', 2), ('pita', 2), ('rolls', 2),
  ('apples', 3), ('bananas', 3), ('oranges', 3), ('grapes', 3), ('strawberries', 3), ('blueberries', 3), ('lemons', 3), ('limes', 3), ('avocados', 3),
  ('lettuce', 4), ('tomatoes', 4), ('onions', 4), ('potatoes', 4), ('carrots', 4), ('celery', 4), ('broccoli', 4), ('spinach', 4), ('peppers', 4), ('cucumbers', 4), ('garlic', 4), ('mushrooms', 4),
  ('chicken', 5), ('beef', 5), ('pork', 5), ('ground beef', 5), ('turkey', 5), ('sausage', 5), ('bacon', 5), ('ham', 5),
  ('salmon', 6), ('shrimp', 6), ('tuna', 6), ('tilapia', 6),
  ('rice', 7), ('pasta', 7), ('spaghetti', 7), ('macaroni', 7), ('noodles', 7), ('quinoa', 7), ('oats', 7),
  ('cereal', 8), ('granola', 8), ('pancake mix', 8), ('syrup', 8),
  ('canned tomatoes', 9), ('canned beans', 9), ('soup', 9), ('broth', 9), ('canned corn', 9), ('canned tuna', 9),
  ('chips', 10), ('crackers', 10), ('pretzels', 10), ('popcorn', 10), ('nuts', 10), ('trail mix', 10),
  ('ketchup', 11), ('mustard', 11), ('mayonnaise', 11), ('hot sauce', 11), ('soy sauce', 11), ('olive oil', 11), ('vinegar', 11), ('salad dressing', 11),
  ('salt', 12), ('pepper', 12), ('sugar', 12), ('flour', 12), ('baking soda', 12), ('baking powder', 12), ('vanilla extract', 12), ('cinnamon', 12),
  ('frozen pizza', 13), ('ice cream', 13), ('frozen vegetables', 13), ('frozen fruit', 13), ('frozen waffles', 13),
  ('coffee', 14), ('tea', 14), ('juice', 14), ('soda', 14), ('water', 14), ('sports drinks', 14),
  ('paper towels', 15), ('toilet paper', 15), ('napkins', 15), ('trash bags', 15), ('aluminum foil', 15), ('plastic wrap', 15),
  ('dish soap', 16), ('laundry detergent', 16), ('bleach', 16), ('sponges', 16), ('cleaning spray', 16),
  ('shampoo', 17), ('conditioner', 17), ('soap', 17), ('toothpaste', 17), ('deodorant', 17), ('lotion', 17);
