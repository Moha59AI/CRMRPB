-- Run as the database job owner. No API credentials or CRM data in cron.job.
select cron.schedule('onoff-recordings','* * * * *',$job$select public.onoff_recording_tick()$job$);
