<?php
// File: app/Controllers/SlideController.php
// Description: Slide actions. Each returns the fields to add to the JSON response.

class SlideController {
    private $service;

    public function __construct() {
        $this->service = new DashboardService();
    }

    public function all() {
        return ['slides' => $this->service->getFilledData()['slides']];
    }

    public function add() {
        return ['slide' => $this->service->addSlide($_POST['template'] ?? 'blank', $_POST['after'] ?? null)];
    }

    public function save() {
        $slide = $this->service->saveSlide(Router::input('slide'), $_POST['rev'] ?? 0, !empty($_POST['force']));
        return ['rev' => $slide['rev']];
    }

    public function duplicate() {
        return ['slides' => $this->service->duplicateSlides(Router::ids())];
    }

    public function update() {
        $this->service->updateSlides(Router::ids(), Router::input('changes'));
    }

    public function delete() {
        $this->service->deleteSlides(Router::ids());
    }

    public function undelete() {
        $this->service->undeleteSlides(Router::ids());
    }

    public function reorder() {
        $this->service->reorderSlides(Router::ids());
    }
}
