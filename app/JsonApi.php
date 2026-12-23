<?php
// File: app/JsonApi.php
// Description: Fetches JSON from other servers and turns whatever shape it has into text and tables.

class JsonApi {
    private const TIMEOUT = 8;
    private const MAX_BYTES = 2 * 1024 * 1024;
    private const TITLE_KEYS = ['title', 'headline', 'name', 'text', 'message', 'summary', 'description'];

    // --- Fetching ---

    /** Check an address and its optional key. $saved is the stored version, if this is an edit. */
    public static function request(array $input, $saved = null) {
        $text = fn($key, $max) => mb_substr(trim(is_scalar($input[$key] ?? null) ? (string)$input[$key] : ''), 0, $max);
        $config = ['url' => $text('url', 2000), 'header' => $text('header', 100), 'key' => $text('key', 4000)];
        if (!filter_var($config['url'], FILTER_VALIDATE_URL) || !preg_match('#^https?://#i', $config['url'])) {
            throw new UserError('Enter a full web address, starting with https:// or http://.');
        }
        if ($config['header'] === '') return ['key' => ''] + $config;
        if (!preg_match('/^[A-Za-z0-9_-]+$/', $config['header'])) throw new UserError('That header name is not valid. Common ones are Authorization and X-API-Key.');
        if ($config['key'] === '') {
            // The browser never gets the stored key back, so a blank one means "keep it",
            // but only for the server it was entered for.
            if (!$saved || $saved['key'] === '' || self::origin($saved['url']) !== self::origin($config['url'])) {
                throw new UserError('Enter the key for this API.');
            }
            $config['key'] = $saved['key'];
        }
        if (preg_match('/[^\x20-\x7E]/', $config['key'])) throw new UserError('The key contains characters that cannot be sent. Paste it again.');
        return $config;
    }

    private static function origin($url) {
        $p = parse_url($url);
        $scheme = strtolower($p['scheme'] ?? '');
        return [$scheme, strtolower($p['host'] ?? ''), $p['port'] ?? ($scheme === 'https' ? 443 : 80)];
    }

    public static function get(array $config) {
        if (!function_exists('curl_init')) throw new UserError('This server needs the PHP curl extension to fetch live data.', 500);
        $headers = ['Accept: application/json'];
        if ($config['header'] !== '') $headers[] = "$config[header]: $config[key]";
        $body = '';
        $c = curl_init($config['url']);
        curl_setopt_array($c, [
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => 'TickerFetcher/1.0',
            CURLOPT_ENCODING => '',
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => self::TIMEOUT,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false, // a redirect could carry the key to another server
            CURLOPT_WRITEFUNCTION => function ($c, $chunk) use (&$body) {
                $body .= $chunk;
                return strlen($body) > self::MAX_BYTES ? 0 : strlen($chunk);
            },
        ]);
        $ok = curl_exec($c);
        $error = curl_errno($c);
        $status = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        $ip = curl_getinfo($c, CURLINFO_PRIMARY_IP);
        $redirect = curl_getinfo($c, CURLINFO_REDIRECT_URL);

        // Cloud servers expose their own credentials on this range. Office addresses are fine.
        if (preg_match('/^(::ffff:)?169\.254\.|^fe80:|^fd00:ec2:/i', $ip)) throw new UserError('That address is not allowed.');
        if (strlen($body) > self::MAX_BYTES) throw new UserError('The API sent more than 2 MB. Ask it for fewer results.');
        if (!$ok) {
            throw new UserError([
                CURLE_COULDNT_RESOLVE_HOST => 'That server name was not found. Check the address.',
                CURLE_OPERATION_TIMEOUTED => 'The API took too long to answer.',
            ][$error] ?? 'The API could not be reached (' . curl_strerror($error) . ').');
        }
        if ($redirect) throw new UserError('That address redirects. Use this one instead: ' . $redirect);
        if ($status === 401 || $status === 403) throw new UserError("The API refused access ($status). Check the key.");
        if ($status === 429) throw new UserError('The API says it is being asked too often (429). Check less often.');
        if ($status < 200 || $status > 299) throw new UserError("The API answered with an error ($status).");
        $data = json_decode($body, true, 64, JSON_BIGINT_AS_STRING);
        if (!is_array($data)) throw new UserError('The address answered, but not with JSON data.');
        return $data;
    }

