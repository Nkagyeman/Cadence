import { describe, expect, it, vi } from 'vitest';
import { POST as mcpPostHandler } from '../../mcp.js';
import { dispatchMcpJsonRpc, type McpToolExecutor } from '../mcp-rpc.js';

function makeMockExecutor(): McpToolExecutor {
  return {
    getDaySchedule: vi.fn(async ({ date }) => ({
      date: date || '2026-06-15',
      occurrences: [],
      freeGaps: [],
      energy: { usedPoints: 4, dailyLimit: 20, remainingPoints: 16, status: 'ok' },
    })),
    getInboxTasks: vi.fn(async () => ({
      tasks: [{ id: 't1', title: 'Buy coffee beans' }],
    })),
    createTask: vi.fn(async ({ input }) => ({
      created: { id: 't-new', title: input },
    })),
    completeTask: vi.fn(async ({ id }) => ({
      completed: { id, completed: true },
    })),
  };
}

describe('Turn 6: Lightweight JSON-RPC 2.0 MCP endpoint', () => {
  it('handles initialize, ping, notifications/initialized, and tools/list cleanly', async () => {
    const exec = makeMockExecutor();

    const init = await dispatchMcpJsonRpc(
      { jsonrpc: '2.0', id: 1, method: 'initialize' },
      exec
    );
    expect(init.status).toBe(200);
    const initResult = init.body?.result as
      | { serverInfo: { name: string } }
      | undefined;
    expect(initResult?.serverInfo.name).toBe('cadence');

    const notify = await dispatchMcpJsonRpc(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      exec
    );
    expect(notify.status).toBe(204);
    expect(notify.body).toBeNull();

    const list = await dispatchMcpJsonRpc(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      exec
    );
    const listResult = list.body?.result as
      | { tools: Array<{ name: string }> }
      | undefined;
    const toolNames = (listResult?.tools ?? []).map((t) => t.name);
    expect(toolNames).toEqual([
      'get_day_schedule',
      'get_inbox_tasks',
      'create_task',
      'complete_task',
    ]);

    const ping = await dispatchMcpJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'ping' },
      exec
    );
    expect(ping.status).toBe(200);
  });

  it('returns -32601 on unknown method and validates tools/call arguments', async () => {
    const exec = makeMockExecutor();

    const unknown = await dispatchMcpJsonRpc(
      { jsonrpc: '2.0', id: 4, method: 'resources/read' },
      exec
    );
    expect(unknown.body?.error?.code).toBe(-32601);

    const badDate = await dispatchMcpJsonRpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_day_schedule', arguments: { date: 'not-a-date' } },
      },
      exec
    );
    expect(badDate.body?.error?.code).toBe(-32602);

    const okCreate = await dispatchMcpJsonRpc(
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'create_task', arguments: { input: 'Draft memo 10:00 30m' } },
      },
      exec
    );
    expect(okCreate.status).toBe(200);
    expect(exec.createTask).toHaveBeenCalledWith({
      input: 'Draft memo 10:00 30m',
      schedule: undefined,
    });
  });

  it('fails closed with 503/401 when unconfigured or missing bearer auth', async () => {
    const req = new Request('https://cadence.app/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const res = await mcpPostHandler(req);
    expect([401, 503]).toContain(res.status);
  });
});
