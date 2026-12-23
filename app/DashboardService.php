<?php
// File: app/DashboardService.php
// Description: Business rules for the deck: slides, settings, undoable deletes and restore points.

class DashboardService {
    private const TRASH_DAYS = 30;
    private const MAX_SNAPSHOTS = 20;

    private $db;
    private $config;
    private $slides;

    public function __construct() {
        $this->db = Database::getInstance();
        $this->config = new Config();
        $this->slides = new SlideRepository();
        $this->migrateJsonToSqlite();
    }

    /** One-time import of the original dashboard_config.json. */
    private function migrateJsonToSqlite() {
        $path = MORSON_DATA_DIR . '/dashboard_config.json';
        if (!file_exists($path)) return;

        $data = json_decode(file_get_contents($path), true);
        if (is_array($data)) {
            $this->db->transaction(function () use ($data) {
                if (is_array($data['meta'] ?? null)) $this->config->replace($data['meta']);
                foreach ($data['slides'] ?? [] as $slide) {
                    $this->slides->find($slide['id'] ?? '') ? $this->slides->update($slide) : $this->slides->insert($slide);
                }
            });
        }
        rename($path, $path . '.migrated.bak');
    }

    // --- Reading ---

    public function getData() {
        return ['meta' => $this->config->load(), 'slides' => $this->slides->getAll()];
    }

    public function getMeta() {
        return $this->config->load();
    }

    /** The deck as it looks on screen right now, for signed-in pages. */
    public function getFilledData() {
        $data = $this->getData();
        $data['slides'] = (new LiveData())->fillSlides($data['slides']);
        return $data;
    }

    /**
     * What a public screen may see: nothing hidden, not yet started, expired or meant for another screen.
     * When $known is still current, only the version is returned.
     */
    public function getPublicFeed($onlySlideId = null, $screen = 'main', $known = null) {
        $now = time();
        $all = $this->config->load();
        $exists = in_array($screen, array_column($all['screens'], 'id'), true);
        $slides = array_values(array_filter($this->slides->getAll(), function ($s) use ($now, $onlySlideId, $screen, $exists) {
            if ($onlySlideId !== null) return $s['id'] === $onlySlideId;
            if (!$exists || !empty($s['hidden'])) return false;
            if (isset($s['screens']) && !in_array($screen, $s['screens'], true)) return false;
            if (!empty($s['showFrom']) && strtotime($s['showFrom']) > $now) return false;
            return empty($s['showUntil']) || strtotime($s['showUntil']) > $now;
        }));
        $live = new LiveData();
        $sources = LiveData::used($slides, $all['ticker']);

        // Includes the ids and live data, so a schedule starting or fresh numbers count as a change too.
        $version = $this->db->revision() . '-' . substr(sha1(implode(',', array_column($slides, 'id')) . '|' . $live->stamp($sources)), 0, 8);
        $feed = ['version' => $version, 'sources' => $sources];
        if ($version === $known) return $feed;

        $meta = array_intersect_key($all, array_flip(['dashboardName', 'appName', 'appLogo', 'accentColor', 'defaultDuration', 'transition', 'ticker']));
        if ($meta['ticker']['enabled'] && isset($meta['ticker']['live'])) {
            array_push($meta['ticker']['content'], ...array_map('e', $this->tickerItems($live, $meta['ticker']['live'])));
        }
        unset($meta['ticker']['live']);

        $slides = array_map(function ($slide) {
            unset($slide['screens']);
            foreach ($slide['elements'] as $i => $_) unset($slide['elements'][$i]['live']);
            return $slide;
        }, $live->fillSlides($slides));
        return $feed + ['meta' => $meta, 'slides' => $slides, 'unknownScreen' => $onlySlideId === null && !$exists];
    }

    /** A list that disappeared from the response must not take the slideshow down with it. */
    private function tickerItems(LiveData $live, array $config) {
        try {
            return $live->ticker($config);
        } catch (UserError $e) {
            return [];
        }
    }

    // --- Screens ---

