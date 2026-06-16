const express = require("express");
const cors = require("cors");
const obrasRoutes = require("./routes/obras.routes");
const usuariosRoutes = require("./routes/usuarios.routes");
const callesRoutes = require("./routes/calles.routes");
const catalogosRoutes = require("./routes/catalogos.routes");
const maquinariasRoutes = require("./routes/maquinarias.routes");
const trabajadoresRoutes = require("./routes/trabajadores.routes");
const planillasRoutes = require("./routes/planillas.routes");
const registrosRoutes = require("./routes/registros.routes");
const resumenesRoutes = require("./routes/resumenes.routes");
const papeleraRoutes = require("./routes/papelera.routes");
const notificacionesRoutes = require("./routes/notificaciones.routes");
require("dotenv").config();

const authRoutes = require("./routes/auth.routes");
const organizacionesRoutes = require("./routes/organizaciones.routes");

const app = express();
const allowedOrigins = new Set(
  [
    process.env.FRONTEND_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ].filter(Boolean)
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origen no permitido por CORS."));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    message: "Backend sistema obras funcionando",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/organizaciones", organizacionesRoutes);
app.use("/api/obras", obrasRoutes);
app.use("/api/usuarios", usuariosRoutes);
app.use("/api", callesRoutes);
app.use("/api/catalogos", catalogosRoutes);
app.use("/api/maquinarias", maquinariasRoutes);
app.use("/api", trabajadoresRoutes);
app.use("/api", planillasRoutes);
app.use("/api", registrosRoutes);
app.use("/api", resumenesRoutes);
app.use("/api", papeleraRoutes);
app.use("/api", notificacionesRoutes);

module.exports = app;
