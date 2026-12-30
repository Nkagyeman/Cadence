-- Cadence Turn 2: Non-destructive, idempotent Structured Pro foundation schema
-- Safe to run repeatedly on both fresh databases and existing Cadence schemas.

-- 1. Search-path hardened updated_at trigger helper (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Base & Extended Core Tables (IF NOT EXISTS + additive ALTER TABLE)

-- 2a. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'UTC',
  day_start_hour smallint NOT NULL DEFAULT 6,
  day_end_hour smallint NOT NULL DEFAULT 23,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS day_start_hour smallint NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS day_end_hour smallint NOT NULL DEFAULT 23,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2b. tasks (unified tasks & scheduled time blocks)
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  notes text,
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  priority text NOT NULL DEFAULT 'normal',
  category text NOT NULL DEFAULT 'work',
  scheduled_date date,
  start_minutes integer,
  start_at timestamptz,
  end_at timestamptz,
  duration_minutes integer NOT NULL DEFAULT 60,
  reminder_minutes_before integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS start_at timestamptz,
  ADD COLUMN IF NOT EXISTS end_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  -- Recurrence & DST-safe wall-clock anchoring
  ADD COLUMN IF NOT EXISTS rrule text,
  ADD COLUMN IF NOT EXISTS dtstart_local timestamp without time zone,
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS duration_minutes integer,
  ADD COLUMN IF NOT EXISTS series_id uuid,
  ADD COLUMN IF NOT EXISTS occurrence_key text,
  ADD COLUMN IF NOT EXISTS is_exception boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_cancelled boolean NOT NULL DEFAULT false,
  -- Visual & Structured Pro metadata
  ADD COLUMN IF NOT EXISTS is_all_day boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS energy_level smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS energy_points_override integer,
  ADD COLUMN IF NOT EXISTS icon_key text,
  ADD COLUMN IF NOT EXISTS color_token text NOT NULL DEFAULT 'sky',
  ADD COLUMN IF NOT EXISTS notification_offsets integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS subtasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- External calendar sync metadata
  ADD COLUMN IF NOT EXISTS external_provider text,
  ADD COLUMN IF NOT EXISTS external_calendar_id text,
  ADD COLUMN IF NOT EXISTS external_event_id text,
  ADD COLUMN IF NOT EXISTS external_etag text,
  ADD COLUMN IF NOT EXISTS external_updated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_series_id_fkey'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_series_id_fkey
      FOREIGN KEY (series_id) REFERENCES public.tasks(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_duration_minutes_check'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_duration_minutes_check
      CHECK (duration_minutes IS NULL OR (duration_minutes > 0 AND duration_minutes <= 1440));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_energy_level_check'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_energy_level_check
      CHECK (energy_level BETWEEN -3 AND 2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_color_token_check'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_color_token_check
      CHECK (color_token IN ('sky', 'indigo', 'mint', 'amber', 'coral', 'lavender'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_external_provider_check'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_external_provider_check
      CHECK (external_provider IS NULL OR external_provider IN ('google', 'apple_ics', 'shortcut'));
  END IF;
END;
$$;

-- 2c. habits
CREATE TABLE IF NOT EXISTS public.habits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'health',
  target_time_minutes integer,
  duration_minutes integer NOT NULL DEFAULT 30,
  reminder_enabled boolean NOT NULL DEFAULT true,
  completed_dates text[] NOT NULL DEFAULT '{}',
  timezone text NOT NULL DEFAULT 'UTC',
  energy_level smallint NOT NULL DEFAULT 0,
  color_token text NOT NULL DEFAULT 'mint',
  icon_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS energy_level smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS color_token text NOT NULL DEFAULT 'mint',
  ADD COLUMN IF NOT EXISTS icon_key text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'habits_energy_level_check'
      AND conrelid = 'public.habits'::regclass
  ) THEN
    ALTER TABLE public.habits
      ADD CONSTRAINT habits_energy_level_check
      CHECK (energy_level BETWEEN -3 AND 2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'habits_color_token_check'
      AND conrelid = 'public.habits'::regclass
  ) THEN
    ALTER TABLE public.habits
      ADD CONSTRAINT habits_color_token_check
      CHECK (color_token IN ('sky', 'indigo', 'mint', 'amber', 'coral', 'lavender'));
  END IF;
END;
$$;

-- 3. Supporting Tables

-- 3a. energy_settings (one row per user)
CREATE TABLE IF NOT EXISTS public.energy_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  daily_limit integer NOT NULL DEFAULT 20 CHECK (daily_limit BETWEEN 1 AND 200),
  warning_ratio numeric(3, 2) NOT NULL DEFAULT 0.85 CHECK (warning_ratio BETWEEN 0.50 AND 1.00),
  weekday_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3b. calendar_connections (safe client-readable metadata ONLY)
CREATE TABLE IF NOT EXISTS public.calendar_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google')),
  account_email text,
  calendar_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  sync_direction text NOT NULL DEFAULT 'two_way' CHECK (sync_direction IN ('one_way', 'two_way')),
  sync_token text,
  webhook_channel_id text,
  webhook_expires_at timestamptz,
  last_synced_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3c. calendar_connection_secrets (strictly server-only via service_role)
CREATE TABLE IF NOT EXISTS public.calendar_connection_secrets (
  connection_id uuid PRIMARY KEY REFERENCES public.calendar_connections(id) ON DELETE CASCADE,
  encrypted_access_token text,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3d. integration_tokens (hashed revocable tokens for .ics feed & iOS Shortcuts)
CREATE TABLE IF NOT EXISTS public.integration_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ics_feed', 'shortcut_ingest')),
  label text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Indexes (unique partial guards + btree FK/range indexes)
CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_series_occurrence_uidx
  ON public.tasks (user_id, series_id, occurrence_key)
  WHERE series_id IS NOT NULL AND occurrence_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tasks_external_event_uidx
  ON public.tasks (user_id, external_provider, external_calendar_id, external_event_id)
  WHERE external_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_user_id_idx
  ON public.tasks USING btree (user_id);

CREATE INDEX IF NOT EXISTS tasks_series_id_idx
  ON public.tasks USING btree (series_id)
  WHERE series_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_user_start_end_idx
  ON public.tasks USING btree (user_id, start_at, end_at);

CREATE INDEX IF NOT EXISTS tasks_user_scheduled_date_idx
  ON public.tasks USING btree (user_id, scheduled_date);

CREATE INDEX IF NOT EXISTS habits_user_id_idx
  ON public.habits USING btree (user_id);

CREATE INDEX IF NOT EXISTS calendar_connections_user_id_idx
  ON public.calendar_connections USING btree (user_id);

CREATE INDEX IF NOT EXISTS integration_tokens_user_kind_idx
  ON public.integration_tokens USING btree (user_id, kind)
  WHERE revoked_at IS NULL;

-- 5. Row-Level Security (2026 best practice: wrapped (select auth.uid()) initPlan)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_connection_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_tokens ENABLE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = id);

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = id);

-- tasks policies
DROP POLICY IF EXISTS tasks_select_own ON public.tasks;
CREATE POLICY tasks_select_own ON public.tasks
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS tasks_insert_own ON public.tasks;
CREATE POLICY tasks_insert_own ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS tasks_update_own ON public.tasks;
CREATE POLICY tasks_update_own ON public.tasks
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS tasks_delete_own ON public.tasks;
CREATE POLICY tasks_delete_own ON public.tasks
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

-- habits policies
DROP POLICY IF EXISTS habits_select_own ON public.habits;
CREATE POLICY habits_select_own ON public.habits
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS habits_insert_own ON public.habits;
CREATE POLICY habits_insert_own ON public.habits
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS habits_update_own ON public.habits;
CREATE POLICY habits_update_own ON public.habits
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS habits_delete_own ON public.habits;
CREATE POLICY habits_delete_own ON public.habits
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

-- energy_settings policies
DROP POLICY IF EXISTS energy_settings_select_own ON public.energy_settings;
CREATE POLICY energy_settings_select_own ON public.energy_settings
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS energy_settings_insert_own ON public.energy_settings;
CREATE POLICY energy_settings_insert_own ON public.energy_settings
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS energy_settings_update_own ON public.energy_settings;
CREATE POLICY energy_settings_update_own ON public.energy_settings
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS energy_settings_delete_own ON public.energy_settings;
CREATE POLICY energy_settings_delete_own ON public.energy_settings
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

-- calendar_connections policies
DROP POLICY IF EXISTS calendar_connections_select_own ON public.calendar_connections;
CREATE POLICY calendar_connections_select_own ON public.calendar_connections
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS calendar_connections_insert_own ON public.calendar_connections;
CREATE POLICY calendar_connections_insert_own ON public.calendar_connections
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS calendar_connections_update_own ON public.calendar_connections;
CREATE POLICY calendar_connections_update_own ON public.calendar_connections
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS calendar_connections_delete_own ON public.calendar_connections;
CREATE POLICY calendar_connections_delete_own ON public.calendar_connections
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

-- calendar_connection_secrets: RLS enabled with ZERO policies for anon/authenticated.
-- Only service_role (server-side) can read or mutate encrypted OAuth tokens.

-- integration_tokens policies
DROP POLICY IF EXISTS integration_tokens_select_own ON public.integration_tokens;
CREATE POLICY integration_tokens_select_own ON public.integration_tokens
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS integration_tokens_insert_own ON public.integration_tokens;
CREATE POLICY integration_tokens_insert_own ON public.integration_tokens
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS integration_tokens_update_own ON public.integration_tokens;
CREATE POLICY integration_tokens_update_own ON public.integration_tokens
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS integration_tokens_delete_own ON public.integration_tokens;
CREATE POLICY integration_tokens_delete_own ON public.integration_tokens
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

-- 6. updated_at Triggers
DROP TRIGGER IF EXISTS set_profiles_updated_at ON public.profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_tasks_updated_at ON public.tasks;
CREATE TRIGGER set_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_habits_updated_at ON public.habits;
CREATE TRIGGER set_habits_updated_at
  BEFORE UPDATE ON public.habits
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_energy_settings_updated_at ON public.energy_settings;
CREATE TRIGGER set_energy_settings_updated_at
  BEFORE UPDATE ON public.energy_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_calendar_connections_updated_at ON public.calendar_connections;
CREATE TRIGGER set_calendar_connections_updated_at
  BEFORE UPDATE ON public.calendar_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_calendar_connection_secrets_updated_at ON public.calendar_connection_secrets;
CREATE TRIGGER set_calendar_connection_secrets_updated_at
  BEFORE UPDATE ON public.calendar_connection_secrets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