    public function addScreen($name) {
        return $this->changeScreens(function ($screens) use ($name) {
            if (count($screens) >= 100) throw new UserError('That is the most screens possible.');
            // A readable link is easier to type on a TV remote.
            $ascii = function_exists('iconv') ? (string)@iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $name) : $name;
            $base = trim(substr(trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($ascii)), '-'), 0, 40), '-') ?: 'screen';
            $taken = array_column($screens, 'id');
            for ($id = $base, $n = 2; in_array($id, $taken, true); $n++) $id = "$base-$n";
            $screens[] = ['id' => $id, 'name' => $name];
            return $screens;
        });
    }

    public function renameScreen($id, $name) {
        return $this->changeScreens(fn($screens) => array_map(fn($s) => $s['id'] === $id ? ['name' => $name] + $s : $s, $screens));
    }

    public function removeScreen($id) {
        if ($id === 'main') throw new UserError('The main screen cannot be removed.');
        return $this->changeScreens(fn($screens) => array_values(array_filter($screens, fn($s) => $s['id'] !== $id)));
    }

    private function changeScreens(callable $change) {
        return $this->db->transaction(function () use ($change) {
            $this->snapshotDaily();
            return $this->config->patch(['screens' => $change($this->config->load()['screens'])])['screens'];
        });
    }

    // --- Slides ---

    public function addSlide($template = 'blank', $afterId = null) {
        return $this->db->transaction(function () use ($template, $afterId) {
            $slide = SlideTemplates::build($template, $this->config->load());
            $slide += [
                'id' => self::newId(),
                'duration' => $this->config->load()['defaultDuration'],
                'created' => date('c'),
            ];
            $position = $afterId && $this->slides->find($afterId) ? $this->slides->position($afterId) + 1 : null;
            return $this->slides->insert($slide, $position);
        });
    }

    public function saveSlide(array $slide, $expectedRev, $force = false) {
        return $this->db->transaction(function () use ($slide, $expectedRev, $force) {
            $current = $this->slides->find($slide['id'] ?? '');
            if (!$current) throw new UserError('This slide was deleted.', 404);
            if (!$force && $current['rev'] !== (int)$expectedRev) {
                throw new UserError('This slide was changed somewhere else.', 409, ['conflict' => true, 'current' => $current]);
            }
            $this->snapshotDaily();
            return $this->slides->update($slide);
        });
    }

    public function duplicateSlides(array $ids) {
        return $this->db->transaction(function () use ($ids) {
            $copies = [];
            foreach ($ids as $id) {
                $slide = $this->slides->find($id);
                if (!$slide) continue;
                $slide['id'] = self::newId();
                $slide['name'] = mb_substr($slide['name'], 0, 190) . ' (copy)';
                $slide['created'] = date('c');
                foreach ($slide['elements'] as $i => $_) $slide['elements'][$i]['id'] = 'el_' . bin2hex(random_bytes(6));
                $copies[] = $this->slides->insert($slide, $this->slides->position($id) + 1);
            }
            return $copies;
        });
    }

    public function updateSlides(array $ids, array $changes) {
        $changes = array_intersect_key($changes, array_flip(['duration', 'hidden', 'screens']));
        $this->db->transaction(function () use ($ids, $changes) {
            foreach ($ids as $id) {
                $slide = $this->slides->find($id);
                if ($slide) $this->slides->update(array_merge($slide, $changes));
            }
        });
    }

    public function deleteSlides(array $ids) {
        $this->db->transaction(function () use ($ids) {
            $this->slides->purgeDeleted(time() - self::TRASH_DAYS * 86400);
            $this->slides->setDeleted($ids, true);
        });
    }

    public function undeleteSlides(array $ids) {
        $this->db->transaction(fn() => $this->slides->setDeleted($ids, false));
    }

    public function reorderSlides(array $ids) {
        $this->db->transaction(fn() => $this->slides->updateOrder($ids));
    }

    public function getDeletedSlides() {
        return array_map(fn($row) => [
            'id' => $row['id'],
            'name' => json_decode($row['data'], true)['name'] ?? 'Untitled slide',
            'deletedAt' => (int)$row['deleted_at'],
        ], $this->slides->getDeleted());
    }

    // --- Settings ---

    public function patchMeta(array $changes) {
        return $this->db->transaction(function () use ($changes) {
            $this->snapshotDaily();
            return $this->config->patch($changes);
        });
    }

    // --- Restore points ---

    /** Replace the entire deck. The current one is kept as a restore point first. */
    public function replaceAll(array $data, $reason) {
        if (!is_array($data['meta'] ?? null) || !is_array($data['slides'] ?? null)) {
            throw new UserError('That file is not a Morson backup.');
        }
        $this->db->transaction(function () use ($data, $reason) {
            $this->snapshot($reason);
            $this->config->replace($data['meta']);
            $this->slides->clear();
            foreach ($data['slides'] as $slide) $this->slides->insert($slide);
        });
    }

    public function factoryReset() {
        $this->replaceAll(['meta' => Config::defaults(), 'slides' => []], 'Before factory reset');
        (new LiveData())->removeAll();
    }

    public function listSnapshots() {
        $rows = $this->db->getConnection()->query('SELECT id, created_at, reason, payload FROM snapshots ORDER BY id DESC')->fetchAll();
        return array_map(fn($r) => [
            'id' => (int)$r['id'],
            'createdAt' => (int)$r['created_at'],
            'reason' => $r['reason'],
            'slides' => count(json_decode($r['payload'], true)['slides'] ?? []),
        ], $rows);
    }

    public function restoreSnapshot($id) {
        $stmt = $this->db->getConnection()->prepare('SELECT payload FROM snapshots WHERE id = ?');
        $stmt->execute([$id]);
        $payload = $stmt->fetchColumn();
        if (!$payload) throw new UserError('That restore point no longer exists.', 404);
        $this->replaceAll(json_decode($payload, true), 'Before restoring an earlier version');
    }

    private function snapshot($reason) {
        $pdo = $this->db->getConnection();
        $pdo->prepare('INSERT INTO snapshots (created_at, reason, payload) VALUES (?, ?, ?)')
            ->execute([time(), $reason, json_encode($this->getData(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)]);
        $pdo->exec('DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT ' . self::MAX_SNAPSHOTS . ')');
    }

    /** Before the first edit of each day, keep the deck as it was. */
    private function snapshotDaily() {
        $stmt = $this->db->getConnection()->prepare("SELECT COUNT(*) FROM snapshots WHERE reason = 'Daily' AND created_at >= ?");
        $stmt->execute([strtotime('today')]);
        if (!$stmt->fetchColumn()) $this->snapshot('Daily');
    }

    /** Every upload still needed by the deck, the trash or a restore point. */
    public function referencedUploads() {
        $pdo = $this->db->getConnection();
        $blob = implode("\n", array_merge(
            $pdo->query('SELECT data FROM slides')->fetchAll(PDO::FETCH_COLUMN),
            $pdo->query("SELECT value FROM settings WHERE key = 'app_meta'")->fetchAll(PDO::FETCH_COLUMN),
            $pdo->query('SELECT payload FROM snapshots')->fetchAll(PDO::FETCH_COLUMN)
        ));
        // Older rows were stored with escaped slashes (uploads\/file.png).
        preg_match_all('#uploads\\\\?/([A-Za-z0-9_.-]+)#', $blob, $m);
        return array_values(array_unique($m[1]));
    }

    private static function newId() {
        return 'slide_' . bin2hex(random_bytes(7));
    }
}
