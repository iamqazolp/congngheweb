import type { Context } from 'hono';
import type { z } from 'zod';

export async function parseJsonBody<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<{ data: z.infer<T> } | { response: Response }> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return {
      response: c.json({ error: 'Invalid JSON request body', code: 'INVALID_JSON' }, 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      response: c.json(
        {
          error: firstIssue?.message ?? 'Validation failed',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        },
        400,
      ),
    };
  }

  return { data: parsed.data };
}
