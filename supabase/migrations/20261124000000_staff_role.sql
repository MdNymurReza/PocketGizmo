-- Shop helpers who can use the counter (POS) but nothing else in admin.
alter type user_role add value if not exists 'staff';
