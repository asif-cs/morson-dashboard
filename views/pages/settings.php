<?php
$ticker = $meta['ticker'];
$tabs = ['general' => 'General', 'branding' => 'Branding', 'screens' => 'Screens', 'live' => 'Live data', 'ticker' => 'News ticker', 'account' => 'Account', 'system' => 'Backups and system'];
?>
<header class="page-toolbar">
    <button class="icon-btn menu-btn" data-open-sidebar aria-label="Open menu"><i class="material-icons" aria-hidden="true">menu</i></button>
    <h1>Settings</h1>
    <span class="spacer"></span>
    <span id="saveStatus" class="save-status" role="status"></span>
</header>

<div class="settings">
    <div class="tabs" role="tablist" aria-label="Settings sections">
        <?php foreach ($tabs as $id => $label): ?>
            <button role="tab" id="tabbtn-<?= $id ?>" data-tab="<?= $id ?>" aria-controls="tab-<?= $id ?>"><?= $label ?></button>
        <?php endforeach ?>
    </div>

    <section id="tab-general" role="tabpanel" aria-labelledby="tabbtn-general" hidden>
        <div class="card">
            <label class="field"><span>App name</span>
                <input class="input" type="text" data-meta="appName" maxlength="80" value="<?= e($meta['appName']) ?>"></label>
            <label class="field"><span>Slideshow title</span>
                <input class="input" type="text" data-meta="dashboardName" maxlength="160" value="<?= e($meta['dashboardName']) ?>">
                <small>Shown in the browser tab on your screens.</small></label>
        </div>
        <div class="card">
            <h2>Playback</h2>
            <div class="two-col">
                <label class="field"><span>Seconds for new slides</span>
                    <input class="input" type="number" data-meta="defaultDuration" min="1" max="86400" value="<?= (int)$meta['defaultDuration'] ?>"></label>
                <label class="field"><span>Transition</span>
                    <select class="input" data-meta="transition">
                        <?php foreach (['fade' => 'Fade', 'slide' => 'Slide', 'zoom' => 'Zoom', 'none' => 'None'] as $value => $label): ?>
                            <option value="<?= $value ?>" <?= $meta['transition'] === $value ? 'selected' : '' ?>><?= $label ?></option>
                        <?php endforeach ?>
                    </select></label>
            </div>
        </div>
        <div class="card">
            <h2>Editing</h2>
            <label class="switch-row"><span><strong>Save automatically</strong><small>When off, slides save only when you press Save.</small></span>
                <input type="checkbox" class="switch" data-meta="autoSave" <?= $meta['autoSave'] ? 'checked' : '' ?>></label>
            <label class="field"><span>Theme on this device</span>
                <select class="input" id="themePreferenceSelect">
                    <option value="system">Match the system</option><option value="light">Light</option><option value="dark">Dark</option>
                </select></label>
        </div>
    </section>

    <section id="tab-branding" role="tabpanel" aria-labelledby="tabbtn-branding" hidden>
        <div class="card">
            <h2>Accent colour</h2>
            <div class="accent-row">
                <label class="swatch large" style="background-color: <?= e($meta['accentColor']) ?>"><input type="color" id="accentPicker" value="<?= e($meta['accentColor']) ?>" aria-label="Accent colour"></label>
                <?php foreach (['#2563eb' => 'Blue', '#ef4444' => 'Red', '#10b981' => 'Green', '#f59e0b' => 'Amber', '#8b5cf6' => 'Violet', '#16181d' => 'Black'] as $hex => $name): ?>
                    <button class="swatch" data-accent="<?= $hex ?>" style="background-color: <?= $hex ?>" aria-label="<?= $name ?>" title="<?= $name ?>"></button>
                <?php endforeach ?>
            </div>
            <small>Used for buttons, new charts and new shapes.</small>
        </div>
        <div class="card">
            <h2>Logo</h2>
            <div class="logo-row">
                <div class="logo-preview" id="logoPreview"><?php if ($meta['appLogo']): ?><img src="<?= e($meta['appLogo']) ?>" alt="Current logo"><?php else: ?><i class="material-icons" aria-hidden="true">image</i><?php endif ?></div>
                <button class="btn btn-secondary" id="logoChoose">Choose image</button>
                <button class="btn btn-ghost" id="logoRemove" <?= $meta['appLogo'] ? '' : 'hidden' ?>>Remove</button>
            </div>
        </div>
    </section>

    <section id="tab-screens" role="tabpanel" aria-labelledby="tabbtn-screens" hidden>
        <div class="card">
            <h2>Screens</h2>
            <p class="muted">Each screen has its own link. Choose what it shows from a slide's menu or its settings. Anyone with the link can watch.</p>
            <ul class="plain-list" id="screenList"></ul>
            <form class="inline-form" id="screenForm">
                <input class="input" name="name" maxlength="60" placeholder="Name of a new screen" aria-label="Name of a new screen" required>
                <button class="btn btn-secondary">Add screen</button>
            </form>
        </div>
    </section>

    <section id="tab-live" role="tabpanel" aria-labelledby="tabbtn-live" hidden>
        <div class="card">
            <div class="card-head"><h2>APIs</h2><button class="btn btn-secondary btn-sm" id="sourceAdd"><i class="material-icons" aria-hidden="true">add</i>Connect an API</button></div>
            <p class="muted">Charts, key figures and the news ticker can take their contents from these. In the editor, select a chart or figure and press Live data.</p>
            <ul class="plain-list" id="sourceList"></ul>
        </div>
    </section>

    <section id="tab-ticker" role="tabpanel" aria-labelledby="tabbtn-ticker" hidden>
        <div class="ticker-preview" id="tickerPreview" aria-hidden="true"></div>
        <div class="card">
            <label class="switch-row"><span><strong>Show the news ticker</strong><small>Scrolls along the bottom of every slide.</small></span>
                <input type="checkbox" class="switch" id="tickerEnabled" <?= $ticker['enabled'] ? 'checked' : '' ?>></label>
            <label class="field"><span>Speed</span>
                <span class="range-row"><small>Slower</small><input type="range" id="tickerSpeed" min="10" max="200" value="<?= 210 - (int)$ticker['speed'] ?>"><small>Faster</small></span></label>
            <div class="color-fields">
                <div class="color-field"><label class="swatch" style="background-color: <?= e($ticker['backgroundColor']) ?>"><input type="color" id="tickerBg" value="<?= e($ticker['backgroundColor']) ?>" aria-label="Ticker background"></label><span>Background</span></div>
                <div class="color-field"><label class="swatch" style="background-color: <?= e($ticker['textColor']) ?>"><input type="color" id="tickerText" value="<?= e($ticker['textColor']) ?>" aria-label="Ticker text"></label><span>Text</span></div>
            </div>
        </div>
        <div class="card">
            <div class="card-head"><h2>News items</h2><button class="btn btn-secondary btn-sm" id="tickerAdd"><i class="material-icons" aria-hidden="true">add</i>Add item</button></div>
            <ul class="plain-list" id="tickerItems"></ul>
            <p class="muted" id="tickerNone" hidden>No news items. The ticker stays off screen until you add one.</p>
        </div>
        <div class="card">
            <h2>Items from an API</h2>
            <p class="muted">Added after your own news items.</p>
            <div class="field"><span>API</span><div id="tickerSource"></div></div>
            <div id="tickerLive" class="form-section" hidden>
                <label class="field"><span>Text for each item</span>
                    <input class="input" type="text" id="liveTemplate" maxlength="500" placeholder="Leave empty to use the title" autocomplete="off">
                    <small>Click values below to add them, for example {name}: {price:2}. The :2 rounds to two decimals.</small></label>
                <div id="liveFields"></div>
                <div class="two-col">
                    <label class="field"><span>Where the list is (optional)</span>
                        <input class="input" type="text" id="livePath" maxlength="200" placeholder="Found automatically" autocomplete="off" spellcheck="false"></label>
                    <label class="field"><span>Most items to show</span><input class="input" type="number" id="liveLimit" min="1" max="50"></label>
                </div>
                <p id="liveMessage" class="form-message" role="status"></p>
            </div>
        </div>
    </section>

    <section id="tab-account" role="tabpanel" aria-labelledby="tabbtn-account" hidden>
        <form class="card" id="passwordForm">
            <h2>Change password</h2>
            <input type="text" name="username" value="<?= e(Auth::user()) ?>" autocomplete="username" hidden>
            <label class="field"><span>Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
            <label class="field"><span>New password (at least <?= Auth::MIN_PASSWORD ?> characters)</span><input class="input" type="password" name="new" minlength="<?= Auth::MIN_PASSWORD ?>" autocomplete="new-password" required></label>
            <label class="field"><span>New password again</span><input class="input" type="password" name="repeat" autocomplete="new-password" required></label>
            <button class="btn btn-primary">Change password</button>
            <p id="passwordMessage" class="form-message" role="status"></p>
        </form>
    </section>

    <section id="tab-system" role="tabpanel" aria-labelledby="tabbtn-system" hidden>
        <div class="card">
            <h2>Backup file</h2>
            <p class="muted">One file with every slide, setting and image. Use it to move to another server.</p>
            <div class="button-row">
                <form method="POST" action="dashboard.php">
                    <input type="hidden" name="action" value="backup_config"><input type="hidden" name="csrf" value="<?= e(Auth::csrfToken()) ?>">
                    <button class="btn btn-secondary"><i class="material-icons" aria-hidden="true">download</i>Download backup</button>
                </form>
                <button class="btn btn-secondary" id="restoreBtn"><i class="material-icons" aria-hidden="true">upload</i>Restore from file</button>
                <input type="file" id="restoreFile" accept=".zip,.json" hidden>
            </div>
        </div>
        <div class="card"><h2>Restore points</h2><ul class="plain-list scroll-list" id="snapshotList"></ul></div>
        <div class="card"><h2>Deleted slides</h2><p class="muted">Kept for 30 days.</p><ul class="plain-list scroll-list" id="deletedList"></ul></div>
        <div class="card">
            <h2>Images</h2>
            <p id="storageSummary" class="muted">Checking…</p>
            <div class="unused-grid" id="unusedGrid"></div>
            <button class="btn btn-secondary" id="cleanupBtn" hidden>Delete unused images</button>
        </div>
        <div class="card"><h2>Server</h2><dl class="health-list" id="healthList"></dl></div>
        <div class="card danger-card">
            <div><h2>Factory reset</h2><p class="muted">Removes every slide and setting.</p></div>
            <button class="btn btn-danger" id="resetBtn">Reset everything</button>
        </div>
    </section>
</div>
