<?php
// File: dashboard.php
// Description: Front controller for signed-in pages. POST runs an action, GET renders a view.

require_once __DIR__ . '/app/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] === 'POST' && !Auth::check()) {
    Router::json(['success' => false, 'error' => 'You have been signed out. Sign in again in another tab, then retry.'], 401);
}
Auth::requireLogin();

$router = new Router();

// Slides
$router->post('get_slides',          [SlideController::class, 'all']);
$router->post('add_slide',           [SlideController::class, 'add']);
$router->post('save_slide',          [SlideController::class, 'save']);
$router->post('duplicate_slides',    [SlideController::class, 'duplicate']);
$router->post('update_slides',       [SlideController::class, 'update']);
$router->post('delete_slides',       [SlideController::class, 'delete']);
$router->post('undelete_slides',     [SlideController::class, 'undelete']);
$router->post('reorder_slides',      [SlideController::class, 'reorder']);

// Settings, backups and media
$router->post('save_meta',           [SystemController::class, 'saveMeta']);
$router->post('add_screen',          [SystemController::class, 'addScreen']);
$router->post('rename_screen',       [SystemController::class, 'renameScreen']);
$router->post('remove_screen',       [SystemController::class, 'removeScreen']);
$router->post('save_source',         [SystemController::class, 'saveSource']);
$router->post('remove_source',       [SystemController::class, 'removeSource']);
$router->post('inspect_source',      [SystemController::class, 'inspectSource']);
$router->post('preview_element',     [SystemController::class, 'previewElement']);
$router->post('preview_ticker',      [SystemController::class, 'previewTicker']);
$router->post('backup_config',       [SystemController::class, 'downloadBackup']);
$router->post('restore_config',      [SystemController::class, 'restoreBackup']);
$router->post('list_restore_points', [SystemController::class, 'listRestorePoints']);
$router->post('restore_snapshot',    [SystemController::class, 'restoreSnapshot']);
$router->post('factory_reset',       [SystemController::class, 'factoryReset']);
$router->post('list_media',          [SystemController::class, 'listMedia']);
$router->post('analyze_storage',     [SystemController::class, 'analyzeStorage']);
$router->post('cleanup_storage',     [SystemController::class, 'cleanupStorage']);
$router->post('get_system_health',   [SystemController::class, 'getSystemHealth']);

// Account
$router->post('change_password',     [AuthController::class, 'changePassword']);
$router->post('logout',              [AuthController::class, 'logout']);

$router->dispatch();

// --- Views ---

$data = (new DashboardService())->getFilledData();
$sources = (new LiveData())->all();
$meta = $data['meta'];
$view = in_array($_GET['view'] ?? '', ['settings', 'slide_editor'], true) ? $_GET['view'] : 'overview';
$activeSlide = null;

if ($view === 'slide_editor') {
    foreach ($data['slides'] as $slide) {
        if ($slide['id'] === ($_GET['slide_id'] ?? '')) $activeSlide = $slide;
    }
    if (!$activeSlide) {
        header('Location: dashboard.php');
        exit;
    }
}

$page = ['csrf' => Auth::csrfToken()];
if ($view === 'slide_editor') $page += ['slide' => $activeSlide, 'meta' => $meta];
else $page += ['data' => $view === 'settings' ? ['meta' => $meta] : $data];
if ($view === 'settings') {
    // How many places use each API, and how many slides would be left without a screen.
    $page['usage'] = array_count_values(array_merge(LiveData::used([], ['enabled' => true] + $meta['ticker']),
        ...array_map(fn($s) => LiveData::used([$s], []), $data['slides'])));
    $page['onlyScreens'] = array_values(array_filter(array_column($data['slides'], 'screens')));
}
if ($view !== 'overview') $page['sources'] = $sources;

$scripts = ['utils/formatting', 'core/api', 'core/ui', 'core/global', 'core/screens'];
if ($view !== 'overview') $scripts[] = 'core/live-data';
if ($view !== 'settings') $scripts[] = 'core/slide-renderer';
if ($view === 'overview') array_push($scripts, 'core/sortable', 'dashboard/overview');
if ($view === 'settings') $scripts[] = 'settings/main';
if ($view === 'slide_editor') {
    array_push($scripts, 'core/sortable', 'core/app-state', 'editor/canvas-manager', 'editor/layout-tools', 'editor/element_properties',
        'editor/chart-data-modal', 'editor/slide_settings', 'editor/editor-core');
}

$title = ($activeSlide['name'] ?? ['settings' => 'Settings', 'overview' => 'Slides'][$view] ?? '') . ' | ' . $meta['appName'];
send_page_headers();
?>
<!DOCTYPE html>
<html lang="en">
<head><?php include 'views/layouts/head.php' ?></head>
<body>
<div class="app-layout">
    <?php include 'views/layouts/sidebar.php' ?>
    <main class="app-main">
        <?php if (Auth::usesDefaultPassword()): ?>
            <p class="notice warning page-notice" id="passwordWarning"><i class="material-icons" aria-hidden="true">lock_open</i>
                <span>This account still has the default password, so anyone who can reach this page can sign in.</span>
                <a href="dashboard.php?view=settings#account">Change it</a></p>
        <?php endif ?>
        <?php if ($view === 'overview' && ($failing = array_column(array_filter($sources, fn($s) => $s['error']), 'name'))): ?>
            <p class="notice warning page-notice"><i class="material-icons" aria-hidden="true">sync_problem</i>
                <span>Live data is not updating from <?= e(implode(', ', $failing)) ?>. Screens show the last known values.</span>
                <a href="dashboard.php?view=settings#live">See why</a></p>
        <?php endif ?>
        <?php include ['overview' => 'views/pages/dashboard_overview.php', 'settings' => 'views/pages/settings.php', 'slide_editor' => 'views/partials/slide_editor.php'][$view] ?>
    </main>
</div>

<script nonce="<?= csp_nonce() ?>">window.Morson = <?= js($page) ?>;</script>
<?php if ($view !== 'settings'): ?><script src="<?= asset('assets/vendor/chart.min.js') ?>"></script><?php endif ?>
<?php foreach ($scripts as $script): ?>
<script src="<?= asset("assets/js/$script.js") ?>"></script>
<?php endforeach ?>
</body>
</html>
