<?php
// La porta dei telefoni. Vive su un ingresso suo (deploy/telefoni.conf): da qui non si arriva a
// impostazioni, messaggi o copie di sicurezza, e ognuno vede quello che gli spetta.
declare(strict_types=1);
require_once __DIR__ . '/../deploy/session.php';
synk_headers();
if ((string)getenv('SYNK_PHONES') !== '1') { http_response_code(404); exit; }

$host = strtolower((string)($_SERVER['HTTP_HOST'] ?? ''));
require_once __DIR__ . '/api/bootstrap.php';
require_once __DIR__ . '/api/queries.php';
require_once __DIR__ . '/api/mutations.php';
require_once __DIR__ . '/api/clients.php';
require_once __DIR__ . '/api/calendar-outbox.php';
require_once __DIR__ . '/api/appointments.php';
require_once __DIR__ . '/api/team.php';
require_once __DIR__ . '/api/phone-router.php';
