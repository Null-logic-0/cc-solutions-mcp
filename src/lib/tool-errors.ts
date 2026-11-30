import type { CallToolResult } from '@modelcontextprotocol/server';
import { isAppError } from './errors.ts';
import type { LogFields, Logger } from './logger.ts';

export function toToolError(error: unknown, logger: Logger, context: LogFields): CallToolResult {
  if (isAppError(error)) {
    logger.warn('tool.failed', { ...context, code: error.code, details: error.details });
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
  logger.error('tool.crashed', { ...context, error });
  return {
    content: [
      {
        type: 'text',
        text: 'The server hit an unexpected internal error. Details were written to its log.',
      },
    ],
    isError: true,
  };
}
