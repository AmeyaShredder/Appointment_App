import { getSession, setSession } from './session';

interface GraphQLErrorBody {
  message: string;
  extensions?: { code?: string; details?: { field: string; message: string }[] };
}

export class ApiError extends Error {
  readonly code: string;
  /** Problems with individual inputs, keyed by field name. */
  readonly fields: Record<string, string>;

  constructor(message: string, code: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields;
  }
}

export async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const token = getSession()?.token;

  let response: Response;
  try {
    response = await fetch('/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 'NETWORK');
  }

  let body: { data?: T | null; errors?: GraphQLErrorBody[] };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new ApiError('The server is not responding properly. Try again in a minute.', 'NETWORK');
  }

  const error = body.errors?.[0];
  if (error) throw toApiError(error);
  if (!body.data) throw new ApiError('Something went wrong. Try again.', 'UNKNOWN');
  return body.data;
}

function toApiError(error: GraphQLErrorBody): ApiError {
  const code = error.extensions?.code ?? 'UNKNOWN';
  // The token is expired or revoked, so drop it; protected pages then ask for a new sign-in.
  if (code === 'UNAUTHENTICATED') setSession(null);
  if (code === 'INTERNAL_SERVER_ERROR') {
    return new ApiError('Something went wrong on our side. Try again in a minute.', code);
  }
  const fields = Object.fromEntries(
    (error.extensions?.details ?? []).map((d) => [d.field, sentence(d.message)]),
  );
  return new ApiError(error.message, code, fields);
}

/** The API phrases field problems as "must be ..."; show them as a sentence. */
function sentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1);
}
