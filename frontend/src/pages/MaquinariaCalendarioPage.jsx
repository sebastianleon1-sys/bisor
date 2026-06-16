import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import api from "../api/api";
import { joinObra } from "../api/realtime";

function formatearFechaInput(date) {
  const anio = date.getFullYear();
  const mes = String(date.getMonth() + 1).padStart(2, "0");

  return `${anio}-${mes}`;
}

function obtenerFechaLocal(fecha) {
  return new Date(`${fecha}T00:00:00`);
}

function formatearFechaVisible(fecha) {
  return obtenerFechaLocal(fecha).toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function formatearNumero(valor) {
  return Number(valor || 0).toLocaleString("es-CL", {
    maximumFractionDigits: 2,
  });
}

export default function MaquinariaCalendarioPage() {
  const { idMaquinaria } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const idObra = searchParams.get("obra");

  const [data, setData] = useState(null);
  const [mesActivo, setMesActivo] = useState(formatearFechaInput(new Date()));
  const [diaSeleccionado, setDiaSeleccionado] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargarCalendario = useCallback(async () => {
    if (!idObra) {
      setError("No se indicó la obra para consultar la maquinaria.");
      setCargando(false);
      return;
    }

    try {
      setCargando(true);
      setError("");

      const response = await api.get(`/maquinarias/${idMaquinaria}/calendario`, {
        params: {
          id_obra: idObra,
        },
      });

      setData(response.data);

      if (response.data.dias.length > 0) {
        const ultimaFecha = response.data.dias[response.data.dias.length - 1].fecha;
        setMesActivo(ultimaFecha.slice(0, 7));
      }
    } catch (error) {
      setError(
        error.response?.data?.message || "Error cargando calendario de maquinaria."
      );
    } finally {
      setCargando(false);
    }
  }, [idMaquinaria, idObra]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarCalendario();
  }, [cargarCalendario]);

  useEffect(() => {
    if (!idObra) return undefined;

    return joinObra(idObra, {
      registro_creado: cargarCalendario,
      registro_actualizado: cargarCalendario,
      registro_eliminado: cargarCalendario,
      registro_restaurado: cargarCalendario,
      maquinaria_asignada: cargarCalendario,
      maquinaria_desasignada: cargarCalendario,
    });
  }, [cargarCalendario, idObra]);

  const diasPorFecha = useMemo(() => {
    const mapa = new Map();

    for (const dia of data?.dias || []) {
      mapa.set(dia.fecha, dia);
    }

    return mapa;
  }, [data]);

  const diasCalendario = useMemo(() => {
    const [anio, mes] = mesActivo.split("-").map(Number);
    const primerDia = new Date(anio, mes - 1, 1);
    const ultimoDiaMes = new Date(anio, mes, 0).getDate();
    const inicioSemana = primerDia.getDay();
    const dias = [];

    for (let i = 0; i < inicioSemana; i += 1) {
      dias.push(null);
    }

    for (let dia = 1; dia <= ultimoDiaMes; dia += 1) {
      const fecha = `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(
        2,
        "0"
      )}`;
      const fechaObj = new Date(anio, mes - 1, dia);
      const esDomingo = fechaObj.getDay() === 0;

      dias.push({
        dia,
        fecha,
        uso: diasPorFecha.get(fecha) || null,
        esDomingo,
      });
    }

    while (dias.length % 7 !== 0) {
      dias.push(null);
    }

    return dias;
  }, [diasPorFecha, mesActivo]);

  const diasTrabajadosMes = diasCalendario.filter((dia) => dia?.uso).length;
  const horasMes = diasCalendario.reduce(
    (total, dia) => total + Number(dia?.uso?.horas_totales || 0),
    0
  );
  const combustibleMes = diasCalendario.reduce(
    (total, dia) => total + Number(dia?.uso?.combustible_litros || 0),
    0
  );
  const diasConObservacionMes = diasCalendario.filter(
    (dia) => dia?.uso?.tiene_observacion
  ).length;
  const volverA = location.state?.backTo || `/obras/${idObra}?tab=estadistica`;
  const etiquetaVolver = location.state?.backLabel || "Volver a estadística";
  const estadoVolver = location.state?.backState || null;

  function seleccionarDia(dia) {
    if (!dia?.uso) return;

    setDiaSeleccionado((actual) =>
      actual?.fecha === dia.uso.fecha ? null : dia.uso
    );
  }

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando calendario...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page">
        <div className="form-error">{error}</div>
        <Link className="text-link" to={volverA} state={estadoVolver}>
          ← {etiquetaVolver}
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link className="text-link" to={volverA} state={estadoVolver}>
            ← {etiquetaVolver}
          </Link>
          <h2>{data?.maquinaria?.nombre}</h2>
          <p>
            {data?.maquinaria?.patente ? `${data.maquinaria.patente} · ` : ""}
            Calendario de uso en {data?.obra?.nombre}
          </p>
        </div>

        <span className={`badge badge-${data?.maquinaria?.estado}`}>
          {data?.maquinaria?.estado}
        </span>
      </div>

      {error && <div className="form-error">{error}</div>}

      <div className="stats-grid stats-grid-small">
        <div className="stat-card">
          <span>Días trabajados</span>
          <strong>{diasTrabajadosMes}</strong>
          <p>En el mes seleccionado</p>
        </div>
        <div className="stat-card">
          <span>Horas registradas</span>
          <strong>{formatearNumero(horasMes)} h</strong>
          <p>Uso acumulado de la maquinaria</p>
        </div>
        <div className="stat-card">
          <span>Combustible</span>
          <strong>{formatearNumero(combustibleMes)} L</strong>
          <p>Total cargado en el mes</p>
        </div>
      </div>

      <div className="table-card">
        <div className="table-header">
          <div>
            <h3>Información de la maquinaria</h3>
            <p>Detalles y observaciones</p>
          </div>
        </div>

        {data?.maquinaria?.observaciones ? (
          <div className="observation-box">
            <span>Observaciones</span>
            <p>{data.maquinaria.observaciones}</p>
          </div>
        ) : (
          <p className="muted-text">
            No hay observaciones registradas para esta maquinaria.
          </p>
        )}
      </div>

      <div className="calendar-layout">
        <section className="table-card calendar-panel">
          <div className="table-header">
            <h3>Calendario</h3>
            <label className="month-control">
              Mes
              <input
                type="month"
                value={mesActivo}
                onChange={(e) => {
                  setMesActivo(e.target.value);
                  setDiaSeleccionado(null);
                }}
              />
            </label>
          </div>

          <div className="calendar-legend">
            <span>
              <i className="legend-box legend-worked" /> Trabajó
            </span>
            <span>
              <i className="legend-dot" /> Observación de maquinaria
            </span>
            <span>
              <i className="legend-fuel-dot" /> Con combustible
            </span>
            <span>
              <i className="legend-box legend-empty" /> Sin uso
            </span>
          </div>

          <div className="calendar-grid">
            {["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((dia) => (
              <div className="calendar-weekday" key={dia}>
                {dia}
              </div>
            ))}

            {diasCalendario.map((dia, index) =>
              dia ? (
                <button
                  type="button"
                  key={dia.fecha}
                  className={`calendar-day ${dia.uso ? "worked" : "empty"} ${
                    diaSeleccionado?.fecha === dia.fecha ? "selected" : ""
                  } ${dia.esDomingo ? "sunday" : ""}`}
                  disabled={!dia.uso}
                  onClick={() => seleccionarDia(dia)}
                >
                  <span>{dia.dia}</span>
                  {dia.uso && <strong>{formatearNumero(dia.uso.horas_totales)} h</strong>}
                  {dia.uso?.tiene_observacion && <i className="calendar-note-dot" />}
                  {dia.uso?.combustible_litros &&
                    Number(dia.uso.combustible_litros) > 0 && (
                      <i className="calendar-fuel-dot" />
                    )}
                </button>
              ) : (
                <div className="calendar-day spacer" key={`empty-${index}`} />
              )
            )}
          </div>
        </section>

        <aside
          className={diaSeleccionado ? "calendar-detail-stack" : "table-card calendar-detail"}
        >
          {diaSeleccionado ? (
            <>
              <section className="table-card calendar-detail">
                <div className="table-header">
                  <div>
                    <h3>{formatearFechaVisible(diaSeleccionado.fecha)}</h3>
                    <p>{formatearNumero(diaSeleccionado.horas_totales)} horas totales</p>
                  </div>
                </div>

                <div className="daily-use-list">
                  {diaSeleccionado.usos.map((uso) => (
                    <div className="daily-use-item" key={uso.id_registro}>
                      <strong>{uso.tarea}</strong>
                      <p>
                        {uso.calle} · {uso.rol_en_registro} ·{" "}
                        {formatearNumero(uso.horas_trabajadas)} h
                        {uso.combustible_litros !== null
                          ? ` · ${formatearNumero(uso.combustible_litros)} L`
                          : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="table-card calendar-detail">
                <div className="table-header">
                  <div>
                    <h3>Observaciones</h3>
                    <p>Solo observaciones de maquinaria de este día.</p>
                  </div>
                </div>

                <div className="daily-use-list">
                  {diaSeleccionado.usos
                    .filter((uso) => uso.observacion)
                    .map((uso) => (
                      <div className="observation-box" key={uso.id_registro}>
                        <span>Observación de maquinaria</span>
                        <strong>
                          {uso.calle} · {uso.tarea}
                        </strong>
                        <p>{uso.observacion}</p>
                      </div>
                    ))}
                </div>

                {!diaSeleccionado.usos.some((uso) => uso.observacion) && (
                  <p className="muted-text">Sin observaciones de maquinaria este día.</p>
                )}
              </section>
            </>
          ) : (
            <div className="empty-detail">
              <h3>Observaciones de la maquinaria</h3>
              {data?.maquinaria?.observaciones ? (
                <div className="observation-box">
                  <p>{data.maquinaria.observaciones}</p>
                </div>
              ) : (
                <p>No hay observaciones registradas para esta maquinaria.</p>
              )}

              <div className="machine-info-section">
                <h3>Calles trabajadas</h3>
                {data?.resumen_calles?.length > 0 ? (
                  <div className="daily-use-list">
                    {data.resumen_calles.map((calle) => (
                      <div className="daily-use-item" key={calle.id_calle}>
                        <strong>{calle.calle}</strong>
                        <p>
                          {formatearNumero(calle.horas_totales)} h
                          {Number(calle.combustible_litros || 0) > 0
                            ? ` · ${formatearNumero(calle.combustible_litros)} L`
                            : ""}
                          {" · "}
                          {calle.registros} registro(s)
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p>No hay calles con uso registrado.</p>
                )}
              </div>

              <div className="machine-info-section">
                <h3>Observaciones de maquinaria</h3>
                {data?.observaciones_uso?.length > 0 ? (
                  <div className="daily-use-list">
                    {data.observaciones_uso.map((observacion) => (
                      <div
                        className="daily-use-item"
                        key={`${observacion.id_registro}-${observacion.fecha}`}
                      >
                        <strong>{formatearFechaVisible(observacion.fecha)}</strong>
                        <p>
                          {observacion.calle} · {observacion.tarea}
                        </p>
                        <div className="observation-box">
                          <p>{observacion.observacion}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p>No hay observaciones de maquinaria registradas.</p>
                )}
              </div>

              <h3 style={{ marginTop: "1.25rem" }}>Estadísticas del mes</h3>
              <div className="summary-strip mini">
                <div>
                  <span>Combustible total</span>
                  <strong>{formatearNumero(combustibleMes)} L</strong>
                </div>
                <div>
                  <span>Días con observación</span>
                  <strong>{diasConObservacionMes}</strong>
                </div>
              </div>

              <p className="muted-text" style={{ marginTop: "1rem" }}>
                Selecciona un día trabajado (en verde) para ver los detalles.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
