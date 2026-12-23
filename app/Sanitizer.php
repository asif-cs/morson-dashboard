<?php
// File: app/Sanitizer.php
// Description: Cleans everything that will later be rendered on a public screen.

class Sanitizer {
    private const TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'div', 'p', 'span', 'font',
        'ul', 'ol', 'li', 'sub', 'sup', 'small', 'h1', 'h2', 'h3', 'h4'];
    private const DROP = ['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math',
        'link', 'meta', 'title', 'textarea', 'select'];
    private const CSS = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family',
        'text-align', 'text-decoration', 'text-decoration-line', 'line-height', 'letter-spacing'];

    public static function html($html) {
        $html = (string)$html;
        if (strpbrk($html, '<&') === false) return $html;

        $doc = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="utf-8"?><html><body>' . $html . '</body></html>', LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $body = $doc->getElementsByTagName('body')->item(0);
        if (!$body) return '';
        self::cleanChildren($body);

        $out = '';
        foreach ($body->childNodes as $child) $out .= $doc->saveHTML($child);
        return trim($out);
    }

    private static function cleanChildren(DOMNode $parent) {
        foreach (iterator_to_array($parent->childNodes) as $node) {
            if ($node instanceof DOMText && !($node instanceof DOMCdataSection)) continue;
            $tag = strtolower($node->nodeName);
            if (!($node instanceof DOMElement) || in_array($tag, self::DROP)) {
                $parent->removeChild($node);
                continue;
            }
            self::cleanChildren($node);
            if (!in_array($tag, self::TAGS)) {
                // Unknown wrapper: keep its (already cleaned) contents, lose the tag.
                while ($node->firstChild) $parent->insertBefore($node->firstChild, $node);
                $parent->removeChild($node);
                continue;
            }
            foreach (iterator_to_array($node->attributes) as $attr) {
                $name = strtolower($attr->name);
                if ($name === 'style') {
                    $css = self::css($attr->value);
                    $css === '' ? $node->removeAttribute('style') : $node->setAttribute('style', $css);
                } elseif (!($tag === 'font' && in_array($name, ['color', 'size', 'face']))) {
                    $node->removeAttribute($attr->name);
                }
            }
        }
    }

    private static function css($style) {
        $keep = [];
        foreach (explode(';', $style) as $rule) {
            [$prop, $value] = array_pad(array_map('trim', explode(':', $rule, 2)), 2, '');
            $prop = strtolower($prop);
            if ($value === '' || !in_array($prop, self::CSS)) continue;
            if (preg_match('/url|expression|javascript|[\\\\<>{}@]/i', $value)) continue;
            $keep[] = "$prop: $value";
        }
        return $keep ? implode('; ', $keep) . ';' : '';
    }

    /** Local uploads, absolute web URLs and inline raster images only. */
    public static function imageUrl($url) {
        $url = trim((string)$url);
        if (preg_match('#^(?:https?://|uploads/)[^\s"\'()<>\\\\]+$#i', $url) && strpos($url, '..') === false) return $url;
        if (preg_match('#^data:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$#', $url)) return $url;
        return '';
    }

    public static function color($value, $fallback) {
        $value = trim((string)$value);
        return preg_match('/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|transparent)$/i', $value) ? $value : $fallback;
    }

    public static function hex($value, $fallback) {
        return preg_match('/^#[0-9a-f]{6}$/i', (string)$value) ? strtolower($value) : $fallback;
    }

    private static function text($value, $max) {
        return mb_substr(trim(is_scalar($value) ? (string)$value : ''), 0, $max);
    }

    private static function moment($value) {
        $time = is_string($value) && $value !== '' ? strtotime($value) : false;
        return $time === false ? '' : gmdate('Y-m-d\TH:i:s\Z', $time);
    }

    /** Unknown keys are preserved, so data from a newer or older version survives a round trip. */
    public static function slide($slide) {
        if (!is_array($slide) || !is_string($slide['id'] ?? null) || !preg_match('/^[A-Za-z0-9_-]{1,80}$/', $slide['id'])) {
            throw new UserError('A slide is missing a valid id.');
        }
        $slide['name'] = self::text($slide['name'] ?? '', 200) ?: 'Untitled slide';
        $slide['duration'] = max(1, min(86400, (int)($slide['duration'] ?? 10)));
        $slide['backgroundColor'] = self::color($slide['backgroundColor'] ?? '', '#ffffff');
        $slide['backgroundImage'] = self::imageUrl($slide['backgroundImage'] ?? '');
        $slide['hidden'] = !empty($slide['hidden']);
        $slide['showFrom'] = self::moment($slide['showFrom'] ?? '');
        $slide['showUntil'] = self::moment($slide['showUntil'] ?? '');

        // Absent means every screen, including ones added later. An empty list means none.
        if (is_array($slide['screens'] ?? null)) $slide['screens'] = array_values(array_unique(array_filter($slide['screens'], [self::class, 'isScreenId'])));
        else unset($slide['screens']);

        $elements = [];
        $seen = [];
        foreach (is_array($slide['elements'] ?? null) ? $slide['elements'] : [] as $el) {
            if (!is_array($el) || !is_string($el['type'] ?? null)) continue;
            $id = is_string($el['id'] ?? null) && preg_match('/^[A-Za-z0-9_-]{1,80}$/', $el['id']) ? $el['id'] : '';
            if ($id === '' || isset($seen[$id])) $id = 'el_' . bin2hex(random_bytes(6));
            $seen[$id] = true;
            $el['id'] = $id;
            foreach (['x' => 0, 'y' => 0, 'width' => 400, 'height' => 300] as $key => $default) {
                $n = is_numeric($el[$key] ?? null) ? (float)$el[$key] : $default;
                $el[$key] = (int)round(max(-20000, min(20000, $n)));
            }
            $el['width'] = max(1, $el['width']);
            $el['height'] = max(1, $el['height']);
            if (array_key_exists('content', $el)) $el['content'] = self::html(is_scalar($el['content']) ? $el['content'] : '');
            if (array_key_exists('src', $el)) $el['src'] = self::imageUrl(is_scalar($el['src']) ? $el['src'] : '');
            // Cast to objects: an empty PHP array would become [] and lose styles.x assignments in JS.
            $el['styles'] = (object)(array)($el['styles'] ?? []);
            if (isset($el['chartOptions'])) $el['chartOptions'] = (object)(array)$el['chartOptions'];
            if (isset($el['live'])) {
                $el['live'] = self::live($el['live'], $el['type']);
                if (!$el['live']) unset($el['live']);
            }
            $elements[] = $el;
        }
        $slide['elements'] = $elements;
        return $slide;
    }

    private static function isScreenId($id) {
        return is_string($id) && preg_match('/^[a-z0-9-]{1,50}$/', $id);
    }

    /** How an element or the ticker is filled from an API. Null if it is not usable. */
    public static function live($live, $type) {
        if (!is_array($live) || !is_string($live['source'] ?? null) || !preg_match('/^src_[a-f0-9]{1,40}$/', $live['source'])) return null;
        $out = ['source' => $live['source']];
        $limit = fn($default, $max) => max(1, min($max, (int)($live['limit'] ?? $default)));
        if ($type === 'metric') return $out + ['value' => self::text($live['value'] ?? '', 300), 'delta' => self::text($live['delta'] ?? '', 300)];
        if ($type === 'ticker') return $out + ['path' => self::text($live['path'] ?? '', 200), 'template' => self::text($live['template'] ?? '', 500), 'limit' => $limit(10, 50)];
        if ($type !== 'chart') return null;
        $series = [];
        foreach (is_array($live['series'] ?? null) ? array_slice($live['series'], 0, 12) : [] as $s) {
            if (is_array($s) && ($field = self::text($s['field'] ?? '', 200)) !== '') $series[] = ['field' => $field, 'name' => self::text($s['name'] ?? '', 100) ?: $field];
        }
        return $out + ['path' => self::text($live['path'] ?? '', 200), 'label' => self::text($live['label'] ?? '', 200), 'series' => $series,
            'limit' => $limit(12, 100), 'take' => ($live['take'] ?? '') === 'last' ? 'last' : 'first', 'reverse' => !empty($live['reverse'])];
    }

    /** The main screen always exists: it is the plain slideshow link. */
    private static function screens($screens) {
        $out = ['main' => ['id' => 'main', 'name' => 'Main screen']];
        foreach (is_array($screens) ? array_slice($screens, 0, 100) : [] as $s) {
            if (!is_array($s) || !self::isScreenId($s['id'] ?? null)) continue;
            $out[$s['id']] = ['id' => $s['id'], 'name' => self::text($s['name'] ?? '', 60) ?: $s['id']];
        }
        return array_values($out);
    }

    public static function meta(array $meta, array $defaults) {
        $meta = array_merge($defaults, $meta);
        $ticker = array_merge($defaults['ticker'], is_array($meta['ticker']) ? $meta['ticker'] : []);

        $items = is_string($ticker['content']) ? explode('|', $ticker['content']) : (array)$ticker['content'];
        $items = array_map(fn($i) => self::html(is_scalar($i) ? $i : ''), $items);
        $ticker['content'] = array_values(array_filter($items, fn($i) => trim(strip_tags($i)) !== ''));
        $ticker['enabled'] = !empty($ticker['enabled']);
        $ticker['speed'] = max(10, min(200, (int)$ticker['speed']));
        $ticker['backgroundColor'] = self::hex($ticker['backgroundColor'], '#000000');
        $ticker['textColor'] = self::hex($ticker['textColor'], '#ffffff');

        $ticker['live'] = self::live($ticker['live'] ?? null, 'ticker');
        if (!$ticker['live']) unset($ticker['live']);

        $meta['ticker'] = $ticker;
        $meta['screens'] = self::screens($meta['screens'] ?? []);
        $meta['appName'] = self::text($meta['appName'], 80) ?: $defaults['appName'];
        $meta['dashboardName'] = self::text($meta['dashboardName'], 160) ?: $meta['appName'];
        $meta['defaultDuration'] = max(1, min(86400, (int)$meta['defaultDuration']));
        $meta['accentColor'] = self::hex($meta['accentColor'], $defaults['accentColor']);
        $meta['appLogo'] = self::imageUrl($meta['appLogo']);
        $meta['autoSave'] = !empty($meta['autoSave']);
        if (!in_array($meta['transition'], ['none', 'fade', 'slide', 'zoom'], true)) $meta['transition'] = 'fade';
        return $meta;
    }
}
