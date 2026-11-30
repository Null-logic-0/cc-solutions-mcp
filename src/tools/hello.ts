import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

export const helloInputSchema = z.object({
  name: z.string().trim().min(1).max(100).describe('Name of the person or thing to greet'),
});

export const greet = (name: string): string => `Hello, ${name}`;

export function registerHelloTool(server: McpServer): void {
  server.registerTool(
    'hello',
    {
      title: 'Hello',
      description:
        'Greets someone by name and returns "Hello, <name>". Useful for checking that the server is connected.',
      inputSchema: helloInputSchema,
    },
    ({ name }) => ({
      content: [{ type: 'text', text: greet(name) }],
    }),
  );
}
