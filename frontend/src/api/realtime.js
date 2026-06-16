import { io } from "socket.io-client";

const socketUrl = import.meta.env.VITE_SOCKET_URL;

let socket;

export function getSocket() {
  if (!socket) {
    socket = io(socketUrl, {
      autoConnect: false,
      transports: ["websocket", "polling"],
    });
  }

  return socket;
}

export function joinObra(idObra, handlers = {}) {
  if (!idObra || !socketUrl) return () => {};

  const activeSocket = getSocket();
  const eventos = Object.entries(handlers);

  if (!activeSocket.connected) {
    activeSocket.connect();
  }

  activeSocket.emit("join_obra", idObra);

  for (const [evento, handler] of eventos) {
    activeSocket.on(evento, handler);
  }

  return () => {
    for (const [evento, handler] of eventos) {
      activeSocket.off(evento, handler);
    }
  };
}

export function joinUsuario(idUsuario, handlers = {}) {
  if (!idUsuario || !socketUrl) return () => {};

  const activeSocket = getSocket();
  const eventos = Object.entries(handlers);

  if (!activeSocket.connected) {
    activeSocket.connect();
  }

  activeSocket.emit("join_usuario", idUsuario);

  for (const [evento, handler] of eventos) {
    activeSocket.on(evento, handler);
  }

  return () => {
    for (const [evento, handler] of eventos) {
      activeSocket.off(evento, handler);
    }
  };
}
