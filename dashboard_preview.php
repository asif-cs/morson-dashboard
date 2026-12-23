<?php
// File: dashboard_preview.php
// Description: The slideshow for screens. Public by design, so a kiosk needs no login.
//   ?screen=ID  the slides for one screen; without it, the main screen
//   ?slide=ID   shows one slide on its own, hidden or not (signed-in users only)
//   ?feed=1     returns the deck as JSON if it differs from ?version=

require_once __DIR__ . '/app/bootstrap.php';

$single = is_string($_GET['slide'] ?? null) && $_GET['slide'] !== '' ? $_GET['slide'] : null;
if ($single !== null) Auth::requireLogin();

$screen = is_string($_GET['screen'] ?? null) && $_GET['screen'] !== '' ? $_GET['screen'] : 'main';
$known = isset($_GET['feed']) && is_string($_GET['version'] ?? null) ? $_GET['version'] : null;
$feed = (new DashboardService())->getPublicFeed($single, $screen, $known);
$sources = $feed['sources'];
unset($feed['sources']);
$scripts = ['assets/vendor/chart.min.js', 'assets/js/utils/formatting.js', 'assets/js/core/slide-renderer.js', 'assets/js/dashboard/player.js'];
$styles = ['assets/vendor/fonts.css', 'assets/css/modules/base.css', 'assets/css/modules/stage.css', 'assets/css/modules/player.css'];

// Changes when the player's own code changes, which tells running screens to reload.
$build = substr(sha1(implode(array_map('asset', array_merge($scripts, $styles)))), 0, 12);

if (isset($_GET['feed'])) {
    Router::json(['build' => $build, 'feed' => $feed['version'] !== $known ? $feed : null], 200,
        $sources ? fn() => (new LiveData())->refreshDue($sources) : null);
}

$meta = $feed['meta'];
send_page_headers();
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title><?= e($meta['dashboardName']) ?></title>
    <?php if ($meta['appLogo']): ?><link rel="icon" href="<?= e($meta['appLogo']) ?>"><?php endif ?>
    <?php foreach ($styles as $style): ?>
    <link rel="stylesheet" href="<?= asset($style) ?>">
    <?php endforeach ?>
</head>
<body class="player">
<main id="playerStage" class="player-stage" aria-label="<?= e($meta['dashboardName']) ?>"></main>

<div class="player-controls">
    <button id="playerPrev" title="Previous (Left arrow)" aria-label="Previous slide"><i class="material-icons" aria-hidden="true">chevron_left</i></button>
    <button id="playerPause" title="Pause (Space)" aria-label="Pause (Space)"><i class="material-icons" aria-hidden="true">pause</i></button>
    <button id="playerNext" title="Next (Right arrow)" aria-label="Next slide"><i class="material-icons" aria-hidden="true">chevron_right</i></button>
    <button id="playerFullscreen" title="Full screen (F)" aria-label="Full screen"><i class="material-icons" aria-hidden="true">fullscreen</i></button>
    <div class="player-progress"><div id="playerProgress"></div></div>
</div>

<script nonce="<?= csp_nonce() ?>">window.Morson = <?= js(['feed' => $feed, 'build' => $build, 'single' => $single, 'screen' => $screen]) ?>;</script>
<?php foreach ($scripts as $script): ?>
<script src="<?= asset($script) ?>"></script>
<?php endforeach ?>
</body>
</html>
