import { NavLink, Outlet } from "react-router-dom";
import api from "../api/api";
import { joinUsuario } from "../api/realtime";
import { useAuth } from "../context/useAuth";
import { useEffect, useState } from "react";
import {
  esAdminEmpresa,
  esCarchecker,
  puedeAdministrarObra,
  puedeVerCostos,
} from "../utils/permisos";

function formatearFecha(valor) {
  if (!valor) return "";
  return new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(valor));
}

function nombreRecurso(solicitud) {
  const payload = solicitud?.payload || {};
  if (solicitud?.tipo_recurso === "maquinaria") {
    return `${payload.nombre || "Maquinaria"}${payload.patente ? ` · ${payload.patente}` : ""}`;
  }

  return `${payload.nombre || "Trabajador"} ${payload.apellido || ""}`.trim();
}

export default function AppLayout() {
  const { usuario, logout } = useAuth();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [panelNotificaciones, setPanelNotificaciones] = useState(false);
  const [notificaciones, setNotificaciones] = useState([]);
  const [solicitudes, setSolicitudes] = useState([]);
  const [noLeidas, setNoLeidas] = useState(0);
  const [cargandoPanel, setCargandoPanel] = useState(false);
  const [errorPanel, setErrorPanel] = useState("");
  const [toastNotificacion, setToastNotificacion] = useState(null);
  const [notificacionesSaliendo, setNotificacionesSaliendo] = useState([]);

  function cerrarMenu() {
    setMenuAbierto(false);
  }

  async function cargarNotificaciones() {
    if (!usuario?.id_usuario) return;

    try {
      setErrorPanel("");
      const response = await api.get("/notificaciones");
      setNotificaciones(response.data.notificaciones || []);
      setNoLeidas(response.data.no_leidas || 0);
    } catch (error) {
      setErrorPanel(error.response?.data?.message || "Error cargando notificaciones.");
    }
  }

  async function cargarSolicitudes() {
    if (!esAdminEmpresa(usuario)) return;

    try {
      const response = await api.get("/solicitudes-recursos?estado=pendiente");
      setSolicitudes(response.data.solicitudes || []);
    } catch (error) {
      setErrorPanel(error.response?.data?.message || "Error cargando solicitudes.");
    }
  }

  async function cargarPanel() {
    setCargandoPanel(true);
    await Promise.all([cargarNotificaciones(), cargarSolicitudes()]);
    setCargandoPanel(false);
  }

  async function abrirPanelNotificaciones() {
    setPanelNotificaciones(true);
    await cargarPanel();
  }

  function emitirSonidoNotificacion() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioContext();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 720;
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.2);
    } catch {
      // El navegador puede bloquear audio sin interacción previa.
    }
  }

  async function vaciarNotificaciones() {
    if (notificaciones.length === 0) return;
    const confirmado = window.confirm("¿Vaciar todas las notificaciones?");
    if (!confirmado) return;

    try {
      await api.delete("/notificaciones");
      await cargarNotificaciones();
    } catch (error) {
      setErrorPanel(error.response?.data?.message || "Error vaciando notificaciones.");
    }
  }

  async function eliminarNotificacion(idNotificacion) {
    setNotificacionesSaliendo((prev) => [...prev, idNotificacion]);
    window.setTimeout(async () => {
      try {
        await api.delete(`/notificaciones/${idNotificacion}`);
        setNotificaciones((prev) =>
          prev.filter(
            (notificacion) =>
              String(notificacion.id_notificacion) !== String(idNotificacion)
          )
        );
        await cargarNotificaciones();
      } catch (error) {
        setErrorPanel(error.response?.data?.message || "Error eliminando notificación.");
      } finally {
        setNotificacionesSaliendo((prev) =>
          prev.filter((id) => String(id) !== String(idNotificacion))
        );
      }
    }, 180);
  }

  function mostrarToastNotificacion(notificacion) {
    setToastNotificacion(notificacion);
    emitirSonidoNotificacion();
    window.setTimeout(() => setToastNotificacion(null), 5200);
  }

  async function revisarSolicitud(idSolicitud, accion) {
    try {
      setErrorPanel("");
      let body = {};

      if (accion === "rechazar") {
        const motivo = window.prompt("Motivo del rechazo (opcional):");
        if (motivo === null) return;
        body = { motivo_rechazo: motivo };
      }

      await api.patch(`/solicitudes-recursos/${idSolicitud}/${accion}`, body);
      await cargarPanel();
    } catch (error) {
      setErrorPanel(error.response?.data?.message || "Error revisando solicitud.");
    }
  }

  useEffect(() => {
    if (!usuario?.id_usuario) return undefined;

    const timer = window.setTimeout(() => {
      cargarPanel();
    }, 0);
    const desconectarUsuario = joinUsuario(usuario.id_usuario, {
      notificacion_creada: (notificacion) => {
        setNotificaciones((prev) => [notificacion, ...prev]);
        setNoLeidas((prev) => prev + 1);
        mostrarToastNotificacion(notificacion);
        if (esAdminEmpresa(usuario)) {
          cargarSolicitudes();
        }
      },
    });

    return () => {
      window.clearTimeout(timer);
      desconectarUsuario();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario?.id_usuario, usuario?.rol]);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuAbierto ? "menu-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-icon">O</div>
          <div>
            <h1>Obras</h1>
            <p>Control diario</p>
          </div>

          <button
            type="button"
            className="mobile-menu-button"
            onClick={() => setMenuAbierto((prev) => !prev)}
            aria-label="Abrir menú"
            aria-expanded={menuAbierto}
          >
            {menuAbierto ? "×" : "☰"}
          </button>
        </div>

        <nav className="sidebar-nav">
          {!esCarchecker(usuario) && (
            <NavLink to="/dashboard" onClick={cerrarMenu}>
              Dashboard
            </NavLink>
          )}
          {!esCarchecker(usuario) && (
            <NavLink to="/obras" onClick={cerrarMenu}>
              Obras
            </NavLink>
          )}
          {puedeVerCostos(usuario) && (
            <NavLink to="/costos" onClick={cerrarMenu}>
              Costos
            </NavLink>
          )}
          {esAdminEmpresa(usuario) && (
            <NavLink to="/perfil-admin" onClick={cerrarMenu}>
              Perfil admin
            </NavLink>
          )}
          {puedeAdministrarObra(usuario) && (
            <NavLink to="/datos-base" onClick={cerrarMenu}>
              Datos base
            </NavLink>
          )}
          {puedeAdministrarObra(usuario) && (
            <NavLink to="/papelera" onClick={cerrarMenu}>
              Papelera
            </NavLink>
          )}
          {esCarchecker(usuario) && (
            <NavLink to="/carchecker" onClick={cerrarMenu}>
              Card Checker
            </NavLink>
          )}
        </nav>

        <div className="sidebar-user">
          <p className="user-name">
            {usuario?.nombre} {usuario?.apellido}
          </p>
          <p className="user-role">{usuario?.rol}</p>
          <button
            type="button"
            className="notification-button"
            onClick={abrirPanelNotificaciones}
          >
            Notificaciones
            {noLeidas > 0 && <span>{noLeidas}</span>}
          </button>
          <button onClick={logout}>Cerrar sesión</button>
        </div>
      </aside>

      <main className="main-content">
        {toastNotificacion && (
          <div className="notification-toast">
            <span>Nueva notificación</span>
            <strong>{toastNotificacion.titulo}</strong>
            <p>{toastNotificacion.mensaje}</p>
          </div>
        )}
        <Outlet />
      </main>

      {panelNotificaciones && (
        <div
          className="notification-backdrop"
          onClick={() => setPanelNotificaciones(false)}
        >
          <aside
            className="notification-drawer"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="notification-header">
              <div>
                <h2>Notificaciones</h2>
                <p>{noLeidas} sin leer</p>
              </div>
              <button
                type="button"
                className="icon-close"
                onClick={() => setPanelNotificaciones(false)}
                aria-label="Cerrar notificaciones"
              >
                ×
              </button>
            </div>

            {errorPanel && <p className="form-error">{errorPanel}</p>}

            <div className="button-row">
              <button
                type="button"
                className="small-button"
                onClick={cargarPanel}
                disabled={cargandoPanel}
              >
                Actualizar
              </button>
              <button
                type="button"
                className="small-button danger-button"
                onClick={vaciarNotificaciones}
                disabled={notificaciones.length === 0}
              >
                Vaciar notificaciones
              </button>
            </div>

            {esAdminEmpresa(usuario) && (
              <section className="notification-section">
                <h3>Solicitudes pendientes</h3>
                {solicitudes.length === 0 ? (
                  <p className="muted-text">No hay solicitudes pendientes.</p>
                ) : (
                  <div className="notification-list">
                    {solicitudes.map((solicitud) => (
                      <article className="notification-card" key={solicitud.id_solicitud}>
                        <span>{solicitud.obra}</span>
                        <strong>{nombreRecurso(solicitud)}</strong>
                        <p>
                          {solicitud.tipo_recurso} solicitado por{" "}
                          {solicitud.solicitante || "supervisor"}
                        </p>
                        <div className="button-row">
                          <button
                            type="button"
                            className="small-button action-primary"
                            onClick={() =>
                              revisarSolicitud(solicitud.id_solicitud, "aprobar")
                            }
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            className="small-button danger-button"
                            onClick={() =>
                              revisarSolicitud(solicitud.id_solicitud, "rechazar")
                            }
                          >
                            Rechazar
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            <section className="notification-section">
              <h3>Actividad</h3>
              {notificaciones.length === 0 ? (
                <p className="muted-text">Sin notificaciones todavía.</p>
              ) : (
                <div className="notification-list">
                  {notificaciones.map((notificacion) => (
                    <article
                      className={`notification-card ${
                        notificacion.leida ? "" : "unread"
                      } ${
                        notificacionesSaliendo.includes(notificacion.id_notificacion)
                          ? "removing"
                          : ""
                      }`}
                      key={notificacion.id_notificacion}
                    >
                      <button
                        type="button"
                        className="notification-dismiss"
                        onClick={() =>
                          eliminarNotificacion(notificacion.id_notificacion)
                        }
                        aria-label="Eliminar notificación"
                      >
                        ×
                      </button>
                      <span>{formatearFecha(notificacion.creada_en)}</span>
                      <strong>{notificacion.titulo}</strong>
                      <p>{notificacion.mensaje}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
