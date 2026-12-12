-- Il salvataggio dei voti usa un upsert (INSERT ... ON CONFLICT DO UPDATE), che riscrive anche user_id:
-- serve il permesso di UPDATE su quella colonna. La policy impedisce comunque di toccare i voti altrui.
GRANT UPDATE(user_id) ON skills TO authenticated;
