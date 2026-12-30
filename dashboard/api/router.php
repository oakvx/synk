<?php
declare(strict_types=1);
$route = $_GET['route'] ?? '';
if (!is_string($route)) json_response(['error'=>'invalid_route'], 400);
if ($route === '') {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') json_response(['error'=>'method_not_allowed'], 405);
    $html = (string)file_get_contents(__DIR__ . '/../view.html');
    header('Content-Type: text/html; charset=utf-8');
    echo str_replace(['{{CSRF_TOKEN}}','{{VERSION}}'], [htmlspecialchars((string)$_SESSION['csrf'], ENT_QUOTES, 'UTF-8'),htmlspecialchars(synk_version(), ENT_QUOTES, 'UTF-8')], $html);
    exit;
}
synk_api_run(static function() use ($route): never {
    // Legacy JSON/browser stores must never acknowledge a booking mutation.
    if (in_array($route, ['save_booking','update_booking','delete_booking','bookings_save','booking_create','booking_update','booking_delete'], true)) {
        json_response(['error'=>'legacy_booking_write_disabled_use_gestione_appuntamenti'],410);
    }
    $reads = ['db_catalog','db_appointments','db_clients','db_datetime','db_team','db_agenda_log'];
    $allowed = ['db_team','db_agenda_log','db_start_save','db_member_save','db_member_remove','db_member_alerts_off','db_pairing_create','db_device_remove','db_clients','db_client_create','db_client_update','db_catalog','db_appointments','db_datetime','db_service_save','db_professional_save','db_professional_services_save','db_appointment_save','db_appointment_cancel','db_appointment_delete'];
    if (!in_array($route, $allowed, true)) throw new SynkHttpError(404, 'route_not_found');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $isRead = in_array($route, $reads, true);
    if ($method !== ($isRead ? 'GET' : 'POST')) throw new SynkHttpError(405, 'method_not_allowed');
    $body = $isRead ? [] : synk_body();
    if ($route === 'db_datetime') {
        $start = synk_parse_appointment_datetime(synk_text($_GET['start'] ?? null, 'start_time', 40));
        $end = synk_parse_appointment_datetime(synk_text($_GET['end'] ?? null, 'end_time', 40));
        if ($end <= $start) throw new SynkHttpError(422, 'invalid_date_range');
        json_response(['start'=>$start->format(DateTimeInterface::ATOM),'end'=>$end->format(DateTimeInterface::ATOM)]);
    }
    $pdo = synk_db();
    synk_set_actor($pdo, 'pc');
    if ($route === 'db_catalog') json_response(synk_catalog($pdo));
    if ($route === 'db_appointments') json_response(synk_appointments($pdo, $_GET));
    if ($route === 'db_clients') json_response(['clients'=>synk_search_clients($pdo, $_GET['q'] ?? '')]);
    if ($route === 'db_client_create') json_response(synk_save_client($pdo, $body), 201);
    if ($route === 'db_client_update') json_response(synk_save_client($pdo, $body, synk_int($body['id'] ?? null, 'client_id')));
    if ($route === 'db_service_save') json_response(synk_save_service($pdo, $body));
    if ($route === 'db_professional_save') json_response(synk_save_professional($pdo, $body));
    if ($route === 'db_professional_services_save') json_response(synk_save_assignments($pdo, $body));

    if ($route === 'db_team') json_response(synk_team($pdo));
    if ($route === 'db_agenda_log') json_response(['events'=>synk_agenda_log($pdo, isset($_GET['appointment']) ? synk_int($_GET['appointment'], 'appointment_id') : null)]);
    if ($route === 'db_start_save') json_response(synk_save_start($pdo, $body));
    if ($route === 'db_member_save') json_response(synk_save_member($pdo, $body));
    if ($route === 'db_member_remove') json_response(synk_remove_member($pdo, synk_int($body['id'] ?? null, 'member_id')));
    if ($route === 'db_member_alerts_off') json_response(synk_member_alerts_off($pdo, synk_int($body['id'] ?? null, 'member_id')));
    if ($route === 'db_pairing_create') json_response(synk_create_pairing($pdo, synk_int($body['id'] ?? null, 'member_id')), 201);
    if ($route === 'db_device_remove') json_response(synk_remove_device($pdo, synk_int($body['id'] ?? null, 'device_id')));

    if ($route === 'db_appointment_save') {
        $saved = synk_save_appointment($pdo, $body);
        json_response(['id'=>$saved['id'],'calendarStatus'=>$saved['calendarStatus']], $saved['created'] ? 201 : 200);
    }
    if ($route === 'db_appointment_cancel') json_response(synk_set_appointment_status($pdo, $body));
    if ($route === 'db_appointment_delete') {
        throw new SynkHttpError(410, 'delete_disabled_cancel_appointment_instead');
    }
    throw new SynkHttpError(404, 'route_not_found');
});
