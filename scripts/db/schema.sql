-- Bootstrap idempotente per PostgreSQL 16+.
-- Non importa dati locali e non cancella tabelle o record esistenti.
CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE IF NOT EXISTS public.clients (
  client_id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.client_contacts (
  client_id BIGINT NOT NULL REFERENCES public.clients(client_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (client_id, type, value)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_client_phone
  ON public.client_contacts(value) WHERE type = 'phone';
CREATE UNIQUE INDEX IF NOT EXISTS ux_client_whatsapp
  ON public.client_contacts(value) WHERE type = 'whatsapp_chat';

CREATE TABLE IF NOT EXISTS public.professionals (
  professional_id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.professional_emails (
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  PRIMARY KEY (professional_id, email)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_professional_email
  ON public.professional_emails(lower(email));

CREATE TABLE IF NOT EXISTS public.service_categories (
  category_id BIGSERIAL PRIMARY KEY,
  category_name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  display_order INTEGER NOT NULL DEFAULT 1000,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.services (
  service_id BIGSERIAL PRIMARY KEY,
  service_name TEXT NOT NULL UNIQUE,
  default_duration_min INTEGER NOT NULL CHECK (default_duration_min > 0),
  price NUMERIC(12,2),
  base_price NUMERIC(12,2),
  materials_cost NUMERIC(12,2),
  category_id BIGINT REFERENCES public.service_categories(category_id) ON DELETE SET NULL,
  category TEXT,
  emoji TEXT,
  display_order INTEGER NOT NULL DEFAULT 1000,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_services_category ON public.services(category_id);

-- Migrazione JSON e Google Calendar usano price; la dashboard usa base_price.
-- Entrambi i formati devono poter scrivere lo stesso prezzo.
CREATE OR REPLACE FUNCTION public.sync_service_price()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.base_price IS NULL THEN NEW.base_price := NEW.price;
    ELSE NEW.price := NEW.base_price;
    END IF;
  ELSIF NEW.base_price IS DISTINCT FROM OLD.base_price THEN
    NEW.price := NEW.base_price;
  ELSIF NEW.price IS DISTINCT FROM OLD.price THEN
    NEW.base_price := NEW.price;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER sync_service_price
  BEFORE INSERT OR UPDATE OF price, base_price ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.sync_service_price();

CREATE TABLE IF NOT EXISTS public.service_synonyms (
  service_id BIGINT NOT NULL REFERENCES public.services(service_id) ON DELETE CASCADE,
  synonym TEXT NOT NULL,
  PRIMARY KEY (service_id, synonym)
);
CREATE TABLE IF NOT EXISTS public.service_allergens (
  service_id BIGINT NOT NULL REFERENCES public.services(service_id) ON DELETE CASCADE,
  allergen TEXT NOT NULL,
  PRIMARY KEY (service_id, allergen)
);

CREATE TABLE IF NOT EXISTS public.professional_services (
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL REFERENCES public.services(service_id) ON DELETE RESTRICT,
  PRIMARY KEY (professional_id, service_id)
);
CREATE INDEX IF NOT EXISTS ix_professional_services_service
  ON public.professional_services(service_id);

CREATE TABLE IF NOT EXISTS public.professional_service_durations (
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL REFERENCES public.services(service_id) ON DELETE CASCADE,
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  PRIMARY KEY (professional_id, service_id)
);

CREATE TABLE IF NOT EXISTS public.salon_business_hours (
  weekday SMALLINT PRIMARY KEY CHECK (weekday BETWEEN 1 AND 7),
  open_time TIME,
  close_time TIME,
  is_closed BOOLEAN NOT NULL DEFAULT false,
  CHECK (is_closed OR (open_time IS NOT NULL AND close_time > open_time))
);
CREATE TABLE IF NOT EXISTS public.salon_lunch_breaks (
  lunch_break_id BIGSERIAL PRIMARY KEY,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  CHECK (end_time > start_time),
  UNIQUE (weekday, start_time, end_time)
);
CREATE TABLE IF NOT EXISTS public.salon_closed_dates (
  day DATE PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS public.professional_unavailable_weekdays (
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  PRIMARY KEY (professional_id, weekday)
);

CREATE TABLE IF NOT EXISTS public.appointments (
  appointment_id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES public.clients(client_id) ON DELETE RESTRICT,
  professional_id BIGINT REFERENCES public.professionals(professional_id) ON DELETE RESTRICT,
  service_id BIGINT REFERENCES public.services(service_id) ON DELETE RESTRICT,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
-- Il vecchio bot scriveva "attesa": lo stato e' uno solo, "pending" (posto tenuto, da confermare).
UPDATE public.appointments SET status='pending' WHERE lower(status)='attesa';
CREATE INDEX IF NOT EXISTS ix_appointments_updated_at ON public.appointments(updated_at);
CREATE INDEX IF NOT EXISTS ix_appointments_start_time ON public.appointments(start_time);
CREATE INDEX IF NOT EXISTS ix_appointments_professional_time
  ON public.appointments(professional_id, start_time);
CREATE INDEX IF NOT EXISTS ix_appointments_client ON public.appointments(client_id);
CREATE INDEX IF NOT EXISTS ix_appointments_service ON public.appointments(service_id);

-- Concorrenza: impedisce due appuntamenti attivi sovrapposti dello stesso operatore.
-- Intervalli [inizio, fine): due appuntamenti consecutivi sono consentiti.
-- Il vincolo si applica a TUTTI i writer di appointments (bot, dashboard, IVR).
-- L'installazione su dati esistenti con conflitti si interrompe e NON cancella record.
CREATE EXTENSION IF NOT EXISTS btree_gist;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'appointments_no_professional_overlap'
      AND conrelid = 'public.appointments'::regclass
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT appointments_no_professional_overlap
      EXCLUDE USING gist (
        professional_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
      )
      WHERE (
        professional_id IS NOT NULL
        AND lower(status) NOT IN ('cancelled', 'canceled', 'annullato', 'completed', 'completato', 'done', 'no_show')
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.appointment_calendar (
  appointment_id BIGINT PRIMARY KEY REFERENCES public.appointments(appointment_id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'gcal',
  event_id TEXT NOT NULL UNIQUE
);
-- A legacy event ID alone cannot identify which of several calendars owns an event.
-- Unbound legacy rows are not synchronized automatically until reviewed and bound.
ALTER TABLE public.appointment_calendar
  ADD COLUMN IF NOT EXISTS calendar_id TEXT;
CREATE INDEX IF NOT EXISTS ix_appointment_calendar_calendar_event
  ON public.appointment_calendar(calendar_id, event_id);

CREATE TABLE IF NOT EXISTS public.appointment_services (
  appointment_id BIGINT NOT NULL REFERENCES public.appointments(appointment_id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL REFERENCES public.services(service_id) ON DELETE RESTRICT,
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  PRIMARY KEY (appointment_id, service_id)
);
CREATE INDEX IF NOT EXISTS ix_appointment_services_service
  ON public.appointment_services(service_id);
CREATE TABLE IF NOT EXISTS public.appointment_flags (
  appointment_id BIGINT PRIMARY KEY REFERENCES public.appointments(appointment_id) ON DELETE CASCADE,
  confirm_asked_at TIMESTAMPTZ,
  review_asked_at TIMESTAMPTZ
);
-- Il promemoria del giorno prima deve sopravvivere a un riavvio del PC.
ALTER TABLE public.appointment_flags
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.chat_sessions (
  chat_id TEXT PRIMARY KEY,
  phone_e164 TEXT,
  lang TEXT NOT NULL DEFAULT 'it',
  first_seen_at TIMESTAMPTZ,
  last_active_at TIMESTAMPTZ,
  last_greet_at TIMESTAMPTZ,
  privacy_version INTEGER,
  privacy_sent_at TIMESTAMPTZ,
  last_review_prompt_at TIMESTAMPTZ,
  last_review_prompt_event_id TEXT,
  last_review_prompt_service_id BIGINT REFERENCES public.services(service_id) ON DELETE SET NULL,
  last_review_prompt_professional_id BIGINT REFERENCES public.professionals(professional_id) ON DELETE SET NULL,
  last_review_reply_at TIMESTAMPTZ,
  reminder_choice INTEGER
);
CREATE TABLE IF NOT EXISTS public.chat_messages (
  message_id BIGSERIAL PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES public.chat_sessions(chat_id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_chat_messages_history
  ON public.chat_messages(chat_id, direction, created_at DESC);

CREATE TABLE IF NOT EXISTS public.appointment_holds (
  hold_id BIGSERIAL PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES public.chat_sessions(chat_id) ON DELETE CASCADE,
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  service_id BIGINT REFERENCES public.services(service_id) ON DELETE SET NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released', 'expired')),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS ix_appointment_holds_active
  ON public.appointment_holds(professional_id, start_time, end_time) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS ix_appointment_holds_expiry
  ON public.appointment_holds(expires_at) WHERE status = 'active';

-- Compatibilita con gli endpoint JSONB della dashboard PHP.
CREATE TABLE IF NOT EXISTS public.bookings (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT,
  phone_key TEXT,
  start_ms BIGINT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_bookings_event_id ON public.bookings(event_id);
CREATE INDEX IF NOT EXISTS ix_bookings_start_ms ON public.bookings(start_ms);

-- Durable recovery for Calendar-first booking attempts.
-- Best-effort durable deduplication of provider callback identifiers.
-- Store only SHA-256 digests, never the original provider id or customer text.
CREATE TABLE IF NOT EXISTS public.whatsapp_message_inbox (
  message_hash CHAR(64) PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  lease_until TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_message_inbox_retention
  ON public.whatsapp_message_inbox(completed_at) WHERE status='completed';

-- A pending operation older than 15 minutes is reconciled with appointment_calendar.
CREATE TABLE IF NOT EXISTS public.calendar_booking_sagas (
  event_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','committed','compensated','needs_attention')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Il calendario dell'operatrice su cui e' stato creato l'evento da compensare.
ALTER TABLE public.calendar_booking_sagas ADD COLUMN IF NOT EXISTS calendar_id TEXT;
-- Idempotent migration for existing installations created before needs_attention.
ALTER TABLE public.calendar_booking_sagas
  DROP CONSTRAINT IF EXISTS calendar_booking_sagas_status_check;
ALTER TABLE public.calendar_booking_sagas
  ADD CONSTRAINT calendar_booking_sagas_status_check
  CHECK (status IN ('pending','committed','compensated','needs_attention'));
CREATE INDEX IF NOT EXISTS ix_calendar_sagas_attention
  ON public.calendar_booking_sagas(updated_at) WHERE status='needs_attention';
CREATE INDEX IF NOT EXISTS ix_calendar_sagas_pending
  ON public.calendar_booking_sagas(next_attempt_at, created_at) WHERE status='pending';

-- synk v2: incremental inbound reconciliation (metadata-only audit).
CREATE TABLE IF NOT EXISTS public.calendar_sync_cursors (
  calendar_id TEXT PRIMARY KEY,
  sync_token TEXT NOT NULL,
  last_success_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.calendar_sync_conflicts (
  calendar_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  PRIMARY KEY (calendar_id,event_id)
);
CREATE TABLE IF NOT EXISTS public.calendar_sync_audit (
  audit_id BIGSERIAL PRIMARY KEY,
  appointment_id BIGINT REFERENCES public.appointments(appointment_id) ON DELETE SET NULL,
  operation TEXT NOT NULL CHECK (operation IN ('cancel','update')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_calendar_sync_audit_created ON public.calendar_sync_audit(created_at DESC);

-- Transactional outbox for future calendar mutations. Never stores client messages or secrets.
CREATE TABLE IF NOT EXISTS public.calendar_outbox (
 job_id BIGSERIAL PRIMARY KEY,
 operation TEXT NOT NULL CHECK (operation IN ('create','cancel','update','reschedule')),
 event_id TEXT NOT NULL,
 payload JSONB NOT NULL DEFAULT '{}'::jsonb,
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','attention')),
 attempts INTEGER NOT NULL DEFAULT 0,
 available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 lease_until TIMESTAMPTZ,
 last_error TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 finished_at TIMESTAMPTZ,
 UNIQUE (operation,event_id,created_at)
);
-- Existing installations need the new operation in their CHECK constraint.
ALTER TABLE public.calendar_outbox DROP CONSTRAINT IF EXISTS calendar_outbox_operation_check;
ALTER TABLE public.calendar_outbox ADD CONSTRAINT calendar_outbox_operation_check
  CHECK (operation IN ('create','cancel','update','reschedule'));
ALTER TABLE public.calendar_outbox ADD COLUMN IF NOT EXISTS calendar_id TEXT;
ALTER TABLE public.calendar_outbox ADD COLUMN IF NOT EXISTS lease_token UUID;
CREATE INDEX IF NOT EXISTS ix_calendar_outbox_due ON public.calendar_outbox(available_at)
 WHERE status='pending';

-- Operator-controlled waiting list: explicit opt-in; short retention and no chat text.
CREATE TABLE IF NOT EXISTS public.waitlist_requests (
 request_id BIGSERIAL PRIMARY KEY,
 chat_id TEXT NOT NULL,
 service_id BIGINT REFERENCES public.services(service_id) ON DELETE CASCADE,
 professional_id BIGINT REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
 earliest_at TIMESTAMPTZ NOT NULL,
 latest_at TIMESTAMPTZ NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','offered','accepted','expired','revoked')),
 consent_at TIMESTAMPTZ NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 expires_at TIMESTAMPTZ NOT NULL,
 CHECK(latest_at > earliest_at),
 CHECK(expires_at <= consent_at + interval '30 days')
);
CREATE INDEX IF NOT EXISTS ix_waitlist_active ON public.waitlist_requests(earliest_at,latest_at)
 WHERE status='active';
CREATE TABLE IF NOT EXISTS public.waitlist_offers (
 offer_id BIGSERIAL PRIMARY KEY,
 request_id BIGINT NOT NULL REFERENCES public.waitlist_requests(request_id) ON DELETE CASCADE,
 start_time TIMESTAMPTZ NOT NULL,
 end_time TIMESTAMPTZ NOT NULL,
 sent_at TIMESTAMPTZ,
 expires_at TIMESTAMPTZ NOT NULL,
 UNIQUE (request_id,start_time)
);

CREATE TABLE IF NOT EXISTS public.salon_settings (
 setting_key TEXT PRIMARY KEY,
 setting_value TEXT NOT NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK (setting_key ~ '^[a-z_]{3,50}$'),
 CHECK(length(setting_value) <= 1000)
);

-- Synk 1.1 - a temporary operator handoff overrides automatic replies.
CREATE TABLE IF NOT EXISTS public.chat_handoffs (
  chat_id TEXT PRIMARY KEY CHECK (chat_id ~ '^[0-9]{5,20}@c\.us$'),
  paused BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours'
);
-- true = l'ha chiesto la cliente scrivendo di voler parlare con una persona.
ALTER TABLE public.chat_handoffs ADD COLUMN IF NOT EXISTS requested_by_client BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ix_chat_handoffs_active ON public.chat_handoffs(expires_at)
 WHERE paused = true;
-- Customer notes are not exposed to AI or external services.
CREATE TABLE IF NOT EXISTS public.client_notes (
  client_id BIGINT PRIMARY KEY REFERENCES public.clients(client_id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK (length(note) <= 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Date-specific operator absences, separate from recurring weekly unavailability.
CREATE TABLE IF NOT EXISTS public.professional_time_off (
  absence_id BIGSERIAL PRIMARY KEY,
  professional_id BIGINT NOT NULL REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  start_day DATE NOT NULL,
  end_day DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_day >= start_day),
  CHECK (end_day <= start_day + interval '365 days')
);
CREATE INDEX IF NOT EXISTS ix_pro_time_off ON public.professional_time_off(professional_id,start_day,end_day);

-- synk 1.1 RC4 - buffer post-trattamento e ordine multi-servizio.
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS buffer_after_min INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_buffer_after_min_valid;
ALTER TABLE public.services ADD CONSTRAINT services_buffer_after_min_valid CHECK (buffer_after_min BETWEEN 0 AND 180);
ALTER TABLE public.appointment_services ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ix_appt_services_order ON public.appointment_services(appointment_id,sort_order);

-- Local GDPR follow-up queue. Contains client reference but never chat content.
-- Staff reviews Google Calendar, WhatsApp and legal retention outside chat deletion.
CREATE TABLE IF NOT EXISTS public.privacy_requests (
 request_id BIGSERIAL PRIMARY KEY,
 client_id BIGINT REFERENCES public.clients(client_id) ON DELETE SET NULL,
 request_hash CHAR(64) NOT NULL,
 request_kind TEXT NOT NULL DEFAULT 'erasure' CHECK (request_kind IN ('erasure','access')),
 status TEXT NOT NULL DEFAULT 'to_review' CHECK (status IN ('to_review','in_progress','closed')),
 requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_privacy_requests_status
 ON public.privacy_requests(requested_at DESC) WHERE status<>'closed';

-- synk 1.4 - chi lavora qui, i telefoni collegati e gli avvisi per ruolo.
-- operatore = la sua agenda; banco = tutta l'agenda; titolare = tutta l'agenda e i problemi tecnici.
CREATE TABLE IF NOT EXISTS public.team_members (
  member_id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
  role TEXT NOT NULL DEFAULT 'operatore' CHECK (role IN ('titolare','banco','operatore')),
  professional_id BIGINT UNIQUE REFERENCES public.professionals(professional_id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  -- Il numero vale solo dopo che la persona ha riscritto il codice ricevuto li' sopra.
  whatsapp TEXT CHECK (whatsapp ~ '^[0-9]{8,15}$'),
  notify BOOLEAN NOT NULL DEFAULT false,
  notified_event_id BIGINT NOT NULL DEFAULT 0,
  seen_event_id BIGINT NOT NULL DEFAULT 0,
  check_whatsapp TEXT CHECK (check_whatsapp ~ '^[0-9]{8,15}$'),
  check_hash CHAR(64),
  check_attempts INTEGER NOT NULL DEFAULT 0,
  check_sent INTEGER NOT NULL DEFAULT 0,
  check_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (role <> 'operatore' OR professional_id IS NOT NULL),
  CHECK (NOT notify OR whatsapp IS NOT NULL)
);
-- Del codice nel QR e della chiave del telefono resta solo l'impronta.
CREATE TABLE IF NOT EXISTS public.team_pairings (
  pairing_id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL UNIQUE REFERENCES public.team_members(member_id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  code_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.team_devices (
  device_id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES public.team_members(member_id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'Telefono' CHECK (length(label) <= 40),
  -- Il telefono ricorda la chiave per questo indirizzo: se cambia va ricollegato.
  host TEXT NOT NULL DEFAULT '' CHECK (length(host) <= 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_team_devices_member ON public.team_devices(member_id);

-- Chi ha fatto cosa in agenda, e insieme la fonte degli avvisi a chi lavora.
-- I nomi dei clienti non si copiano: si leggono dall'appuntamento.
CREATE TABLE IF NOT EXISTS public.agenda_events (
  event_id BIGSERIAL PRIMARY KEY,
  happened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  kind TEXT NOT NULL CHECK (kind IN ('created','requested','confirmed','declined','moved','changed','cancelled','completed','no_show','person_wanted','calendar_problem')),
  source TEXT NOT NULL CHECK (source IN ('pc','telefono','whatsapp','google')),
  member_id BIGINT REFERENCES public.team_members(member_id) ON DELETE SET NULL,
  member_name TEXT,
  appointment_id BIGINT REFERENCES public.appointments(appointment_id) ON DELETE CASCADE,
  professional_id BIGINT,
  previous_professional_id BIGINT,
  start_time TIMESTAMPTZ,
  previous_start_time TIMESTAMPTZ,
  chat_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_agenda_events_time ON public.agenda_events(happened_at DESC);
CREATE INDEX IF NOT EXISTS ix_agenda_events_appointment ON public.agenda_events(appointment_id,event_id);

-- synk.actor lo imposta chi scrive: "pc", "telefono:<persona>", "google", "import". Senza, e' il bot su WhatsApp.
CREATE OR REPLACE FUNCTION public.synk_add_event(event_kind TEXT, appt BIGINT, pro BIGINT, old_pro BIGINT, starts TIMESTAMPTZ, old_starts TIMESTAMPTZ, chat TEXT)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  actor TEXT := COALESCE(NULLIF(current_setting('synk.actor', true), ''), 'whatsapp');
  who BIGINT := NULL;
BEGIN
  IF actor = 'import' THEN RETURN; END IF;
  IF actor ~ '^telefono:[0-9]{1,18}$' THEN who := split_part(actor, ':', 2)::bigint; actor := 'telefono'; END IF;
  IF event_kind = 'calendar_problem' THEN actor := 'google'; END IF;
  IF actor NOT IN ('pc','telefono','whatsapp','google') THEN actor := 'whatsapp'; END IF;
  INSERT INTO public.agenda_events(kind,source,member_id,member_name,appointment_id,professional_id,previous_professional_id,start_time,previous_start_time,chat_id)
  SELECT event_kind,actor,m.member_id,COALESCE(p.full_name,m.full_name),appt,pro,old_pro,starts,old_starts,chat
  FROM (SELECT 1) one LEFT JOIN public.team_members m ON m.member_id=who LEFT JOIN public.professionals p ON p.professional_id=m.professional_id;
END $$;

CREATE OR REPLACE FUNCTION public.synk_appointment_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind TEXT := NULL;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.end_time > now() THEN kind := CASE lower(NEW.status) WHEN 'pending' THEN 'requested' WHEN 'confirmed' THEN 'created' END; END IF;
    IF kind IS NOT NULL THEN PERFORM public.synk_add_event(kind,NEW.appointment_id,NEW.professional_id,NULL,NEW.start_time,NULL,NULL); END IF;
    RETURN NULL;
  END IF;
  IF lower(NEW.status) IS DISTINCT FROM lower(OLD.status) THEN
    kind := CASE lower(NEW.status)
      WHEN 'confirmed' THEN 'confirmed'
      WHEN 'cancelled' THEN CASE WHEN lower(OLD.status) = 'pending' THEN 'declined' ELSE 'cancelled' END
      WHEN 'completed' THEN 'completed' WHEN 'no_show' THEN 'no_show' ELSE 'changed' END;
  ELSIF NEW.start_time <> OLD.start_time OR NEW.professional_id IS DISTINCT FROM OLD.professional_id THEN kind := 'moved';
  ELSIF NEW.end_time <> OLD.end_time OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.service_id IS DISTINCT FROM OLD.service_id THEN kind := 'changed';
  END IF;
  IF kind IS NOT NULL THEN
    PERFORM public.synk_add_event(kind,NEW.appointment_id,NEW.professional_id,
      CASE WHEN NEW.professional_id IS DISTINCT FROM OLD.professional_id THEN OLD.professional_id END,NEW.start_time,
      CASE WHEN NEW.start_time <> OLD.start_time THEN OLD.start_time END,NULL);
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER trg_appointment_event AFTER INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.synk_appointment_event();

CREATE OR REPLACE FUNCTION public.synk_handoff_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (NEW.paused AND NEW.requested_by_client) THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.paused AND OLD.requested_by_client AND OLD.expires_at > now() THEN RETURN NULL; END IF;
  END IF;
  PERFORM public.synk_add_event('person_wanted',NULL,NULL,NULL,NULL,NULL,NEW.chat_id);
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER trg_handoff_event AFTER INSERT OR UPDATE ON public.chat_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.synk_handoff_event();

CREATE OR REPLACE FUNCTION public.synk_calendar_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'attention' AND OLD.status IS DISTINCT FROM 'attention' THEN
    PERFORM public.synk_add_event('calendar_problem',(SELECT c.appointment_id FROM public.appointment_calendar c WHERE c.event_id=NEW.event_id LIMIT 1),NULL,NULL,NULL,NULL,NULL);
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER trg_calendar_event AFTER UPDATE ON public.calendar_outbox
  FOR EACH ROW EXECUTE FUNCTION public.synk_calendar_event();

-- L'unico posto dove si decide chi sa cosa: lo leggono sia il telefono sia gli avvisi su WhatsApp.
-- Nessuno riceve notizia di quello che ha fatto lui.
CREATE OR REPLACE VIEW public.team_news AS
SELECT m.member_id AS reader_id,e.*
FROM public.team_members m JOIN public.agenda_events e ON e.happened_at >= m.created_at AND e.member_id IS DISTINCT FROM m.member_id
WHERE m.is_active AND (
  (m.professional_id IS NOT NULL AND m.professional_id IN (e.professional_id,e.previous_professional_id) AND e.kind IN ('created','confirmed','moved','changed','cancelled'))
  OR (m.role IN ('titolare','banco') AND e.kind IN ('requested','person_wanted'))
  OR (m.role = 'banco' AND e.kind IN ('moved','cancelled') AND e.source IN ('whatsapp','google'))
  OR (m.role = 'titolare' AND e.kind = 'calendar_problem'));
