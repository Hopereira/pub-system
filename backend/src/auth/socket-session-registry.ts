import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';

export const socketSessionRoom = (sessionId: string): string =>
  `auth_session_${sessionId}`;

/** Tracks Socket.IO servers and revokes every connected socket for one session. */
@Injectable()
export class SocketSessionRegistry {
  private readonly servers = new Set<Server>();

  register(server: Server): () => void {
    this.servers.add(server);
    return () => this.servers.delete(server);
  }

  disconnectSession(sessionId: string): void {
    if (!sessionId) return;
    const room = socketSessionRoom(sessionId);

    for (const server of this.servers) {
      // Force local sockets down first; the global operator also propagates
      // through the configured Socket.IO adapter when Redis is enabled.
      server.local.in(room).disconnectSockets(true);
      server.in(room).disconnectSockets(true);
    }
  }
}