    // --- Text from a response ---

    /** The list of entries, and where it was found. A response without a list counts as one entry. */
    public static function rows(array $data, $path) {
        if ($path !== '') {
            $found = self::lookup($data, $path);
            if (!is_array($found)) throw new UserError("The response has no list at \"$path\".");
            return [array_is_list($found) ? $found : [$found], $path];
        }
        if (array_is_list($data)) return [$data, ''];

        // Nearest list of objects, looking at most three levels down.
        $level = ['' => $data];
        for ($depth = 0; $depth < 3; $depth++) {
            $next = [];
            foreach ($level as $prefix => $node) {
                foreach ($node as $key => $value) {
                    if (!is_array($value) || !$value) continue;
                    $here = $prefix === '' ? (string)$key : "$prefix.$key";
                    if (!array_is_list($value)) $next[$here] = $value;
                    elseif (is_array($value[0]) && !array_is_list($value[0])) return [$value, $here];
                }
            }
            $level = $next;
        }
        return [[$data], ''];
    }

    private static function lookup($data, $path) {
        if (!is_array($data)) return null;
        if (array_key_exists($path, $data)) return $data[$path]; // names may contain dots themselves
        foreach (explode('.', $path) as $key) {
            if (!is_array($data) || !array_key_exists($key, $data)) return null;
            $data = $data[$key];
        }
        return $data;
    }

    public static function format($template, $row, array $root) {
        if ($template === '') {
            if (!is_array($row)) return self::text($row);
            foreach (self::TITLE_KEYS as $key) {
                if (($text = self::text($row[$key] ?? null)) !== '') return $text;
            }
            foreach ($row as $value) {
                if (is_string($value) && ($text = self::text($value)) !== '') return $text;
            }
            return '';
        }
        $filled = !str_contains($template, '{');
        $text = preg_replace_callback('/\{([^{}]+?)(?::(\d))?\}/', function ($m) use ($row, $root, &$filled) {
            $value = $m[1] === 'value' && !is_array($row) ? $row : (self::lookup($row, $m[1]) ?? self::lookup($root, $m[1]));
            if (isset($m[2]) && is_numeric($value)) $value = number_format((float)$value, (int)$m[2]);
            $value = self::text($value);
            if ($value !== '') $filled = true;
            return $value;
        }, $template);
        return $filled ? trim(preg_replace('/\s+/u', ' ', $text)) : '';
    }

    /** Any value as one line of plain text. */
    public static function text($value) {
        if (is_bool($value)) return $value ? 'true' : 'false';
        if (!is_scalar($value)) return '';
        $text = preg_replace('#</?[a-z][^>]*>#i', ' ', (string)$value);
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        return mb_substr(trim(preg_replace('/\s+/u', ' ', $text)), 0, 300);
    }

    // --- Tables and fields ---

    /** Every place in the response that reads as a table, best candidates first. */
    public static function tables(array $data) {
        $found = [];
        $walk = function ($node, $path, $depth) use (&$walk, &$found) {
            if (count($found) >= 40) return;
            [$rank, $rows] = self::normalise($node);
            if ($rows) $found[] = ['rank' => $rank, 'path' => $path, 'count' => count($rows), 'fields' => self::columns($rows)];
            if ($depth >= 4 || array_is_list($node)) return;
            foreach ($node as $key => $value) {
                if (is_array($value) && $value) $walk($value, $path === '' ? (string)$key : "$path.$key", $depth + 1);
            }
        };
        $walk($data, '', 0);
        // A table without a single number cannot be drawn.
        $found = array_filter($found, fn($t) => in_array(true, array_column($t['fields'], 'numeric'), true));
        usort($found, fn($a, $b) => [$a['rank'], -$a['count']] <=> [$b['rank'], -$b['count']]);
        return array_slice($found, 0, 20);
    }

