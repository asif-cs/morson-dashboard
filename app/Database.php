<?php
// File: app/Database.php
// Description: SQLite connection, schema and migrations.

class Database {
    private static $instance = null;
    private $pdo;

    private function __construct() {
        if (!is_dir(MORSON_DATA_DIR)) mkdir(MORSON_DATA_DIR, 0750, true);

        $this->pdo = new PDO('sqlite:' . MORSON_DATA_DIR . '/slides.db');
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $this->pdo->exec('PRAGMA busy_timeout = 5000');
        $this->pdo->exec('PRAGMA journal_mode = WAL');
        $this->migrate();
    }

    public static function getInstance() {
        return self::$instance ??= new Database();
    }

    public function getConnection() {
        return $this->pdo;
    }

    /**
     * Run a unit of work atomically. Takes the write lock up front, so a
     * read-then-write (such as a revision check) cannot race another request.
     */
    public function transaction(callable $work) {
        $this->pdo->exec('BEGIN IMMEDIATE');
        try {
            $result = $work($this->pdo);
            $this->pdo->exec('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $this->pdo->exec('ROLLBACK');
            throw $e;
        }
    }

    /** Deck-wide counter. Screens poll it to learn that something changed. */
    public function revision() {
        return (int)$this->pdo->query("SELECT value FROM settings WHERE key = 'revision'")->fetchColumn();
    }

    public function bumpRevision() {
        $this->pdo->exec("INSERT INTO settings (key, value) VALUES ('revision', '1')
            ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1");
    }

    private function migrate() {
        $version = (int)$this->pdo->query('PRAGMA user_version')->fetchColumn();
        if ($version >= 2) return;

        $this->transaction(function ($pdo) {
            $pdo->exec('CREATE TABLE IF NOT EXISTS slides (id TEXT PRIMARY KEY, display_order INTEGER, data TEXT NOT NULL)');
            $pdo->exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

            // Another request may have finished this step while we waited for the lock.
            $columns = array_column($pdo->query('PRAGMA table_info(slides)')->fetchAll(), 'name');
            if (!in_array('rev', $columns)) $pdo->exec('ALTER TABLE slides ADD COLUMN rev INTEGER NOT NULL DEFAULT 1');
            if (!in_array('deleted_at', $columns)) $pdo->exec('ALTER TABLE slides ADD COLUMN deleted_at INTEGER');

            $pdo->exec('CREATE TABLE IF NOT EXISTS snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, reason TEXT NOT NULL, payload TEXT NOT NULL)');
            $pdo->exec('CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL)');
            $pdo->exec("CREATE TABLE IF NOT EXISTS data_sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL,
                payload TEXT, payload_hash TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT)");
            $pdo->exec('PRAGMA user_version = 2');
        });
    }
}
