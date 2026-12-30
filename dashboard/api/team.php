<?php
declare(strict_types=1);

/** Chi lavora qui, i telefoni collegati e il registro dell'agenda. */
const SYNK_ROLES = ['titolare','banco','operatore'];
const SYNK_PAIRING_MINUTES = 10;
const SYNK_DEVICE_DAYS = 30;
const SYNK_DEVICES_EACH = 4;
/** Niente O/0, I/1: il codice si legge anche a voce. */
const SYNK_CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** L'ingresso dei telefoni e' aperto? L'indirizzo lo scrive Windows a ogni avvio. */
function synk_phones(): array {
    $file = rtrim((string)env('APP_DATA_DIR', __DIR__ . '/../../runtime/config'), '/\\') . '/telefoni.json';
    $data = is_file($file) ? json_decode((string)file_get_contents($file, false, null, 0, 4096), true) : null;
    $host = is_array($data) ? (string)($data['host'] ?? '') : '';
    $port = is_array($data) ? (int)($data['port'] ?? 0) : 0;
    $on = env('SYNK_PHONES') === '1';
    $ready = $on && synk_private_host($host) && $port > 0 && $port < 65536;
    return ['on'=>$on, 'ready'=>$ready, 'host'=>$ready ? $host . ':' . $port : '', 'publicNetwork'=>$ready && ($data['public'] ?? false) === true];
}
/** Solo indirizzi di casa: se qualcuno apre la porta su internet, da fuori non si entra. */
function synk_private_host(string $host): bool {
    if (!filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) return false;
    return str_starts_with($host, '127.') || filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE) === false;
}
function synk_phone_tail(?string $phone): ?string {
    return $phone === null || $phone === '' ? null : '••• ' . substr($phone, -4);
}

