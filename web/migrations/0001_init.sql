CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT,
  google_sub    TEXT UNIQUE,
  status        TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'blocked')),
  created_at    TEXT NOT NULL,
  approved_at   TEXT
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  renewed_at TEXT NOT NULL
);

CREATE TABLE reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE failed_logins (
  email        TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start TEXT NOT NULL
);

CREATE TABLE extract_usage (
  user_id TEXT NOT NULL,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE categories (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE recipes (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  servings          INTEGER,
  prep_minutes      INTEGER,
  cook_minutes      INTEGER,
  total_minutes     INTEGER,
  ingredient_groups TEXT NOT NULL,
  steps             TEXT NOT NULL,
  notes             TEXT,
  photo             TEXT,
  source_images     TEXT NOT NULL,
  source_url        TEXT,
  source_text       TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE recipe_categories (
  recipe_id   TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, category_id)
);

CREATE INDEX idx_recipes_user ON recipes (user_id);
CREATE INDEX idx_categories_user ON categories (user_id);
CREATE INDEX idx_sessions_user ON sessions (user_id);
