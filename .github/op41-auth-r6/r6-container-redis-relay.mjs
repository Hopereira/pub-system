import net from 'node:net';

function isPrivateIpv4(host) {
  const parts = String(host).split('.').map(Number);
  if (parts.length !== 4 || parts.some((part, index) =>
    !Number.isInteger(part) || part < 0 || part > 255 || String(part) !== String(host).split('.')[index],
  )) return false;
  return parts[0] === 10 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168);
}

function approvedUpstream(host, port) {
  let targets;
  try {
    targets = JSON.parse(process.env.OP41_R6_INTERNAL_TARGETS || 'null');
  } catch {
    return false;
  }
  return process.env.OP41_R6_INTERNAL_NETWORK === '1' &&
    isPrivateIpv4(host) && port === 6379 &&
    Array.isArray(targets) && targets.some((target) => target?.host === host && target?.port === port);
}

export async function startIsolatedRedisRelay({
  upstreamHost,
  upstreamPort = 6379,
  listenPort = 16379,
}) {
  if (!approvedUpstream(upstreamHost, upstreamPort)) {
    throw new Error('r6 Redis relay refused an unpinned internal upstream');
  }
  if (!Number.isInteger(listenPort) || listenPort < 1 || listenPort > 65535) {
    throw new Error('r6 Redis relay refused an invalid loopback port');
  }

  const sockets = new Set();
  const server = net.createServer((client) => {
    const upstream = net.createConnection({ host: upstreamHost, port: upstreamPort });
    sockets.add(client);
    sockets.add(upstream);
    client.once('close', () => sockets.delete(client));
    upstream.once('close', () => sockets.delete(upstream));
    client.once('error', () => upstream.destroy());
    upstream.once('error', () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(listenPort, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });

  return {
    host: '127.0.0.1',
    port: listenPort,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

