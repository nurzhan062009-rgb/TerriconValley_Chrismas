CREATE TABLE IF NOT EXISTS tg_links (
  chat_id TEXT NOT NULL,
  code TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (chat_id, code, member_id)
);
