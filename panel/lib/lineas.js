// Las tres lineas de negocio de Ingeref. Cada lead tiene una (la pone el agente con su
// marca [[LINEA:...]] y el equipo la puede corregir). B2B = hvac y co2, B2C = hogar.
export const LINEAS = ['hvac', 'co2', 'hogar'];

export const LINEA_LABEL = {
  hvac: 'Climatización',
  co2: 'Refrigeración CO2',
  hogar: 'Instalación hogar',
};

export const esLinea = (l) => LINEAS.includes(l);
