-- Onboarding: who the user is, their school and interests. Asked once after signing up.
ALTER TABLE users ADD COLUMN onboarded_at INTEGER;

-- Schools: seeded from Hipo's university-domains-list (MIT), plus schools users add themselves
CREATE TABLE schools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,            -- lowercased, single-spaced name for matching and de-duplication
  country TEXT,
  country_code TEXT,
  domain TEXT,
  source TEXT NOT NULL DEFAULT 'dataset',  -- 'dataset' | 'user'
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX schools_unique ON schools(name_key, country_code);
CREATE INDEX schools_country ON schools(country_code, name_key);

CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                -- student | postgraduate | supervisor | researcher | other
  role_other TEXT,
  school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
  programme TEXT,                    -- programme / major, or department for staff
  level TEXT,
  graduation_year INTEGER,
  interests TEXT NOT NULL DEFAULT '[]',   -- JSON array of strings
  stage TEXT,                        -- where they are in their capstone
  goals TEXT NOT NULL DEFAULT '[]',       -- JSON array: what they want help with
  updated_at INTEGER NOT NULL
);
CREATE INDEX user_profiles_school ON user_profiles(school_id);