function synk_team(PDO $pdo): array {
    $phones = synk_phones();
    $settings = synk_query($pdo, "SELECT setting_key,setting_value FROM public.salon_settings WHERE setting_key IN ('team_mode','guide_done')")->fetchAll(PDO::FETCH_KEY_PAIR);
    // Chi aggiorna synk e ha gia' un'agenda non rivede la guida della prima volta.
    $guideDone = isset($settings['guide_done']) ? $settings['guide_done'] === '1' : (bool)synk_query($pdo, 'SELECT EXISTS(SELECT 1 FROM public.appointments)')->fetchColumn();
    $devices = [];
    foreach (synk_query($pdo, 'SELECT device_id,member_id,label,host,created_at,last_seen_at FROM public.team_devices WHERE expires_at>now() ORDER BY last_seen_at DESC')->fetchAll() as $row) {
        $devices[$row['member_id']][] = ['id'=>(int)$row['device_id'], 'label'=>$row['label'], 'lastSeen'=>$row['last_seen_at'], 'since'=>$row['created_at'], 'moved'=>$phones['ready'] && $row['host'] !== $phones['host']];
    }
    // Chi ha un'agenda c'e' sempre; chi sta solo al banco si aggiunge a mano.
    $people = synk_query($pdo, "SELECT p.professional_id,COALESCE(p.full_name,m.full_name) AS name,COALESCE(p.is_active,true) AND COALESCE(m.is_active,true) AS active,m.member_id,COALESCE(m.role,'operatore') AS role,m.whatsapp,COALESCE(m.notify,false) AS notify
        FROM public.professionals p FULL JOIN public.team_members m USING(professional_id) ORDER BY 3 DESC,2")->fetchAll();
    return ['mode'=>$settings['team_mode'] ?? null, 'guideDone'=>$guideDone, 'phones'=>$phones,
        'people'=>array_map(static fn(array $row): array => ['memberId'=>$row['member_id'] === null ? null : (int)$row['member_id'], 'professionalId'=>$row['professional_id'] === null ? null : (int)$row['professional_id'],
            'name'=>$row['name'], 'role'=>$row['role'], 'active'=>(bool)$row['active'], 'alerts'=>$row['notify'] ? synk_phone_tail($row['whatsapp']) : null, 'devices'=>$devices[$row['member_id']] ?? []], $people)];
}

function synk_save_start(PDO $pdo, array $body): array {
    $values = [];
    if (array_key_exists('mode', $body)) {
        if (!in_array($body['mode'], ['solo','squadra'], true)) throw new SynkHttpError(422, 'invalid_team_mode');
        $values['team_mode'] = $body['mode'];
    }
    if (array_key_exists('done', $body)) $values['guide_done'] = synk_boolean($body['done']) === 'true' ? '1' : '0';
    if (!$values) throw new SynkHttpError(422, 'invalid_team_mode');
    foreach ($values as $key=>$value) synk_query($pdo, 'INSERT INTO public.salon_settings(setting_key,setting_value) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()', [$key,$value]);
    return ['ok'=>true];
}

/** Con professionalId prepara (o aggiorna) la scheda di chi ha un'agenda; senza, una persona al banco. */
function synk_save_member(PDO $pdo, array $body): array {
    $role = $body['role'] ?? 'operatore';
    if (!in_array($role, SYNK_ROLES, true)) throw new SynkHttpError(422, 'invalid_role');
    if (isset($body['professionalId'])) {
        $proId = synk_int($body['professionalId'], 'professional_id');
        $name = synk_query($pdo, 'SELECT full_name FROM public.professionals WHERE professional_id=?', [$proId])->fetchColumn();
        if ($name === false) throw new SynkHttpError(404, 'professional_not_found');
        $id = synk_query($pdo, 'INSERT INTO public.team_members(full_name,role,professional_id) VALUES(?,?,?) ON CONFLICT(professional_id) DO UPDATE SET role=CASE WHEN ?::boolean THEN EXCLUDED.role ELSE team_members.role END,full_name=EXCLUDED.full_name,is_active=true,updated_at=now() RETURNING member_id',
            [mb_substr($name, 0, 120),$role,$proId,array_key_exists('role', $body) ? 'true' : 'false'])->fetchColumn();
        return ['id'=>(int)$id];
    }
    if ($role === 'operatore') throw new SynkHttpError(422, 'operator_needs_agenda');
    $name = synk_text($body['name'] ?? null, 'member_name');
    if (!isset($body['id'])) return ['id'=>(int)synk_query($pdo, 'INSERT INTO public.team_members(full_name,role) VALUES(?,?) RETURNING member_id', [$name,$role])->fetchColumn()];
    $id = synk_query($pdo, 'UPDATE public.team_members SET full_name=?,role=?,updated_at=now() WHERE member_id=? AND professional_id IS NULL RETURNING member_id', [$name,$role,synk_int($body['id'], 'member_id')])->fetchColumn();
    if ($id === false) throw new SynkHttpError(404, 'member_not_found');
    return ['id'=>(int)$id];
}
/** Toglie una persona del banco. Chi ha un'agenda si toglie dalla sua scheda in Squadra. */
function synk_remove_member(PDO $pdo, int $id): array {
    if (!synk_query($pdo, 'DELETE FROM public.team_members WHERE member_id=? AND professional_id IS NULL RETURNING member_id', [$id])->fetchColumn()) throw new SynkHttpError(404, 'member_not_found');
    return ['ok'=>true];
}
function synk_member_alerts_off(PDO $pdo, int $id): array {
    synk_query($pdo, 'UPDATE public.team_members SET notify=false,whatsapp=NULL,updated_at=now() WHERE member_id=?', [$id]);
    return ['ok'=>true];
}
function synk_remove_device(PDO $pdo, int $id, ?int $memberId = null): array {
    synk_query($pdo, 'DELETE FROM public.team_devices WHERE device_id=? AND (?::bigint IS NULL OR member_id=?)', [$id,$memberId,$memberId]);
    return ['ok'=>true];
}

function synk_create_pairing(PDO $pdo, int $memberId): array {
    $phones = synk_phones();
    if (!$phones['ready']) throw new SynkHttpError(409, 'phones_closed');
    if (!synk_query($pdo, 'SELECT 1 FROM public.team_members m LEFT JOIN public.professionals p USING(professional_id) WHERE m.member_id=? AND m.is_active AND COALESCE(p.is_active,true)', [$memberId])->fetchColumn()) throw new SynkHttpError(404, 'member_not_found');
    $token = bin2hex(random_bytes(16));
    for ($code = ''; strlen($code) < 8;) $code .= SYNK_CODE_LETTERS[random_int(0, strlen(SYNK_CODE_LETTERS) - 1)];
    // Un invito nuovo spegne quello di prima.
    $expires = synk_query($pdo, "INSERT INTO public.team_pairings(member_id,token_hash,code_hash,expires_at) VALUES(?,?,?,now()+?*interval '1 minute')
        ON CONFLICT(member_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,created_at=now() RETURNING expires_at", [$memberId,hash('sha256', $token),hash('sha256', $code),SYNK_PAIRING_MINUTES])->fetchColumn();
    return ['url'=>'http://' . $phones['host'] . '/#c=' . $token, 'address'=>'http://' . $phones['host'], 'code'=>substr($code, 0, 4) . '-' . substr($code, 4), 'expiresAt'=>$expires, 'minutes'=>SYNK_PAIRING_MINUTES];
}
/** Scambia l'invito con la chiave del telefono. Vale una volta: la riga sparisce nello stesso comando che la legge. */
function synk_accept_pairing(PDO $pdo, string $field, string $secret, string $label, string $host): string {
    $column = $field === 'token' ? 'token_hash' : 'code_hash';
    $pdo->beginTransaction();
    $memberId = synk_query($pdo, "DELETE FROM public.team_pairings g USING public.team_members m LEFT JOIN public.professionals p USING(professional_id)
        WHERE m.member_id=g.member_id AND m.is_active AND COALESCE(p.is_active,true) AND g.expires_at>now() AND g.$column=? RETURNING g.member_id", [hash('sha256', $secret)])->fetchColumn();
    if ($memberId === false) { $pdo->rollBack(); throw new SynkHttpError(410, 'invite_expired'); }
    $key = bin2hex(random_bytes(32));
    synk_query($pdo, "INSERT INTO public.team_devices(member_id,token_hash,label,host,expires_at) VALUES(?,?,?,?,now()+?*interval '1 day')", [$memberId,hash('sha256', $key),$label,substr($host, 0, 60),SYNK_DEVICE_DAYS]);
    synk_query($pdo, 'DELETE FROM public.team_devices WHERE member_id=? AND device_id NOT IN (SELECT device_id FROM public.team_devices WHERE member_id=? ORDER BY last_seen_at DESC,device_id DESC LIMIT ?)', [$memberId,$memberId,SYNK_DEVICES_EACH]);
    $pdo->commit();
    return $key;
}
/** Chi c'e' dietro a questa chiave, con il ruolo che ha adesso. */
function synk_device_member(PDO $pdo, string $key): ?array {
    if (!preg_match('/^[a-f0-9]{64}$/D', $key)) return null;
    $row = synk_query($pdo, 'SELECT d.device_id,d.last_seen_at<now()-interval \'10 minutes\' AS stale,m.member_id,m.role,m.professional_id,m.whatsapp,m.notify,m.seen_event_id,COALESCE(p.full_name,m.full_name) AS name
        FROM public.team_devices d JOIN public.team_members m USING(member_id) LEFT JOIN public.professionals p USING(professional_id)
        WHERE d.token_hash=? AND d.expires_at>now() AND m.is_active AND COALESCE(p.is_active,true)', [hash('sha256', $key)])->fetch();
    if (!$row) return null;
    if ($row['stale']) synk_query($pdo, "UPDATE public.team_devices SET last_seen_at=now(),expires_at=now()+?*interval '1 day' WHERE device_id=?", [SYNK_DEVICE_DAYS,$row['device_id']]);
    return $row;
}

/** Chi ha fatto cosa: le ultime mosse, oppure la storia di un appuntamento. */
function synk_agenda_log(PDO $pdo, ?int $appointmentId = null): array {
    return synk_query($pdo, "SELECT e.event_id,e.happened_at,e.kind,e.source,e.member_name,e.appointment_id,COALESCE(e.start_time,a.start_time) AS start_time,e.previous_start_time,c.full_name AS client_name,p.full_name AS professional_name,o.full_name AS previous_professional_name
        FROM public.agenda_events e LEFT JOIN public.appointments a USING(appointment_id) LEFT JOIN public.clients c USING(client_id)
        LEFT JOIN public.professionals p ON p.professional_id=e.professional_id LEFT JOIN public.professionals o ON o.professional_id=e.previous_professional_id
        WHERE " . ($appointmentId === null ? "e.kind NOT IN ('person_wanted','calendar_problem')" : 'e.appointment_id=?') . ' ORDER BY e.event_id DESC LIMIT 40', $appointmentId === null ? [] : [$appointmentId])->fetchAll();
}
