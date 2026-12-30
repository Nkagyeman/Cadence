import * as shortcut from './_lib/routes/ingest-shortcut.js';
import * as shortcutToday from './_lib/routes/ingest-shortcut-today.js';

function resolveTarget(request: Request): 'today' | 'shortcut' {
  const url = new URL(request.url);
  const action = url.searchParams.get('action');
  if (action === 'today' || url.pathname.endsWith('/today')) {
    return 'today';
  }
  return 'shortcut';
}

export async function GET(request: Request): Promise<Response> {
  if (resolveTarget(request) === 'today') {
    return shortcutToday.GET(request);
  }
  return Response.json({ error: 'Method not allowed' }, { status: 405 });
}

export async function POST(request: Request): Promise<Response> {
  if (resolveTarget(request) === 'shortcut') {
    return shortcut.POST(request);
  }
  return Response.json({ error: 'Method not allowed' }, { status: 405 });
}
