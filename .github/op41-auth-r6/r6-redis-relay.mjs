import net from 'node:net';

const MAX_COMMAND_BUFFER_BYTES = 32 * 1024 * 1024;
const BLOCKED_COMMANDS = new Set([
  'ACL',
  'CONFIG',
  'COPY',
  'DEBUG',
  'FLUSHALL',
  'FLUSHDB',
  'MIGRATE',
  'MOVE',
  'REPLICAOF',
  'SHUTDOWN',
  'SLAVEOF',
  'SWAPDB',
]);
const BLOCKED_SUBCOMMANDS = new Map([
  ['FUNCTION', new Set(['FLUSH'])],
  ['MODULE', new Set(['LOAD', 'UNLOAD'])],
  ['SCRIPT', new Set(['FLUSH'])],
]);

export function encodeRespCommand(args) {
  const parts = [`*${args.length}\r\n`];
  for (const value of args) {
    const bytes = Buffer.from(String(value), 'utf8');
    parts.push(`$${bytes.length}\r\n`, bytes, '\r\n');
  }
  return Buffer.concat(parts.map((part) => Buffer.isBuffer(part) ? part : Buffer.from(part)));
}

export function parseRespCommand(buffer) {
  if (buffer.length === 0) return null;
  if (buffer[0] !== 0x2a) throw new Error('Unsupported Redis request frame');

  const countEnd = buffer.indexOf('\r\n');
  if (countEnd < 0) return null;
  const count = Number(buffer.subarray(1, countEnd).toString('ascii'));
  if (!Number.isInteger(count) || count < 1 || count > 4096) {
    throw new Error('Invalid Redis request array length');
  }

  const args = [];
  let cursor = countEnd + 2;
  for (let index = 0; index < count; index += 1) {
    if (cursor >= buffer.length) return null;
    if (buffer[cursor] !== 0x24) throw new Error('Unsupported Redis request argument');

    const lengthEnd = buffer.indexOf('\r\n', cursor);
    if (lengthEnd < 0) return null;
    const length = Number(buffer.subarray(cursor + 1, lengthEnd).toString('ascii'));
    if (!Number.isInteger(length) || length < 0) {
      throw new Error('Invalid Redis request argument length');
    }

    const valueStart = lengthEnd + 2;
    const valueEnd = valueStart + length;
    if (buffer.length < valueEnd + 2) return null;
    if (buffer[valueEnd] !== 0x0d || buffer[valueEnd + 1] !== 0x0a) {
      throw new Error('Invalid Redis request argument terminator');
    }
    args.push(buffer.subarray(valueStart, valueEnd).toString('utf8'));
    cursor = valueEnd + 2;
  }

  return { args, length: cursor, raw: buffer.subarray(0, cursor) };
}

export function parseRespReply(buffer) {
  if (buffer.length === 0) return null;
  const type = buffer[0];
  const lineEnd = buffer.indexOf('\r\n');
  if (lineEnd < 0) return null;

  if (type === 0x2b || type === 0x2d) {
    const value = buffer.subarray(1, lineEnd).toString('utf8');
    return { value, error: type === 0x2d, length: lineEnd + 2 };
  }
  if (type === 0x3a) {
    const value = Number(buffer.subarray(1, lineEnd).toString('ascii'));
    if (!Number.isSafeInteger(value)) throw new Error('Invalid Redis integer reply');
    return { value, error: false, length: lineEnd + 2 };
  }
  if (type === 0x24) {
    const length = Number(buffer.subarray(1, lineEnd).toString('ascii'));
    if (!Number.isInteger(length) || length < -1) throw new Error('Invalid Redis bulk reply');
    if (length === -1) return { value: null, error: false, length: lineEnd + 2 };
    const valueStart = lineEnd + 2;
    const valueEnd = valueStart + length;
    if (buffer.length < valueEnd + 2) return null;
    if (buffer[valueEnd] !== 0x0d || buffer[valueEnd + 1] !== 0x0a) {
      throw new Error('Invalid Redis bulk reply terminator');
    }
    return {
      value: buffer.subarray(valueStart, valueEnd).toString('utf8'),
      error: false,
      length: valueEnd + 2,
    };
  }
  throw new Error('Unsupported Redis reply type');
}

