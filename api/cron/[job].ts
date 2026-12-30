import * as maintenance from '../_lib/routes/cron-maintenance.js';
import * as notifications from '../_lib/routes/cron-notifications.js';

function resolveJob(request: Request): string {
  const url = new URL(request.url);
  return url.searchParams.get('job') || url.pathname.split('/').filter(Boolean).pop() || '';
}

export async function GET(request: Request): Promise<Response> {
  const job = resolveJob(request);
  if (job === 'maintenance') return maintenance.GET(request);
  if (job === 'notifications') return notifications.GET(request);
  return Response.json({ error: 'Unknown cron job' }, { status: 404 });
}

export async function POST(request: Request): Promise<Response> {
  const job = resolveJob(request);
  if (job === 'maintenance') return maintenance.POST(request);
  if (job === 'notifications') return notifications.POST(request);
  return Response.json({ error: 'Unknown cron job' }, { status: 404 });
}
