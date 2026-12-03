USE sidequest;

ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE AFTER age;
UPDATE users SET is_admin=TRUE WHERE id=(SELECT id FROM (SELECT MIN(id) AS id FROM users) AS first_account);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value TEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO app_settings (setting_key, setting_value) VALUES
  ('app_name', 'SIDEQUEST'),
  ('registration_enabled', 'true');
