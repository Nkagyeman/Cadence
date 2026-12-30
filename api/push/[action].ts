import * as subscribe from '../_lib/routes/push-subscribe.js';
import * as testPush from '../_lib/routes/push-test.js';

function resolveAction(request: Request): string {
  const url = new URL(request.url);
  return (
    url.searchParams.get('action') ||
    url.pathname.split('/').filter(Boolean).pop() ||
    ''
  );
}

export async function POST(request: Request): Promise<Response> {
  const action = resolveAction(request);
  if (action === 'subscribe') return subscribe.POST(request);
  if (action === 'test') return testPush.POST(request);
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export async function DELETE(request: Request): Promise<Response> {
  const action = resolveAction(request);
  if (action === 'subscribe') return subscribe.DELETE(request);
  return Response.json({ error: 'Not found' }, { status: 404 });
}
