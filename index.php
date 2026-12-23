<?php
// File: index.php
// Description: Sign-in page. On a fresh install it creates the first account instead.

require_once __DIR__ . '/app/bootstrap.php';

$setup = Auth::needsSetup();
if (!$setup && Auth::check()) {
    header('Location: dashboard.php');
    exit;
}

$error = '';
$username = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $username = is_string($_POST['username'] ?? null) ? trim($_POST['username']) : '';
    $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
    try {
        Auth::requireCsrf();
        if ($setup) Auth::createFirstUser($username, $password);
        if (Auth::login($username, $password)) {
            header('Location: dashboard.php');
            exit;
        }
        $error = 'That username and password do not match.';
    } catch (UserError $e) {
        $error = $e->getMessage();
        http_response_code($e->getCode());
    }
}

$meta = (new DashboardService())->getMeta();
$title = ($setup ? 'Create your account' : 'Sign in') . ' | ' . $meta['appName'];
send_page_headers();
?>
<!DOCTYPE html>
<html lang="en">
<head><?php include 'views/layouts/head.php' ?></head>
<body class="login-page">
<main class="login-card">
    <div class="login-brand">
        <?php if ($meta['appLogo']): ?><img src="<?= e($meta['appLogo']) ?>" alt=""><?php endif ?>
        <h1><?= $setup ? 'Create your account' : e($meta['appName']) ?></h1>
        <?php if ($setup): ?><p class="muted">This is a new install. The first account manages all slides and settings.</p><?php endif ?>
    </div>

    <?php if ($error): ?><p class="notice error" role="alert"><i class="material-icons" aria-hidden="true">error</i><?= e($error) ?></p><?php endif ?>

    <form method="POST">
        <input type="hidden" name="csrf" value="<?= e(Auth::csrfToken()) ?>">
        <label class="field"><span>Username</span>
            <input class="input" name="username" value="<?= e($username) ?>" autocomplete="username" autocapitalize="none" required <?= $username === '' ? 'autofocus' : '' ?>>
        </label>
        <label class="field"><span>Password<?= $setup ? ' (at least ' . Auth::MIN_PASSWORD . ' characters)' : '' ?></span>
            <input class="input" type="password" name="password" autocomplete="<?= $setup ? 'new-password' : 'current-password' ?>" required <?= $username !== '' ? 'autofocus' : '' ?>>
        </label>
        <button class="btn btn-primary btn-block"><?= $setup ? 'Create account' : 'Sign in' ?></button>
    </form>
</main>
</body>
</html>
