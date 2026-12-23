<header class="page-toolbar">
    <button class="icon-btn menu-btn" data-open-sidebar aria-label="Open menu"><i class="material-icons" aria-hidden="true">menu</i></button>
    <h1>Slides</h1>
    <span class="muted" id="deckSummary"></span>
    <span class="spacer"></span>
    <select class="input screen-filter" id="screenFilter" aria-label="Show slides for" hidden></select>
    <a class="btn btn-secondary" id="screensLink" href="dashboard.php?view=settings#screens" title="Screens"><i class="material-icons" aria-hidden="true">tv</i><span>Screens</span></a>
    <button class="btn btn-primary" data-new-slide=""><i class="material-icons" aria-hidden="true">add</i>New slide</button>
</header>

<div id="slideGrid" class="slide-grid"></div>

<div id="gridEmpty" class="empty-state" hidden>
    <i class="material-icons" aria-hidden="true">slideshow</i>
    <h2>No slides yet</h2>
    <p>Create the first one and it appears on your screens within seconds.</p>
    <button class="btn btn-primary" data-new-slide="">New slide</button>
</div>

<div id="bulkBar" class="bulk-bar" role="toolbar" aria-label="Actions for selected slides" hidden>
    <strong id="bulkCount"></strong>
    <button class="btn btn-ghost btn-sm" id="bulkAll">Select all</button>
    <form id="bulkDuration" class="bulk-duration">
        <input class="input" type="number" name="seconds" min="1" max="86400" value="<?= (int)$meta['defaultDuration'] ?>" aria-label="Seconds on screen">
        <button class="btn btn-ghost btn-sm">Set seconds</button>
    </form>
    <button class="btn btn-ghost btn-sm" id="bulkHide"><i class="material-icons" aria-hidden="true">visibility_off</i><span>Hide</span></button>
    <button class="btn btn-ghost btn-sm" id="bulkScreens" hidden><i class="material-icons" aria-hidden="true">tv</i>Screens</button>
    <button class="btn btn-ghost btn-sm" id="bulkDuplicate"><i class="material-icons" aria-hidden="true">content_copy</i>Duplicate</button>
    <button class="btn btn-danger-quiet btn-sm" id="bulkDelete"><i class="material-icons" aria-hidden="true">delete</i>Delete</button>
    <button class="icon-btn" id="bulkClear" aria-label="Clear selection"><i class="material-icons" aria-hidden="true">close</i></button>
</div>
