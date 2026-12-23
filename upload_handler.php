<?php
// File: upload_handler.php
// Description: Image upload endpoint. Validation lives in app/MediaLibrary.php.

require_once __DIR__ . '/app/bootstrap.php';

if (!Auth::check()) Router::json(['success' => false, 'error' => 'Sign in to upload images.'], 403);

$_POST['action'] = 'upload';
$router = new Router();
$router->post('upload', [SystemController::class, 'upload']);
$router->dispatch();
Router::json(['success' => false, 'error' => 'Use POST to upload an image.'], 405);
