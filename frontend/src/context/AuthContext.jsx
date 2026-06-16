import { useState } from "react";
import api from "../api/api";
import { AuthContext } from "./authContextValue";

function leerSesionGuardada() {
  const savedToken = localStorage.getItem("token");
  const savedUsuario = localStorage.getItem("usuario");

  if (!savedToken || !savedUsuario) {
    return {
      token: null,
      usuario: null,
    };
  }

  try {
    return {
      token: savedToken,
      usuario: JSON.parse(savedUsuario),
    };
  } catch {
    localStorage.removeItem("token");
    localStorage.removeItem("usuario");

    return {
      token: null,
      usuario: null,
    };
  }
}

export function AuthProvider({ children }) {
  const [sesion, setSesion] = useState(leerSesionGuardada);

  async function login({ rut, password }) {
    const response = await api.post("/auth/login", {
      rut,
      password,
    });

    const { token, usuario } = response.data;

    localStorage.setItem("token", token);
    localStorage.setItem("usuario", JSON.stringify(usuario));

    setSesion({ token, usuario });

    return usuario;
  }

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("usuario");

    setSesion({ token: null, usuario: null });
  }

  return (
    <AuthContext.Provider
      value={{
        usuario: sesion.usuario,
        token: sesion.token,
        login,
        logout,
        cargandoAuth: false,
        autenticado: Boolean(sesion.token && sesion.usuario),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
