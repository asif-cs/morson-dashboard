<?php
// File: tests/run.php
// Description: End-to-end tests of the server. Run with: php tests/run.php
// Starts its own server on throwaway data, so it never touches the real deck.

$root = dirname(__DIR__);
$tmp = sys_get_temp_dir() . '/morson-test-' . bin2hex(random_bytes(4));
mkdir("$tmp/data", 0700, true);
mkdir("$tmp/uploads");
$port = random_int(20000, 40000);
$base = "http://127.0.0.1:$port/";
$env = ['MORSON_DATA_DIR' => "$tmp/data", 'MORSON_UPLOAD_DIR' => "$tmp/uploads"] + getenv();
$server = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", 'router.php'], [['file', '/dev/null', 'r'], ['file', "$tmp/log", 'w'], ['file', "$tmp/log", 'a']], $pipes, $root, $env);
register_shutdown_function(function () use ($server, $tmp) {
    proc_terminate($server);
    foreach (array_merge(["$tmp/api.php", "$tmp/api.json", "$tmp/api.log"], glob("$tmp/*/*"), glob("$tmp/data/.*[a-z]"), ["$tmp/log", "$tmp/cookies", "$tmp/cookies2"]) as $f) @unlink($f);
    @rmdir("$tmp/data"); @rmdir("$tmp/uploads"); @rmdir($tmp);
});
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) usleep(50000);

$failed = 0;
$passed = 0;
$csrf = '';
$jar = 'cookies';
function check($name, $ok, $detail = null) {
    global $failed, $passed;
    $ok ? $passed++ : $failed++;
    if (!$ok) echo "FAIL  $name" . ($detail === null ? '' : '  ' . substr(json_encode($detail), 0, 400)) . "\n";
}
function http($path, $post = null, $cookies = true, $headers = []) {
    global $base, $tmp, $jar;
    $c = curl_init($base . $path);
    curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 20]);
    if ($cookies) curl_setopt_array($c, [CURLOPT_COOKIEJAR => "$tmp/$jar", CURLOPT_COOKIEFILE => "$tmp/$jar"]);
    if ($post !== null) curl_setopt($c, CURLOPT_POSTFIELDS, $post);
    $body = curl_exec($c);
    $status = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
    unset($c); // flushes the cookie jar
    return ['status' => $status, 'body' => $body, 'json' => json_decode($body, true)];
}
function act($action, $fields = [], $path = 'dashboard.php') {
    global $csrf;
    $fields = array_map(fn($v) => is_array($v) ? json_encode($v) : $v, $fields);
    return http($path, ['action' => $action] + $fields, true, ["X-CSRF-Token: $csrf"]);
}
function token($page) {
    return preg_match('/name="csrf" value="(\w+)"/', http($page)['body'], $m) ? $m[1] : '';
}
function slides() { return act('get_slides')['json']['slides']; }
function upload($file, $contents) {
    global $tmp;
    file_put_contents("$tmp/data/$file", $contents);
    return act('upload', ['imageFile' => new CURLFile("$tmp/data/$file")], 'upload_handler.php');
}

// --- First run and sign-in ---
$t = token('index.php');
check('fresh install offers account creation', strpos(http('index.php')['body'], 'Create your account') !== false);
check('weak password refused', http('index.php', ['csrf' => $t, 'username' => 'boss', 'password' => 'short'])['status'] === 400);
check('login needs a CSRF token', http('index.php', ['username' => 'boss', 'password' => 'long enough pw'])['status'] === 419);
check('account created', http('index.php', ['csrf' => $t, 'username' => 'boss', 'password' => 'long enough pw'])['status'] === 302);
check('account file is private', (fileperms("$tmp/data/users.json") & 0777) === 0600);
$csrf = token('dashboard.php');
check('dashboard opens', $csrf !== '');

