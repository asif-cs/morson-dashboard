<?php
// File: app/Config.php
// Description: Deck-wide settings ("meta"), stored as one row in the SQLite 'settings' table.

class Config {
    private $db;

    public function __construct() {
        $this->db = Database::getInstance();
    }

    public function load() {
        $json = $this->db->getConnection()->query("SELECT value FROM settings WHERE key = 'app_meta'")->fetchColumn();
        $meta = $json ? json_decode($json, true) : null;
        return Sanitizer::meta(is_array($meta) ? $meta : [], self::defaults());
    }

    /** Merge a partial change into the stored settings. Call inside a transaction. */
    public function patch(array $changes) {
        $current = $this->load();
        if (isset($changes['ticker']) && is_array($changes['ticker'])) {
            $changes['ticker'] = array_merge($current['ticker'], $changes['ticker']);
        }
        return $this->replace(array_merge($current, $changes));
    }

    public function replace(array $meta) {
        $meta = Sanitizer::meta($meta, self::defaults());
        $meta['lastModified'] = date('c');
        $stmt = $this->db->getConnection()->prepare(
            "INSERT INTO settings (key, value) VALUES ('app_meta', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
        $stmt->execute([json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)]);
        $this->db->bumpRevision();
        return $meta;
    }

    public static function defaults() {
        return [
            'dashboardName' => 'Morson Dashboard',
            'appName' => 'Morson Dashboard',
            'lastModified' => date('c'),
            'defaultDuration' => 10,
            'accentColor' => '#2563eb',
            'transition' => 'fade',
            'ticker' => [
                'enabled' => false,
                'type' => 'static',
                'content' => [],
                'speed' => 30,
                'backgroundColor' => '#000000',
                'textColor' => '#ffffff',
            ],
            'appLogo' => '',
            'screens' => [],
            'autoSave' => true,
        ];
    }
}
