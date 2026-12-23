<?php
// File: app/Auth.php
// Description: Accounts (bcrypt hashes in users.json), sessions, CSRF tokens and login throttling.

class Auth {
    private const MAX_FAILURES = 10;
    private const WINDOW = 900; // seconds
    public const MIN_PASSWORD = 10;

    private static function usersFile() {
        return MORSON_DATA_DIR . '/users.json';
    }

    private static function users() {
        $file = self::usersFile();
        $users = is_file($file) ? json_decode(file_get_contents($file), true) : [];
        return is_array($users) ? $users : [];
    }

    private static function saveUsers(array $users) {
        if (!is_dir(MORSON_DATA_DIR)) mkdir(MORSON_DATA_DIR, 0750, true);
        // Write then rename: a crash can never leave a half-written file that locks everyone out.
        $tmp = self::usersFile() . '.' . bin2hex(random_bytes(4));
        if (file_put_contents($tmp, json_encode($users, JSON_PRETTY_PRINT)) === false || !chmod($tmp, 0600) || !rename($tmp, self::usersFile())) {
            throw new UserError('The account file could not be written. Check the data folder permissions.', 500);
        }
    }

    /** True on a fresh install, before anyone has created an account. */
    public static function needsSetup() {
        return !is_file(self::usersFile());
    }

    public static function createFirstUser($username, $password) {
        if (!self::needsSetup()) throw new UserError('An account already exists.', 403);
        if (!preg_match('/^[A-Za-z0-9_.@-]{2,60}$/', $username)) {
            throw new UserError('Use 2 to 60 letters, numbers or . _ @ - for the username.');
        }
        self::checkStrength($password, $username);
        self::saveUsers([$username => password_hash($password, PASSWORD_DEFAULT)]);
    }

    private static function checkStrength($password, $username) {
        if (strlen($password) < self::MIN_PASSWORD) throw new UserError('Use at least ' . self::MIN_PASSWORD . ' characters for the password.');
        if (strlen($password) > 72) throw new UserError('Use 72 characters or fewer for the password.');
        if (strcasecmp($password, $username) === 0) throw new UserError('The password cannot be the username.');
    }

    public static function initSession() {
        if (session_status() !== PHP_SESSION_NONE) return;
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
        ini_set('session.use_strict_mode', '1');
        session_start();
    }

    public static function login($username, $password) {
        self::initSession();
        $pdo = Database::getInstance()->getConnection();
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';

        $pdo->prepare('DELETE FROM login_attempts WHERE at < ?')->execute([time() - self::WINDOW]);
        $count = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip = ?');
        $count->execute([$ip]);
        if ($count->fetchColumn() >= self::MAX_FAILURES) {
            throw new UserError('Too many failed attempts. Wait 15 minutes, then try again.', 429);
        }

        $users = self::users();
        // Verify against a dummy hash for unknown users, so timing does not reveal which names exist.
        $hash = $users[$username] ?? password_hash('no such user', PASSWORD_DEFAULT);
        if (!password_verify($password, $hash) || !isset($users[$username])) {
            $pdo->prepare('INSERT INTO login_attempts (ip, at) VALUES (?, ?)')->execute([$ip, time()]);
            return false;
        }

        session_regenerate_id(true);
        $_SESSION['user_logged_in'] = true;
        $_SESSION['username'] = $username;
        $_SESSION['default_password'] = $password === 'admin';
        // Ties the session to this password: changing it signs out every other session.
        $_SESSION['credential'] = sha1($hash);
        $pdo->prepare('DELETE FROM login_attempts WHERE ip = ?')->execute([$ip]);
        return true;
    }

    public static function changePassword($current, $new) {
        $users = self::users();
        $user = self::user();
        if (!isset($users[$user]) || !password_verify($current, $users[$user])) {
            throw new UserError('The current password is not right.');
        }
        self::checkStrength($new, $user);
        $users[$user] = password_hash($new, PASSWORD_DEFAULT);
        self::saveUsers($users);
        session_regenerate_id(true);
        $_SESSION['default_password'] = false;
        $_SESSION['credential'] = sha1($users[$user]);
    }

    public static function usesDefaultPassword() {
        return !empty($_SESSION['default_password']);
    }

    public static function logout() {
        self::initSession();
        $_SESSION = [];
        $p = session_get_cookie_params();
        setcookie(session_name(), '', ['expires' => time() - 42000, 'path' => $p['path'], 'secure' => $p['secure'],
            'httponly' => $p['httponly'], 'samesite' => $p['samesite']]);
        session_destroy();
    }

    public static function check() {
        self::initSession();
        if (empty($_SESSION['user_logged_in'])) return false;
        $hash = self::users()[$_SESSION['username']] ?? null;
        return $hash !== null && hash_equals(sha1($hash), $_SESSION['credential'] ?? '');
    }

    public static function requireLogin() {
        if (!self::check()) {
            header('Location: index.php');
            exit;
        }
    }

    public static function user() {
        self::initSession();
        return $_SESSION['username'] ?? 'Guest';
    }

    public static function csrfToken() {
        self::initSession();
        return $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    public static function requireCsrf() {
        $given = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf'] ?? '';
        if (!is_string($given) || !hash_equals(self::csrfToken(), $given)) {
            throw new UserError('Your session has expired. Reload the page and try again.', 419);
        }
    }
}
