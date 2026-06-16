import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { esCarchecker } from "../utils/permisos";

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

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [rut, setRut] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();

    setError("");
    setCargando(true);

    try {
      const usuario = await login({ rut, password });
      navigate(esCarchecker(usuario) ? "/carchecker" : "/dashboard");
    } catch (error) {
      setError(
        error.response?.data?.message || "No se pudo iniciar sesión. Revisa tus datos."
      );
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <h1>Sistema de Obras</h1>
          <p>Ingresa con tu RUT y contraseña</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <label>
            RUT
            <input
              value={rut}
              onChange={(e) => setRut(formatearRut(e.target.value))}
              placeholder="11.111.111-1"
              autoComplete="username"
              inputMode="text"
              maxLength={12}
            />
          </label>

          <label>
            Contraseña
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </label>

          {error && <div className="form-error">{error}</div>}

          <button disabled={cargando}>{cargando ? "Ingresando..." : "Ingresar"}</button>
        </form>
      </div>
    </div>
  );
}
