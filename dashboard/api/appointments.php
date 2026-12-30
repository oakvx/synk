<?php
declare(strict_types=1);

/**
 * Segnare, spostare e chiudere un appuntamento: le stesse regole dal computer e dal telefono.
 * $scope limita chi scrive: professionalId = solo la sua agenda, approve = puo' dire si' alle richieste.
 */
function synk_assert_mine(?int $professionalId, array $scope): void {
    if (($scope['professionalId'] ?? null) !== null && $professionalId !== $scope['professionalId']) throw new SynkHttpError(403, 'not_your_agenda');
}
function synk_existing_appointment(PDO $pdo, int $id, mixed $updatedAt, array $scope = []): array {
    $row = synk_query($pdo, 'SELECT a.*,ac.event_id,ac.calendar_id FROM public.appointments a LEFT JOIN public.appointment_calendar ac USING(appointment_id) WHERE a.appointment_id=? FOR UPDATE OF a', [$id])->fetch();
    if (!$row) throw new SynkHttpError(404, 'appointment_not_found');
    synk_assert_mine((int)$row['professional_id'], $scope);
    if (!is_string($updatedAt) || $updatedAt !== $row['updated_at']) throw new SynkHttpError(409, 'appointment_changed_reload');
    return $row;
}
function synk_save_appointment(PDO $pdo, array $body, array $scope = []): array {
    assert_calendar_not_suspended();
    $id = isset($body['id']) ? synk_int($body['id'], 'appointment_id') : null;
    $proId = synk_int($body['professionalId'] ?? null, 'professional_id');
    $clientId = synk_int($body['clientId'] ?? null, 'client_id');
    synk_assert_mine($proId, $scope);
    $rawServices = $body['serviceIds'] ?? null;
    if (!is_array($rawServices) || !array_is_list($rawServices) || count($rawServices) < 1 || count($rawServices) > 6) throw new SynkHttpError(422, 'select_one_to_six_services');
    foreach ($rawServices as $value) synk_int($value, 'service_id');
    $serviceIds = array_map('intval', $rawServices);
    if (count(array_unique($serviceIds)) !== count($serviceIds)) throw new SynkHttpError(422, 'duplicate_service');
    $startTime = synk_text($body['startTime'] ?? null, 'start_time', 40);
    $startAt = synk_parse_appointment_datetime($startTime);
    $startTime = $startAt->format(DateTimeInterface::ATOM);
    if ($startAt->getTimestamp() < time() - 300) throw new SynkHttpError(422, 'appointment_must_be_future');
    $pdo->beginTransaction();
    // Serialize dashboard writers per professional. PostgreSQL's exclusion
    // constraint also protects against bot/concurrent external DB writers.
    synk_query($pdo, 'SELECT pg_advisory_xact_lock(?)', [$proId]);
    $old = $id === null ? null : synk_existing_appointment($pdo, $id, $body['updatedAt'] ?? null, $scope);
    if ($old && !in_array($old['status'], ['pending','confirmed'], true)) throw new SynkHttpError(409, 'only_active_appointments_can_be_edited');
    if ($old) synk_assert_no_calendar_jobs($pdo, $old);
    if (!synk_query($pdo, 'SELECT 1 FROM public.clients WHERE client_id=?', [$clientId])->fetchColumn()) throw new SynkHttpError(404, 'client_not_found');
    $professional = synk_query($pdo, 'SELECT pe.email FROM public.professionals p JOIN public.professional_emails pe USING(professional_id) WHERE p.professional_id=? AND p.is_active=true ORDER BY pe.email LIMIT 1 FOR SHARE OF p', [$proId])->fetch();
    if (!$professional) throw new SynkHttpError(422, 'professional_not_active_or_calendar_missing');
    $totalMinutes = 0; $durations = [];
    foreach ($serviceIds as $serviceId) {
        $service = synk_query($pdo, 'SELECT COALESCE(d.duration_min,s.default_duration_min) AS minutes,s.buffer_after_min FROM public.services s JOIN public.professional_services ps USING(service_id) LEFT JOIN public.professional_service_durations d USING(professional_id,service_id) WHERE s.service_id=? AND ps.professional_id=? AND s.is_active=true FOR SHARE OF s,ps', [$serviceId,$proId])->fetch();
        if (!$service) throw new SynkHttpError(422, 'trattamento_non_abilitato_per_operatrice');
        $minutes = (int)$service['minutes']; $buffer = (int)$service['buffer_after_min'];
        $totalMinutes += $minutes + $buffer;
        $durations[$serviceId] = $minutes + $buffer;
    }
    if ($totalMinutes < 1 || $totalMinutes > 960) throw new SynkHttpError(422, 'invalid_total_duration');
    $endAt = (new DateTimeImmutable('@' . ($startAt->getTimestamp() + $totalMinutes * 60)))->setTimezone(synk_timezone());
    $endTime = $endAt->format(DateTimeInterface::ATOM);
    synk_assert_open($pdo, $proId, $startAt, $endAt);
    assert_external_calendar_available($proId, $startTime, $endTime, $id);
    if ($old) {
        synk_query($pdo, 'UPDATE public.appointments SET client_id=?,professional_id=?,service_id=?,start_time=?,end_time=?,updated_at=now() WHERE appointment_id=?', [$clientId,$proId,$serviceIds[0],$startTime,$endTime,$id]);
        synk_query($pdo, 'DELETE FROM public.appointment_services WHERE appointment_id=?', [$id]);
    } else {
        $id = (int)synk_query($pdo, "INSERT INTO public.appointments(client_id,professional_id,service_id,start_time,end_time,status) VALUES(?,?,?,?,?,'confirmed') RETURNING appointment_id", [$clientId,$proId,$serviceIds[0],$startTime,$endTime])->fetchColumn();
    }
    foreach ($serviceIds as $order=>$serviceId) {
        synk_query($pdo, 'INSERT INTO public.appointment_services(appointment_id,service_id,duration_min,sort_order) VALUES(?,?,?,?)', [$id,$serviceId,$durations[$serviceId],$order]);
    }
    $replaceEvent = !$old || (int)$old['professional_id'] !== $proId || (int)$old['client_id'] !== $clientId;
    if ($replaceEvent) {
        if ($old) enqueue_calendar_job($pdo, 'cancel', $old['event_id'], $old['calendar_id']);
        $eventId = bin2hex(random_bytes(16)); $calendarId = $professional['email'];
        synk_query($pdo, "INSERT INTO public.appointment_calendar(appointment_id,provider,event_id,calendar_id) VALUES(?,'gcal',?,?) ON CONFLICT(appointment_id) DO UPDATE SET event_id=EXCLUDED.event_id,calendar_id=EXCLUDED.calendar_id", [$id,$eventId,$calendarId]);
        enqueue_calendar_job($pdo, 'create', $eventId, $calendarId, ['appointmentId'=>$id]);
    } else {
        enqueue_calendar_job($pdo, 'reschedule', $old['event_id'], $old['calendar_id'], ['start'=>$startTime,'end'=>$endTime]);
        enqueue_calendar_job($pdo, 'update', $old['event_id'], $old['calendar_id'], ['appointmentId'=>$id]);
    }
    assert_calendar_not_suspended();
    $pdo->commit();
    return ['id'=>$id,'calendarStatus'=>'pending','created'=>!$old];
}
function synk_set_appointment_status(PDO $pdo, array $body, array $scope = []): array {
    assert_calendar_not_suspended();
    $id = synk_int($body['id'] ?? null, 'appointment_id');
    $status = $body['status'] ?? 'cancelled';
    if (!in_array($status, ['pending','confirmed','cancelled','completed','no_show'], true)) throw new SynkHttpError(422, 'invalid_status');
    $pdo->beginTransaction();
    $old = synk_existing_appointment($pdo, $id, $body['updatedAt'] ?? null, $scope);
    // Dire sì o no a una richiesta tocca a chi vede tutta l'agenda.
    if (!($scope['approve'] ?? true) && $old['status'] === 'pending' && in_array($status, ['confirmed','cancelled'], true)) throw new SynkHttpError(403, 'approval_not_allowed');
    synk_query($pdo, 'SELECT pg_advisory_xact_lock(?)', [(int)$old['professional_id']]);
    if (in_array($old['status'], ['cancelled','canceled','annullato'], true)) {
        // Cannot reactivate a cancelled appointment: new booking, new Calendar check.
        if ($status !== 'cancelled') throw new SynkHttpError(409, 'Cannot reactivate a cancelled appointment');
        $pdo->commit(); return ['ok'=>true];
    }
    synk_assert_no_calendar_jobs($pdo, $old);
    if (in_array($status, ['pending','confirmed'], true)) {
        if (!in_array($old['status'], ['pending','confirmed'], true)) throw new SynkHttpError(409, 'create_a_new_appointment');
        assert_external_calendar_available((int)$old['professional_id'], $old['start_time'], $old['end_time'], $id);
    }
    // Finito prima, o non si e' presentato nessuno: basta che l'ora d'inizio sia passata.
    if (in_array($status, ['completed','no_show'], true) && strtotime($old['start_time']) > time()) throw new SynkHttpError(422, 'cannot_complete_future_appointment');
    synk_query($pdo, 'UPDATE public.appointments SET status=?,updated_at=now() WHERE appointment_id=?', [$status,$id]);
    if ($status === 'cancelled') {
        $payload = ['start'=>$old['start_time'],'end'=>$old['end_time'],'professionalId'=>(int)$old['professional_id'],'serviceId'=>(int)$old['service_id']];
        enqueue_calendar_job($pdo, 'cancel', $old['event_id'], $old['calendar_id'], $payload);
    }
    assert_calendar_not_suspended();
    $pdo->commit();
    return ['ok'=>true,'calendarStatus'=>$status === 'cancelled' ? 'pending' : 'synced'];
}
