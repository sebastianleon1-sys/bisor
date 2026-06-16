import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../api/api";
import { useAuth } from "../context/useAuth";
import { esAdminEmpresa } from "../utils/permisos";

const rolesOperativos = [
  { value: "oficina_tecnica", label: "Oficina técnica" },
  { value: "supervisor", label: "Supervisor" },
  { value: "carchecker", label: "Card Checker" },
  { value: "lector", label: "Lector" },
];

const usuarioVacio = {
  nombre: "",
  apellido: "",
  rut: "",
  password: "",
  rol: "oficina_tecnica",
};

function nombreCompleto(usuario) {
  return `${usuario.nombre || ""} ${usuario.apellido || ""}`.trim();
}

function formatearRut(valor) {
  const limpio = String(valor || "")
    .replace(/[^0-9kK]/g, "")
    .toUpperCase()
    .slice(0, 9);

  if (limpio.length <= 1) return limpio;

  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  const cuerpoConPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return `${cuerpoConPuntos}-${dv}`;
}

export default function AdminPerfilPage() {
  const { usuario } = useAuth();
  const [usuarios, setUsuarios] = useState([]);
  const [obras, setObras] = useState([]);
  const [nuevoUsuario, setNuevoUsuario] = useState(usuarioVacio);
  const [usuarioSeleccionadoId, setUsuarioSeleccionadoId] = useState("");
  const [obrasAsignadas, setObrasAsignadas] = useState([]);
  const [obrasMarcadas, setObrasMarcadas] = useState([]);
  const [usuariosBulk, setUsuariosBulk] = useState([]);
  const [obrasBulk, setObrasBulk] = useState([]);
  const [filtroRolBulk, setFiltroRolBulk] = useState("");
  const [filtroEstadoBulk, setFiltroEstadoBulk] = useState("activo");
  const [busquedaBulk, setBusquedaBulk] = useState("");
  const [busquedaUsuarios, setBusquedaUsuarios] = useState("");
  const [busquedaObraBulk, setBusquedaObraBulk] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  const puedeAdministrar = esAdminEmpresa(usuario);

  const usuariosOperativos = useMemo(
    () => usuarios.filter((item) => item.rol !== "admin"),
    [usuarios]
  );

  const usuarioSeleccionado = useMemo(
    () =>
      usuariosOperativos.find(
        (item) => String(item.id_usuario) === String(usuarioSeleccionadoId)
      ) || null,
    [usuarioSeleccionadoId, usuariosOperativos]
  );

  const usuariosBulkFiltrados = useMemo(() => {
    const texto = busquedaBulk.trim().toLowerCase();

    return usuariosOperativos.filter((item) => {
      const coincideRol = !filtroRolBulk || item.rol === filtroRolBulk;
      const coincideEstado = !filtroEstadoBulk || item.estado === filtroEstadoBulk;
      const coincideBusqueda =
        !texto ||
        [nombreCompleto(item), item.rut, item.rol]
          .filter(Boolean)
          .some((valor) => String(valor).toLowerCase().includes(texto));

      return coincideRol && coincideEstado && coincideBusqueda;
    });
  }, [busquedaBulk, filtroEstadoBulk, filtroRolBulk, usuariosOperativos]);

  const usuariosOperativosFiltrados = useMemo(() => {
    const texto = busquedaUsuarios.trim().toLowerCase();
    if (!texto) return usuariosOperativos;

    return usuariosOperativos.filter((item) =>
      [nombreCompleto(item), item.rut, item.rol, item.estado]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(texto))
    );
  }, [busquedaUsuarios, usuariosOperativos]);

  const obrasBulkFiltradas = useMemo(() => {
    const texto = busquedaObraBulk.trim().toLowerCase();

    if (!texto) return obras;

    return obras.filter((obra) =>
      [obra.nombre, obra.estado]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(texto))
    );
  }, [busquedaObraBulk, obras]);

  const cargarDatos = useCallback(async () => {
    if (!puedeAdministrar) {
      setCargando(false);
      return;
    }

    try {
      setCargando(true);
      setError("");

      const [usuariosResponse, obrasResponse] = await Promise.all([
        api.get("/usuarios"),
        api.get("/obras"),
      ]);

      const usuariosData = usuariosResponse.data.usuarios || [];
      setUsuarios(usuariosData);
      setObras(obrasResponse.data.obras || []);
      setUsuarioSeleccionadoId((actual) => {
        if (
          actual &&
          usuariosData.some(
            (item) => item.rol !== "admin" && String(item.id_usuario) === String(actual)
          )
        ) {
          return actual;
        }

        return String(
          usuariosData.find((item) => item.rol !== "admin")?.id_usuario || ""
        );
      });
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando usuarios.");
    } finally {
      setCargando(false);
    }
  }, [puedeAdministrar]);

  const cargarObrasUsuario = useCallback(async () => {
    if (!usuarioSeleccionadoId) {
      setObrasAsignadas([]);
      setObrasMarcadas([]);
      return;
    }

    try {
      setError("");
      const response = await api.get(`/usuarios/${usuarioSeleccionadoId}/obras`);
      const asignadas = response.data.obras || [];
      setObrasAsignadas(asignadas.map((obra) => Number(obra.id_obra)));
      setObrasMarcadas(asignadas.map((obra) => Number(obra.id_obra)));
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando obras del usuario.");
    }
  }, [usuarioSeleccionadoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarObrasUsuario();
  }, [cargarObrasUsuario]);

  function actualizarNuevoUsuario(campo, valor) {
    setNuevoUsuario((prev) => ({ ...prev, [campo]: valor }));
  }

  async function crearUsuario(event) {
    event.preventDefault();

    try {
      setGuardando(true);
      setError("");
      setMensaje("");
      const response = await api.post("/usuarios", nuevoUsuario);
      setNuevoUsuario(usuarioVacio);
      setMensaje(response.data.message || "Usuario creado.");
      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando usuario.");
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarRol(idUsuario, rol) {
    try {
      setGuardando(true);
      setError("");
      setMensaje("");
      await api.patch(`/usuarios/${idUsuario}/rol`, { rol });
      setMensaje("Rol actualizado.");
      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error actualizando rol.");
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarEstado(idUsuario, estadoActual) {
    const estado = estadoActual === "activo" ? "inactivo" : "activo";

    try {
      setGuardando(true);
      setError("");
      setMensaje("");
      await api.patch(`/usuarios/${idUsuario}/estado`, { estado });
      setMensaje("Estado actualizado.");
      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error actualizando estado.");
    } finally {
      setGuardando(false);
    }
  }

  function alternarObra(idObra) {
    const id = Number(idObra);
    setObrasMarcadas((prev) =>
      prev.includes(id) ? prev.filter((actual) => actual !== id) : [...prev, id]
    );
  }

  function alternarUsuarioBulk(idUsuario) {
    const id = Number(idUsuario);
    setUsuariosBulk((prev) =>
      prev.includes(id) ? prev.filter((actual) => actual !== id) : [...prev, id]
    );
  }

  function alternarObraBulk(idObra) {
    const id = Number(idObra);
    setObrasBulk((prev) =>
      prev.includes(id) ? prev.filter((actual) => actual !== id) : [...prev, id]
    );
  }

  function seleccionarUsuariosFiltrados() {
    setUsuariosBulk(usuariosBulkFiltrados.map((item) => Number(item.id_usuario)));
  }

  function seleccionarObrasFiltradas() {
    setObrasBulk(obrasBulkFiltradas.map((obra) => Number(obra.id_obra)));
  }

  async function aplicarAsignacionMasiva(accion) {
    if (usuariosBulk.length === 0 || obrasBulk.length === 0) {
      setError("Selecciona al menos un usuario y una obra.");
      return;
    }

    try {
      setGuardando(true);
      setError("");
      setMensaje("");
      const response = await api.post("/usuarios/obras/bulk", {
        usuarios: usuariosBulk,
        obras: obrasBulk,
        accion,
      });

      setMensaje(
        `${response.data.message} ${response.data.total_afectadas || 0} cambio(s) aplicado(s).`
      );
      await cargarObrasUsuario();
    } catch (error) {
      setError(error.response?.data?.message || "Error aplicando asignación masiva.");
    } finally {
      setGuardando(false);
    }
  }

  async function guardarAsignaciones() {
    if (!usuarioSeleccionadoId) return;

    const asignadas = new Set(obrasAsignadas.map(Number));
    const marcadas = new Set(obrasMarcadas.map(Number));
    const paraAgregar = [...marcadas].filter((idObra) => !asignadas.has(idObra));
    const paraQuitar = [...asignadas].filter((idObra) => !marcadas.has(idObra));

    try {
      setGuardando(true);
      setError("");
      setMensaje("");

      await Promise.all([
        ...paraAgregar.map((idObra) =>
          api.post(`/usuarios/${usuarioSeleccionadoId}/obras/${idObra}`)
        ),
        ...paraQuitar.map((idObra) =>
          api.delete(`/usuarios/${usuarioSeleccionadoId}/obras/${idObra}`)
        ),
      ]);

      setMensaje("Obras asignadas correctamente.");
      await cargarObrasUsuario();
    } catch (error) {
      setError(error.response?.data?.message || "Error guardando asignaciones.");
    } finally {
      setGuardando(false);
    }
  }

  if (!puedeAdministrar) {
    return (
      <div className="page">
        <div className="table-card">
          <h2>Acceso restringido</h2>
          <p className="muted-text">Solo el administrador puede gestionar cuentas.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page admin-profile-page">
      <div className="page-header">
        <div>
          <h2>Perfil administrador</h2>
          <p>Cuentas, roles y obras disponibles para tu organización.</p>
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}
      {mensaje && <div className="info-box">{mensaje}</div>}

      <form className="panel-form" onSubmit={crearUsuario}>
        <h3>Nueva cuenta operativa</h3>
        <div className="form-grid admin-user-form">
          <label>
            Nombre
            <input
              value={nuevoUsuario.nombre}
              onChange={(event) => actualizarNuevoUsuario("nombre", event.target.value)}
              required
            />
          </label>
          <label>
            Apellido
            <input
              value={nuevoUsuario.apellido}
              onChange={(event) => actualizarNuevoUsuario("apellido", event.target.value)}
            />
          </label>
          <label>
            RUT
            <input
              value={nuevoUsuario.rut}
              onChange={(event) =>
                actualizarNuevoUsuario("rut", formatearRut(event.target.value))
              }
              required
            />
          </label>
          <label>
            Contraseña inicial
            <input
              type="password"
              value={nuevoUsuario.password}
              onChange={(event) => actualizarNuevoUsuario("password", event.target.value)}
              required
            />
          </label>
          <label>
            Rol
            <select
              value={nuevoUsuario.rol}
              onChange={(event) => actualizarNuevoUsuario("rol", event.target.value)}
            >
              {rolesOperativos.map((rol) => (
                <option key={rol.value} value={rol.value}>
                  {rol.label}
                </option>
              ))}
            </select>
          </label>
          <div className="form-action">
            <button disabled={guardando}>Crear cuenta</button>
          </div>
        </div>
      </form>

      <section className="table-card bulk-assignment-card">
        <div className="table-header table-header-stacked">
          <div>
            <h3>Asignación masiva</h3>
            <p>
              {usuariosBulk.length} usuario(s) y {obrasBulk.length} obra(s)
              seleccionada(s)
            </p>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="small-button action-primary"
              onClick={() => aplicarAsignacionMasiva("asignar")}
              disabled={guardando || usuariosBulk.length === 0 || obrasBulk.length === 0}
            >
              Asignar selección
            </button>
            <button
              type="button"
              className="small-button danger-button"
              onClick={() => aplicarAsignacionMasiva("quitar")}
              disabled={guardando || usuariosBulk.length === 0 || obrasBulk.length === 0}
            >
              Quitar selección
            </button>
          </div>
        </div>

        <div className="bulk-assignment-grid">
          <div className="bulk-panel">
            <div className="bulk-panel-header">
              <div>
                <h4>Usuarios</h4>
                <p>{usuariosBulkFiltrados.length} visible(s)</p>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={seleccionarUsuariosFiltrados}
                >
                  Seleccionar visibles
                </button>
                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={() => setUsuariosBulk([])}
                >
                  Limpiar
                </button>
              </div>
            </div>

            <div className="bulk-filters">
              <label>
                Buscar
                <input
                  value={busquedaBulk}
                  onChange={(event) => setBusquedaBulk(event.target.value)}
                  placeholder="Nombre, RUT o rol"
                />
              </label>
              <label>
                Rol
                <select
                  value={filtroRolBulk}
                  onChange={(event) => setFiltroRolBulk(event.target.value)}
                >
                  <option value="">Todos</option>
                  {rolesOperativos.map((rol) => (
                    <option key={rol.value} value={rol.value}>
                      {rol.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Estado
                <select
                  value={filtroEstadoBulk}
                  onChange={(event) => setFiltroEstadoBulk(event.target.value)}
                >
                  <option value="">Todos</option>
                  <option value="activo">Activos</option>
                  <option value="inactivo">Inactivos</option>
                </select>
              </label>
            </div>

            <div className="bulk-list">
              {usuariosBulkFiltrados.map((item) => (
                <label className="bulk-row" key={item.id_usuario}>
                  <input
                    type="checkbox"
                    checked={usuariosBulk.includes(Number(item.id_usuario))}
                    onChange={() => alternarUsuarioBulk(item.id_usuario)}
                    disabled={guardando}
                  />
                  <span>
                    <strong>{nombreCompleto(item)}</strong>
                    <small>
                      {item.rut} · {item.rol} · {item.estado}
                    </small>
                  </span>
                </label>
              ))}

              {usuariosBulkFiltrados.length === 0 && (
                <p className="empty-list-message">No hay usuarios para esos filtros.</p>
              )}
            </div>
          </div>

          <div className="bulk-panel">
            <div className="bulk-panel-header">
              <div>
                <h4>Obras</h4>
                <p>{obrasBulkFiltradas.length} visible(s)</p>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={seleccionarObrasFiltradas}
                >
                  Seleccionar visibles
                </button>
                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={() => setObrasBulk([])}
                >
                  Limpiar
                </button>
              </div>
            </div>

            <div className="bulk-filters bulk-filters-single">
              <label>
                Buscar obra
                <input
                  value={busquedaObraBulk}
                  onChange={(event) => setBusquedaObraBulk(event.target.value)}
                  placeholder="Nombre o estado"
                />
              </label>
            </div>

            <div className="bulk-list">
              {obrasBulkFiltradas.map((obra) => (
                <label className="bulk-row" key={obra.id_obra}>
                  <input
                    type="checkbox"
                    checked={obrasBulk.includes(Number(obra.id_obra))}
                    onChange={() => alternarObraBulk(obra.id_obra)}
                    disabled={guardando}
                  />
                  <span>
                    <strong>{obra.nombre}</strong>
                    <small>{obra.estado}</small>
                  </span>
                </label>
              ))}

              {obrasBulkFiltradas.length === 0 && (
                <p className="empty-list-message">No hay obras para esa búsqueda.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="admin-profile-grid">
        <section className="table-card compact-table-card">
          <div className="table-header">
            <div>
              <h3>Usuarios</h3>
              <p>{usuariosOperativosFiltrados.length} cuenta(s) visible(s)</p>
            </div>
            <label className="compact-search">
              Buscar usuario
              <input
                value={busquedaUsuarios}
                onChange={(event) => setBusquedaUsuarios(event.target.value)}
                placeholder="Nombre, RUT, rol o estado"
              />
            </label>
          </div>

          {cargando ? (
            <p>Cargando usuarios...</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {usuariosOperativosFiltrados.map((item) => (
                  <tr key={item.id_usuario}>
                    <td data-label="Usuario">
                      <strong>{nombreCompleto(item)}</strong>
                      <span className="table-subtext">{item.rut}</span>
                    </td>
                    <td data-label="Rol">
                      <select
                        value={item.rol}
                        onChange={(event) =>
                          cambiarRol(item.id_usuario, event.target.value)
                        }
                        disabled={guardando}
                      >
                        {rolesOperativos.map((rol) => (
                          <option key={rol.value} value={rol.value}>
                            {rol.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Estado">
                      <span className={`badge badge-${item.estado}`}>{item.estado}</span>
                    </td>
                    <td data-label="Acciones">
                      <div className="button-row">
                        <button
                          type="button"
                          className="small-button subtle-button"
                          onClick={() =>
                            setUsuarioSeleccionadoId(String(item.id_usuario))
                          }
                        >
                          Asignar obras
                        </button>
                        <button
                          type="button"
                          className={`small-button ${
                            item.estado === "activo" ? "danger-button" : "action-primary"
                          }`}
                          onClick={() => cambiarEstado(item.id_usuario, item.estado)}
                          disabled={guardando}
                        >
                          {item.estado === "activo" ? "Inactivar" : "Activar"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {usuariosOperativos.length === 0 && (
                  <tr>
                    <td colSpan="4">Todavía no hay cuentas operativas.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </section>

        <section className="table-card">
          <div className="table-header table-header-stacked">
            <div>
              <h3>Asignación de obras</h3>
              <p>
                {usuarioSeleccionado
                  ? nombreCompleto(usuarioSeleccionado)
                  : "Sin usuario"}
              </p>
            </div>
            <label className="compact-search">
              Usuario
              <select
                value={usuarioSeleccionadoId}
                onChange={(event) => setUsuarioSeleccionadoId(event.target.value)}
              >
                <option value="">Selecciona</option>
                {usuariosOperativos.map((item) => (
                  <option key={item.id_usuario} value={item.id_usuario}>
                    {nombreCompleto(item)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="assignment-list">
            {obras.map((obra) => (
              <label className="assignment-row" key={obra.id_obra}>
                <input
                  type="checkbox"
                  checked={obrasMarcadas.includes(Number(obra.id_obra))}
                  onChange={() => alternarObra(obra.id_obra)}
                  disabled={!usuarioSeleccionadoId || guardando}
                />
                <span>
                  <strong>{obra.nombre}</strong>
                  <small>{obra.estado}</small>
                </span>
              </label>
            ))}

            {obras.length === 0 && (
              <p className="empty-list-message">No hay obras disponibles.</p>
            )}
          </div>

          <div className="button-row assignment-actions">
            <button
              type="button"
              className="small-button action-primary"
              onClick={guardarAsignaciones}
              disabled={!usuarioSeleccionadoId || guardando}
            >
              Guardar asignación
            </button>
            <button
              type="button"
              className="small-button subtle-button"
              onClick={cargarObrasUsuario}
              disabled={!usuarioSeleccionadoId || guardando}
            >
              Revertir cambios
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
