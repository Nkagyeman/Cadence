import { getAdminClientOrNull, verifyAuthenticatedUser } from '../../_lib/admin';
import { decryptSecret } from '../../_lib/crypto';

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  let deleteImported = false;
  try {
    const body = (await request.json()) as { deleteImported?: boolean };
    deleteImported = Boolean(body.deleteImported);
  } catch {
    deleteImported = false;
  }

  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id')
    .eq('user_id', user.userId)
    .eq('provider', 'google')
    .maybeSingle();

  if (conn) {
    const { data: secretRow } = await admin
      .from('calendar_connection_secrets')
      .select('encrypted_access_token, encrypted_refresh_token')
      .eq('connection_id', conn.id)
      .maybeSingle();

    const tokenEnc =
      secretRow?.encrypted_refresh_token || secretRow?.encrypted_access_token;
    if (tokenEnc) {
      try {
        const plain = decryptSecret(tokenEnc);
        await fetch(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(plain)}`,
          { method: 'POST' }
        );
      } catch {
        // Best-effort revocation
      }
    }

    await admin
      .from('calendar_connection_secrets')
      .delete()
      .eq('connection_id', conn.id);

    await admin.from('calendar_connections').delete().eq('id', conn.id);
  }

  if (deleteImported) {
    await admin
      .from('tasks')
      .delete()
      .eq('user_id', user.userId)
      .eq('external_provider', 'google');
  }

  return Response.json({ disconnected: true });
}
