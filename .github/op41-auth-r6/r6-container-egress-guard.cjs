'use strict';

const net = require('node:net');
const dns = require('node:dns');
const dgram = require('node:dgram');
const http = require('node:http');
const https = require('node:https');

const loopbackHosts = new Set(['127.0.0.1', '::1']);
const guardMarker = Symbol.for('op41.auth.r6.egress.guard.installed');
if (globalThis[guardMarker]) throw new Error('OP41 Auth r6 egress guard loaded more than once');
Object.defineProperty(globalThis, guardMarker, { value: true, configurable: false });

const allowedPortSet = new Set(
  String(process.env.OP41_R6_LOOPBACK_PORTS || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 65535),
);

const internalTargetSet = new Set();
const internalNetworkMode = process.env.OP41_R6_INTERNAL_NETWORK === '1';
if (internalNetworkMode) {
  const role = process.env.OP41_R6_INTERNAL_ROLE;
  const rolePorts = {
    migration: [5432],
    jest: [5432, 6379],
  };
  if (!Object.hasOwn(rolePorts, role)) {
    throw new Error('OP41 Auth r6 internal mode requires a fixed migration or jest container role');
  }
  const roleLoopbackPorts = {
    migration: [],
    jest: [16379, 39001],
  }[role];
  if (
    allowedPortSet.size !== roleLoopbackPorts.length ||
    roleLoopbackPorts.some((port) => !allowedPortSet.has(port))
  ) {
    throw new Error(`OP41 Auth r6 ${role} mode has an invalid loopback port allowlist`);
  }
  let targets;
  try {
    targets = JSON.parse(process.env.OP41_R6_INTERNAL_TARGETS || 'null');
  } catch {
    throw new Error('OP41 Auth r6 internal mode requires a valid pinned endpoint list');
  }
  const expectedPorts = new Set(rolePorts[role]);
  if (!Array.isArray(targets) || targets.length !== expectedPorts.size) {
    throw new Error(`OP41 Auth r6 ${role} mode requires exactly its pinned internal endpoints`);
  }
  for (const target of targets) {
    const host = String(target?.host || '');
    const parts = host.split('.').map(Number);
    const canonicalIpv4 = parts.length === 4 && parts.every((part, index) =>
      Number.isInteger(part) && part >= 0 && part <= 255 && String(part) === host.split('.')[index],
    );
    const privateIpv4 = canonicalIpv4 && (
      parts[0] === 10 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    );
    const port = Number(target?.port);
    if (!privateIpv4 || !expectedPorts.has(port) || internalTargetSet.has(`${host}:${port}`)) {
      throw new Error(`OP41 Auth r6 ${role} targets must match distinct private IPv4 endpoints for its allowed ports`);
    }
    internalTargetSet.add(`${host}:${port}`);
    expectedPorts.delete(port);
  }
  if (expectedPorts.size !== 0) throw new Error('OP41 Auth r6 internal endpoint list is missing PostgreSQL or Redis');
} else if (process.env.OP41_R6_INTERNAL_TARGETS || process.env.OP41_R6_INTERNAL_ROLE) {
  throw new Error('OP41 Auth r6 internal endpoint list and role are forbidden outside internal mode');
} else if (allowedPortSet.size === 0) {
  throw new Error('OP41 Auth r6 egress guard requires a fixed loopback port allowlist before preload');
}

function guardError() {
  const error = new Error('OP41 Auth r6 blocked a non-allowlisted network request');
  error.code = 'OP41_R6_EGRESS_BLOCKED';
  return error;
}

function allowedPorts() {
  return allowedPortSet;
}

function allowedLoopbackTarget(host, port) {
  const normalizedHost = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return loopbackHosts.has(normalizedHost) && allowedPorts().has(Number(port));
}

function allowedTarget(host, port) {
  const normalizedHost = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  const normalizedPort = Number(port);
  return allowedLoopbackTarget(normalizedHost, normalizedPort) ||
    internalTargetSet.has(`${normalizedHost}:${normalizedPort}`);
}

function parseConnectTarget(args) {
  const normalizedArgs = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const first = normalizedArgs[0];
  if (first && typeof first === 'object') {
    return {
      host: first.host ?? first.hostname ?? 'localhost',
      port: first.port,
      path: first.path,
    };
  }
  return { port: first, host: normalizedArgs[1] ?? 'localhost' };
}

const originalSocketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  const target = parseConnectTarget(args);
  if (target.path || !allowedTarget(target.host, target.port)) {
    const error = guardError();
    process.nextTick(() => this.destroy(error));
    return this;
  }
  return originalSocketConnect.apply(this, args);
};

