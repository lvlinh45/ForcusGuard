import { io } from 'socket.io-client';

export function createAuthenticatedSocket(token) {
  return io(window.location.origin, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
}