function listen(server, host, port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve(server.address());
    });
  });
}

function blockedCommand(args) {
  const command = args[0]?.toUpperCase();
  if (BLOCKED_COMMANDS.has(command)) return true;
  return BLOCKED_SUBCOMMANDS.get(command)?.has(args[1]?.toUpperCase()) ?? false;
}

export async function startRedisDb15Relay({
  upstreamHost,
  upstreamPort = 6379,
  listenPort = 6380,
  listenHost = '127.0.0.1',
  database = 15,
}) {
  if (listenHost !== '127.0.0.1') throw new Error('Redis relay must bind to loopback only');
  if (database !== 15) throw new Error('Auth r6 relay is pinned to Redis DB 15');
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535) {
    throw new Error('Invalid Redis relay upstream port');
  }
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
    throw new Error('Invalid Redis relay listen port');
  }
  if (upstreamHost !== '127.0.0.1') {
    throw new Error('Redis relay upstream must be the pinned loopback service');
  }

  const stats = {
    acceptedConnections: 0,
    databaseSelections: 0,
    rewrittenSelectCommands: 0,
    blockedCommands: 0,
    protocolFailures: 0,
    upstreamFailures: 0,
  };
  const sockets = new Set();
  const server = net.createServer((client) => {
    stats.acceptedConnections += 1;
    const upstream = net.createConnection({ host: upstreamHost, port: upstreamPort });
    sockets.add(client);
    sockets.add(upstream);
    client.once('close', () => sockets.delete(client));
    upstream.once('close', () => sockets.delete(upstream));

    let selected = false;
    let closed = false;
    let requestBuffer = Buffer.alloc(0);
    let selectionReplyBuffer = Buffer.alloc(0);

    const closePair = () => {
      if (closed) return;
      closed = true;
      client.destroy();
      upstream.destroy();
    };

    const flushRequests = () => {
      while (selected && requestBuffer.length > 0 && !closed) {
        let parsed;
        try {
          parsed = parseRespCommand(requestBuffer);
        } catch {
          stats.protocolFailures += 1;
          closePair();
          return;
        }
        if (!parsed) return;

        const command = parsed.args[0]?.toUpperCase();
        if (command === 'SELECT') {
          stats.rewrittenSelectCommands += 1;
          upstream.write(encodeRespCommand(['SELECT', '15']));
        } else if (blockedCommand(parsed.args)) {
          stats.blockedCommands += 1;
          closePair();
          return;
        } else {
          upstream.write(parsed.raw);
        }
        requestBuffer = requestBuffer.subarray(parsed.length);
      }
    };

    client.on('data', (chunk) => {
      if (closed) return;
      requestBuffer = Buffer.concat([requestBuffer, chunk]);
      if (requestBuffer.length > MAX_COMMAND_BUFFER_BYTES) {
        stats.protocolFailures += 1;
        closePair();
        return;
      }
      flushRequests();
    });
    client.on('error', closePair);
    client.on('close', () => upstream.destroy());
    upstream.on('error', () => {
      stats.upstreamFailures += 1;
      closePair();
    });
    upstream.on('close', () => {
      if (!client.destroyed) client.end();
    });

    const onSelectionReply = (chunk) => {
      if (closed) return;
      selectionReplyBuffer = Buffer.concat([selectionReplyBuffer, chunk]);
      let reply;
      try {
        reply = parseRespReply(selectionReplyBuffer);
      } catch {
        stats.protocolFailures += 1;
        closePair();
        return;
      }
      if (!reply) return;
      if (reply.error || reply.value !== 'OK' || reply.length !== selectionReplyBuffer.length) {
        stats.protocolFailures += 1;
        closePair();
        return;
      }

      selected = true;
      stats.databaseSelections += 1;
      upstream.off('data', onSelectionReply);
      upstream.on('data', (data) => {
        if (!client.destroyed) client.write(data);
      });
      // The internal SELECT reply is intentionally consumed and never reaches the Redis client.
      flushRequests();
    };

    upstream.on('data', onSelectionReply);
    upstream.once('connect', () => {
      upstream.write(encodeRespCommand(['SELECT', '15']));
    });
  });

  const address = await listen(server, listenHost, listenPort);
  return {
    host: listenHost,
    port: address.port,
    stats,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