// --- Access control ---
foreach (['data/users.json', 'data/slides.db', 'app/Auth.php', 'views/pages/settings.php', '.git/config', 'DATA/users.json', '%64ata/users.json', 'tests/run.php'] as $path) {
    check("blocked: $path", in_array(http($path)['status'], [403, 404]));
}
check('actions need sign-in', http('dashboard.php', ['action' => 'get_slides'], false)['status'] === 401);
check('actions need a CSRF token', http('dashboard.php', ['action' => 'factory_reset'])['status'] === 419);
check('uploads need sign-in', http('upload_handler.php', ['x' => 1], false)['status'] === 403);
check('unknown action', act('nope')['status'] === 404);

// --- Slides ---
foreach (['blank', 'title', 'metrics', 'chart', 'columns', 'photo'] as $template) {
    $added = act('add_slide', ['template' => $template]);
    check("template $template", ($added['json']['slide']['id'] ?? '') !== '', $added);
}
$all = slides();
$first = $all[0];
check('empty styles stay an object', strpos(act('get_slides')['body'], '"styles":[]') === false);

$inserted = act('add_slide', ['template' => 'blank', 'after' => $first['id']])['json']['slide'];
check('insert after a slide', slides()[1]['id'] === $inserted['id']);

$edit = ['name' => 'Résumé £5 </script>', 'duration' => -4, 'custom' => 'kept', 'backgroundImage' => "x'); background:red",
    'elements' => [
        ['id' => 'a', 'type' => 'text', 'x' => '10', 'y' => 5, 'width' => 0, 'height' => 40,
            'content' => '<b style="color:red;position:fixed" onclick="x()">Hi £</b><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:x">link</a>'],
        ['id' => 'a', 'type' => 'image', 'src' => 'javascript:alert(1)'],
        ['id' => 'c', 'type' => 'chart', 'chartOptions' => (object)[], 'chartData' => ['labels' => ['A'], 'datasets' => []]],
    ]] + $first;
$saved = act('save_slide', ['slide' => $edit, 'rev' => $first['rev']]);
check('save', $saved['json']['success'] ?? false, $saved);
$now = slides()[0];
check('position kept on save', $now['id'] === $first['id']);
check('text survives', $now['name'] === 'Résumé £5 </script>' && $now['custom'] === 'kept', $now);
check('markup cleaned', $now['elements'][0]['content'] === '<b style="color: red;">Hi £</b>link', $now['elements'][0]);
check('bad urls dropped', $now['elements'][1]['src'] === '' && $now['backgroundImage'] === '');
check('duplicate element ids repaired', $now['elements'][1]['id'] !== 'a');
check('numbers bounded', $now['duration'] === 1 && $now['elements'][0]['width'] === 1 && $now['elements'][0]['x'] === 10);
check('empty options stay an object', strpos(act('get_slides')['body'], '"chartOptions":[]') === false);
$conflict = act('save_slide', ['slide' => $edit, 'rev' => $first['rev']]);
check('stale save refused', $conflict['status'] === 409 && $conflict['json']['current']['rev'] === $now['rev'], $conflict);
check('forced save wins', act('save_slide', ['slide' => $edit, 'rev' => 0, 'force' => 1])['json']['success']);
check('page embeds data safely', strpos(http('dashboard.php')['body'], '£5 </script>') === false);

$copy = act('duplicate_slides', ['ids' => [$first['id']]])['json']['slides'][0];
check('duplicate sits next to the original', slides()[1]['id'] === $copy['id'] && $copy['elements'][0]['id'] !== 'a');
check('duplicate keeps styles', act('duplicate_slides', ['ids' => [$all[1]['id']]])['json']['slides'][0]['elements'][0]['styles'] == $all[1]['elements'][0]['styles']);

$ids = array_reverse(array_column(slides(), 'id'));
act('reorder_slides', ['ids' => $ids]);
check('reorder', array_column(slides(), 'id') === $ids);
act('delete_slides', ['ids' => [$ids[2]]]);
check('delete', !in_array($ids[2], array_column(slides(), 'id')));
act('undelete_slides', ['ids' => [$ids[2]]]);
check('undo delete returns it to its place', array_column(slides(), 'id') === $ids);

