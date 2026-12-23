<aside class="app-sidebar" id="mainSidebar" aria-label="Main navigation">
    <div class="brand-row">
        <a href="dashboard.php" class="brand">
            <span class="brand-logo"><?php if ($meta['appLogo']): ?><img src="<?= e($meta['appLogo']) ?>" alt=""><?php else: ?><i class="material-icons" aria-hidden="true">slideshow</i><?php endif ?></span>
            <span class="brand-text"><?= e($meta['appName']) ?></span>
        </a>
        <button class="icon-btn" id="toggleSidebarBtn"><i class="material-icons" aria-hidden="true">first_page</i></button>
    </div>

    <nav class="nav-group">
        <a href="dashboard.php" class="nav-item <?= $view === 'overview' ? 'active' : '' ?>" <?= $view === 'overview' ? 'aria-current="page"' : '' ?> title="Slides">
            <i class="material-icons" aria-hidden="true">grid_view</i><span class="nav-text">Slides</span></a>
        <a href="dashboard.php?view=settings" class="nav-item <?= $view === 'settings' ? 'active' : '' ?>" <?= $view === 'settings' ? 'aria-current="page"' : '' ?> title="Settings">
            <i class="material-icons" aria-hidden="true">tune</i><span class="nav-text">Settings</span></a>
    </nav>

    <?php if ($activeSlide): ?>
    <nav class="slide-list" id="slideList" aria-label="All slides">
        <?php foreach ($data['slides'] as $i => $s): $isActive = $s['id'] === $activeSlide['id'] ?>
            <div class="slide-row" data-slide-id="<?= e($s['id']) ?>" data-slide-name="<?= e($s['name']) ?>">
                <a href="dashboard.php?view=slide_editor&amp;slide_id=<?= e($s['id']) ?>" title="<?= e($s['name']) ?>"
                   class="slide-link <?= $isActive ? 'active' : '' ?> <?= $s['hidden'] ? 'is-hidden' : '' ?>" <?= $isActive ? 'aria-current="true"' : '' ?>>
                    <span class="slide-link-number"><?= $i + 1 ?></span><span class="slide-link-name"><?= e($s['name']) ?></span></a>
            </div>
        <?php endforeach ?>
        <button class="slide-link" data-new-slide="<?= e($activeSlide['id']) ?>" title="New slide">
            <span class="slide-link-number"><i class="material-icons" aria-hidden="true">add</i></span><span class="slide-link-name">New slide</span></button>
    </nav>
    <?php endif ?>

    <div class="sidebar-footer">
        <a class="nav-item" href="dashboard_preview.php" target="_blank" title="Open slideshow">
            <i class="material-icons" aria-hidden="true">play_circle</i><span class="nav-text">Open slideshow</span></a>
        <button class="nav-item" id="themeToggle" title="Switch theme">
            <i class="material-icons" aria-hidden="true">dark_mode</i><span class="nav-text">Dark theme</span></button>
        <form method="POST" action="dashboard.php">
            <input type="hidden" name="action" value="logout">
            <input type="hidden" name="csrf" value="<?= e(Auth::csrfToken()) ?>">
            <button class="nav-item" title="Sign out"><i class="material-icons" aria-hidden="true">logout</i>
                <span class="nav-text">Sign out <span class="muted"><?= e(Auth::user()) ?></span></span></button>
        </form>
    </div>
</aside>
<div class="sidebar-overlay" id="sidebarOverlay"></div>
