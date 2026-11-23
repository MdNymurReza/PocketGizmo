-- Stock movements from counter (POS) sales. Kept in its own migration: new enum values
-- can't be used in the same transaction that adds them.
alter type inventory_reason add value if not exists 'pos_sale';
alter type inventory_reason add value if not exists 'pos_void';
