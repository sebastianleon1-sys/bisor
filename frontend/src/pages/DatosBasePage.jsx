import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../api/api";
import { useAuth } from "../context/useAuth";
import { puedeAdministrarObra } from "../utils/permisos";

const nuevoTrabajadorVacio = {
  nombre: "",
  apellido: "",
  rut: "",
  id_oficio: "",
};

function formatearPatente(valor) {
  const limpio = String(valor || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  return limpio.match(/.{1,2}/g)?.join("-") || "";
}

export default function DatosBasePage() {
  const { usuario } = useAuth();
  const [obras, setObras] = useState([]);
  const [idObra, setIdObra] = useState("");
  const [tareas, setTareas] = useState([]);
  const [oficios, setOficios] = useState([]);
  const [maquinarias, setMaquinarias] = useState([]);
  const [trabajadores, setTrabajadores] = useState([]);
  const [nuevaTarea, setNuevaTarea] = useState("");
  const [nuevoOficio, setNuevoOficio] = useState("");
  const [nuevaMaquinaria, setNuevaMaquinaria] = useState({ nombre: "", patente: "" });
  const [nuevoTrabajador, setNuevoTrabajador] = useState(nuevoTrabajadorVacio);
  const [busquedaMaquinaria, setBusquedaMaquinaria] = useState("");
  const [busquedaTrabajador, setBusquedaTrabajador] = useState("");
  const [paginaMaquinarias, setPaginaMaquinarias] = useState(1);
  const [paginaTrabajadores, setPaginaTrabajadores] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [editandoMaquinariaId, setEditandoMaquinariaId] = useState(null);
  const [editandoTrabajadorId, setEditandoTrabajadorId] = useState(null);
  const [maquinariaEditada, setMaquinariaEditada] = useState({
    nombre: "",
    patente: "",
  });
  const [trabajadorEditado, setTrabajadorEditado] = useState(nuevoTrabajadorVacio);

  const puedeAdministrar = puedeAdministrarObra(usuario);

  const obraSeleccionada = useMemo(
    () => obras.find((obra) => String(obra.id_obra) === String(idObra)),
    [idObra, obras]
  );

  const cargarObras = useCallback(async () => {
    const obrasResponse = await api.get("/obras");
    const obrasData = obrasResponse.data.obras || [];
    setObras(obrasData);
    setIdObra((prev) => prev || String(obrasData[0]?.id_obra || ""));
  }, []);

  const cargarRecursosObra = useCallback(async () => {
    if (!idObra) {
      setTareas([]);
      setOficios([]);
      setMaquinarias([]);
      setTrabajadores([]);
      return;
    }

    const [tareasResponse, oficiosResponse, maquinariasResponse, trabajadoresResponse] =
      await Promise.all([
        api.get(`/catalogos/tareas?id_obra=${idObra}`),
        api.get(`/catalogos/oficios?id_obra=${idObra}`),
        api.get(`/maquinarias/obras/${idObra}`),
        api.get(`/obras/${idObra}/trabajadores`),
      ]);

    setTareas(tareasResponse.data.items || []);
    setOficios(oficiosResponse.data.items || []);
    setMaquinarias(maquinariasResponse.data.maquinarias || []);
    setTrabajadores(trabajadoresResponse.data.trabajadores || []);
  }, [idObra]);

  useEffect(() => {
    async function inicializar() {
      try {
        setCargando(true);
        setError("");
        await cargarObras();
      } catch (error) {
        setError(error.response?.data?.message || "Error cargando datos base.");
      } finally {
        setCargando(false);
      }
    }

    inicializar();
  }, [cargarObras]);

  useEffect(() => {
    if (!idObra) return;

    async function cargar() {
      try {
        setError("");
        cancelarEditarMaquinaria();
        cancelarEditarTrabajador();
        await cargarRecursosObra();
      } catch (error) {
        setError(error.response?.data?.message || "Error cargando recursos de la obra.");
      }
    }

    cargar();
  }, [cargarRecursosObra, idObra]);

  async function crearCatalogo(tipo, nombre, limpiar) {
    if (!nombre.trim()) return;

    try {
      setGuardando(true);
      setError("");
      await api.post(`/catalogos/${tipo}`, { nombre, id_obra: Number(idObra) });
      limpiar("");
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando dato base.");
    } finally {
      setGuardando(false);
    }
  }

  async function crearMaquinaria(e) {
    e.preventDefault();
    if (!idObra || !nuevaMaquinaria.nombre.trim()) return;

    try {
      setGuardando(true);
      setError("");
      await api.post(`/maquinarias/obras/${idObra}/quick`, nuevaMaquinaria);
      setNuevaMaquinaria({ nombre: "", patente: "" });
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando maquinaria.");
    } finally {
      setGuardando(false);
    }
  }

  async function crearTrabajador(e) {
    e.preventDefault();
    if (!idObra || !nuevoTrabajador.nombre.trim() || !nuevoTrabajador.id_oficio) return;

    try {
      setGuardando(true);
      setError("");
      await api.post(`/obras/${idObra}/trabajadores`, {
        ...nuevoTrabajador,
        id_oficio: Number(nuevoTrabajador.id_oficio),
      });
      setNuevoTrabajador(nuevoTrabajadorVacio);
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando trabajador.");
    } finally {
      setGuardando(false);
    }
  }

  async function handleDeleteMaquinaria(id) {
    if (!confirm("¿Eliminar esta maquinaria?")) return;

    try {
      setDeletingId(id);
      await api.delete(`/maquinarias/${id}/obras/${idObra}`);
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando maquinaria.");
    } finally {
      setDeletingId(null);
    }
  }

  function iniciarEditarMaquinaria(maquinaria) {
    setEditandoTrabajadorId(null);
    setEditandoMaquinariaId(maquinaria.id_maquinaria);
    setMaquinariaEditada({
      nombre: maquinaria.nombre || "",
      patente: maquinaria.patente || "",
    });
  }

  function cancelarEditarMaquinaria() {
    setEditandoMaquinariaId(null);
    setMaquinariaEditada({ nombre: "", patente: "" });
  }

  async function guardarEdicionMaquinaria(id) {
    if (!maquinariaEditada.nombre.trim()) return;

    try {
      setGuardando(true);
      setError("");
      await api.put(`/maquinarias/${id}`, maquinariaEditada);
      cancelarEditarMaquinaria();
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error editando maquinaria.");
    } finally {
      setGuardando(false);
    }
  }

  async function handleDeleteTrabajador(id) {
    if (!confirm("¿Eliminar este trabajador?")) return;

    try {
      setDeletingId(id);
      await api.delete(`/obras/${idObra}/trabajadores/${id}`);
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando trabajador.");
    } finally {
      setDeletingId(null);
    }
  }

  function iniciarEditarTrabajador(trabajador) {
    setEditandoMaquinariaId(null);
    setEditandoTrabajadorId(trabajador.id_trabajador);
    setTrabajadorEditado({
      nombre: trabajador.nombre || "",
      apellido: trabajador.apellido || "",
      rut: trabajador.rut || "",
      id_oficio: trabajador.id_oficio ? String(trabajador.id_oficio) : "",
    });
  }

  function cancelarEditarTrabajador() {
    setEditandoTrabajadorId(null);
    setTrabajadorEditado(nuevoTrabajadorVacio);
  }

  async function guardarEdicionTrabajador(id) {
    if (!trabajadorEditado.nombre.trim() || !trabajadorEditado.id_oficio) return;

    try {
      setGuardando(true);
      setError("");
      await api.put(`/trabajadores/${id}`, {
        ...trabajadorEditado,
        id_oficio: Number(trabajadorEditado.id_oficio),
      });
      cancelarEditarTrabajador();
      await cargarRecursosObra();
    } catch (error) {
      setError(error.response?.data?.message || "Error editando trabajador.");
    } finally {
      setGuardando(false);
    }
  }

  const maquinariasFiltradas = maquinarias.filter((maquinaria) =>
    [maquinaria.nombre, maquinaria.patente]
      .filter(Boolean)
      .some((valor) =>
        String(valor).toLowerCase().includes(busquedaMaquinaria.trim().toLowerCase())
      )
  );

  const trabajadoresFiltrados = trabajadores.filter((trabajador) =>
    [trabajador.nombre, trabajador.apellido, trabajador.rut, trabajador.oficio]
      .filter(Boolean)
      .some((valor) =>
        String(valor).toLowerCase().includes(busquedaTrabajador.trim().toLowerCase())
      )
  );
  const tamanoPagina = 5;
  const totalPaginasMaquinarias = Math.max(
    1,
    Math.ceil(maquinariasFiltradas.length / tamanoPagina)
  );
  const totalPaginasTrabajadores = Math.max(
    1,
    Math.ceil(trabajadoresFiltrados.length / tamanoPagina)
  );
  const maquinariasPagina = maquinariasFiltradas.slice(
    (Math.min(paginaMaquinarias, totalPaginasMaquinarias) - 1) * tamanoPagina,
    Math.min(paginaMaquinarias, totalPaginasMaquinarias) * tamanoPagina
  );
  const trabajadoresPagina = trabajadoresFiltrados.slice(
    (Math.min(paginaTrabajadores, totalPaginasTrabajadores) - 1) * tamanoPagina,
    Math.min(paginaTrabajadores, totalPaginasTrabajadores) * tamanoPagina
  );

  if (!puedeAdministrar) {
    return (
      <div className="page">
        <div className="info-box">
          Solo el administrador de oficina puede administrar datos base.
        </div>
      </div>
    );
  }

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando datos base...</p>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h2>Datos base</h2>
          <p>Prepara tareas, maquinaria y personal antes del registro diario.</p>
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}

      <section className="table-card">
        <div className="table-header table-header-stacked">
          <div>
            <h3>Obra de trabajo</h3>
            <p>{obraSeleccionada?.estado || "Selecciona una obra activa"}</p>
          </div>
          <label className="compact-search">
            Obra
            <select value={idObra} onChange={(e) => setIdObra(e.target.value)}>
              <option value="">Seleccionar obra</option>
              {obras.map((obra) => (
                <option key={obra.id_obra} value={obra.id_obra}>
                  {obra.nombre}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="stats-columns">
        <form className="panel-form" onSubmit={crearMaquinaria}>
          <h3>Maquinaria para la obra</h3>
          <div className="form-grid compact-two">
            <label>
              Nombre
              <input
                value={nuevaMaquinaria.nombre}
                onChange={(e) =>
                  setNuevaMaquinaria((prev) => ({ ...prev, nombre: e.target.value }))
                }
                placeholder="Retroexcavadora"
                required
              />
            </label>
            <label>
              Patente opcional
              <input
                value={nuevaMaquinaria.patente}
                onChange={(e) =>
                  setNuevaMaquinaria((prev) => ({
                    ...prev,
                    patente: formatearPatente(e.target.value),
                  }))
                }
                maxLength={8}
                placeholder="AB-CD-12"
              />
            </label>
          </div>
          <button disabled={guardando || !idObra}>Agregar maquinaria</button>

          <label className="compact-search">
            Buscar maquinaria
            <input
              value={busquedaMaquinaria}
              onChange={(e) => {
                setBusquedaMaquinaria(e.target.value);
                setPaginaMaquinarias(1);
              }}
              placeholder="Nombre o patente"
            />
          </label>
          <div className="compact-list">
            {maquinariasPagina.map((maquinaria) => (
              <div className="catalog-item" key={maquinaria.id_maquinaria}>
                {editandoMaquinariaId === maquinaria.id_maquinaria ? (
                  <>
                    <div className="catalog-edit-grid">
                      <label>
                        Nombre
                        <input
                          value={maquinariaEditada.nombre}
                          onChange={(e) =>
                            setMaquinariaEditada((prev) => ({
                              ...prev,
                              nombre: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Patente
                        <input
                          value={maquinariaEditada.patente}
                          onChange={(e) =>
                            setMaquinariaEditada((prev) => ({
                              ...prev,
                              patente: formatearPatente(e.target.value),
                            }))
                          }
                          maxLength={8}
                        />
                      </label>
                    </div>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="small-button action-primary"
                        disabled={guardando || !maquinariaEditada.nombre.trim()}
                        onClick={() => guardarEdicionMaquinaria(maquinaria.id_maquinaria)}
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        className="small-button subtle-button"
                        disabled={guardando}
                        onClick={cancelarEditarMaquinaria}
                      >
                        Cancelar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <strong>{maquinaria.nombre}</strong>
                      <span>{maquinaria.patente || "Sin patente"}</span>
                    </div>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="small-button action-primary"
                        disabled={guardando}
                        onClick={() => iniciarEditarMaquinaria(maquinaria)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="small-button danger-button icon-button"
                        disabled={guardando || deletingId === maquinaria.id_maquinaria}
                        onClick={() => handleDeleteMaquinaria(maquinaria.id_maquinaria)}
                        aria-label="Eliminar maquinaria"
                        title="Eliminar maquinaria"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4h8v2" />
                          <path d="M6 6l1 16h10l1-16" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <Paginador
            pagina={Math.min(paginaMaquinarias, totalPaginasMaquinarias)}
            total={totalPaginasMaquinarias}
            onChange={setPaginaMaquinarias}
          />
        </form>

        <form className="panel-form" onSubmit={crearTrabajador}>
          <h3>Trabajadores de la obra</h3>
          <div className="form-grid compact-two">
            <label>
              Nombre
              <input
                value={nuevoTrabajador.nombre}
                onChange={(e) =>
                  setNuevoTrabajador((prev) => ({ ...prev, nombre: e.target.value }))
                }
                required
              />
            </label>
            <label>
              Apellido
              <input
                value={nuevoTrabajador.apellido}
                onChange={(e) =>
                  setNuevoTrabajador((prev) => ({ ...prev, apellido: e.target.value }))
                }
              />
            </label>
            <label>
              RUT opcional
              <input
                value={nuevoTrabajador.rut}
                onChange={(e) =>
                  setNuevoTrabajador((prev) => ({ ...prev, rut: e.target.value }))
                }
              />
            </label>
            <label>
              Oficio
              <select
                value={nuevoTrabajador.id_oficio}
                onChange={(e) =>
                  setNuevoTrabajador((prev) => ({
                    ...prev,
                    id_oficio: e.target.value,
                  }))
                }
                required
              >
                <option value="">Seleccionar oficio</option>
                {oficios.map((oficio) => (
                  <option key={oficio.id_oficio} value={oficio.id_oficio}>
                    {oficio.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button disabled={guardando || !idObra}>Agregar trabajador</button>

          <label className="compact-search">
            Buscar trabajador
            <input
              value={busquedaTrabajador}
              onChange={(e) => {
                setBusquedaTrabajador(e.target.value);
                setPaginaTrabajadores(1);
              }}
              placeholder="Nombre, RUT u oficio"
            />
          </label>
          <div className="compact-list">
            {trabajadoresPagina.map((trabajador) => (
              <div className="catalog-item" key={trabajador.id_trabajador}>
                {editandoTrabajadorId === trabajador.id_trabajador ? (
                  <>
                    <div className="catalog-edit-grid worker-edit-grid">
                      <label>
                        Nombre
                        <input
                          value={trabajadorEditado.nombre}
                          onChange={(e) =>
                            setTrabajadorEditado((prev) => ({
                              ...prev,
                              nombre: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Apellido
                        <input
                          value={trabajadorEditado.apellido}
                          onChange={(e) =>
                            setTrabajadorEditado((prev) => ({
                              ...prev,
                              apellido: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        RUT
                        <input
                          value={trabajadorEditado.rut}
                          onChange={(e) =>
                            setTrabajadorEditado((prev) => ({
                              ...prev,
                              rut: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Oficio
                        <select
                          value={trabajadorEditado.id_oficio}
                          onChange={(e) =>
                            setTrabajadorEditado((prev) => ({
                              ...prev,
                              id_oficio: e.target.value,
                            }))
                          }
                        >
                          <option value="">Seleccionar oficio</option>
                          {oficios.map((oficio) => (
                            <option key={oficio.id_oficio} value={oficio.id_oficio}>
                              {oficio.nombre}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="small-button action-primary"
                        disabled={
                          guardando ||
                          !trabajadorEditado.nombre.trim() ||
                          !trabajadorEditado.id_oficio
                        }
                        onClick={() => guardarEdicionTrabajador(trabajador.id_trabajador)}
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        className="small-button subtle-button"
                        disabled={guardando}
                        onClick={cancelarEditarTrabajador}
                      >
                        Cancelar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <strong>
                        {trabajador.nombre} {trabajador.apellido}
                      </strong>
                      <span>{trabajador.oficio}</span>
                    </div>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="small-button action-primary"
                        disabled={guardando}
                        onClick={() => iniciarEditarTrabajador(trabajador)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="small-button danger-button icon-button"
                        disabled={guardando || deletingId === trabajador.id_trabajador}
                        onClick={() => handleDeleteTrabajador(trabajador.id_trabajador)}
                        aria-label="Eliminar trabajador"
                        title="Eliminar trabajador"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4h8v2" />
                          <path d="M6 6l1 16h10l1-16" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <Paginador
            pagina={Math.min(paginaTrabajadores, totalPaginasTrabajadores)}
            total={totalPaginasTrabajadores}
            onChange={setPaginaTrabajadores}
          />
        </form>
      </section>

      <section className="stats-columns">
        <CatalogoBox
          tipo="tareas"
          titulo="Tareas"
          valor={nuevaTarea}
          setValor={setNuevaTarea}
          items={tareas}
          placeholder="Excavación fina"
          onSubmit={(e) => {
            e.preventDefault();
            crearCatalogo("tareas", nuevaTarea, setNuevaTarea);
          }}
          guardando={guardando}
          refresh={cargarRecursosObra}
        />
        <CatalogoBox
          tipo="oficios"
          titulo="Oficios"
          valor={nuevoOficio}
          setValor={setNuevoOficio}
          items={oficios}
          placeholder="Ayudante"
          onSubmit={(e) => {
            e.preventDefault();
            crearCatalogo("oficios", nuevoOficio, setNuevoOficio);
          }}
          guardando={guardando}
          refresh={cargarRecursosObra}
        />
      </section>
    </div>
  );
}

function Paginador({ pagina, total, onChange }) {
  if (total <= 1) return null;

  return (
    <div className="pagination-row">
      {Array.from({ length: total }, (_, index) => index + 1).map((numero) => (
        <button
          type="button"
          className={`pagination-button ${numero === pagina ? "active" : ""}`}
          key={numero}
          onClick={() => onChange(numero)}
        >
          {numero}
        </button>
      ))}
    </div>
  );
}

function CatalogoBox({
  tipo,
  titulo,
  valor,
  setValor,
  items,
  placeholder,
  onSubmit,
  guardando,
  refresh,
}) {
  const [deletingId, setDeletingId] = useState(null);
  const [editandoId, setEditandoId] = useState(null);
  const [nombreEditado, setNombreEditado] = useState("");
  const [errorLocal, setErrorLocal] = useState("");

  async function handleDelete(id) {
    if (!confirm("¿Eliminar este elemento?")) return;

    try {
      setDeletingId(id);
      await api.delete(`/catalogos/${tipo}/${id}`);
      if (typeof refresh === "function") await refresh();
    } catch (err) {
      // Dejar que la UI padre muestre errores si es necesario
      console.error("Error eliminando elemento:", err);
    } finally {
      setDeletingId(null);
    }
  }

  function iniciarEditar(item, id) {
    setErrorLocal("");
    setEditandoId(id);
    setNombreEditado(item.nombre || "");
  }

  function cancelarEditar() {
    setEditandoId(null);
    setNombreEditado("");
  }

  async function handleEdit(id) {
    if (!nombreEditado.trim()) return;

    try {
      setErrorLocal("");
      await api.put(`/catalogos/${tipo}/${id}`, {
        nombre: nombreEditado,
      });
      cancelarEditar();
      if (typeof refresh === "function") await refresh();
    } catch (err) {
      setErrorLocal(err.response?.data?.message || "Error editando elemento.");
    }
  }

  return (
    <form className="panel-form" onSubmit={onSubmit}>
      <h3>{titulo}</h3>
      {errorLocal && <div className="form-error">{errorLocal}</div>}
      <div className="form-grid form-grid-action">
        <label>
          Nombre
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder={placeholder}
          />
        </label>
        <div className="form-action">
          <button disabled={guardando}>Agregar</button>
        </div>
      </div>
      <div className="compact-list">
        {items.map((item) => {
          const id = item.id_tarea || item.id_unidad || item.id_oficio;
          return (
            <div className="catalog-item" key={id}>
              {editandoId === id ? (
                <>
                  <div className="catalog-edit-grid single-edit-grid">
                    <label>
                      Nombre
                      <input
                        value={nombreEditado}
                        onChange={(e) => setNombreEditado(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="table-actions">
                    <button
                      type="button"
                      className="small-button action-primary"
                      disabled={guardando || !nombreEditado.trim()}
                      onClick={() => handleEdit(id)}
                    >
                      Guardar
                    </button>
                    <button
                      type="button"
                      className="small-button subtle-button"
                      disabled={guardando}
                      onClick={cancelarEditar}
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <strong>{item.nombre}</strong>
                  </div>
                  <div className="table-actions">
                    <button
                      type="button"
                      className="small-button action-primary"
                      disabled={guardando}
                      onClick={() => iniciarEditar(item, id)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="small-button danger-button"
                      disabled={guardando || deletingId === id}
                      onClick={() => handleDelete(id)}
                    >
                      Eliminar
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </form>
  );
}
