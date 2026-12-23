<?php
// File: app/SlideTemplates.php
// Description: Starting points for new slides. Coordinates are on the 1920x1080 stage.

class SlideTemplates {
    public static function build($name, array $meta) {
        $accent = $meta['accentColor'];
        $ink = '#16181d';
        $quiet = '#5b6270';

        $el = function ($type, $x, $y, $w, $h, array $styles = [], array $extra = []) use ($ink) {
            return $extra + [
                'id' => 'el_' . bin2hex(random_bytes(6)), 'type' => $type,
                'x' => $x, 'y' => $y, 'width' => $w, 'height' => $h,
                'styles' => $styles + ['color' => $ink, 'fontSize' => 32, 'zIndex' => 10],
            ];
        };
        $text = fn($x, $y, $w, $h, $content, array $styles = []) => $el('text', $x, $y, $w, $h, $styles, ['content' => $content]);
        $title = fn($content) => $text(100, 80, 1720, 90, $content, ['fontSize' => 64, 'fontWeight' => '600', 'lineHeight' => '1.2']);
        $metric = fn($x, $label, $value, $delta) => $el('metric', $x, 260, 540, 300,
            ['backgroundColor' => '#ffffff', 'borderRadius' => '20px', 'padding' => '40px', 'fontSize' => 96],
            ['label' => $label, 'value' => $value, 'delta' => $delta]);
        $chart = fn($x, $y, $w, $h, $type, $heading) => $el('chart', $x, $y, $w, $h,
            ['backgroundColor' => '#ffffff', 'borderRadius' => '20px', 'padding' => '32px', 'fontSize' => 28],
            ['chartType' => $type, 'chartData' => [
                'labels' => ['Q1', 'Q2', 'Q3', 'Q4'],
                'datasets' => [['label' => 'Series 1', 'data' => [12, 19, 15, 24], 'backgroundColor' => $accent, 'borderColor' => $accent, 'borderWidth' => 4]],
            ], 'chartOptions' => ['title' => $heading, 'titleColor' => $ink, 'axisColor' => $quiet, 'legendColor' => $quiet, 'showLegend' => false]]);

        switch ($name) {
            case 'title':
                return ['name' => 'Title', 'backgroundColor' => $ink, 'elements' => [
                    $el('shape', 140, 400, 120, 12, ['backgroundColor' => $accent, 'borderRadius' => '6px'], ['shape' => 'rect']),
                    $text(140, 440, 1640, 140, 'Add a headline', ['fontSize' => 112, 'fontWeight' => '600', 'color' => '#ffffff', 'lineHeight' => '1.15']),
                    $text(140, 610, 1300, 60, 'Add a supporting line', ['fontSize' => 40, 'color' => '#c3c8d2']),
                ]];
            case 'metrics':
                return ['name' => 'Key figures', 'backgroundColor' => '#eef0f4', 'elements' => [
                    $title('Key figures'),
                    $metric(100, 'First figure', '100', '+5%'), $metric(690, 'Second figure', '75%', '+2 pts'), $metric(1280, 'Third figure', '12', '-3'),
                    $chart(100, 600, 1720, 380, 'bar', 'By quarter'),
                ]];
            case 'chart':
                return ['name' => 'Chart', 'backgroundColor' => '#eef0f4', 'elements' => [
                    $title('Say what the chart shows'),
                    $chart(100, 230, 1120, 750, 'line', ''),
                    $text(1290, 250, 530, 400, '<ul><li>First takeaway</li><li>Second takeaway</li><li>Third takeaway</li></ul>', ['fontSize' => 36, 'lineHeight' => '1.6']),
                ]];
            case 'columns':
                $card = ['backgroundColor' => '#ffffff', 'borderRadius' => '20px', 'padding' => '40px', 'fontSize' => 36, 'lineHeight' => '1.6'];
                return ['name' => 'Two columns', 'backgroundColor' => '#eef0f4', 'elements' => [
                    $title('Two things to compare'),
                    $text(100, 230, 840, 750, '<b>Left heading</b><ul><li>First point</li><li>Second point</li></ul>', $card),
                    $text(980, 230, 840, 750, '<b>Right heading</b><ul><li>First point</li><li>Second point</li></ul>', $card),
                ]];
            case 'photo':
                return ['name' => 'Photo and caption', 'backgroundColor' => $ink, 'elements' => [
                    $el('image', 0, 0, 1920, 1080, ['objectFit' => 'cover', 'zIndex' => 1], ['src' => '']),
                    $text(100, 780, 1200, 120, 'Caption the photo', ['fontSize' => 64, 'fontWeight' => '600', 'color' => '#ffffff', 'backgroundColor' => 'rgba(22, 24, 29, 0.7)', 'padding' => '28px', 'borderRadius' => '16px', 'lineHeight' => '1.2']),
                ]];
            default:
                return ['name' => 'New slide', 'backgroundColor' => '#ffffff', 'elements' => []];
        }
    }
}