// --- What screens see ---
$feed = fn($q = '') => http("dashboard_preview.php?feed=1$q", null, false)['json'];
$before = $feed();
check('feed is public', count($before['feed']['slides']) === count($ids));
check('feed leaves out editor settings', !isset($before['feed']['meta']['autoSave']));
check('no change, no data', $feed('&version=' . $before['feed']['version'])['feed'] === null);
act('update_slides', ['ids' => [$ids[0]], 'changes' => ['hidden' => true]]);
$after = $feed('&version=' . $before['feed']['version'])['feed'];
check('hidden slide leaves the feed', $after && !in_array($ids[0], array_column($after['slides'], 'id')));
foreach ([['showFrom', '+1 day', false], ['showFrom', '-1 day', true], ['showUntil', '-1 hour', false], ['showUntil', '+1 hour', true]] as [$key, $when, $visible]) {
    $s = array_values(array_filter(slides(), fn($s) => $s['id'] === $ids[1]))[0];
    act('save_slide', ['slide' => ['showFrom' => '', 'showUntil' => '', $key => gmdate('c', strtotime($when))] + $s, 'rev' => $s['rev']]);
    check("$key $when", in_array($ids[1], array_column($feed()['feed']['slides'], 'id')) === $visible);
}
check('single preview needs sign-in', http("dashboard_preview.php?slide=$ids[0]", null, false)['status'] === 302);
check('single preview shows a hidden slide', strpos(http("dashboard_preview.php?slide=$ids[0]")['body'], $ids[0]) !== false);

// --- Settings ---
$m = act('save_meta', ['changes' => ['accentColor' => 'red;}', 'ticker' => ['enabled' => true, 'content' => ['One', '', '<i>Two</i><script>x</script>']]]])['json']['meta'];
check('bad colour refused', $m['accentColor'] === '#2563eb');
check('ticker cleaned', $m['ticker']['content'] === ['One', '<i>Two</i>'], $m);
$m = act('save_meta', ['changes' => ['ticker' => ['speed' => 50]]])['json']['meta'];
check('partial ticker change keeps the rest', $m['ticker']['speed'] === 50 && $m['ticker']['enabled'] && count($m['ticker']['content']) === 2);

