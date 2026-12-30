<?php
// Router for the native-PHP integration harness only; never shipped in the ZIP.
// TEST_DOOR=telefoni imita il secondo ingresso di Apache: da li' si arriva solo alla pagina del telefono.
declare(strict_types=1);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = dirname(__DIR__, 2);
if (preg_match('~^/(?:dashboard/assets/[A-Za-z0-9_.-]+\.(?:js|css)|assets/[A-Za-z0-9_.-]+\.(?:svg|png|woff2))$~D', $path)) return false;
if (getenv('TEST_DOOR') === 'telefoni') {
    if ($path === '/') { require $root . '/dashboard/phone.php'; return true; }
} else {
    if ($path === '/') { require $root . '/dashboard.php'; return true; }
    if ($path === '/bridge.php') { require $root . '/bridge.php'; return true; }
}
http_response_code(404);
return true;