const originalServerListen = net.Server.prototype.listen;
net.Server.prototype.listen = function guardedListen(...args) {
  const first = args[0];
  const host = first && typeof first === 'object' ? first.host : args[1];
  const port = first && typeof first === 'object' ? first.port : first;
  if (!allowedLoopbackTarget(host, port)) {
    const error = guardError();
    process.nextTick(() => this.emit('error', error));
    return this;
  }
  return originalServerListen.apply(this, args);
};

const originalFetch = globalThis.fetch;
if (typeof originalFetch === 'function') {
  globalThis.fetch = function guardedFetch(input, init) {
    let url;
    try {
      url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    } catch {
      return Promise.reject(guardError());
    }
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    if (!allowedLoopbackTarget(url.hostname, port)) return Promise.reject(guardError());
    return originalFetch.call(this, input, { ...init, redirect: 'error' });
  };
}

dns.lookup = function guardedLookup(hostname, options, callback) {
  let opts = options;
  let cb = callback;
  if (typeof opts === 'function') {
    cb = opts;
    opts = undefined;
  }
  const error = guardError();
  if (typeof cb === 'function') return process.nextTick(cb, error);
  return Promise.reject(error);
};

const originalLookupService = dns.lookupService;
dns.lookupService = function guardedLookupService(address, port, callback) {
  const error = guardError();
  if (typeof callback === 'function') return process.nextTick(callback, error);
  return Promise.reject(error);
};
if (dns.promises && typeof dns.promises.lookupService === 'function') {
  dns.promises.lookupService = async () => { throw guardError(); };
}
if (typeof dns.setServers === 'function') {
  dns.setServers = () => { throw guardError(); };
}

if (dns.promises && typeof dns.promises.lookup === 'function') {
  dns.promises.lookup = async () => { throw guardError(); };
}

const resolveMethods = ['resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCname', 'resolveMx', 'resolveNaptr', 'resolveNs', 'resolvePtr', 'resolveSoa', 'resolveSrv', 'resolveTxt'];
for (const method of resolveMethods) {
  const original = dns[method];
  if (typeof original !== 'function') continue;
  dns[method] = function guardedResolve(hostname, ...args) {
    const callback = args.find((value) => typeof value === 'function');
    const error = guardError();
    if (callback) return process.nextTick(callback, error);
    return Promise.reject(error);
  };
}
if (dns.promises) {
  for (const method of resolveMethods) {
    if (typeof dns.promises[method] !== 'function') continue;
    dns.promises[method] = function guardedPromiseResolve() {
      return Promise.reject(guardError());
    };
  }
}

for (const ResolverClass of [dns.Resolver, dns.promises?.Resolver].filter(Boolean)) {
  for (const method of resolveMethods) {
    if (typeof ResolverClass.prototype[method] !== 'function') continue;
    ResolverClass.prototype[method] = function guardedResolverMethod(hostname, ...args) {
      const callback = args.find((value) => typeof value === 'function');
      const error = guardError();
      if (callback) return process.nextTick(callback, error);
      return Promise.reject(error);
    };
  }
  if (typeof ResolverClass.prototype.setServers === 'function') {
    ResolverClass.prototype.setServers = () => { throw guardError(); };
  }
}

dgram.Socket.prototype.bind = function guardedDatagramBind(...args) {
  const error = guardError();
  process.nextTick(() => this.emit('error', error));
  return this;
};

dgram.Socket.prototype.send = function guardedDatagramSend(...args) {
  const callback = args.find((value) => typeof value === 'function');
  const error = guardError();
  if (callback) return process.nextTick(callback, error);
  throw error;
};

function guardedRequest(original) {
  return function requestWithEgressGuard(...args) {
    const first = args[0];
    let options;
    try {
      options = first instanceof URL
        ? { hostname: first.hostname, port: first.port || (first.protocol === 'https:' ? 443 : 80) }
        : typeof first === 'string'
          ? (() => { const url = new URL(first); return { hostname: url.hostname, port: url.port || (url.protocol === 'https:' ? 443 : 80) }; })()
          : first;
      if (args[1] && typeof args[1] === 'object') options = { ...options, ...args[1] };
    } catch {
      throw guardError();
    }
    const host = options?.hostname ?? options?.host;
    const port = options?.port;
    if (!allowedLoopbackTarget(host, port)) throw guardError();
    return original.apply(this, args);
  };
}
http.request = guardedRequest(http.request);
http.get = guardedRequest(http.get);
https.request = guardedRequest(https.request);
https.get = guardedRequest(https.get);

module.exports = { allowedTarget, guardError };

