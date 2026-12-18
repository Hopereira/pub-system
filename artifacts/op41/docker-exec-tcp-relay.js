const net = require('node:net');
const { spawn } = require('node:child_process');

const backendContainer = 'pubsystem-op41-payment-backend';
const backendPort = 3000;
const relay = net.createServer((client) => {
  const exec = spawn('docker', [
    'exec', '-i', backendContainer, 'node', '-e',
    `const socket=require('node:net').connect(${backendPort},'127.0.0.1');process.stdin.pipe(socket);socket.pipe(process.stdout);socket.on('error',()=>process.exit(1));`,
  ], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });

  exec.stdout.pipe(client);
  exec.stderr.on('data', (chunk) => process.stderr.write(chunk));
  client.pipe(exec.stdin);
  exec.on('error', () => client.destroy());
  exec.on('close', () => client.destroy());
  client.on('error', () => exec.kill());
  client.on('close', () => {
    exec.stdin.destroy();
    exec.kill();
  });
});

relay.listen(43106, '127.0.0.1');
