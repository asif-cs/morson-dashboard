<?php
$button = function ($id, $icon, $title, $extra = '') {
    return "<button class=\"icon-btn\" id=\"$id\" title=\"$title\" aria-label=\"$title\" $extra><i class=\"material-icons\" aria-hidden=\"true\">$icon</i></button>";
};
$tools = [
    ['text', 'text_fields', 'Text'], ['image', 'image', 'Image'], ['chart', 'bar_chart', 'Chart'],
    ['metric', 'speed', 'Figure'], ['shape', 'category', 'Shape'], ['clock', 'schedule', 'Clock'],
];
?>
<div class="editor">
    <header class="editor-toolbar">
        <button class="icon-btn menu-btn" data-open-sidebar aria-label="Open menu"><i class="material-icons" aria-hidden="true">menu</i></button>
        <div class="tool-group">
            <?php foreach ($tools as [$type, $icon, $label]): ?>
                <button class="tool-btn" data-add="<?= $type ?>" title="Add <?= strtolower($label) ?>"><i class="material-icons" aria-hidden="true"><?= $icon ?></i><span><?= $label ?></span></button>
            <?php endforeach ?>
        </div>
        <input id="slideNameInput" class="slide-name-input" aria-label="Slide name" maxlength="200" value="<?= e($activeSlide['name']) ?>">
        <span id="saveStatus" class="save-status" role="status"></span>
        <div class="tool-group">
            <?php if (!$meta['autoSave']): ?><button class="btn btn-secondary btn-sm" id="saveBtn" disabled>Save</button><?php endif ?>
            <?= $button('undoBtn', 'undo', 'Undo') ?>
            <?= $button('redoBtn', 'redo', 'Redo') ?>
            <?= $button('layersBtn', 'layers', 'Layers', 'aria-haspopup="true"') ?>
            <?= $button('slideSettingsBtn', 'tune', 'Slide settings') ?>
            <button class="btn btn-primary btn-sm" id="previewBtn"><i class="material-icons" aria-hidden="true">play_arrow</i><span>Preview</span></button>
        </div>
    </header>

    <div class="canvas-viewport" id="canvasViewport">
        <div class="stage slide-stage" id="slideStage"></div>
        <p class="canvas-empty" id="canvasEmpty" hidden>Add something from the toolbar, drop an image here, or press T to type.</p>
        <div class="canvas-overlay" id="canvasOverlay"></div>
        <div class="floating-toolbar" id="contextToolbar" role="toolbar" aria-label="Selected element" hidden></div>
    </div>

    <div class="zoom-controls">
        <?= $button('helpBtn', 'keyboard', 'Keyboard shortcuts') ?>
        <?= $button('zoomOutBtn', 'remove', 'Zoom out') ?>
        <button id="zoomFitBtn" class="zoom-value" title="Fit to window"><span id="zoomDisplay">100%</span></button>
        <?= $button('zoomInBtn', 'add', 'Zoom in') ?>
    </div>
</div>
