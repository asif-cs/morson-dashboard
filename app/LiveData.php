<?php
// File: app/LiveData.php
// Description: The APIs that feed the ticker, charts and key figures. The server fetches and stores
// each response; screens only ever receive the finished values, never an address, key or raw data.
// Kept out of the deck, so keys do not end up in backup files.

class LiveData {
    private const PALETTE = ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];
    private const RETRY_SECONDS = 300;
    private const TICKER_KEEP_SECONDS = 86400;  // old headlines leave the ticker when the API stays down
    private const MAX_REFRESH_SECONDS = 10;     // per request; the next poll carries on

    private $pdo;
    private $decoded = [];

    public function __construct() {
        $this->pdo = Database::getInstance()->getConnection();
    }

    // --- Sources ---

    /** For signed-in pages. Says whether a key is stored, never what it is. */
    public function all() {
        return array_map([$this, 'describe'], $this->pdo->query('SELECT * FROM data_sources ORDER BY name COLLATE NOCASE')->fetchAll());
    }

    private function describe(array $row) {
        $config = json_decode($row['config'], true);
        return ['id' => $row['id'], 'name' => $row['name'], 'url' => $config['url'], 'header' => $config['header'], 'hasKey' => $config['key'] !== '',
            'minutes' => $config['minutes'], 'fetchedAt' => (int)$row['fetched_at'], 'error' => $row['error']];
    }

    private function row($id) {
        $stmt = $this->pdo->prepare('SELECT * FROM data_sources WHERE id = ?');
        $stmt->execute([is_string($id) ? $id : '']);
        return $stmt->fetch() ?: null;
    }

    /** Add or change a source. Only one that answers is stored. */
    public function save(array $input) {
        $id = is_string($input['id'] ?? null) && $input['id'] !== '' ? $input['id'] : null;
        $row = $id ? $this->row($id) : null;
        if ($id && !$row) throw new UserError('That API was removed.', 404);

        $config = JsonApi::request($input, $row ? json_decode($row['config'], true) : null);
        $config['minutes'] = max(1, min(1440, (int)($input['minutes'] ?? 15)));
        $name = mb_substr(trim(is_scalar($input['name'] ?? null) ? (string)$input['name'] : ''), 0, 80) ?: parse_url($config['url'], PHP_URL_HOST);
        $data = JsonApi::get($config);

        $id ??= 'src_' . bin2hex(random_bytes(6));
        $this->pdo->prepare('INSERT INTO data_sources (id, name, config) VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config')->execute([$id, $name, self::encode($config)]);
        $this->store($id, self::encode($config), $data);
        return $this->describe($this->row($id));
    }

    public function remove($id) {
        $this->pdo->prepare('DELETE FROM data_sources WHERE id = ?')->execute([$id]);
    }

    public function removeAll() {
        $this->pdo->exec('DELETE FROM data_sources');
    }

    /** What can be picked from a source, for the editor. */
    public function inspect($id) {
        if (!$this->row($id)) throw new UserError('That API was removed.', 404);
        $this->refreshDue([$id]);
        $data = $this->data($id) ?? [];
        return ['source' => $this->describe($this->row($id)), 'tables' => JsonApi::tables($data), 'fields' => JsonApi::fields($data)];
    }

    // --- Refreshing ---

    /** However many screens ask at once, each source is fetched by one of them. */
    public function refreshDue(array $ids) {
        $started = time();
        $claim = $this->pdo->prepare('UPDATE data_sources SET next_at = ? WHERE id = ? AND next_at <= ?');
        foreach ($ids as $id) {
            if (time() - $started > self::MAX_REFRESH_SECONDS) return;
            $row = $this->row($id);
            if (!$row || $row['next_at'] > time()) continue;
            $config = json_decode($row['config'], true);
            $claim->execute([time() + min(self::RETRY_SECONDS, $config['minutes'] * 60), $id, time()]);
            if (!$claim->rowCount()) continue;
            try {
                $this->store($id, $row['config'], JsonApi::get($config));
            } catch (UserError $e) {
                $this->pdo->prepare('UPDATE data_sources SET error = ? WHERE id = ? AND config = ?')->execute([$e->getMessage(), $id, $row['config']]);
            }
        }
    }

    /** Matching on the config drops an answer that arrives after the source was edited. */
    private function store($id, $config, array $data) {
        $payload = self::encode($data);
        $minutes = json_decode($config, true)['minutes'];
        $this->pdo->prepare('UPDATE data_sources SET payload = ?, payload_hash = ?, fetched_at = ?, next_at = ?, error = NULL WHERE id = ? AND config = ?')
            ->execute([$payload, sha1($payload), time(), time() + $minutes * 60, $id, $config]);
        unset($this->decoded[$id]);
    }

    private function data($id) {
        if (!is_string($id)) return null;
        if (!array_key_exists($id, $this->decoded)) {
            $row = $this->row($id);
            $this->decoded[$id] = $row ? json_decode((string)$row['payload'], true) : null;
        }
        return $this->decoded[$id];
    }

    /** Ids of the sources a set of slides and the ticker depend on. */
    public static function used(array $slides, array $ticker) {
        $ids = !empty($ticker['enabled']) && isset($ticker['live']) ? [$ticker['live']['source']] : [];
        foreach ($slides as $slide) {
            foreach ($slide['elements'] as $el) if (isset($el['live'])) $ids[] = $el['live']['source'];
        }
        return array_values(array_unique($ids));
    }

    /** Changes whenever something these sources put on screen could change. */
    public function stamp(array $ids) {
        return implode(',', array_map(function ($id) {
            $row = $this->row($id);
            return $row ? $row['payload_hash'] . ($this->tickerExpired($row) ? '-old' : '') : '';
        }, $ids));
    }

    // --- Filling in values ---

    /** Items for the ticker, as plain text. */
    public function ticker(array $live) {
        $row = $this->row($live['source']);
        $data = $this->data($live['source']);
        if (!$data || $this->tickerExpired($row)) return [];
        [$rows] = JsonApi::rows($data, $live['path']);
        $items = [];
        foreach ($rows as $entry) {
            if (count($items) >= $live['limit']) break;
            $item = JsonApi::format($live['template'], $entry, $data);
            if ($item !== '') $items[] = $item;
        }
        return $items;
    }

    public function previewTicker(array $live) {
        $this->refreshDue([$live['source']]);
        if (!$row = $this->row($live['source'])) throw new UserError('That API was removed.', 404);
        if (!$data = $this->data($live['source'])) throw new UserError($row['error'] ?: 'The API sent an empty answer.');
        [$rows, $path] = JsonApi::rows($data, $live['path']);
        return ['items' => $this->ticker($live), 'found' => count($rows), 'path' => $path, 'fields' => $rows ? JsonApi::itemFields($rows[0], $data) : []];
    }

    private function tickerExpired(array $row) {
        return time() - $row['fetched_at'] > self::TICKER_KEEP_SECONDS + json_decode($row['config'], true)['minutes'] * 60;
    }

    public function fillSlides(array $slides) {
        foreach ($slides as &$slide) {
            foreach ($slide['elements'] as &$el) if (isset($el['live'])) $el = $this->fill($el);
            unset($el);
        }
        return $slides;
    }

    /** Replace an element's own numbers with live ones. Whatever cannot be found keeps its last known value. */
    public function fill(array $el) {
        $live = $el['live'];
        $data = $this->data($live['source']);
        if (!$data) return $el;

        if ($el['type'] === 'metric') {
            foreach (['value', 'delta'] as $key) {
                $text = $live[$key] === '' ? '' : JsonApi::format($live[$key], $data, $data);
                if ($text === '') continue;
                // The arrow and its colour depend on the sign, which APIs leave out for increases.
                if ($key === 'delta' && preg_match('/^\d/', $text) && preg_match('/[1-9]/', $text)) $text = "+$text";
                $el[$key] = $text;
            }
        }
        if ($el['type'] === 'chart') {
            $rows = JsonApi::table($data, $live['path']);
            $rows = $live['take'] === 'last' ? array_slice($rows, -$live['limit']) : array_slice($rows, 0, $live['limit']);
            if ($live['reverse']) $rows = array_reverse($rows);
            if (!$rows || !$live['series']) return $el;

            $old = $el['chartData']['datasets'] ?? [];
            $sets = [];
            foreach ($live['series'] as $i => $series) {
                $values = array_map(fn($row) => JsonApi::number($row[$series['field']] ?? null), $rows);
                if (!array_filter($values, fn($v) => $v !== null)) return $el; // the field is gone
                // A new series gets a colour that no other one has.
                $used = array_map(fn($set) => strtolower((string)(is_array($set['backgroundColor'] ?? null) ? $set['backgroundColor'][0] ?? '' : $set['backgroundColor'] ?? '')), array_merge($old, $sets));
                $color = array_values(array_diff(self::PALETTE, $used))[0] ?? self::PALETTE[$i % 8];
                $set = ['label' => $series['name'], 'data' => $values] + (is_array($old[$i] ?? null) ? $old[$i] : ['backgroundColor' => $color, 'borderColor' => $color]);
                foreach (['backgroundColor', 'borderColor'] as $key) {
                    // One colour per slice: give new slices one of their own.
                    if (!is_array($set[$key] ?? null)) continue;
                    for ($n = count($set[$key]); $n < count($rows); $n++) $set[$key][] = self::PALETTE[$n % 8];
                }
                $sets[] = $set;
            }
            $el['chartData'] = ['labels' => array_map(fn($row) => JsonApi::text($row[$live['label']] ?? ''), $rows), 'datasets' => $sets];
        }
        return $el;
    }

    private static function encode($value) {
        return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
    }
}
