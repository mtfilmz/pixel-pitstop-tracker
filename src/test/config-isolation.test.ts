import { beforeEach, describe, expect, it } from "vitest";
import { getConfig, saveConfig, setConfigUser, negocioPorDefecto } from "@/lib/config";

describe("aislamiento de configuración por usuario", () => {
  beforeEach(() => {
    localStorage.clear();
    setConfigUser(null);
  });

  it("mantiene datos del negocio independientes entre cuentas distintas", () => {
    setConfigUser("user-a");
    const configA = getConfig();
    expect(configA.negocio).toEqual({
      nombre: "",
      direccion: "",
      telefono: "",
      web: "",
      correo: "",
      notaFactura: "",
    });
    saveConfig({ ...configA, negocio: { ...configA.negocio, nombre: "Taller Alfa" } });
    expect(getConfig().negocio.nombre).toBe("Taller Alfa");

    setConfigUser("user-b");
    expect(getConfig().negocio).toEqual(negocioPorDefecto);
    expect(getConfig().negocio.nombre).toBe("");
    const configB = getConfig();
    saveConfig({ ...configB, negocio: { ...configB.negocio, nombre: "Taller Beta" } });
    expect(getConfig().negocio.nombre).toBe("Taller Beta");

    setConfigUser("user-a");
    expect(getConfig().negocio.nombre).toBe("Taller Alfa");
  });

  it("no expone configuración guardada cuando no hay sesión activa", () => {
    setConfigUser("user-a");
    const configA = getConfig();
    saveConfig({ ...configA, negocio: { ...configA.negocio, nombre: "Privado" } });

    setConfigUser(null);
    expect(getConfig().negocio.nombre).toBe("");
  });
});