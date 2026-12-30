export interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_day_schedule',
    description:
      "Read Cadence's expanded schedule, free time gaps, and daily energy balance for a date.",
    inputSchema: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: 'Local date YYYY-MM-DD (defaults to user today)',
        },
        timezone: {
          type: 'string',
          description: 'Optional IANA timezone override',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_inbox_tasks',
    description: 'Inspect open unscheduled tasks sitting in Cadence Inbox.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Max tasks to return (default 25)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_task',
    description:
      'Create a task or scheduled block using Cadence natural-language parsing (title, time, duration, recurrence, energy delta).',
    inputSchema: {
      type: 'object',
      required: ['input'],
      properties: {
        input: {
          type: 'string',
          description: 'Task description (e.g., "Deep work roadmap 14:00 1h -2")',
        },
        schedule: {
          type: 'boolean',
          description:
            'If true, schedule onto day when date/time parsed (defaults to true when time is detected, false otherwise)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'complete_task',
    description:
      'Mark a Cadence task or recurring occurrence complete safely without mutating other occurrences in a series.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Task UUID' },
        occurrenceKey: {
          type: 'string',
          description: 'Occurrence key YYYY-MM-DDTHH:mm or YYYY-MM-DD for recurring blocks',
        },
        date: {
          type: 'string',
          description: 'Optional local YYYY-MM-DD if marking a recurring day',
        },
      },
      additionalProperties: false,
    },
  },
];

export interface McpToolExecutor {
  getDaySchedule(args: { date?: string; timezone?: string }): Promise<unknown>;
  getInboxTasks(args: { limit?: number }): Promise<unknown>;
  createTask(args: { input: string; schedule?: boolean }): Promise<unknown>;
  completeTask(args: {
    id: string;
    occurrenceKey?: string;
    date?: string;
  }): Promise<unknown>;
}

function makeResult(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function makeError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

/**
 * Pure JSON-RPC 2.0 dispatcher for Cadence MCP requests.
 */
export async function dispatchMcpJsonRpc(
  payload: unknown,
  executor: McpToolExecutor
): Promise<{ status: number; body: JsonRpcResponse | null }> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      status: 400,
      body: makeError(null, -32600, 'Invalid Request'),
    };
  }

  const req = payload as JsonRpcRequest;
  const reqId =
    typeof req.id === 'string' || typeof req.id === 'number' ? req.id : null;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return {
      status: 400,
      body: makeError(reqId, -32600, 'Invalid JSON-RPC 2.0 Request'),
    };
  }

  if (req.method === 'notifications/initialized') {
    return { status: 204, body: null };
  }

  if (req.method === 'ping') {
    return { status: 200, body: makeResult(reqId, {}) };
  }

  if (req.method === 'initialize') {
    return {
      status: 200,
      body: makeResult(reqId, {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: 'cadence',
          version: '1.0.0',
        },
        capabilities: {
          tools: {},
        },
      }),
    };
  }

  if (req.method === 'tools/list') {
    return {
      status: 200,
      body: makeResult(reqId, { tools: MCP_TOOLS }),
    };
  }

  if (req.method === 'tools/call') {
    const params =
      req.params && typeof req.params === 'object'
        ? (req.params as { name?: unknown; arguments?: unknown })
        : null;
    if (!params || typeof params.name !== 'string') {
      return {
        status: 400,
        body: makeError(reqId, -32602, 'Invalid params: tool name is required'),
      };
    }

    const args =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      let data: unknown;
      switch (params.name) {
        case 'get_day_schedule': {
          const date =
            typeof args.date === 'string' ? args.date.trim() : undefined;
          if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return {
              status: 400,
              body: makeError(reqId, -32602, 'date must be YYYY-MM-DD'),
            };
          }
          const timezone =
            typeof args.timezone === 'string' ? args.timezone.trim() : undefined;
          data = await executor.getDaySchedule({ date, timezone });
          break;
        }

        case 'get_inbox_tasks': {
          const limit =
            typeof args.limit === 'number' && Number.isFinite(args.limit)
              ? Math.max(1, Math.min(50, Math.round(args.limit)))
              : 25;
          data = await executor.getInboxTasks({ limit });
          break;
        }

        case 'create_task': {
          const input = typeof args.input === 'string' ? args.input.trim() : '';
          if (!input || input.length > 300) {
            return {
              status: 400,
              body: makeError(
                reqId,
                -32602,
                'input must be a non-empty string (max 300 chars)'
              ),
            };
          }
          const schedule =
            typeof args.schedule === 'boolean' ? args.schedule : undefined;
          data = await executor.createTask({ input, schedule });
          break;
        }

        case 'complete_task': {
          const id = typeof args.id === 'string' ? args.id.trim() : '';
          if (!id) {
            return {
              status: 400,
              body: makeError(reqId, -32602, 'id is required'),
            };
          }
          const occurrenceKey =
            typeof args.occurrenceKey === 'string'
              ? args.occurrenceKey.trim()
              : undefined;
          const date =
            typeof args.date === 'string' ? args.date.trim() : undefined;
          data = await executor.completeTask({ id, occurrenceKey, date });
          break;
        }

        default:
          return {
            status: 400,
            body: makeError(reqId, -32602, `Unknown tool: ${params.name}`),
          };
      }

      return {
        status: 200,
        body: makeResult(reqId, {
          content: [
            {
              type: 'text',
              text: JSON.stringify(data, null, 2),
            },
          ],
          structuredContent: data,
        }),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tool execution error';
      return {
        status: 500,
        body: makeError(reqId, -32603, msg),
      };
    }
  }

  return {
    status: 404,
    body: makeError(reqId, -32601, `Method not found: ${req.method}`),
  };
}
