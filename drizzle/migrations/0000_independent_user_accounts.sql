ALTER TABLE public.repairs
  ADD COLUMN IF NOT EXISTS tracking_code text;

UPDATE public.repairs
SET tracking_code = replace(gen_random_uuid()::text, '-', '')
WHERE tracking_code IS NULL OR length(trim(tracking_code)) < 8;

ALTER TABLE public.repairs
  ALTER COLUMN tracking_code SET DEFAULT replace(gen_random_uuid()::text, '-', ''),
  ALTER COLUMN tracking_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS repairs_tracking_code_key
  ON public.repairs (tracking_code);

ALTER TABLE public.repairs
  ALTER COLUMN user_id SET DEFAULT auth.uid(),
  ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE public.repairs
  DROP CONSTRAINT IF EXISTS repairs_pkey;

ALTER TABLE public.repairs
  ADD CONSTRAINT repairs_pkey PRIMARY KEY (user_id, id);

REVOKE ALL ON public.repairs FROM anon;
REVOKE DELETE ON public.repairs FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.repairs TO authenticated;
GRANT ALL ON public.repairs TO service_role;

DROP POLICY IF EXISTS "Admins can delete all repairs" ON public.repairs;
DROP POLICY IF EXISTS "Admins can update all repairs" ON public.repairs;
DROP POLICY IF EXISTS "Admins can view all repairs" ON public.repairs;
DROP POLICY IF EXISTS "Staff can update repairs" ON public.repairs;
DROP POLICY IF EXISTS "Staff can view repairs" ON public.repairs;
DROP POLICY IF EXISTS "Users can create their own repairs" ON public.repairs;
DROP POLICY IF EXISTS "Users can delete their own repairs" ON public.repairs;
DROP POLICY IF EXISTS "Owners view own repairs" ON public.repairs;
DROP POLICY IF EXISTS "Owners insert own repairs" ON public.repairs;
DROP POLICY IF EXISTS "Owners update own repairs" ON public.repairs;

CREATE POLICY "Owners view own repairs"
  ON public.repairs FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Owners insert own repairs"
  ON public.repairs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners update own repairs"
  ON public.repairs FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.next_repair_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_max integer;
  v_next integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 42));
  SELECT COALESCE(MAX(
    CASE
      WHEN regexp_replace(split_part(id, '-', 1), '^#', '') ~ '^[0-9]+$'
      THEN regexp_replace(split_part(id, '-', 1), '^#', '')::integer
      ELSE 0
    END
  ), 0)
  INTO v_max
  FROM public.repairs
  WHERE user_id = v_uid;
  v_next := v_max + 1;
  IF v_next < 1000 THEN
    RETURN '#' || lpad(v_next::text, 3, '0');
  END IF;
  RETURN '#' || v_next::text;
END;
$$;

REVOKE ALL ON FUNCTION public.next_repair_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_repair_id() TO authenticated;

CREATE OR REPLACE FUNCTION public.record_repair_payment(
  p_id uuid,
  p_repair_id text,
  p_amount numeric,
  p_paid_on date,
  p_method text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.repairs;
  existing public.repair_payments;
  inserted public.repair_payments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;
  IF p_id IS NULL OR p_repair_id IS NULL OR p_paid_on IS NULL OR p_amount IS NULL
     OR p_amount <= 0 OR p_amount > 999999999999.99 OR p_amount <> round(p_amount, 2)
     OR p_method IS NULL OR p_method NOT IN ('cash', 'card', 'transfer', 'other') THEN
    RAISE EXCEPTION 'Pago inválido';
  END IF;
  SELECT * INTO r FROM public.repairs WHERE id = p_repair_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reparación no encontrada';
  END IF;
  IF length(trim(r.cliente)) = 0 THEN
    RAISE EXCEPTION 'Cliente requerido';
  END IF;
  INSERT INTO public.repair_payments(id, user_id, repair_id, client_name, equipment, amount, paid_on, method, client_phone)
  VALUES(p_id, auth.uid(), p_repair_id, r.cliente, concat_ws(' — ', nullif(r.marca, ''), nullif(r.consola, '')), p_amount, p_paid_on, p_method, trim(r.telefono))
  ON CONFLICT(id) DO NOTHING RETURNING * INTO inserted;
  IF inserted.id IS NOT NULL THEN
    RETURN to_jsonb(inserted);
  END IF;
  SELECT * INTO existing FROM public.repair_payments WHERE id = p_id;
  IF existing.user_id IS DISTINCT FROM auth.uid() OR existing.repair_id IS DISTINCT FROM p_repair_id
     OR existing.amount IS DISTINCT FROM p_amount OR existing.paid_on IS DISTINCT FROM p_paid_on
     OR existing.method IS DISTINCT FROM p_method THEN
    RAISE EXCEPTION 'El identificador ya pertenece a otro pago; no se modificó';
  END IF;
  RETURN to_jsonb(existing);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_repairs_verified(p_user_id uuid, p_ids text[])
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  deleted text[];
BEGIN
  IF p_user_id IS NULL OR p_ids IS NULL OR cardinality(p_ids) < 1 OR cardinality(p_ids) > 1000 THEN
    RAISE EXCEPTION 'invalid_request';
  END IF;
  PERFORM set_config('app.audit_actor', p_user_id::text, true);
  PERFORM 1 FROM public.repairs WHERE user_id = p_user_id AND id = ANY(p_ids) FOR UPDATE;
  IF (SELECT count(*) FROM public.repairs WHERE user_id = p_user_id AND id = ANY(p_ids))
     <> (SELECT count(DISTINCT v) FROM unnest(p_ids) v) THEN
    RAISE EXCEPTION 'repair_missing';
  END IF;
  WITH removed AS (
    DELETE FROM public.repairs WHERE user_id = p_user_id AND id = ANY(p_ids) RETURNING id
  )
  SELECT array_agg(id) INTO deleted FROM removed;
  RETURN deleted;
END;
$$;

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS user_id uuid NOT NULL DEFAULT auth.uid();

ALTER TABLE public.app_settings
  DROP CONSTRAINT IF EXISTS app_settings_singleton_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS app_settings_user_id_key
  ON public.app_settings (user_id);

REVOKE ALL ON public.app_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;

DROP POLICY IF EXISTS "Admins can insert app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Admins can update app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Staff can view app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Owners view own app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Owners insert own app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Owners update own app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Owners delete own app settings" ON public.app_settings;

CREATE POLICY "Owners view own app settings"
  ON public.app_settings FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Owners insert own app settings"
  ON public.app_settings FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners update own app settings"
  ON public.app_settings FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners delete own app settings"
  ON public.app_settings FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can view all repair images" ON storage.objects;
DROP POLICY IF EXISTS "Staff can view repair images" ON storage.objects;

DROP POLICY IF EXISTS "Admins read activity history" ON public.activity_history;
CREATE POLICY "Admins read own activity history"
  ON public.activity_history FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) AND actor_id = auth.uid());