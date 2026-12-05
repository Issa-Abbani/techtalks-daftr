-- Daftr: the fixed list of permissions
-- Owners build groups from these. Code checks these exact keys, so add new ones
-- here (in a new migration) rather than letting businesses invent their own.

insert into public.permission (key, description) values
  ('products.view',   'See products and stock levels'),
  ('products.edit',   'Add and edit products and categories'),
  ('products.delete', 'Archive or delete products'),
  ('stock.adjust',    'Record stock in, out, corrections and transfers'),
  ('sales.create',    'Record sales'),
  ('sales.void',      'Void a completed sale'),
  ('reports.view',    'See the dashboard, stock value and sales reports'),
  ('members.manage',  'Invite and remove people, create groups, assign groups'),
  ('settings.manage', 'Change business details, locations and theme')
on conflict (key) do update set description = excluded.description;