// --- Live ticker data, from a stand-in API ---
file_put_contents("$tmp/api.php", '<?php
file_put_contents(__DIR__ . "/api.log", ($_SERVER["HTTP_X_API_KEY"] ?? "-") . "\n", FILE_APPEND);
if ($_SERVER["REQUEST_URI"] === "/moved") { header("Location: /list"); exit; }
if ($_SERVER["REQUEST_URI"] === "/big") { echo str_repeat("x", 3000000); exit; }
if ($_SERVER["REQUEST_URI"] === "/key" && ($_SERVER["HTTP_X_API_KEY"] ?? "") !== "s3cret-key") { http_response_code(401); exit; }
echo file_get_contents(__DIR__ . "/api.json");');
$apiPort = $port + 1;
$api = "http://127.0.0.1:$apiPort";
$apiServer = proc_open([PHP_BINARY, '-S', "127.0.0.1:$apiPort", "$tmp/api.php"], [['file', '/dev/null', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']], $apiPipes);
register_shutdown_function(fn() => proc_terminate($apiServer));
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $apiPort); $i++) usleep(50000);
$respond = fn($data) => file_put_contents("$tmp/api.json", is_string($data) ? $data : json_encode($data));
$connect = fn($source = []) => act('save_source', ['source' => $source + ['url' => "$api/list"]]);
$ticker = fn($live) => act('preview_ticker', ['live' => $live]);
$items = fn($live) => $ticker($live)['json']['items'] ?? null;
$sample = function ($data) use ($respond, $connect) {
    $respond($data);
    return $connect()['json']['source']['id'];
};

$src = $sample(['status' => 'ok', 'base' => 'GBP', 'data' => ['news' => [
    ['title' => 'Fish &amp; <b>chips</b>', 'price' => 1234.567, 'by' => ['name' => 'Ann']],
    ['title' => '&lt;script&gt;x&lt;/script&gt;', 'price' => 2]]]]);
$r = $ticker(['source' => $src])['json'];
check('ticker finds the list by itself', $r['path'] === 'data.news' && $r['items'][0] === 'Fish & chips', $r);
check('ticker fields offered', !array_diff(['by.name', 'base'], array_column($r['fields'], 'name')), $r['fields']);
check('ticker template', $items(['source' => $src, 'template' => '{by.name} {base} {price:2}', 'limit' => 1]) === ['Ann GBP 1,234.57']);
check('ticker wrong field gives nothing', $items(['source' => $src, 'template' => 'Price {nope}']) === []);
check('ticker wrong path is reported', $ticker(['source' => $src, 'path' => 'nope'])['status'] === 400);
check('ticker single object', $items(['source' => $sample(['rates' => ['USD' => 1.27]]), 'template' => 'USD {rates.USD}']) === ['USD 1.27']);
check('ticker plain list', $items(['source' => $sample(['One', 'Two'])]) === ['One', 'Two']);
$respond('<html>');
check('not json', $connect()['status'] === 400);
foreach (['file:///etc/passwd', 'gopher://x/', 'nope', "$api/moved", "$api/big", 'http://127.0.0.1:1/'] as $bad) {
    check("api address refused: $bad", $connect(['url' => $bad])['status'] === 400);
}
check('api actions need sign-in', http('dashboard.php', ['action' => 'save_source'], false)['status'] === 401);

// Charts and key figures, for every shape of response that reads as a table
$fill = fn($el) => act('preview_element', ['element' => $el + ['id' => 'x', 'styles' => (object)[]]])['json']['element'];
$chartOf = fn($src, $live, $sets = []) => $fill(['type' => 'chart', 'chartData' => ['labels' => ['old'], 'datasets' => $sets], 'live' => ['source' => $src] + $live])['chartData'];
$rows = [['m' => 'Mar', 'net' => ['sales' => '1,300']], ['m' => 'Feb', 'net' => ['sales' => null]], ['m' => 'Jan', 'net' => ['sales' => 11.5]]];
$src = $sample(['id' => 7, 'data' => $rows]);
$t = act('inspect_source', ['id' => $src])['json']['tables'];
check('table found', $t[0]['path'] === 'data' && $t[0]['count'] === 3 && $t[0]['fields'][1] == ['name' => 'net.sales', 'example' => '1,300', 'numeric' => true], $t);
$c = $chartOf($src, ['path' => 'data', 'label' => 'm', 'series' => [['field' => 'net.sales', 'name' => 'Sales']], 'reverse' => true], [['label' => 'old', 'data' => [1], 'backgroundColor' => ['#111111'], 'borderColor' => '#222222']]);
check('chart filled', $c['labels'] === ['Jan', 'Feb', 'Mar'] && $c['datasets'][0]['data'] === [11.5, null, 1300] && $c['datasets'][0]['label'] === 'Sales', $c);
check('chart keeps its colours and adds more', $c['datasets'][0]['borderColor'] === '#222222' && $c['datasets'][0]['backgroundColor'][0] === '#111111' && count(array_unique($c['datasets'][0]['backgroundColor'])) === 3, $c);
$c = $chartOf($src, ['path' => 'data', 'label' => 'm', 'series' => [['field' => 'net.sales']], 'limit' => 1, 'take' => 'last']);
check('chart last rows', $c['labels'] === ['Jan'], $c);
$two = $chartOf($sample([['m' => 'a', 'x' => 1, 'y' => 2]]), ['path' => '', 'label' => 'm', 'series' => [['field' => 'x'], ['field' => 'y']]], [['backgroundColor' => '#F59E0B', 'borderColor' => '#F59E0B']]);
check('new series gets its own colour', !in_array($two['datasets'][1]['backgroundColor'], ['#f59e0b', '#F59E0B']), $two);
$src = $sample(['id' => 7, 'data' => $rows]);
check('chart keeps old numbers when a field goes', $chartOf($src, ['path' => 'data', 'label' => 'm', 'series' => [['field' => 'gone']]])['labels'] === ['old']);
foreach ([
    'columns' => [['hourly' => ['time' => ['9', '10'], 'temp' => [4, 5]]], 'hourly', 'time', 'temp', ['9', '10']],
    'named rows' => [['uk' => ['s' => 4], 'us' => ['s' => 5]], '', 'key', 's', ['uk', 'us']],
    'map' => [['date' => 'today', 'rates' => ['EUR' => 4, 'USD' => 5]], 'rates', 'key', 'value', ['EUR', 'USD']],
] as $shape => [$data, $path, $label, $field, $labels]) {
    $src = $sample($data);
    check("$shape offered", act('inspect_source', ['id' => $src])['json']['tables'][0]['path'] === $path);
    $c = $chartOf($src, ['path' => $path, 'label' => $label, 'series' => [['field' => $field]]]);
    check("$shape drawn", $c['labels'] === $labels && $c['datasets'][0]['data'] === [4, 5], $c);
}
$src = $sample(['kpi' => [['v' => 12.345, 'up' => 2.5, 'down' => -1, 'flat' => 0]]]);
$metric = fn($value, $delta) => $fill(['type' => 'metric', 'value' => 'typed', 'delta' => '+9', 'live' => ['source' => $src, 'value' => $value, 'delta' => $delta]]);
$m = $metric('£{kpi.0.v:1}M', '{kpi.0.up}%');
check('figure filled, increase signed', $m['value'] === '£12.3M' && $m['delta'] === '+2.5%', $m);
check('decrease keeps its sign', $metric('{kpi.0.v}', '{kpi.0.down}%')['delta'] === '-1%');
check('no change has no sign', $metric('{kpi.0.v}', '{kpi.0.flat:1}%')['delta'] === '0.0%');
check('figure keeps typed values when unavailable', $metric('{gone}', '')['value'] === 'typed' && $metric('{gone}', '')['delta'] === '+9');

// Keys
$respond([['title' => 'Live <1>', 'n' => 1], ['title' => '<script>alert(1)</script>', 'n' => 2]]);
check('refused key is reported', strpos($connect(['url' => "$api/key", 'header' => 'X-API-Key', 'key' => 'wrong'])['json']['error'], '401') !== false);
check('header injection refused', $connect(['header' => 'X-API-Key', 'key' => "a\r\nX-Evil: 1"])['status'] === 400);
$r = $connect(['url' => "$api/key", 'header' => 'X-API-Key', 'key' => 's3cret-key', 'minutes' => 1, 'name' => 'Main feed']);
$src = $r['json']['source']['id'];
check('source saved without showing its key', $r['json']['source']['hasKey'] && strpos($r['body'], 's3cret-key') === false, $r);
check('saved key kept when left empty', $connect(['id' => $src, 'url' => "$api/key", 'header' => 'X-API-Key', 'minutes' => 1, 'name' => 'Main feed'])['json']['success']);
check('saved key not sent to another server', $connect(['id' => $src, 'url' => "http://localhost:$apiPort/key", 'header' => 'X-API-Key'])['status'] === 400);

// On screens
$s = slides()[2];
$s['elements'][] = ['id' => 'live1', 'type' => 'metric', 'value' => 'typed', 'styles' => (object)[], 'live' => ['source' => $src, 'value' => 'N{0.n}', 'delta' => '']];
act('save_slide', ['slide' => $s, 'rev' => $s['rev']]);
act('save_meta', ['changes' => ['ticker' => ['live' => ['source' => $src]]]]);
$public = http('dashboard_preview.php?feed=1', null, false);
$content = fn($feed) => $feed['meta']['ticker']['content'];
$figure = function ($feed) {
    foreach ($feed['slides'] as $s) foreach ($s['elements'] as $el) if ($el['id'] === 'live1') return $el['value'];
};
check('live items follow the typed ones', array_slice($content($public['json']['feed']), 0, 3) === ['One', '<i>Two</i>', 'Live &lt;1&gt;'], $public['json']['feed']['meta']);
check('figure on screen is live', $figure($public['json']['feed']) === 'N1');
foreach (['s3cret-key', "127.0.0.1:$apiPort", $src, '"live"', '"sources"'] as $secret) {
    check("screens never see $secret", strpos($public['body'] . http('dashboard_preview.php', null, false)['body'], $secret) === false);
}
check('signed-in pages do not show the key', strpos(http('dashboard.php?view=settings')['body'] . http("dashboard.php?view=slide_editor&slide_id=$s[id]")['body'], 's3cret-key') === false);

$calls = fn() => count(file("$tmp/api.log"));
$db = new PDO("sqlite:$tmp/data/slides.db", null, null, [PDO::ATTR_TIMEOUT => 5]);
$age = fn($seconds) => $db->exec('UPDATE data_sources SET next_at = 0, fetched_at = ' . (time() - $seconds));
$version = $public['json']['feed']['version'];
$poll = fn() => http("dashboard_preview.php?feed=1&version=$version", null, false)['json']['feed'];
$n = $calls();
check('nothing new, nothing sent', $poll() === null);
check('api not asked before it is due', $calls() === $n);
$respond([['title' => 'Fresh', 'n' => 3]]);
$age(60);
$poll(); // answers first, then refreshes
$now = $poll();
$list = $content($now);
check('fresh data reaches screens, asked for once', end($list) === 'Fresh' && $figure($now) === 'N3' && $calls() === $n + 1);
$respond('down');
$age(60);
$poll();
$list = $content($poll());
check('last values stay while the api is down', end($list) === 'Fresh' && $figure($poll()) === 'N3');
check('failure shown on the slides page', strpos(http('dashboard.php')['body'], 'not updating from Main feed') !== false);
$age(2 * 86400);
$poll();
check('old headlines go, figures stay', count($content($poll())) === 2 && $figure($poll()) === 'N3');
$db = null;
act('remove_source', ['id' => $src]);
check('removed source leaves the typed values', $figure($poll()) === 'typed' && count($content($poll())) === 2);
act('save_meta', ['changes' => ['ticker' => ['live' => null]]]);

// --- Screens ---
$r = act('add_screen', ['name' => 'Réception 1'])['json']['screens'];
$screen = $r[1]['id'];
check('screen gets a readable link', $r[0]['id'] === 'main' && preg_match('/^r-?e?ception-1$/', $screen), $r);
check('same name, different link', act('add_screen', ['name' => 'Réception 1'])['json']['screens'][2]['id'] === "$screen-2");
check('screen needs a name', act('add_screen', ['name' => ' '])['status'] === 400);
$on = fn($id) => array_column(http("dashboard_preview.php?feed=1&screen=$id", null, false)['json']['feed']['slides'], 'id');
$both = $on('main');
check('slides start on every screen', $both === $on($screen) && count($both) > 2);
act('update_slides', ['ids' => [$both[0]], 'changes' => ['screens' => [$screen]]]);
act('update_slides', ['ids' => [$both[1]], 'changes' => ['screens' => ['main']]]);
check('main screen shows its own', $on('main') === array_values(array_diff($both, [$both[0]])));
check('other screen shows its own', $on($screen) === array_values(array_diff($both, [$both[1]])));
$public = http("dashboard_preview.php?feed=1&screen=$screen", null, false)['body'];
check('screens do not learn about each other', strpos($public, '"screens"') === false);
check('rename keeps the link', act('rename_screen', ['id' => $screen, 'name' => 'Front desk'])['json']['screens'][1] === ['id' => $screen, 'name' => 'Front desk']);
act('save_meta', ['changes' => ['screens' => []]]);
check('settings cannot wipe screens', count($on($screen)) === count($both) - 1);
check('main screen stays', act('remove_screen', ['id' => 'main'])['status'] === 400);
act('remove_screen', ['id' => $screen]);
$gone = http("dashboard_preview.php?feed=1&screen=$screen", null, false)['json']['feed'];
check('removed screen shows nothing', $gone['slides'] === [] && $gone['unknownScreen'] === true);
check('its slides do not spill onto others', !in_array($both[0], $on('main')));
act('update_slides', ['ids' => [$both[0], $both[1]], 'changes' => ['screens' => null]]);
check('back on every screen', $on('main') === $both);

// --- Images ---
$png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
$a = upload('a.png', $png)['json'];
check('upload', preg_match('#^uploads/img_\w+\.png$#', $a['url'] ?? ''), $a);
check('same image stored once', upload('b.png', $png)['json']['url'] === $a['url']);
check('php refused', upload('x.png', '<?php echo 1;')['status'] === 400);
check('plain svg accepted', upload('ok.svg', '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')['json']['success'] ?? false);
foreach (['<script>x</script>', '<circle onload="x()"/>', '<a href="javascript:x"><circle r="1"/></a>'] as $bad) {
    check("svg refused: $bad", upload('bad.svg', '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">' . $bad . '</svg>')['status'] === 400);
}

// --- Backup, restore and reset ---
$s = slides()[2];
$s['backgroundImage'] = $a['url'];
act('save_slide', ['slide' => $s, 'rev' => $s['rev']]);
$want = array_map(fn($s) => array_diff_key($s, ['rev' => 1, 'lastModified' => 1]), slides());
$zip = act('backup_config')['body'];
check('backup is a zip', substr($zip, 0, 2) === 'PK');
check('reset', act('factory_reset')['json']['success'] && slides() === []);
unlink("$tmp/$a[url]");
file_put_contents("$tmp/data/backup.zip", $zip);
$r = act('restore_config', ['backup_file' => new CURLFile("$tmp/data/backup.zip")]);
check('restore', $r['json']['success'] ?? false, $r);
$got = array_map(fn($s) => array_diff_key($s, ['rev' => 1, 'lastModified' => 1]), slides());
check('restore is exact', $got == $want);
check('restore brings images back', is_file("$tmp/$a[url]"));
file_put_contents("$tmp/data/bad.json", '{"meta":{},"slides":[{"id":"../x"}]}');
check('bad backup refused', act('restore_config', ['backup_file' => new CURLFile("$tmp/data/bad.json")])['status'] === 400);
check('failed restore changes nothing', count(slides()) === count($want));

$points = act('list_restore_points')['json']['snapshots'];
$reset = array_values(array_filter($points, fn($p) => $p['reason'] === 'Before factory reset'))[0];
act('factory_reset');
check('restore point', act('restore_snapshot', ['id' => $reset['id']])['json']['success'] && count(slides()) === count($want));

// --- Cleanup ---
foreach (glob("$tmp/uploads/*") as $f) touch($f, time() - 7200);
$c = act('cleanup_storage')['json'];
check('cleanup removes only unused images', $c['deleted'] === 1 && is_file("$tmp/$a[url]"), $c);

// --- Password and throttling ---
check('wrong current password', act('change_password', ['current' => 'nope', 'new' => 'another long pw'])['status'] === 400);
$jar = 'cookies2';
http('index.php', ['csrf' => token('index.php'), 'username' => 'boss', 'password' => 'long enough pw']);
check('second device signed in', http('dashboard.php')['status'] === 200);
$jar = 'cookies';
check('password changed', act('change_password', ['current' => 'long enough pw', 'new' => 'another long pw'])['json']['success']);
check('still signed in here', act('get_slides')['status'] === 200);
$jar = 'cookies2';
check('second device signed out by the change', http('dashboard.php')['status'] === 302);
$jar = 'cookies';
act('logout');
check('signed out', http('dashboard.php')['status'] === 302);
$t = token('index.php');
for ($i = 0; $i < 10; $i++) http('index.php', ['csrf' => $t, 'username' => 'boss', 'password' => "bad$i"]);
check('guessing is throttled', http('index.php', ['csrf' => $t, 'username' => 'boss', 'password' => 'another long pw'])['status'] === 429);

$log = file_get_contents("$tmp/log");
check('no PHP errors logged', !preg_match('/(PHP (Fatal|Warning|Notice|Deprecated|Parse)|Morson:).*/', $log, $m2), $m2);
echo "$passed passed, $failed failed\n";
exit($failed ? 1 : 0);
