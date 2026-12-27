create extension if not exists pg_cron;

do $$
declare
  existing_job_id bigint;
begin
  select job.jobid
  into existing_job_id
  from cron.job as job
  where job.jobname = 'adaptle-wall-half-hour'
  limit 1;

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'adaptle-wall-half-hour',
    '*/30 * * * *',
    'select public.publish_wall_slot(public.current_wall_slot());'
  );
end;
$$;
