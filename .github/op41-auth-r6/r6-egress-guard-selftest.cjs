'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const dgram = require('node:dgram');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const blockedCode = 'R6_SELFTEST_BYPASS';
const spies = { socket: 0, listener: 0, dns: 0, udp: 0 };
function bypassError() {
  const error = new Error('egress guard was bypassed; synthetic spy stopped the operation');
  error.code = blockedCode;
  return error;
}
function callbackFailure(args, counter) {
  spies[counter] += 1;
  const error = bypassError();
  const callback = args.find((value) => typeof value === 'function');
  if (callback) return process.nextTick(callback, error);
  return Promise.reject(error);
}

async function main() {
  let blockedHttpRequests = 0;
  const blockedServer = http.createServer((_request, response) => {
    blockedHttpRequests += 1;
    response.end('blocked-target-hit');
  });
  await new Promise((resolve, reject) => {
    blockedServer.once('error', reject);
    blockedServer.listen(0, '127.0.0.1', resolve);
  });
  const blockedPort = blockedServer.address().port;

  const allowedServer = http.createServer((_request, response) => {
    response.writeHead(302, { Location: `http://127.0.0.1:${blockedPort}/redirect-target` });
    response.end();
  });
  await new Promise((resolve, reject) => {
    allowedServer.once('error', reject);
    allowedServer.listen(0, '127.0.0.1', resolve);
  });
  const allowedPort = allowedServer.address().port;

  const originalSocketConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function safeConnectSpy(...args) {
    const normalized = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    const first = normalized[0];
    const host = first && typeof first === 'object' ? first.host ?? first.hostname : normalized[1];
    const port = first && typeof first === 'object' ? first.port : first;
    if (host === '127.0.0.1' && Number(port) === allowedPort) return originalSocketConnect.apply(this, args);
    spies.socket += 1;
    process.nextTick(() => this.destroy(bypassError()));
    return this;
  };

  const originalServerListen = net.Server.prototype.listen;
  net.Server.prototype.listen = function safeListenSpy(...args) {
    const first = args[0];
    const host = first && typeof first === 'object' ? first.host : args[1];
    const port = first && typeof first === 'object' ? first.port : first;
    if (host === '127.0.0.1' && Number(port) === allowedPort) return originalServerListen.apply(this, args);
    spies.listener += 1;
    process.nextTick(() => this.emit('error', bypassError()));
    return this;
  };

  const dnsMethods = ['resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCname', 'resolveMx', 'resolveNaptr', 'resolveNs', 'resolvePtr', 'resolveSoa', 'resolveSrv', 'resolveTxt'];
  dns.lookup = function safeLookupSpy(...args) { return callbackFailure(args, 'dns'); };
  dns.lookupService = function safeLookupServiceSpy(...args) { return callbackFailure(args, 'dns'); };
  dns.setServers = function safeSetServersSpy() { spies.dns += 1; throw bypassError(); };
  for (const method of dnsMethods) {
    if (typeof dns[method] === 'function') dns[method] = function safeResolveSpy(...args) { return callbackFailure(args, 'dns'); };
  }
  if (dns.promises) {
    dns.promises.lookup = async () => { spies.dns += 1; throw bypassError(); };
    dns.promises.lookupService = async () => { spies.dns += 1; throw bypassError(); };
    for (const method of dnsMethods) {
      if (typeof dns.promises[method] === 'function') {
        dns.promises[method] = async () => { spies.dns += 1; throw bypassError(); };
      }
    }
  }
  for (const ResolverClass of [dns.Resolver, dns.promises?.Resolver].filter(Boolean)) {
    for (const method of dnsMethods) {
      if (typeof ResolverClass.prototype[method] === 'function') {
        ResolverClass.prototype[method] = function safeResolverSpy(...args) { return callbackFailure(args, 'dns'); };
      }
    }
    if (typeof ResolverClass.prototype.setServers === 'function') {
      ResolverClass.prototype.setServers = function safeResolverSetServersSpy() { spies.dns += 1; throw bypassError(); };
    }
  }

  dgram.Socket.prototype.send = function safeDatagramSendSpy(...args) { return callbackFailure(args, 'udp'); };
  dgram.Socket.prototype.bind = function safeDatagramBindSpy(...args) {
    spies.udp += 1;
    process.nextTick(() => this.emit('error', bypassError()));
    return this;
  };

  process.env.OP41_R6_LOOPBACK_PORTS = String(allowedPort);
  const { allowedTarget } = require('./r6-egress-guard.cjs');

  try {
    const localResponse = await new Promise((resolve, reject) => {
      const request = http.get(`http://127.0.0.1:${allowedPort}/`, (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode));
      });
      request.once('error', reject);
    });
    assert.equal(localResponse, 302);
    await assert.rejects(fetch(`http://127.0.0.1:${allowedPort}/`));
    await assert.rejects(fetch(`http://127.0.0.1:${blockedPort}/`), { code: 'OP41_R6_EGRESS_BLOCKED' });
    assert.equal(blockedHttpRequests, 0, 'fetch redirect/target must not reach the blocked local server');
    assert.equal(allowedTarget('127.0.0.1', allowedPort), true);
    assert.equal(allowedTarget('localhost', allowedPort), false);
    assert.equal(allowedTarget('127.0.0.1', blockedPort), false);

    const dnsError = async (promise) => assert.rejects(promise, { code: 'OP41_R6_EGRESS_BLOCKED' });
    await dnsError(dns.promises.lookup('localhost'));
    await dnsError(dns.promises.lookupService('127.0.0.1', blockedPort));
    await new Promise((resolve) => dns.lookup('localhost', (error) => {
      assert.equal(error.code, 'OP41_R6_EGRESS_BLOCKED');
      resolve();
    }));
    const callbackDnsCall = (call) => new Promise((resolve, reject) => call((error) => {
      if (error?.code === 'OP41_R6_EGRESS_BLOCKED') resolve();
      else reject(error || new Error('DNS callback unexpectedly succeeded'));
    }));
    const promiseDnsCall = (call) => dnsError(call());
    const callbackArgs = (method, callback) => method === 'resolve' ? ['localhost', 'A', callback] : ['localhost', callback];
    for (const method of dnsMethods) {
      if (typeof dns[method] === 'function') {
        await callbackDnsCall((callback) => dns[method](...callbackArgs(method, callback)));
      }
      if (typeof dns.promises?.[method] === 'function') {
        const args = method === 'resolve' ? ['localhost', 'A'] : ['localhost'];
        await promiseDnsCall(() => dns.promises[method](...args));
      }
      for (const ResolverClass of [dns.Resolver, dns.promises?.Resolver].filter(Boolean)) {
        if (typeof ResolverClass.prototype[method] !== 'function') continue;
        const resolver = new ResolverClass();
        if (ResolverClass === dns.promises?.Resolver) {
          const args = method === 'resolve' ? ['localhost', 'A'] : ['localhost'];
          await promiseDnsCall(() => resolver[method](...args));
        } else {
          await callbackDnsCall((callback) => resolver[method](...callbackArgs(method, callback)));
        }
      }
    }
    assert.throws(() => dns.setServers(['127.0.0.1']), { code: 'OP41_R6_EGRESS_BLOCKED' });
    for (const ResolverClass of [dns.Resolver, dns.promises?.Resolver].filter(Boolean)) {
      const resolver = new ResolverClass();
      if (typeof resolver.setServers === 'function') {
        assert.throws(() => resolver.setServers(['127.0.0.1']), { code: 'OP41_R6_EGRESS_BLOCKED' });
      }
    }

    await new Promise((resolve, reject) => {
      const socket = net.connect({ host: '127.0.0.1', port: blockedPort });
      socket.once('error', (error) => error.code === 'OP41_R6_EGRESS_BLOCKED' ? resolve() : reject(error));
      socket.once('connect', () => reject(new Error('unlisted loopback TCP connected')));
    });
    await new Promise((resolve, reject) => {
      const socket = net.connect(blockedPort, '127.0.0.1');
      socket.once('error', (error) => error.code === 'OP41_R6_EGRESS_BLOCKED' ? resolve() : reject(error));
      socket.once('connect', () => reject(new Error('unlisted loopback TCP overload connected')));
    });
    assert.throws(() => https.request({ host: '127.0.0.1', port: blockedPort }), { code: 'OP41_R6_EGRESS_BLOCKED' });

    const udp = dgram.createSocket('udp4');
    const udpError = await new Promise((resolve) => udp.send(Buffer.from('probe'), 9, '127.0.0.1', resolve));
    assert.equal(udpError.code, 'OP41_R6_EGRESS_BLOCKED');
    udp.close();

    const deniedServer = net.createServer();
    const listenError = await new Promise((resolve) => {
      deniedServer.once('error', resolve);
      deniedServer.listen(blockedPort, '127.0.0.1');
    });
    assert.equal(listenError.code, 'OP41_R6_EGRESS_BLOCKED');
    const deniedUdp = dgram.createSocket('udp4');
    const bindError = await new Promise((resolve) => {
      deniedUdp.once('error', resolve);
      deniedUdp.bind({ address: '127.0.0.1', port: blockedPort });
    });
    assert.equal(bindError.code, 'OP41_R6_EGRESS_BLOCKED');
    deniedUdp.close();

    assert.deepEqual(spies, { socket: 0, listener: 0, dns: 0, udp: 0 }, 'spies must show no operation escaped the guard');
    const guardPath = path.join(__dirname, 'r6-egress-guard.cjs').replaceAll('\\', '/');
    const internalEnv = {};
    for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE']) {
      if (process.env[key]) internalEnv[key] = process.env[key];
    }
    internalEnv.NODE_OPTIONS = `--require=${guardPath}`;
    internalEnv.OP41_R6_LOOPBACK_PORTS = '40111';
    internalEnv.OP41_R6_INTERNAL_NETWORK = '1';
    internalEnv.OP41_R6_INTERNAL_TARGETS = JSON.stringify([
      { host: '172.19.0.2', port: 5432 },
      { host: '172.20.0.2', port: 6379 },
    ]);
    const internalCode = `
      const assert = require('node:assert/strict');
      const dns = require('node:dns');
      const guard = require(${JSON.stringify(guardPath)});
      assert.equal(guard.allowedTarget('172.19.0.2', 5432), true);
      assert.equal(guard.allowedTarget('172.20.0.2', 6379), true);
      assert.equal(guard.allowedTarget('172.19.0.3', 5432), false);
      assert.equal(guard.allowedTarget('172.20.0.3', 6379), false);
      assert.equal(guard.allowedTarget('127.0.0.1', 40111), true);
      assert.equal(guard.allowedTarget('localhost', 40111), false);
      dns.promises.lookup('localhost').then(
        () => process.exit(1),
        (error) => process.exit(error.code === 'OP41_R6_EGRESS_BLOCKED' ? 0 : 2),
      );
    `;
    const internalResult = spawnSync(process.execPath, ['-e', internalCode], {
      env: internalEnv, encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    assert.equal(internalResult.error, undefined);
    assert.equal(internalResult.status, 0, 'internal mode must allow only pinned private IP:port pairs and keep DNS blocked');
    process.stdout.write('PASS r6 egress guard: loopback redirect/DNS/TCP/TLS/UDP/binds fail closed before spies; internal mode permits only the exact private PG/Redis pairs and keeps DNS blocked\n');
  } finally {
    await Promise.all([
      new Promise((resolve) => allowedServer.close(resolve)),
      new Promise((resolve) => blockedServer.close(resolve)),
    ]);
  }
}

main().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\n');
  process.exitCode = 1;
});
