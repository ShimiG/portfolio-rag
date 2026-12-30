/**
 * A small MCP client: it calls one tool on a remote MCP server.
 *
 * MCP 2026-07-28 needs no handshake, so a tool call is a single POST. The
 * official TypeScript client does the same with every feature of the protocol,
 * but its first call took about 31 ms of processing time in a test, and the
 * free Cloudflare plan stops a request after 10 ms.
 */
const PROTOCOL_VERSION = '2026-07-28';
const CLIENT_INFO = { name: 'portfolio-rag', version: '1.0.0' };
/** Larger replies are refused before they are parsed, to protect the 10 ms. */
const MAX_REPLY_CHARS = 200_000;

/** A server may answer with plain JSON or with a stream of events holding it. */
function parseReply(body, contentType, id) {
  if (!contentType.includes('text/event-stream')) return JSON.parse(body);
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (data === '') continue;
    const message = JSON.parse(data);
    // Notifications can come first; they have no id.
    if (message.id === id) return message;
  }
  throw new Error('no reply in the event stream');
}

/**
 * @param {{ url: string, headers: Record<string, string> }} server
 * @param {string} name the tool
 * @param {Record<string, unknown>} args
 * @param {object} [options]
 * @param {string[]} [options.inHeaders] arguments that the tool's schema marks with
 *   `x-mcp-header`. The server refuses the call unless they are repeated as headers.
 *   Values must be plain ASCII.
 * @param {typeof fetch} [options.fetchFn]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<string>} the text of the result
 * @throws {Error} when the server or the tool reports an error
 */
export async function callTool({ url, headers }, name, args, { inHeaders = [], fetchFn = fetch, signal } = {}) {
  const id = 1;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': PROTOCOL_VERSION,
      'mcp-method': 'tools/call',
      'mcp-name': name,
      ...Object.fromEntries(inHeaders.map((key) => [`mcp-param-${key}`, String(args[key])])),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
    signal,
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  if (body.length > MAX_REPLY_CHARS) throw new Error('reply too large');

  const { result, error } = parseReply(body, res.headers.get('content-type') ?? '', id);
  if (error) throw new Error(error.message);
  // Servers on an older version leave resultType out. Any other value asks the
  // client for more input, which this one never gives.
  if ((result?.resultType ?? 'complete') !== 'complete') throw new Error(`unexpected result type ${result.resultType}`);
  const text = (result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (result?.isError) throw new Error(text || 'the tool failed');
  return text;
}
