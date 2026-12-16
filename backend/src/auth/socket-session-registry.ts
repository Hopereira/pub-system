import { Injectable } from '@nestjs/common';
import { Namespace, Server } from 'socket.io';

export const socketSessionRoom = (sessionId: string): string =>
  `auth_session_${sessionId}`;

/** Tracks Socket.IO servers and revokes every connected socket for one session. */
@Injectable()
export class SocketSessionRegistry {
  private readonly servers = new Map<Server | Namespace, number>();

  register(server: Server | Namespace): () => void {
    this.servers.set(server, (this.servers.get(server) ?? 0) + 1);
    let registered = true;

    return () => {
      if (!registered) return;
      registered = false;

      const references = this.servers.get(server);
      if (references === undefined || references <= 1) {
        this.servers.delete(server);
      } else {
        this.servers.set(server, references - 1);
      }
    };
  }

  disconnectSession(sessionId: string): void {
    if (!sessionId) return;
    const room = socketSessionRoom(sessionId);

    for (const server of this.servers.keys()) {
      // Force local sockets down first; the global operator also propagates
      // through the configured Socket.IO adapter when Redis is enabled.
      server.local.in(room).disconnectSockets(true);
      server.in(room).disconnectSockets(true);
    }
  }
}
