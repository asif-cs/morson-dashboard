<?php
// File: app/Router.php
// Description: Dispatches POST actions to controllers and turns results and errors into responses.

class Router {
    private $routes = [];

    /** @param array $callback [ClassName, MethodName] */
    public function post($action, $callback) {
        $this->routes[$action] = $callback;
    }

    public function dispatch() {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') return;

        try {
            // PHP silently empties $_POST when a request exceeds post_max_size.
            if (!$_POST && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
                throw new UserError('That is larger than this server accepts (' . ini_get('post_max_size') . ').', 413);
            }
            Auth::requireCsrf();
            $route = $this->routes[$_POST['action'] ?? ''] ?? null;
            if (!$route) throw new UserError('Unknown action.', 404);

            [$class, $method] = $route;
            self::json(['success' => true] + ((new $class())->$method() ?? []));
        } catch (UserError $e) {
            self::json(['success' => false, 'error' => $e->getMessage()] + $e->extra, $e->getCode());
        } catch (Throwable $e) {
            error_log('Morson: ' . $e);
            self::json(['success' => false, 'error' => 'Something went wrong on the server. Details are in the PHP error log.'], 500);
        }
    }

    /** @param callable|null $after Slow work to do once the response is on its way. */
    public static function json($data, $status = 200, $after = null) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        $body = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($after) self::finish($body, $after);
        else echo $body;
        exit;
    }

    private static function finish($body, $after) {
        ignore_user_abort(true);
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        // The length tells the browser it has everything, although the script is still running.
        if (!ini_get('zlib.output_compression')) header('Content-Length: ' . strlen($body));
        header('Connection: close');
        echo $body;
        while (ob_get_level()) ob_end_flush();
        flush();
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        try {
            $after();
        } catch (Throwable $e) {
            error_log('Morson: ' . $e);
        }
    }

    /** Read a JSON-encoded POST field that must hold an array or object. */
    public static function input($field) {
        $value = json_decode($_POST[$field] ?? '', true);
        if (!is_array($value)) throw new UserError("The request is missing \"$field\".");
        return $value;
    }

    /** Read a JSON-encoded list of ids. */
    public static function ids($field = 'ids') {
        $ids = array_values(array_filter(self::input($field), 'is_string'));
        if (!$ids) throw new UserError('No slides were selected.');
        return $ids;
    }
}
