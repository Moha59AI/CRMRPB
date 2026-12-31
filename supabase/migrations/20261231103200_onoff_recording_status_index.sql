-- Keep the minute-by-minute cleanup off the email and SMS history.
set local lock_timeout='2s';
create index onoff_recording_status_idx on public.communications (id)
  where onoff_recording_status is not null;
analyze public.communications (onoff_recording_status);
analyze public.onoff_recordings;
