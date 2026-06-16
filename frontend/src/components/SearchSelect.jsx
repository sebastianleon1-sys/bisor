import { useEffect, useMemo, useRef, useState } from "react";

export default function SearchSelect({
  label,
  value,
  onChange,
  options,
  getOptionValue,
  getOptionLabel,
  placeholder = "Buscar...",
  required = false,
}) {
  const wrapperRef = useRef(null);
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState(false);

  const selectedOption = useMemo(() => {
    return options.find((option) => String(getOptionValue(option)) === String(value));
  }, [options, value, getOptionValue]);

  const selectedLabel = selectedOption ? getOptionLabel(selectedOption) : "";

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setAbierto(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const opcionesFiltradas = useMemo(() => {
    const texto = busqueda.toLowerCase().trim();

    if (!texto) return options;

    return options.filter((option) =>
      getOptionLabel(option).toLowerCase().includes(texto)
    );
  }, [busqueda, options, getOptionLabel]);

  return (
    <label className="search-select-label" ref={wrapperRef}>
      {label}

      <div className="search-select">
        <input
          value={abierto ? busqueda : selectedLabel}
          placeholder={placeholder}
          required={required && !value}
          onFocus={() => {
            setBusqueda(selectedLabel);
            setAbierto(true);
          }}
          onChange={(e) => {
            setBusqueda(e.target.value);
            setAbierto(true);
            onChange("");
          }}
        />

        <button
          type="button"
          className="search-select-toggle"
          onClick={() => {
            if (!abierto) {
              setBusqueda(selectedLabel);
            }

            setAbierto((prev) => !prev);
          }}
        >
          ▾
        </button>

        {abierto && (
          <div className="search-select-dropdown">
            {opcionesFiltradas.length > 0 ? (
              opcionesFiltradas.map((option) => {
                const optionValue = getOptionValue(option);
                const optionLabel = getOptionLabel(option);

                return (
                  <button
                    key={optionValue}
                    type="button"
                    className={
                      String(value) === String(optionValue)
                        ? "search-select-option selected"
                        : "search-select-option"
                    }
                    onClick={() => {
                      onChange(optionValue);
                      setBusqueda(optionLabel);
                      setAbierto(false);
                    }}
                  >
                    {optionLabel}
                  </button>
                );
              })
            ) : (
              <div className="search-select-empty">Sin resultados</div>
            )}
          </div>
        )}
      </div>
    </label>
  );
}
