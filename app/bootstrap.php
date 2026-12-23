<?php
// File: app/bootstrap.php
// Description: Shared setup for every entry point: paths, helpers, security headers, class loading.

const MORSON_ROOT = __DIR__ . '/..';

// Both directories can be moved (ideally outside the web root) with environment variables.
define('MORSON_DATA_DIR', rtrim(getenv('MORSON_DATA_DIR') ?: MORSON_ROOT . '/data', '/'));
define('MORSON_UPLOAD_DIR', rtrim(getenv('MORSON_UPLOAD_DIR') ?: MORSON_ROOT . '/uploads', '/'));

ini_set('display_errors', '0');
ini_set('log_errors', '1');

spl_autoload_register(function ($class) {
    foreach (['/', '/Controllers/'] as $dir) {
        $file = __DIR__ . $dir . $class . '.php';
        if (is_file($file)) {
            require_once $file;
            return;
        }
    }
});

/** Error that is safe to show to the person using the app. */
class UserError extends RuntimeException {
    public $extra;
    public function __construct($message, $status = 400, array $extra = []) {
        parent::__construct($message, $status);
        $this->extra = $extra;
    }
}

/** Escape for HTML text and attributes. */
function e($value) {
    return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Encode for embedding inside a <script> block. */
function js($value) {
    return json_encode($value, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
        | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
}

/** Asset URL that changes whenever the file does, so browsers never run stale code. */
function asset($path) {
    return $path . '?v=' . (@filemtime(MORSON_ROOT . '/' . $path) ?: '0');
}

function csp_nonce() {
    static $nonce = null;
    return $nonce ??= base64_encode(random_bytes(16));
}

function send_page_headers() {
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-" . csp_nonce() . "'; "
        . "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self'; "
        . "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'");
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('Cache-Control: no-store');
}

/** Black or white, whichever reads better on the given colour (WCAG contrast). */
function on_color($hex) {
    if (!preg_match('/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i', $hex, $m)) return '#ffffff';
    $lin = fn($h) => ($c = hexdec($h) / 255) <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
    $l = 0.2126 * $lin($m[1]) + 0.7152 * $lin($m[2]) + 0.0722 * $lin($m[3]);
    return (1.05 / ($l + 0.05)) >= 3.6 ? '#ffffff' : '#16181d';
}
