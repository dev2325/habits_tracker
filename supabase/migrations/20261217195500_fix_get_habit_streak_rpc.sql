-- Исправление и усиление RPC-функции public.get_habit_streak:
-- 1) Колонка в public.habit_logs называется completed_date (а не completed_at).
-- 2) Добавлен опциональный p_today date DEFAULT current_date для учёта локальной даты клиента (?today=YYYY-MM-DD).
-- 3) SECURITY INVOKER + SET search_path = '' + права только для роли authenticated.

DROP FUNCTION IF EXISTS public.get_habit_streak(uuid);

CREATE OR REPLACE FUNCTION public.get_habit_streak(
  p_habit_id uuid,
  p_today date DEFAULT current_date
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  streak integer := 0;
  check_date date := COALESCE(p_today, current_date);
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.habit_logs
    WHERE habit_id = p_habit_id
      AND completed_date = check_date
  ) THEN
    check_date := check_date - 1;
  END IF;

  WHILE EXISTS (
    SELECT 1
    FROM public.habit_logs
    WHERE habit_id = p_habit_id
      AND completed_date = check_date
  ) LOOP
    streak := streak + 1;
    check_date := check_date - 1;
  END LOOP;

  RETURN streak;
END;
$$;

REVOKE ALL ON FUNCTION public.get_habit_streak(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_habit_streak(uuid, date) TO authenticated;