    /** The rows at one of those places, each a flat [field => value] list. */
    public static function table(array $data, $path) {
        $node = $path === '' ? $data : self::lookup($data, $path);
        return is_array($node) ? self::normalise($node)[1] : [];
    }

    /** @return array [how likely this is the table people want (0 is best), rows] */
    private static function normalise(array $node) {
        if (!$node) return [9, []];
        $values = array_values($node);
        if (array_is_list($node)) {
            if (is_array($node[0])) return [0, array_map(fn($row) => is_array($row) ? self::flatten($row) : [], $node)];
            return [4, array_map(fn($v) => ['value' => $v], $node)];
        }
        $lists = array_filter($node, fn($v) => is_array($v) && $v && array_is_list($v) && !is_array($v[0]));
        if (count($lists) >= 2 && count(array_unique(array_map('count', $lists))) === 1) {
            // Columns side by side: {"time": [...], "temperature": [...]}
            return [1, array_map(fn($i) => array_map(fn($list) => $list[$i], $lists), array_keys(reset($lists)))];
        }
        $objects = array_filter($values, fn($v) => is_array($v) && $v && !array_is_list($v));
        if (count($values) >= 2 && count($objects) === count($values) && array_intersect_key(...$values)) {
            // Named rows: {"london": {"sales": 1}, "leeds": {"sales": 2}}
            return [2, array_map(fn($key, $row) => ['key' => $key] + self::flatten($row), array_keys($node), $values)];
        }
        $numbers = array_filter($node, fn($v) => is_int($v) || is_float($v));
        if (count($numbers) >= 2) return [3, array_map(fn($key, $v) => ['key' => $key, 'value' => $v], array_keys($numbers), array_values($numbers))];
        return [9, []];
    }

    private static function flatten(array $node, $prefix = '', $depth = 0) {
        $out = [];
        foreach ($node as $key => $value) {
            $path = $prefix === '' ? (string)$key : "$prefix.$key";
            if (!is_array($value)) $out[$path] = $value;
            elseif ($depth < 3) $out += self::flatten($value, $path, $depth + 1);
        }
        return $out;
    }

    private static function columns(array $rows) {
        $out = [];
        foreach (array_slice($rows, 0, 20) as $row) {
            foreach ($row as $name => $value) {
                if (isset($out[$name]) || $value === null || $value === '' || count($out) >= 60) continue;
                $out[$name] = ['name' => (string)$name, 'example' => mb_substr(self::text($value), 0, 60), 'numeric' => self::number($value) !== null];
            }
        }
        return array_values($out);
    }

    /** Every single value in the response, each with the name that retrieves it. */
    public static function fields(array $data) {
        $out = [];
        $walk = function ($node, $prefix, $depth) use (&$walk, &$out) {
            foreach (array_is_list($node) ? array_slice($node, 0, 20) : $node as $key => $value) {
                if (count($out) >= 300) return;
                $path = $prefix === '' ? (string)$key : "$prefix.$key";
                if (is_array($value)) {
                    if ($depth < 6) $walk($value, $path, $depth + 1);
                } elseif (!preg_match('/[{}:]/', $path) && ($text = self::text($value)) !== '') {
                    $out[] = ['name' => $path, 'example' => mb_substr($text, 0, 60), 'numeric' => self::number($value) !== null];
                }
            }
        };
        $walk($data, '', 0);
        return $out;
    }

    /** What a ticker item can mention: its own fields first, then those of the whole response. */
    public static function itemFields($row, array $root) {
        $own = is_array($row) ? $row : ['value' => $row];
        $flat = self::flatten($own) + (array_is_list($root) ? [] : self::flatten($root));
        return array_values(array_filter(self::columns([$flat]), fn($f) => !preg_match('/[{}:]|\.\d+(\.|$)/', $f['name'])));
    }

    public static function number($value) {
        if (is_string($value)) $value = str_replace([',', ' '], '', $value);
        return is_numeric($value) ? $value + 0 : null;
    }
}
