<?php
// Shared <head>. Expects $title and $meta.
$accent = $meta['accentColor'];
?>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= e($title) ?></title>
<?php if ($meta['appLogo']): ?><link rel="icon" href="<?= e($meta['appLogo']) ?>"><?php endif ?>

<script nonce="<?= csp_nonce() ?>">
    // Before first paint, so the page never flashes the wrong theme or sidebar width.
    (function (root) {
        try {
            var saved = localStorage.getItem('morson_theme_preference') || 'system';
            var dark = saved === 'dark' || (saved === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
            root.dataset.theme = dark ? 'dark' : 'light';
            root.classList.toggle('sidebar-collapsed', localStorage.getItem('morson_sidebar_collapsed') === 'true');
        } catch (e) { /* storage blocked: defaults are fine */ }
    })(document.documentElement);
</script>
<link rel="stylesheet" href="<?= asset('assets/vendor/fonts.css') ?>">
<?php foreach (['variables', 'modules/base', 'modules/components', 'modules/layout', 'modules/stage', 'modules/dashboard', 'modules/editor', 'modules/settings'] as $css): ?>
<link rel="stylesheet" href="<?= asset("assets/css/$css.css") ?>">
<?php endforeach ?>
<style>:root { --color-primary: <?= e($accent) ?>; --on-primary: <?= on_color($accent) ?>; }</style>
