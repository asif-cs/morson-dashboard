<?php
// File: app/Controllers/SystemController.php
// Description: Settings, backups, restore points, media and server health.

class SystemController {
    private $service;
    private $media;

    public function __construct() {
        $this->service = new DashboardService();
        $this->media = new MediaLibrary();
    }

    public function saveMeta() {
        $changes = Router::input('changes');
        unset($changes['screens']); // has its own actions, so two people cannot undo each other's
        return ['meta' => $this->service->patchMeta($changes)];
    }

    // --- Screens ---

    public function addScreen() {
        return ['screens' => $this->service->addScreen(self::name())];
    }

    public function renameScreen() {
        return ['screens' => $this->service->renameScreen($_POST['id'] ?? '', self::name())];
    }

    public function removeScreen() {
        return ['screens' => $this->service->removeScreen($_POST['id'] ?? '')];
    }

    private static function name() {
        $name = mb_substr(trim((string)($_POST['name'] ?? '')), 0, 60);
        if ($name === '') throw new UserError('Give the screen a name.');
        return $name;
    }

    // --- Live data ---

    public function saveSource() {
        return ['source' => (new LiveData())->save(Router::input('source'))];
    }

    public function removeSource() {
        (new LiveData())->remove($_POST['id'] ?? '');
    }

    public function inspectSource() {
        return (new LiveData())->inspect($_POST['id'] ?? '');
    }

    /** An element as it would look with its live settings, without saving anything. */
    public function previewElement() {
        $slide = Sanitizer::slide(['id' => 'preview', 'elements' => [Router::input('element')]]);
        return ['element' => (new LiveData())->fillSlides([$slide])[0]['elements'][0] ?? null];
    }

    public function previewTicker() {
        $live = Sanitizer::live(Router::input('live'), 'ticker');
        if (!$live) throw new UserError('Choose an API first.');
        return (new LiveData())->previewTicker($live);
    }

    // --- Backup & restore ---

    /** A zip holding the deck and its images, so it can be restored on another server. */
    public function downloadBackup() {
        $json = json_encode($this->service->getData(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $name = 'morson_backup_' . date('Y-m-d_H-i');

        if (!class_exists('ZipArchive')) {
            header('Content-Type: application/json');
            header("Content-Disposition: attachment; filename=\"$name.json\"");
            echo $json;
            exit;
        }

        $path = tempnam(sys_get_temp_dir(), 'morson');
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::OVERWRITE) !== true) throw new UserError('The backup could not be created.', 500);
        $zip->addFromString('deck.json', $json);
        preg_match_all('#uploads/([A-Za-z0-9_.-]+)#', $json, $m);
        foreach (array_unique($m[1]) as $file) {
            $source = MORSON_UPLOAD_DIR . '/' . $file;
            if (is_file($source)) $zip->addFile($source, 'uploads/' . $file);
        }
        $zip->close();

        header('Content-Type: application/zip');
        header("Content-Disposition: attachment; filename=\"$name.zip\"");
        header('Content-Length: ' . filesize($path));
        readfile($path);
        unlink($path);
        exit;
    }

    public function restoreBackup() {
        $file = self::uploadedFile('backup_file');
        $zip = class_exists('ZipArchive') ? new ZipArchive() : null;

        if ($zip && $zip->open($file) === true) {
            $data = json_decode((string)$zip->getFromName('deck.json'), true);
            if (!is_array($data)) throw new UserError('That file is not a Morson backup.');
            $data = $this->importImages($zip, $data);
            $zip->close();
        } else {
            $data = json_decode(file_get_contents($file), true);
            if (!is_array($data)) throw new UserError('That file is not a Morson backup.');
        }
        $this->service->replaceAll($data, 'Before restoring a backup file');
    }

    /** Images are re-validated and renamed exactly like a normal upload, and references are updated. */
    private function importImages(ZipArchive $zip, array $data) {
        $map = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entry = $zip->getNameIndex($i);
            if (!preg_match('#^uploads/[A-Za-z0-9_.-]+$#', $entry)) continue;
            if ($zip->statIndex($i)['size'] > 50 * 1024 * 1024) throw new UserError('An image in that backup is too large.');
            $tmp = tempnam(sys_get_temp_dir(), 'morson');
            file_put_contents($tmp, $zip->getFromIndex($i));
            try {
                $map[$entry] = $this->media->store($tmp);
            } finally {
                unlink($tmp);
            }
        }
        array_walk_recursive($data, function (&$value) use ($map) {
            if (is_string($value) && isset($map[$value])) $value = $map[$value];
        });
        return $data;
    }

    public function listRestorePoints() {
        return ['snapshots' => $this->service->listSnapshots(), 'deleted' => $this->service->getDeletedSlides()];
    }

    public function restoreSnapshot() {
        $this->service->restoreSnapshot((int)($_POST['id'] ?? 0));
    }

    public function factoryReset() {
        $this->service->factoryReset();
    }

    // --- Media ---

    public function listMedia() {
        return ['files' => $this->media->all()];
    }

    public function upload() {
        return ['url' => $this->media->store(self::uploadedFile('imageFile'))];
    }

    public function analyzeStorage() {
        $all = $this->media->all();
        $unused = $this->media->unused($this->service->referencedUploads());
        return [
            'total' => count($all),
            'totalSize' => array_sum(array_column($all, 'size')),
            'unused' => $unused,
            'unusedSize' => array_sum(array_column($unused, 'size')),
        ];
    }

    public function cleanupStorage() {
        // Skip anything uploaded in the last hour: it may belong to an edit that is not saved yet.
        $unused = array_filter($this->media->unused($this->service->referencedUploads()), fn($f) => $f['time'] < time() - 3600);
        return ['deleted' => $this->media->delete($unused)];
    }

    // --- Health ---

    public function getSystemHealth() {
        return ['health' => [
            'php' => PHP_VERSION,
            'uploadLimit' => ini_get('upload_max_filesize'),
            'dataWritable' => is_writable(MORSON_DATA_DIR) && is_writable(MORSON_DATA_DIR . '/slides.db'),
            'uploadsWritable' => is_writable(MORSON_UPLOAD_DIR),
            'freeSpace' => @disk_free_space(MORSON_DATA_DIR) ?: null,
            'zip' => class_exists('ZipArchive'),
        ]];
    }

    private static function uploadedFile($field) {
        $file = $_FILES[$field] ?? null;
        $error = $file['error'] ?? UPLOAD_ERR_NO_FILE;
        if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
            throw new UserError('That file is larger than this server accepts (' . ini_get('upload_max_filesize') . ').', 413);
        }
        if ($error !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) throw new UserError('The upload did not finish. Try again.');
        return $file['tmp_name'];
    }
}
