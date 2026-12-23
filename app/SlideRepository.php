<?php
// File: app/SlideRepository.php
// Description: Slide storage. Every write bumps the slide's own revision and the deck revision.

class SlideRepository {
    private $db;
    private $pdo;

    public function __construct() {
        $this->db = Database::getInstance();
        $this->pdo = $this->db->getConnection();
    }

    private function hydrate($row) {
        // Sanitised on read as well, because rows may predate the sanitiser.
        $slide = Sanitizer::slide(json_decode($row['data'], true));
        $slide['rev'] = (int)$row['rev'];
        return $slide;
    }

    public function getAll() {
        $rows = $this->pdo->query('SELECT data, rev FROM slides WHERE deleted_at IS NULL ORDER BY display_order, rowid')->fetchAll();
        return array_map([$this, 'hydrate'], $rows);
    }

    public function find($id) {
        $stmt = $this->pdo->prepare('SELECT data, rev FROM slides WHERE id = ? AND deleted_at IS NULL');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        return $row ? $this->hydrate($row) : null;
    }

    public function getDeleted() {
        return $this->pdo->query('SELECT id, data, deleted_at FROM slides WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC')->fetchAll();
    }

    /** Insert at a position (null = end). */
    public function insert(array $slide, $position = null) {
        $slide = $this->prepare($slide);
        if ($position === null) {
            $position = (int)$this->pdo->query('SELECT COALESCE(MAX(display_order), -1) + 1 FROM slides WHERE deleted_at IS NULL')->fetchColumn();
        } else {
            $this->pdo->prepare('UPDATE slides SET display_order = display_order + 1 WHERE display_order >= ?')->execute([$position]);
        }
        $this->pdo->prepare('INSERT INTO slides (id, display_order, data) VALUES (?, ?, ?)')
            ->execute([$slide['id'], $position, $this->encode($slide)]);
        $this->db->bumpRevision();
        return $this->find($slide['id']);
    }

    /** Overwrite a slide in place. Its position is untouched. */
    public function update(array $slide) {
        $slide = $this->prepare($slide);
        $this->pdo->prepare('UPDATE slides SET data = ?, rev = rev + 1 WHERE id = ? AND deleted_at IS NULL')
            ->execute([$this->encode($slide), $slide['id']]);
        $this->db->bumpRevision();
        return $this->find($slide['id']);
    }

    public function position($id) {
        $stmt = $this->pdo->prepare('SELECT display_order FROM slides WHERE id = ?');
        $stmt->execute([$id]);
        return (int)$stmt->fetchColumn();
    }

    public function setDeleted(array $ids, $deleted) {
        $stmt = $this->pdo->prepare('UPDATE slides SET deleted_at = ? WHERE id = ?');
        foreach ($ids as $id) $stmt->execute([$deleted ? time() : null, $id]);
        $this->db->bumpRevision();
    }

    public function updateOrder(array $ids) {
        $stmt = $this->pdo->prepare('UPDATE slides SET display_order = ? WHERE id = ?');
        foreach (array_values($ids) as $i => $id) $stmt->execute([$i, $id]);
        $this->db->bumpRevision();
    }

    public function purgeDeleted($olderThan) {
        $this->pdo->prepare('DELETE FROM slides WHERE deleted_at IS NOT NULL AND deleted_at <= ?')->execute([$olderThan]);
    }

    public function clear() {
        $this->pdo->exec('DELETE FROM slides');
        $this->db->bumpRevision();
    }

    private function prepare(array $slide) {
        $slide = Sanitizer::slide($slide);
        unset($slide['rev']);
        $slide['lastModified'] = date('c');
        return $slide;
    }

    private function encode(array $slide) {
        return json_encode($slide, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }
}
