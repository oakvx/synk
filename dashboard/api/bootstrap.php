<?php
declare(strict_types=1);
require_once __DIR__ . '/../../deploy/license-guard.php';
require_once __DIR__ . '/datetime.php';
synkris_assert_license();
ini_set('display_errors', '0');
date_default_timezone_set((string)(getenv('TZ') ?: 'Europe/Rome'));

function env(string $key, ?string $default = null): ?string {
    $value = getenv($key);
    return $value === false || $value === '' ? $default : $value;
}

final class SynkHttpError extends RuntimeException {
    public function __construct(public readonly int $status, string $code) { parent::__construct($code); }
}

function json_response(array $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function synk_body(): array {
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') throw new SynkHttpError(415, 'json_required');
    $raw = file_get_contents('php://input', false, null, 0, 50001);
    if ($raw === false || strlen($raw) > 50000) throw new SynkHttpError(413, 'body_too_large');
    try { $value = json_decode($raw, true, 32, JSON_THROW_ON_ERROR); }
    catch (JsonException) { throw new SynkHttpError(400, 'invalid_json'); }
    if (!is_array($value) || !str_starts_with(ltrim($raw), '{')) throw new SynkHttpError(400, 'json_object_required');
    return $value;
}

function synk_db(): PDO {
    static $pdo;
    if ($pdo instanceof PDO) return $pdo;
    $url = parse_url((string)env('DATABASE_URL', ''));
    if ($url === false || !in_array($url['scheme'] ?? '', ['postgres', 'postgresql'], true) || empty($url['host']) || empty($url['path'])) throw new SynkHttpError(503, 'database_not_configured');
    $host = $url['host']; $db = rawurldecode(substr($url['path'], 1));
    if (preg_match('/[;\s]/', $host . $db)) throw new SynkHttpError(503, 'database_configuration_invalid');
    $pdo = new PDO('pgsql:host=' . $host . ';port=' . (int)($url['port'] ?? 5432) . ';dbname=' . $db . ';connect_timeout=3', rawurldecode($url['user'] ?? ''), rawurldecode($url['pass'] ?? ''), [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES=>false, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
    $pdo->exec("SET TIME ZONE 'Europe/Rome'");
    $pdo->exec("SET statement_timeout = '25s'");
    $pdo->exec("SET lock_timeout = '3s'");
    return $pdo;
}

function synk_int(mixed $value, string $field, int $min = 1, int $max = 2147483647): int {
    if (filter_var($value, FILTER_VALIDATE_INT) === false || (int)$value < $min || (int)$value > $max) throw new SynkHttpError(422, 'invalid_' . $field);
    return (int)$value;
}
function synk_text(mixed $value, string $field, int $max = 120): string {
    if (!is_string($value) || trim($value) === '' || strlen($value) > $max || preg_match('/[\x00-\x1f]/', $value)) throw new SynkHttpError(422, 'invalid_' . $field);
    return trim($value);
}
function synk_query(PDO $pdo, string $sql, array $params = []): PDOStatement {
    $stmt = $pdo->prepare($sql); $stmt->execute($params); return $stmt;
}
/** Chi sta scrivendo, per il registro dell'agenda: vale per questa richiesta. */
function synk_set_actor(PDO $pdo, string $actor): void {
    synk_query($pdo, "SELECT set_config('synk.actor',?,false)", [$actor]);
}
/** Chiamata interna al bot. Restituisce [stato, dati]; stato 0 = il bot non risponde. */
function synk_bot_call(string $method, string $path, ?array $body = null, int $timeout = 15): array {
    $token = (string)env('ADMIN_TOKEN', '');
    if (strlen($token) < 32 || !function_exists('curl_init')) return [0, []];
    $ch = curl_init(rtrim((string)env('BOT_API_INTERNAL', 'http://bot:3000'), '/') . $path);
    $options = [CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>3, CURLOPT_TIMEOUT=>$timeout, CURLOPT_CUSTOMREQUEST=>$method, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_HTTPHEADER=>['X-Admin-Token: ' . $token, 'Content-Type: application/json']];
    if ($body !== null) $options[CURLOPT_POSTFIELDS] = json_encode($body, JSON_THROW_ON_ERROR);
    curl_setopt_array($ch, $options);
    $response = curl_exec($ch); $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $data = is_string($response) ? json_decode($response, true) : null;
    return [$response === false ? 0 : $status, is_array($data) ? $data : []];
}
/** Un errore solo per tutte le porte: si annulla la transazione e si risponde con un codice, mai con i dettagli. */
function synk_api_run(callable $work): never {
    try { $work(); throw new SynkHttpError(404, 'route_not_found'); }
    catch (Throwable $error) {
        try { $pdo = synk_db(); if ($pdo->inTransaction()) $pdo->rollBack(); } catch (Throwable) { /* il database e' gia' giu' */ }
        if ($error instanceof SynkHttpError) json_response(['error'=>$error->getMessage()], $error->status);
        if ($error instanceof InvalidArgumentException) json_response(['error'=>$error->getMessage()], 422);
        if ($error instanceof PDOException && in_array((string)$error->getCode(), ['23P01','23505','40001','40P01','55P03'], true)) json_response(['error'=>'conflict_reload_before_retry'], 409);
        // Never log SQL, customer data, tokens or provider responses.
        error_log('synk_dashboard_request_failed:' . get_class($error));
        json_response(['error'=>'operation_unavailable'], 503);
    }
}
function synk_version(): string {
    $data = json_decode((string)file_get_contents(__DIR__ . '/../../package.json'), true);
    return (string)($data['version'] ?? 'unknown');
}
