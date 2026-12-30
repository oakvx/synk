<?php
declare(strict_types=1);

/**
 * Numero come lo usa WhatsApp: solo cifre, con prefisso internazionale. In Italia si scrive senza
 * +39 ("333 123 4567"): salvarlo cosi' vorrebbe dire scrivere a un altro numero.
 */
function synk_phone(mixed $value): string {
    if (!is_string($value) || strlen($value) > 40 || !preg_match('/^[+0-9 ().\/-]*$/D', $value)) throw new SynkHttpError(422, 'invalid_phone');
    $digits = preg_replace('/\D/', '', $value);
    if ($digits === '') return '';
    if (str_starts_with($digits, '00')) $digits = substr($digits, 2);
    elseif (!str_starts_with(trim($value), '+')) {
        $mobile = preg_match('/^3\d{8,9}$/D', $digits);
        $landline = preg_match('/^0\d{5,10}$/D', $digits);
        if ($mobile || $landline) $digits = '39' . $digits;
    }
    if (strlen($digits) < 8 || strlen($digits) > 15) throw new SynkHttpError(422, 'invalid_phone');
    return $digits;
}

/** Crea o aggiorna una cliente. Un numero appartiene a una sola scheda: se c'e' gia' si dice di chi e'. */
function synk_save_client(PDO $pdo, array $body, ?int $id = null): array {
    $name = synk_text($body['name'] ?? null, 'client_name');
    $phone = synk_phone($body['phone'] ?? '');
    $pdo->beginTransaction();
    if ($phone !== '') {
        $owner = synk_query($pdo, "SELECT c.client_id,c.full_name FROM public.client_contacts k JOIN public.clients c USING(client_id)
            WHERE (k.type='phone' AND k.value=?) OR (k.type='whatsapp_chat' AND k.value=?) LIMIT 1", [$phone,$phone . '@c.us'])->fetch();
        if ($owner && (int)$owner['client_id'] !== $id) {
            $pdo->rollBack();
            json_response(['error'=>'client_phone_exists','client'=>['id'=>(int)$owner['client_id'],'name'=>$owner['full_name']]], 409);
        }
    }
    if ($id === null) $id = (int)synk_query($pdo, 'INSERT INTO public.clients(full_name) VALUES(?) RETURNING client_id', [$name])->fetchColumn();
    else {
        if (!synk_query($pdo, 'UPDATE public.clients SET full_name=? WHERE client_id=? RETURNING client_id', [$name,$id])->fetchColumn()) throw new SynkHttpError(404, 'client_not_found');
        synk_query($pdo, "DELETE FROM public.client_contacts WHERE client_id=? AND type IN ('phone','whatsapp_chat')", [$id]);
    }
    if ($phone !== '') synk_query($pdo, "INSERT INTO public.client_contacts(client_id,type,value) VALUES(?,'phone',?),(?,'whatsapp_chat',?)", [$id,$phone,$id,$phone . '@c.us']);
    $pdo->commit();
    return ['id'=>$id,'phone'=>$phone];
}

function synk_search_clients(PDO $pdo, mixed $q, int $limit = 100): array {
    if (!is_string($q) || strlen($q) > 80) throw new SynkHttpError(422, 'invalid_search');
    $digits = preg_replace('/\D/', '', $q);
    return synk_query($pdo, "SELECT c.client_id,c.full_name,(SELECT value FROM public.client_contacts k WHERE k.client_id=c.client_id AND k.type='phone' ORDER BY value LIMIT 1) AS phone
        FROM public.clients c WHERE c.full_name ILIKE ? OR (?<>'' AND EXISTS(SELECT 1 FROM public.client_contacts k WHERE k.client_id=c.client_id AND k.type='phone' AND k.value LIKE ?))
        ORDER BY c.full_name,c.client_id LIMIT ?", ['%' . addcslashes($q, '%_\\') . '%', strlen($digits) >= 4 ? $digits : '', '%' . $digits . '%', $limit])->fetchAll();
}
