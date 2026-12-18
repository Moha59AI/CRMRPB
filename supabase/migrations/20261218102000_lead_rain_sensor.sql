-- NULL = à vérifier ; false = absence confirmée.
alter table public.leads add column if not exists has_rain_sensor boolean;
