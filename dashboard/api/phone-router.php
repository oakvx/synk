<?php
declare(strict_types=1);
const SYNK_PHONE_COOKIE = 'synk_phone';

function synk_phone_cookie(string $value, int $expires): void {
    setcookie(SYNK_PHONE_COOKIE, $value, ['expires'=>$expires, 'path'=>'/', 'secure'=>!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', 'httponly'=>true, 'samesite'=>'Strict']);
}
function synk_phone_label(): string {
    $agent = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    foreach (['iPhone','iPad','Android'] as $name) if (str_contains($agent, $name)) return $name;
    return 'Telefono';
}
/** Il server sta sulla rete di tutti: qui passa solo chi parla con l'indirizzo giusto e dalla pagina giusta. */
function synk_phone_gate(string $host, string $method): void {
    if (!synk_private_host((string)preg_replace('/:\d{1,5}$/D', '', $host))) throw new SynkHttpError(403, 'only_from_here');
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin') === 'cross-site') throw new SynkHttpError(403, 'origin_not_allowed');
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '' && $origin !== 'http://' . $host && $origin !== 'https://' . $host) throw new SynkHttpError(403, 'origin_not_allowed');
    // Un modulo di un altro sito non puo' aggiungere questa intestazione.
    if ($method !== 'GET' && ($_SERVER['HTTP_X_SYNK_PHONE'] ?? '') !== '1') throw new SynkHttpError(403, 'origin_not_allowed');
}
/** Al telefono arrivano solo i campi che la pagina mostra. */
function synk_phone_appointment(array $row, bool $wide): array {
    return ['id'=>(int)$row['appointment_id'], 'updatedAt'=>$row['updated_at'], 'clientId'=>(int)$row['client_id'], 'clientName'=>$row['client_name'], 'clientPhone'=>$wide ? $row['client_phone'] : synk_phone_tail($row['client_phone']),
        'professionalId'=>(int)$row['professional_id'], 'professionalName'=>$row['professional_name'], 'serviceIds'=>$row['service_ids'], 'services'=>$row['service_names'],
        'start'=>$row['start_time'], 'end'=>$row['end_time'], 'status'=>$row['status'], 'google'=>$row['calendar_status']];
}
function synk_phone_me(PDO $pdo, array $me): array {
    $head = synk_query($pdo, "SELECT (SELECT count(*) FROM public.team_news WHERE reader_id=? AND event_id>? AND happened_at>now()-interval '14 days') AS unread,
        (SELECT COALESCE(max(event_id),0) FROM public.agenda_events)::text || '.' || (SELECT COALESCE(floor(extract(epoch FROM max(updated_at))*1000),0)::bigint FROM public.appointments)::text AS stamp,
        (SELECT setting_value FROM public.salon_settings WHERE setting_key='salon_name') AS salon", [$me['member_id'],$me['seen_event_id']])->fetch();
    return ['name'=>$me['name'], 'role'=>$me['role'], 'professionalId'=>$me['professional_id'] === null ? null : (int)$me['professional_id'], 'salon'=>(string)($head['salon'] ?? env('SALON_NAME', '')),
        'alerts'=>$me['notify'] ? synk_phone_tail($me['whatsapp']) : null, 'unread'=>(int)$head['unread'], 'stamp'=>$head['stamp']];
}
/** Uno stato del bot diventa un errore della pagina: 0 vuol dire che non ha risposto. */
function synk_phone_bot(string $path, array $body): array {
    [$status, $data] = synk_bot_call('POST', $path, $body, 25);
    if ($status !== 200) throw new SynkHttpError($status >= 400 ? $status : 503, is_string($data['error'] ?? null) ? $data['error'] : 'bot_non_disponibile');
    return $data;
}

$route = $_GET['r'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
synk_api_run(static function() use ($route, $method, $host): never {
    synk_phone_gate($host, $method);
    if ($route === '') {
        if ($method !== 'GET') throw new SynkHttpError(405, 'method_not_allowed');
        header('Content-Type: text/html; charset=utf-8');
        echo str_replace('{{VERSION}}', htmlspecialchars(synk_version(), ENT_QUOTES, 'UTF-8'), (string)file_get_contents(__DIR__ . '/../phone.html'));
        exit;
    }
    $reads = ['me','agenda','catalog','clients','news'];
    $writes = ['join','leave','client','save','status','tell','seen','alerts','alerts-code','alerts-off'];
    if (!is_string($route) || !in_array($route, [...$reads,...$writes], true)) throw new SynkHttpError(404, 'route_not_found');
    if ($method !== (in_array($route, $reads, true) ? 'GET' : 'POST')) throw new SynkHttpError(405, 'method_not_allowed');
    $body = $method === 'POST' ? synk_body() : [];
    $pdo = synk_db();

    if ($route === 'join') {
        if (is_string($body['token'] ?? null) && preg_match('/^[a-f0-9]{32}$/D', $body['token'])) $key = synk_accept_pairing($pdo, 'token', $body['token'], synk_phone_label(), $host);
        else {
            $code = is_string($body['code'] ?? null) ? preg_replace('/[^A-Z0-9]/', '', strtoupper(substr($body['code'], 0, 20))) : '';
            if (strlen($code) !== 8) throw new SynkHttpError(422, 'invite_wrong');
            // Il codice da scrivere e' corto: dopo cinque errori si aspetta. Il QR continua a funzionare.
            if (!synk_login_allowed(false, 'telefoni')) throw new SynkHttpError(429, 'invite_wait');
            try { $key = synk_accept_pairing($pdo, 'code', $code, synk_phone_label(), $host); }
            catch (SynkHttpError $error) { synk_login_allowed(true, 'telefoni'); throw $error; }
        }
        synk_phone_cookie($key, time() + SYNK_DEVICE_DAYS * 86400);
        json_response(synk_phone_me($pdo, synk_device_member($pdo, $key) ?? throw new SynkHttpError(410, 'invite_expired')), 201);
    }

    $key = is_string($_COOKIE[SYNK_PHONE_COOKIE] ?? null) ? $_COOKIE[SYNK_PHONE_COOKIE] : '';
    $me = synk_device_member($pdo, $key);
    if ($me === null) throw new SynkHttpError(401, 'phone_not_connected');
    if ($me['stale']) synk_phone_cookie($key, time() + SYNK_DEVICE_DAYS * 86400);
    $wide = $me['role'] !== 'operatore';
    $own = $me['professional_id'] === null ? null : (int)$me['professional_id'];
    $scope = $wide ? [] : ['professionalId'=>$own, 'approve'=>false];
    synk_set_actor($pdo, 'telefono:' . (int)$me['member_id']);

    if ($route === 'me') json_response(synk_phone_me($pdo, $me));
    if ($route === 'agenda') {
        foreach (['from','to'] as $edge) if (!is_string($_GET[$edge] ?? null) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $_GET[$edge])) throw new SynkHttpError(422, 'invalid_date_filter');
        if ((strtotime($_GET['to']) - strtotime($_GET['from'])) > 31 * 86400) throw new SynkHttpError(422, 'invalid_date_filter');
        $rows = synk_appointments($pdo, ['mode'=>'all','from'=>$_GET['from'],'to'=>$_GET['to'],'limit'=>500], $wide ? null : $own);
        json_response(['appointments'=>array_map(static fn(array $row): array => synk_phone_appointment($row, $wide), $rows['appointments']), 'maintenance'=>$rows['maintenance']]);
    }
    if ($route === 'catalog') {
        $catalog = synk_catalog($pdo);
        $mine = static fn(array $row): bool => $wide || (int)$row['professional_id'] === $own;
        json_response(['services'=>array_values(array_map(static fn(array $row): array => ['id'=>(int)$row['service_id'],'name'=>$row['service_name']], array_filter($catalog['services'], static fn(array $row): bool => (bool)$row['is_active']))),
            'people'=>array_values(array_map(static fn(array $row): array => ['id'=>(int)$row['professional_id'],'name'=>$row['full_name']], array_filter($catalog['professionals'], static fn(array $row): bool => (bool)$row['is_active'] && $mine($row)))),
            'skills'=>array_values(array_map(static fn(array $row): array => ['professionalId'=>(int)$row['professional_id'],'serviceId'=>(int)$row['service_id'],'minutes'=>(int)$row['duration_min']], array_filter($catalog['assignments'], $mine)))]);
    }
    if ($route === 'clients') {
        $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
        // Si cerca una persona, non si scorre la rubrica.
        if (mb_strlen($q) < 2) json_response(['clients'=>[]]);
        json_response(['clients'=>array_map(static fn(array $row): array => ['id'=>(int)$row['client_id'],'name'=>$row['full_name'],'phone'=>$wide ? $row['phone'] : synk_phone_tail($row['phone'])], synk_search_clients($pdo, $q, 8))]);
    }
    if ($route === 'client') json_response(synk_save_client($pdo, $body), 201);
    if ($route === 'save') {
        $saved = synk_save_appointment($pdo, $body, $scope);
        json_response(['id'=>$saved['id']], $saved['created'] ? 201 : 200);
    }
    if ($route === 'status') json_response(synk_set_appointment_status($pdo, $body, $scope));
    if ($route === 'tell') {
        $id = synk_int($body['id'] ?? null, 'appointment_id');
        $professional = synk_query($pdo, 'SELECT professional_id FROM public.appointments WHERE appointment_id=?', [$id])->fetchColumn();
        if ($professional === false) throw new SynkHttpError(404, 'appointment_not_found');
        synk_assert_mine((int)$professional, $scope);
        synk_phone_bot('/api/appointments/notify', ['id'=>$id,'kind'=>$body['kind'] ?? null]);
        json_response(['ok'=>true]);
    }
    if ($route === 'news') {
        json_response(['seen'=>(int)$me['seen_event_id'], 'news'=>synk_query($pdo, "SELECT n.event_id AS id,n.kind,n.source,n.member_name AS by,n.happened_at AS at,n.appointment_id AS \"appointmentId\",COALESCE(n.start_time,a.start_time) AS start,n.previous_start_time AS \"previousStart\",
                n.previous_professional_id IS NOT NULL AND n.previous_professional_id=? AS \"goneAway\",c.full_name AS \"clientName\",p.full_name AS \"professionalName\",
                (SELECT string_agg(s.service_name,' + ' ORDER BY x.sort_order,x.service_id) FROM public.appointment_services x JOIN public.services s USING(service_id) WHERE x.appointment_id=n.appointment_id) AS services,
                (SELECT k2.full_name FROM public.client_contacts k JOIN public.clients k2 USING(client_id) WHERE k.type='whatsapp_chat' AND k.value=n.chat_id LIMIT 1) AS \"chatName\"
            FROM public.team_news n LEFT JOIN public.appointments a USING(appointment_id) LEFT JOIN public.clients c USING(client_id) LEFT JOIN public.professionals p ON p.professional_id=n.professional_id
            WHERE n.reader_id=? AND n.happened_at>now()-interval '14 days' ORDER BY n.event_id DESC LIMIT 40", [$own ?? 0,$me['member_id']])->fetchAll()]);
    }
    if ($route === 'seen') {
        synk_query($pdo, 'UPDATE public.team_members SET seen_event_id=GREATEST(seen_event_id,LEAST(?::bigint,(SELECT COALESCE(max(event_id),0) FROM public.agenda_events))) WHERE member_id=?', [synk_int($body['id'] ?? null, 'event_id', 0, PHP_INT_MAX),$me['member_id']]);
        json_response(['ok'=>true]);
    }
    if ($route === 'alerts') {
        $phone = synk_phone($body['phone'] ?? null);
        if ($phone === '') throw new SynkHttpError(422, 'invalid_phone');
        json_response(synk_phone_bot('/api/team/code', ['memberId'=>(int)$me['member_id'],'phone'=>$phone]));
    }
    if ($route === 'alerts-code') json_response(synk_phone_bot('/api/team/code/confirm', ['memberId'=>(int)$me['member_id'],'code'=>is_string($body['code'] ?? null) ? preg_replace('/\D/', '', $body['code']) : '']));
    if ($route === 'alerts-off') json_response(synk_member_alerts_off($pdo, (int)$me['member_id']));
    if ($route === 'leave') {
        synk_remove_device($pdo, (int)$me['device_id'], (int)$me['member_id']);
        synk_phone_cookie('', time() - 3600);
        json_response(['ok'=>true]);
    }
    throw new SynkHttpError(404, 'route_not_found');
});
