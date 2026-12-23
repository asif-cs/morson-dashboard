<?php
// File: app/Controllers/AuthController.php
// Description: Sign-out and password changes.

class AuthController {
    public function logout() {
        Auth::logout();
        header('Location: index.php');
        exit;
    }

    public function changePassword() {
        Auth::changePassword((string)($_POST['current'] ?? ''), (string)($_POST['new'] ?? ''));
    }
}
