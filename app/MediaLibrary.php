<?php
// File: app/MediaLibrary.php
// Description: Uploaded images: validation, de-duplication, listing and cleanup.

class MediaLibrary {
    private const TYPES = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
        'image/svg+xml' => 'svg',
    ];

    /** Validate and store a file. Identical images share one file. Returns its public URL. */
    public function store($path) {
        if (!is_dir(MORSON_UPLOAD_DIR) && !mkdir(MORSON_UPLOAD_DIR, 0755, true)) {
            throw new UserError('The uploads folder could not be created.', 500);
        }
        // The extension comes from the file's contents, never from the name the browser sent.
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($path);
        $extension = self::TYPES[$mime] ?? null;
        if (!$extension) throw new UserError('Use a JPG, PNG, GIF, WebP or SVG image.');
        if ($extension === 'svg') $this->checkSvg($path);
        elseif (!@getimagesize($path)) throw new UserError('That image is damaged and cannot be read.');

        $name = 'img_' . substr(hash_file('sha256', $path), 0, 32) . '.' . $extension;
        $target = MORSON_UPLOAD_DIR . '/' . $name;
        if (!is_file($target) && !copy($path, $target)) {
            throw new UserError('The image could not be saved. Check the uploads folder permissions.', 500);
        }
        return 'uploads/' . $name;
    }

    /** SVG is a document format: refuse anything that could run or load something. */
    private function checkSvg($path) {
        $source = file_get_contents($path);
        $doc = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $ok = stripos($source, '<!ENTITY') === false && $doc->loadXML($source, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (!$ok) throw new UserError('That SVG cannot be read.');

        foreach ($doc->getElementsByTagName('*') as $node) {
            $unsafe = in_array(strtolower($node->localName), ['script', 'foreignobject', 'iframe', 'embed', 'object', 'handler', 'set', 'animate']);
            foreach ($node->attributes as $attr) {
                $unsafe = $unsafe || stripos($attr->name, 'on') === 0
                    || (strtolower($attr->localName) === 'href' && !preg_match('/^(#|data:image\/(png|jpeg|gif|webp))/i', trim($attr->value)));
            }
            if ($unsafe) throw new UserError('That SVG contains scripts or links. Export it as plain SVG or PNG.');
        }
    }

    /** @return array[] newest first: name, url, size, time */
    public function all() {
        $files = [];
        foreach (glob(MORSON_UPLOAD_DIR . '/*.{jpg,jpeg,png,gif,webp,svg}', GLOB_BRACE) ?: [] as $path) {
            $files[] = ['name' => basename($path), 'url' => 'uploads/' . basename($path), 'size' => filesize($path), 'time' => filemtime($path)];
        }
        usort($files, fn($a, $b) => $b['time'] <=> $a['time']);
        return $files;
    }

    public function unused(array $referenced) {
        return array_values(array_filter($this->all(), fn($f) => !in_array($f['name'], $referenced)));
    }

    public function delete(array $files) {
        $deleted = 0;
        foreach ($files as $file) $deleted += (int)@unlink(MORSON_UPLOAD_DIR . '/' . $file['name']);
        return $deleted;
    }
}
