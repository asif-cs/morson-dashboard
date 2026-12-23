# Morson Dashboard

Build slides in the browser and play them on office screens. PHP 8.1+ with SQLite. No build step, no internet needed at runtime.

## Background

This project started in 2022 as a small university project for Morson Group: an editable slideshow with live data for office displays. I later worked on it to upgrade it incrementally. The current version has a visual slide editor, live data from APIs, separate screens and automated tests.

## Run it locally

    php -S localhost:8000 router.php

Open http://localhost:8000. Always pass `router.php`: PHP's built-in server ignores `.htaccess`, and without it the database and password file can be downloaded.

## Put it on a screen

Open `/dashboard_preview.php` full screen (F). It needs no login, so anyone who can reach that address can watch. Hidden and scheduled slides are not sent to it. Edits appear within 15 seconds, and it keeps playing if the server goes away.

Keys: Left/Right to move, Space to pause, F for full screen.

## Several screens

Settings > Screens gives each screen its own link, such as `/dashboard_preview.php?screen=reception`. The plain link is the main screen. A slide goes on every screen unless you choose some, from its menu on the Slides page or its settings in the editor.

## Live data

Connect an API that returns JSON in Settings > Live data. Then:

- **Charts and key figures:** select one in the editor and press the Live data button.
- **News ticker:** choose the API in Settings > News ticker.

Text around values uses `{name}`, with `:2` for two decimals:

| Response | Text | Shows |
| --- | --- | --- |
| `{"sales": {"total": 12.345}}` | `£{sales.total:1}M` | £12.3M |
| `[{"symbol": "ABC", "price": 9.876}]` | `{symbol} {price:2}` in the ticker, `{0.price:2}` in a figure | ABC 9.88 / 9.88 |

- The server fetches the data. Addresses and keys are never sent to screens. They are stored in `slides.db`, and left out of backup files and restore points.
- An API is checked only while an open screen uses it. If it fails, it is retried every 5 minutes and charts and figures keep their last values. Ticker items are dropped after a day. The Slides page shows a warning.
- `{0.price}` means the first entry, so use it only if the API keeps its order.
- Redirects are not followed, so a key cannot end up at another server.

## Deploy

- **Apache:** the included `.htaccess` files block private folders. `AllowOverride All` must be on.
- **nginx:** `.htaccess` has no effect. Add: `location ~ ^/(app|data|views|tests)(/|$)|/\.|^/(router\.php|README\.md)$ { deny all; }`
- **Any server:** safest is to keep data outside the web root with `MORSON_DATA_DIR=/var/lib/morson`. `MORSON_UPLOAD_DIR` moves images; the web server must then serve that folder at `/uploads`.
- PHP needs write access to both folders, and the extensions `pdo_sqlite`, `dom`, `fileinfo`, `mbstring`. `zip` adds images to backups, and `curl` is needed for live ticker data.
- Without `users.json`, the first visitor is asked to create the account. Do that before opening it to others.

## How it fits together

| Path | Role |
| --- | --- |
| `dashboard.php` | Signed-in pages (GET) and actions (POST) |
| `dashboard_preview.php` | Public slideshow and its update feed |
| `app/DashboardService.php` | Rules for slides, settings, restore points |
| `app/LiveData.php`, `app/JsonApi.php` | Connected APIs: storing, refreshing, filling in values |
| `app/Sanitizer.php` | Cleans everything a public screen will render |
| `assets/js/core/slide-renderer.js` | Draws a slide. Used by editor, thumbnails and player alike |
| `assets/js/core/app-state.js` | The slide being edited: undo, saving, conflicts |
| `assets/css/modules/stage.css` | How slide content looks, everywhere |

To add an element type, give it a branch in `SlideRenderer.createElement`, defaults in `Editor.defaults`, and controls in `ElementToolbar.render`.

Each slide has a revision number. Saving an outdated copy is refused, and the editor asks which version to keep.

## Tests

    php tests/run.php

Starts its own server on temporary data. It never touches the real deck.
