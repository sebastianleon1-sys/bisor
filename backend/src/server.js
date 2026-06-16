const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
require("dotenv").config();

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const allowedOrigins = new Set(
  [
    process.env.FRONTEND_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ].filter(Boolean)
);

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origen no permitido por Socket.IO."));
    },
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  },
});

io.on("connection", (socket) => {
  console.log("Cliente conectado:", socket.id);

  socket.on("join_obra", (idObra) => {
    socket.join(`obra_${idObra}`);
    console.log(`Cliente ${socket.id} unido a obra_${idObra}`);
  });

  socket.on("join_usuario", (idUsuario) => {
    socket.join(`usuario_${idUsuario}`);
    console.log(`Cliente ${socket.id} unido a usuario_${idUsuario}`);
  });

  socket.on("disconnect", () => {
    console.log("Cliente desconectado:", socket.id);
  });
});

app.set("io", io);

server.listen(PORT, HOST, () => {
  console.log(`Servidor corriendo en http://${HOST}:${PORT}`);
});
