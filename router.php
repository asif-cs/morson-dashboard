<?php
// File: router.php
// Description: Local development only: php -S localhost:8000 router.php
// PHP's built-in server ignores .htaccess, so the same rules are applied here.

$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
if (preg_match('#(^|/)\.|\.\.|^/+(app|data|views|tests)(/|$)|^/+(router\.php|README\.md)$#i', $path)) {
    http_response_code(403);
    exit('Forbidden');
}

// Serve images from MORSON_UPLOAD_DIR when it has been moved.
$uploads = getenv('MORSON_UPLOAD_DIR');
if ($uploads && preg_match('#^/uploads/([A-Za-z0-9_.-]+)$#', $path, $m) && is_file("$uploads/$m[1]")) {
    $types = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif', 'webp' => 'image/webp', 'svg' => 'image/svg+xml'];
    header('Content-Type: ' . ($types[pathinfo($m[1], PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
    header('X-Content-Type-Options: nosniff');
    readfile("$uploads/$m[1]");
    return true;
}
return false;
