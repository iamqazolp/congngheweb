-- Migration 0004: System Admin role & account suspension

ALTER TABLE users ADD COLUMN system_role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN is_suspended INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_users_system_role ON users(system_role);
CREATE INDEX IF NOT EXISTS idx_users_suspended ON users(is_suspended);
