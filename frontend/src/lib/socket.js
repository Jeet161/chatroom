import { io } from "socket.io-client";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

// One shared connection for the whole app. Starts disconnected —
// AuthContext connects it once we have a valid token.
export const socket = io(API_URL, { autoConnect: false });

export function connectSocket(token) {
  socket.auth = { token };
  if (socket.connected) socket.disconnect();
  socket.connect();
}

export function disconnectSocket() {
  socket.disconnect();
}
