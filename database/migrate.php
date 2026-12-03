<?php
declare(strict_types=1);
$config = require dirname(__DIR__) . '/config/config.php';
$admin = new PDO(
    "mysql:host={$config['db']['host']};port={$config['db']['port']};charset=utf8mb4",
    $config['db']['user'],
    $config['db']['pass'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
$admin->exec("CREATE DATABASE IF NOT EXISTS {$config['db']['name']} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$tableExists = $admin->prepare(
    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name='users'"
);
$tableExists->execute([$config['db']['name']]);
if ((int) $tableExists->fetchColumn() === 0) {
    $sql = file_get_contents(__DIR__ . '/migrations/001_initial.sql');
    foreach (array_filter(array_map('trim', preg_split('/;(?:\r?\n|$)/', $sql))) as $statement) {
        $admin->exec($statement);
    }
}

$admin->exec("USE {$config['db']['name']}");
$columnExists = $admin->prepare(
    "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=? AND table_name='users' AND column_name='is_admin'"
);
$columnExists->execute([$config['db']['name']]);
if ((int) $columnExists->fetchColumn() === 0) {
    $admin->exec('ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE AFTER age');
}
if (!$admin->query("SHOW TABLES LIKE 'app_settings'")->fetchColumn()) {
    $admin->exec("CREATE TABLE app_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_value TEXT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    $admin->exec("INSERT IGNORE INTO app_settings (setting_key, setting_value) VALUES ('app_name','SIDEQUEST'),('registration_enabled','true')");
}
$admin->exec('UPDATE users SET is_admin=TRUE WHERE id=(SELECT id FROM (SELECT MIN(id) AS id FROM users) AS first_account)');
echo "Sidequest database migrated successfully.\n";
