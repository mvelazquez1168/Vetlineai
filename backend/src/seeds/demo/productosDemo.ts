// =====================================================================
// EL CATÁLOGO DE PRODUCTOS DE LA CLÍNICA DE DEMOSTRACIÓN
//
// Ciento veintitantos productos de los que maneja de verdad una clínica
// de pequeñas especies en Costa Rica, con su código CABYS, su costo, su
// precio y su existencia.
//
// ---------------------------------------------------------------------
// EL CABYS NO SE INVENTA
// ---------------------------------------------------------------------
//
// Cada producto trae un código CABYS de trece dígitos que TIENE que
// estar en `fact_cat_cabys`, el catálogo oficial cargado en la base. El
// seed lo busca; si no está, el producto no se carga y se reporta. La
// tarifa de IVA sale de la misma fila del catálogo, nunca de acá: en un
// sistema que le factura a Hacienda, un IVA escrito a mano es una multa
// esperando fecha.
//
// Los códigos usados son los que el catálogo oficial tiene para estas
// familias:
//
//   3564012000000  Vacunas, de uso veterinario
//   3564009000000  Suero, de uso veterinario
//   3564008000000  Parasiticidas externos e internos, de uso veterinario
//   3564002000000  Antibióticos sulfanados, de uso veterinario
//   3564099000000  Medicamentos, de uso veterinario, n.c.p.
//   3564001000000  Anestésicos, de uso veterinario
//   3564010000000  Suplementos alimenticios, de uso veterinario
//   2331100000200  Comida para perros y gatos, venta al por menor
//   2331100000100  Comida preparada para perros y gatos, envasada
//   3532307000200  Champú para animales
//   3466100990400  Collar para animales con insecticida
//   4815001010100  Jeringas descartables, para uso veterinario
//   4815002040100  Agujas tubulares y de sutura, para uso veterinario
//   2686000009900  Gasa n.c.p.
//   2921001000000  Talabartería para animales (collares, correas, bozales)
//   2921099000000  Prendas y accesorios de vestir para mascotas
//   3852002000000  Juguetes que representan animales
//
// ---------------------------------------------------------------------
// LAS ESCENAS
// ---------------------------------------------------------------------
//
// Un inventario donde todo está bien no demuestra nada: las pantallas de
// alertas salen vacías y parecen rotas. Algunos productos quedan bajo el
// mínimo, algunos lotes vencen dentro de treinta días y uno ya venció.
// Está puesto a mano, producto por producto, para poder señalar cuál es
// cuál durante la demostración.
// =====================================================================

export type Escena = "bajo_minimo" | "vence_30" | "vencido";

export interface ProductoDemo {
  nombre: string;
  familia: string;
  cabys: string;
  /** Costo de compra por unidad base, en colones. */
  costo: number;
  /** Precio de venta por unidad base, en colones. */
  precio: number;
  minimo: number;
  existencia: number;
  tipoClinico?: "vacuna" | "antiparasitario" | "medicamento" | "insumo" | "otro";
  receta?: boolean;
  frio?: boolean;
  escena?: Escena;
  /** Nombre de la sustancia en `ctl_sustancias`, si es controlado. */
  controlado?: string;
}

const VAC = "3564012000000";
const SUERO = "3564009000000";
const PAR = "3564008000000";
const ATB = "3564002000000";
const MED = "3564099000000";
const ANE = "3564001000000";
const SUP = "3564010000000";
const SECO = "2331100000200";
const HUMEDO = "2331100000100";
const CHAMPU = "3532307000200";
const COLLAR_INS = "3466100990400";
const JERINGA = "4815001010100";
const AGUJA = "4815002040100";
const GASA = "2686000009900";
const TALAB = "2921001000000";
const ROPA = "2921099000000";
const JUGUETE = "3852002000000";

export const PRODUCTOS: ProductoDemo[] = [
  // --- Vacunas -------------------------------------------------------
  { nombre: "Vacuna Quintuple Canina (DHPPi+L)", familia: "Vacunas", cabys: VAC, costo: 4200, precio: 9500, minimo: 10, existencia: 36, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Sextuple Canina (DHPPi+L2)", familia: "Vacunas", cabys: VAC, costo: 4800, precio: 11000, minimo: 10, existencia: 24, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Octuple Canina", familia: "Vacunas", cabys: VAC, costo: 5600, precio: 12500, minimo: 8, existencia: 18, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Antirrabica Canina/Felina", familia: "Vacunas", cabys: VAC, costo: 2300, precio: 6500, minimo: 20, existencia: 72, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Triple Felina (FVRCP)", familia: "Vacunas", cabys: VAC, costo: 4600, precio: 10500, minimo: 10, existencia: 28, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Leucemia Felina (FeLV)", familia: "Vacunas", cabys: VAC, costo: 6900, precio: 15000, minimo: 6, existencia: 4, tipoClinico: "vacuna", receta: true, frio: true, escena: "bajo_minimo" },
  { nombre: "Vacuna Bordetella (tos de las perreras)", familia: "Vacunas", cabys: VAC, costo: 4100, precio: 9800, minimo: 8, existencia: 15, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Giardia Canina", familia: "Vacunas", cabys: VAC, costo: 5200, precio: 12000, minimo: 5, existencia: 9, tipoClinico: "vacuna", receta: true, frio: true, escena: "vence_30" },
  { nombre: "Vacuna Leptospirosis Canina", familia: "Vacunas", cabys: VAC, costo: 3400, precio: 8200, minimo: 8, existencia: 21, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Parvovirus Monovalente", familia: "Vacunas", cabys: VAC, costo: 3100, precio: 7600, minimo: 6, existencia: 12, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Coronavirus Canino", familia: "Vacunas", cabys: VAC, costo: 3600, precio: 8600, minimo: 5, existencia: 10, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Vacuna Rinotraqueitis Felina", familia: "Vacunas", cabys: VAC, costo: 4400, precio: 10200, minimo: 6, existencia: 3, tipoClinico: "vacuna", receta: true, frio: true, escena: "bajo_minimo" },
  { nombre: "Vacuna Moquillo Monovalente", familia: "Vacunas", cabys: VAC, costo: 3300, precio: 8000, minimo: 5, existencia: 11, tipoClinico: "vacuna", receta: true, frio: true },
  { nombre: "Suero Antiofidico Veterinario", familia: "Vacunas", cabys: SUERO, costo: 28000, precio: 52000, minimo: 2, existencia: 3, tipoClinico: "medicamento", receta: true, frio: true },

  // --- Antiparasitarios ----------------------------------------------
  { nombre: "Antipulgas spot-on perro 2-10 kg", familia: "Antiparasitarios", cabys: PAR, costo: 4300, precio: 9900, minimo: 12, existencia: 44, tipoClinico: "antiparasitario" },
  { nombre: "Antipulgas spot-on perro 10-25 kg", familia: "Antiparasitarios", cabys: PAR, costo: 5100, precio: 11500, minimo: 12, existencia: 38, tipoClinico: "antiparasitario" },
  { nombre: "Antipulgas spot-on perro 25-40 kg", familia: "Antiparasitarios", cabys: PAR, costo: 6200, precio: 13800, minimo: 10, existencia: 6, tipoClinico: "antiparasitario", escena: "bajo_minimo" },
  { nombre: "Antipulgas spot-on gato", familia: "Antiparasitarios", cabys: PAR, costo: 4600, precio: 10500, minimo: 12, existencia: 33, tipoClinico: "antiparasitario" },
  { nombre: "Masticable antipulgas 2-4.5 kg", familia: "Antiparasitarios", cabys: PAR, costo: 8900, precio: 18500, minimo: 8, existencia: 20, tipoClinico: "antiparasitario", receta: true },
  { nombre: "Masticable antipulgas 4.5-10 kg", familia: "Antiparasitarios", cabys: PAR, costo: 9800, precio: 20500, minimo: 8, existencia: 26, tipoClinico: "antiparasitario", receta: true },
  { nombre: "Masticable antipulgas 10-25 kg", familia: "Antiparasitarios", cabys: PAR, costo: 11200, precio: 23500, minimo: 8, existencia: 19, tipoClinico: "antiparasitario", receta: true },
  { nombre: "Masticable antipulgas 25-50 kg", familia: "Antiparasitarios", cabys: PAR, costo: 12800, precio: 26500, minimo: 6, existencia: 11, tipoClinico: "antiparasitario", receta: true },
  { nombre: "Collar antipulgas y garrapatas perro grande", familia: "Antiparasitarios", cabys: COLLAR_INS, costo: 13500, precio: 28000, minimo: 6, existencia: 14, tipoClinico: "antiparasitario" },
  { nombre: "Collar antipulgas y garrapatas gato", familia: "Antiparasitarios", cabys: COLLAR_INS, costo: 11200, precio: 23500, minimo: 6, existencia: 12, tipoClinico: "antiparasitario" },
  { nombre: "Desparasitante interno perro 10 kg (tableta)", familia: "Antiparasitarios", cabys: PAR, costo: 1100, precio: 3200, minimo: 30, existencia: 120, tipoClinico: "antiparasitario" },
  { nombre: "Desparasitante interno perro 20 kg (tableta)", familia: "Antiparasitarios", cabys: PAR, costo: 1600, precio: 4200, minimo: 30, existencia: 96, tipoClinico: "antiparasitario" },
  { nombre: "Desparasitante interno gato (tableta)", familia: "Antiparasitarios", cabys: PAR, costo: 1300, precio: 3600, minimo: 25, existencia: 74, tipoClinico: "antiparasitario" },
  { nombre: "Desparasitante cachorro (suspension 10 ml)", familia: "Antiparasitarios", cabys: PAR, costo: 2400, precio: 6200, minimo: 15, existencia: 41, tipoClinico: "antiparasitario" },
  { nombre: "Ivermectina 1% inyectable 50 ml", familia: "Antiparasitarios", cabys: PAR, costo: 6800, precio: 15000, minimo: 4, existencia: 7, tipoClinico: "antiparasitario", receta: true },
  { nombre: "Shampoo antipulgas 250 ml", familia: "Antiparasitarios", cabys: CHAMPU, costo: 3200, precio: 7800, minimo: 10, existencia: 28, tipoClinico: "antiparasitario" },
  { nombre: "Spray antipulgas ambiental 500 ml", familia: "Antiparasitarios", cabys: PAR, costo: 4900, precio: 11000, minimo: 8, existencia: 16, tipoClinico: "antiparasitario" },
  { nombre: "Preventivo dirofilariasis masticable", familia: "Antiparasitarios", cabys: PAR, costo: 7400, precio: 16500, minimo: 10, existencia: 22, tipoClinico: "antiparasitario", receta: true },

  // --- Antibióticos y antiinflamatorios -------------------------------
  { nombre: "Amoxicilina + clavulanico 250 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 420, precio: 1200, minimo: 100, existencia: 380, tipoClinico: "medicamento", receta: true },
  { nombre: "Amoxicilina + clavulanico 500 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 620, precio: 1700, minimo: 80, existencia: 240, tipoClinico: "medicamento", receta: true },
  { nombre: "Amoxicilina LA inyectable 50 ml", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 8200, precio: 17500, minimo: 4, existencia: 9, tipoClinico: "medicamento", receta: true },
  { nombre: "Enrofloxacina 50 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 380, precio: 1100, minimo: 100, existencia: 310, tipoClinico: "medicamento", receta: true },
  { nombre: "Enrofloxacina 150 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 760, precio: 2000, minimo: 60, existencia: 150, tipoClinico: "medicamento", receta: true },
  { nombre: "Enrofloxacina 10% inyectable 50 ml", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 7600, precio: 16000, minimo: 4, existencia: 2, tipoClinico: "medicamento", receta: true, escena: "bajo_minimo" },
  { nombre: "Cefalexina 300 mg (capsula)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 510, precio: 1400, minimo: 80, existencia: 260, tipoClinico: "medicamento", receta: true },
  { nombre: "Doxiciclina 100 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 440, precio: 1250, minimo: 80, existencia: 198, tipoClinico: "medicamento", receta: true },
  { nombre: "Metronidazol 250 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 290, precio: 850, minimo: 100, existencia: 340, tipoClinico: "medicamento", receta: true },
  { nombre: "Trimetoprim-sulfa 480 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 260, precio: 780, minimo: 80, existencia: 210, tipoClinico: "medicamento", receta: true },
  { nombre: "Penicilina G procainica inyectable 100 ml", familia: "Antibioticos y antiinflamatorios", cabys: ATB, costo: 9400, precio: 19500, minimo: 3, existencia: 5, tipoClinico: "medicamento", receta: true, frio: true },
  { nombre: "Meloxicam 1 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 350, precio: 1000, minimo: 100, existencia: 290, tipoClinico: "medicamento", receta: true },
  { nombre: "Meloxicam 2 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 520, precio: 1500, minimo: 80, existencia: 175, tipoClinico: "medicamento", receta: true },
  { nombre: "Meloxicam 0.5% inyectable 20 ml", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 11500, precio: 24000, minimo: 3, existencia: 6, tipoClinico: "medicamento", receta: true },
  { nombre: "Carprofeno 75 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 680, precio: 1900, minimo: 60, existencia: 140, tipoClinico: "medicamento", receta: true },
  { nombre: "Firocoxib 57 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 1250, precio: 3200, minimo: 40, existencia: 88, tipoClinico: "medicamento", receta: true },
  { nombre: "Prednisolona 5 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 180, precio: 600, minimo: 120, existencia: 420, tipoClinico: "medicamento", receta: true },
  { nombre: "Dexametasona inyectable 20 ml", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 4200, precio: 9500, minimo: 5, existencia: 11, tipoClinico: "medicamento", receta: true },
  { nombre: "Maropitant 16 mg (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 2100, precio: 5200, minimo: 30, existencia: 64, tipoClinico: "medicamento", receta: true },
  { nombre: "Omeprazol 10 mg (capsula)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 210, precio: 700, minimo: 80, existencia: 230, tipoClinico: "medicamento", receta: true },
  { nombre: "Gabapentina 100 mg (capsula)", familia: "Antibioticos y antiinflamatorios", cabys: MED, costo: 340, precio: 980, minimo: 60, existencia: 150, tipoClinico: "medicamento", receta: true },
  { nombre: "Condroprotector masticable (tableta)", familia: "Antibioticos y antiinflamatorios", cabys: SUP, costo: 560, precio: 1600, minimo: 50, existencia: 130, tipoClinico: "otro" },

  // --- Controlados ----------------------------------------------------
  { nombre: "Ketamina 50 mg/ml vial 10 ml", familia: "Controlados", cabys: ANE, costo: 14500, precio: 32000, minimo: 3, existencia: 6, tipoClinico: "medicamento", receta: true, controlado: "Ketamina" },
  { nombre: "Midazolam 5 mg/ml ampolla 3 ml", familia: "Controlados", cabys: ANE, costo: 3800, precio: 9000, minimo: 6, existencia: 14, tipoClinico: "medicamento", receta: true, controlado: "Midazolam" },
  { nombre: "Tramadol 50 mg/ml ampolla 2 ml", familia: "Controlados", cabys: MED, costo: 2600, precio: 6500, minimo: 8, existencia: 18, tipoClinico: "medicamento", receta: true, controlado: "Tramadol" },
  { nombre: "Fenobarbital 100 mg (tableta)", familia: "Controlados", cabys: MED, costo: 520, precio: 1500, minimo: 20, existencia: 45, tipoClinico: "medicamento", receta: true, controlado: "Fenobarbital" },

  // --- Alimentos ------------------------------------------------------
  { nombre: "Alimento seco perro adulto razas pequenas 3 kg", familia: "Alimentos", cabys: SECO, costo: 9800, precio: 19500, minimo: 8, existencia: 26 },
  { nombre: "Alimento seco perro adulto razas pequenas 7.5 kg", familia: "Alimentos", cabys: SECO, costo: 21000, precio: 39500, minimo: 6, existencia: 14 },
  { nombre: "Alimento seco perro adulto razas grandes 15 kg", familia: "Alimentos", cabys: SECO, costo: 34000, precio: 61000, minimo: 6, existencia: 11 },
  { nombre: "Alimento seco cachorro razas pequenas 3 kg", familia: "Alimentos", cabys: SECO, costo: 10400, precio: 20500, minimo: 8, existencia: 22 },
  { nombre: "Alimento seco cachorro razas grandes 15 kg", familia: "Alimentos", cabys: SECO, costo: 36000, precio: 64000, minimo: 5, existencia: 3, escena: "bajo_minimo" },
  { nombre: "Alimento seco perro senior 7.5 kg", familia: "Alimentos", cabys: SECO, costo: 23500, precio: 43000, minimo: 5, existencia: 9 },
  { nombre: "Alimento seco gato adulto 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 7200, precio: 14500, minimo: 10, existencia: 34 },
  { nombre: "Alimento seco gato adulto 7.5 kg", familia: "Alimentos", cabys: SECO, costo: 27000, precio: 49000, minimo: 5, existencia: 12 },
  { nombre: "Alimento seco gatito 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 7600, precio: 15200, minimo: 8, existencia: 19 },
  { nombre: "Alimento seco gato esterilizado 3 kg", familia: "Alimentos", cabys: SECO, costo: 14500, precio: 27500, minimo: 6, existencia: 15 },
  { nombre: "Prescripcion renal perro 3 kg", familia: "Alimentos", cabys: SECO, costo: 19800, precio: 37000, minimo: 4, existencia: 8, receta: true },
  { nombre: "Prescripcion renal gato 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 16500, precio: 31000, minimo: 4, existencia: 7, receta: true },
  { nombre: "Prescripcion gastrointestinal perro 3 kg", familia: "Alimentos", cabys: SECO, costo: 18900, precio: 35500, minimo: 4, existencia: 9, receta: true },
  { nombre: "Prescripcion gastrointestinal gato 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 15800, precio: 30000, minimo: 4, existencia: 6, receta: true },
  { nombre: "Prescripcion urinario gato 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 16200, precio: 30500, minimo: 4, existencia: 2, receta: true, escena: "bajo_minimo" },
  { nombre: "Prescripcion hipoalergenico perro 3 kg", familia: "Alimentos", cabys: SECO, costo: 22500, precio: 41000, minimo: 3, existencia: 5, receta: true },
  { nombre: "Prescripcion control de peso perro 3 kg", familia: "Alimentos", cabys: SECO, costo: 18200, precio: 34500, minimo: 3, existencia: 6, receta: true },
  { nombre: "Prescripcion hepatico perro 1.5 kg", familia: "Alimentos", cabys: SECO, costo: 17400, precio: 33000, minimo: 3, existencia: 4, receta: true },
  { nombre: "Lata perro adulto pollo 370 g", familia: "Alimentos", cabys: HUMEDO, costo: 1450, precio: 3200, minimo: 24, existencia: 96 },
  { nombre: "Lata perro adulto carne 370 g", familia: "Alimentos", cabys: HUMEDO, costo: 1450, precio: 3200, minimo: 24, existencia: 84 },
  { nombre: "Lata gato adulto atun 156 g", familia: "Alimentos", cabys: HUMEDO, costo: 1150, precio: 2600, minimo: 24, existencia: 110 },
  { nombre: "Sobre gato adulto salmon 85 g", familia: "Alimentos", cabys: HUMEDO, costo: 780, precio: 1900, minimo: 30, existencia: 140 },
  { nombre: "Lata prescripcion recuperacion 195 g", familia: "Alimentos", cabys: HUMEDO, costo: 2600, precio: 5400, minimo: 12, existencia: 30, receta: true },
  { nombre: "Leche maternizada cachorro 300 g", familia: "Alimentos", cabys: SUP, costo: 6800, precio: 14000, minimo: 6, existencia: 13, escena: "vence_30" },

  // --- Higiene ---------------------------------------------------------
  { nombre: "Shampoo hipoalergenico 250 ml", familia: "Higiene", cabys: CHAMPU, costo: 2900, precio: 7200, minimo: 10, existencia: 31 },
  { nombre: "Shampoo pelo blanco 250 ml", familia: "Higiene", cabys: CHAMPU, costo: 3100, precio: 7600, minimo: 10, existencia: 24 },
  { nombre: "Shampoo medicado clorhexidina 250 ml", familia: "Higiene", cabys: CHAMPU, costo: 4600, precio: 10500, minimo: 8, existencia: 17, receta: true },
  { nombre: "Shampoo seco en espuma 200 ml", familia: "Higiene", cabys: CHAMPU, costo: 3400, precio: 8200, minimo: 8, existencia: 14 },
  { nombre: "Acondicionador desenredante 250 ml", familia: "Higiene", cabys: CHAMPU, costo: 3000, precio: 7400, minimo: 8, existencia: 19 },
  { nombre: "Limpiador de oidos 120 ml", familia: "Higiene", cabys: MED, costo: 3300, precio: 8000, minimo: 10, existencia: 26 },
  { nombre: "Solucion oftalmica de limpieza 60 ml", familia: "Higiene", cabys: MED, costo: 2800, precio: 6900, minimo: 8, existencia: 21 },
  { nombre: "Pasta dental enzimatica 70 g", familia: "Higiene", cabys: MED, costo: 3900, precio: 9200, minimo: 6, existencia: 12 },
  { nombre: "Cepillo dental para mascotas", familia: "Higiene", cabys: ROPA, costo: 900, precio: 2500, minimo: 10, existencia: 28 },
  { nombre: "Toallitas humedas para mascotas x100", familia: "Higiene", cabys: ROPA, costo: 2200, precio: 5500, minimo: 12, existencia: 36 },
  { nombre: "Arena aglutinante para gato 10 kg", familia: "Higiene", cabys: ROPA, costo: 5400, precio: 11500, minimo: 10, existencia: 27 },
  { nombre: "Arena de silice para gato 3.8 l", familia: "Higiene", cabys: ROPA, costo: 6200, precio: 13000, minimo: 8, existencia: 5, escena: "bajo_minimo" },
  { nombre: "Panales desechables para perro M x12", familia: "Higiene", cabys: ROPA, costo: 3600, precio: 8500, minimo: 8, existencia: 16 },
  { nombre: "Neutralizador de olores 500 ml", familia: "Higiene", cabys: ROPA, costo: 2700, precio: 6500, minimo: 8, existencia: 22 },

  // --- Accesorios -------------------------------------------------------
  { nombre: "Collar nylon ajustable S", familia: "Accesorios", cabys: TALAB, costo: 1800, precio: 4500, minimo: 10, existencia: 24 },
  { nombre: "Collar nylon ajustable M", familia: "Accesorios", cabys: TALAB, costo: 2100, precio: 5200, minimo: 10, existencia: 21 },
  { nombre: "Collar nylon ajustable L", familia: "Accesorios", cabys: TALAB, costo: 2500, precio: 6000, minimo: 10, existencia: 18 },
  { nombre: "Correa retractil 5 m", familia: "Accesorios", cabys: TALAB, costo: 6400, precio: 14000, minimo: 6, existencia: 11 },
  { nombre: "Arnes acolchado M", familia: "Accesorios", cabys: TALAB, costo: 5200, precio: 11800, minimo: 6, existencia: 14 },
  { nombre: "Arnes acolchado L", familia: "Accesorios", cabys: TALAB, costo: 6100, precio: 13500, minimo: 6, existencia: 9 },
  { nombre: "Bozal de canasta M", familia: "Accesorios", cabys: TALAB, costo: 4300, precio: 9800, minimo: 4, existencia: 7 },
  { nombre: "Collar isabelino 15 cm", familia: "Accesorios", cabys: ROPA, costo: 1900, precio: 4800, minimo: 8, existencia: 20 },
  { nombre: "Collar isabelino 20 cm", familia: "Accesorios", cabys: ROPA, costo: 2300, precio: 5600, minimo: 8, existencia: 17 },
  { nombre: "Collar isabelino 25 cm", familia: "Accesorios", cabys: ROPA, costo: 2700, precio: 6400, minimo: 6, existencia: 3, escena: "bajo_minimo" },
  { nombre: "Transportadora rigida S", familia: "Accesorios", cabys: ROPA, costo: 12500, precio: 26000, minimo: 3, existencia: 6 },
  { nombre: "Transportadora rigida M", familia: "Accesorios", cabys: ROPA, costo: 16800, precio: 34000, minimo: 3, existencia: 4 },
  { nombre: "Comedero doble de acero inoxidable", familia: "Accesorios", cabys: ROPA, costo: 4100, precio: 9500, minimo: 6, existencia: 13 },
  { nombre: "Bebedero automatico 2 l", familia: "Accesorios", cabys: ROPA, costo: 7900, precio: 17000, minimo: 4, existencia: 8 },
  { nombre: "Juguete mordedor de caucho M", familia: "Accesorios", cabys: JUGUETE, costo: 2400, precio: 6000, minimo: 10, existencia: 26 },
  { nombre: "Rascador para gato 60 cm", familia: "Accesorios", cabys: JUGUETE, costo: 11200, precio: 24000, minimo: 3, existencia: 5 },

  // --- Material médico de consumo ---------------------------------------
  { nombre: "Jeringa 1 ml con aguja", familia: "Material medico", cabys: JERINGA, costo: 70, precio: 250, minimo: 200, existencia: 940, tipoClinico: "insumo" },
  { nombre: "Jeringa 3 ml con aguja", familia: "Material medico", cabys: JERINGA, costo: 85, precio: 300, minimo: 200, existencia: 820, tipoClinico: "insumo" },
  { nombre: "Jeringa 5 ml con aguja", familia: "Material medico", cabys: JERINGA, costo: 95, precio: 330, minimo: 150, existencia: 610, tipoClinico: "insumo" },
  { nombre: "Jeringa 10 ml con aguja", familia: "Material medico", cabys: JERINGA, costo: 130, precio: 420, minimo: 120, existencia: 90, tipoClinico: "insumo", escena: "bajo_minimo" },
  { nombre: "Aguja hipodermica 21G x100", familia: "Material medico", cabys: AGUJA, costo: 2800, precio: 6500, minimo: 10, existencia: 24, tipoClinico: "insumo" },
  { nombre: "Aguja hipodermica 23G x100", familia: "Material medico", cabys: AGUJA, costo: 2800, precio: 6500, minimo: 10, existencia: 19, tipoClinico: "insumo" },
  { nombre: "Cateter intravenoso 22G", familia: "Material medico", cabys: AGUJA, costo: 480, precio: 1400, minimo: 60, existencia: 170, tipoClinico: "insumo" },
  { nombre: "Cateter intravenoso 24G", familia: "Material medico", cabys: AGUJA, costo: 520, precio: 1500, minimo: 60, existencia: 145, tipoClinico: "insumo" },
  { nombre: "Equipo de venoclisis", familia: "Material medico", cabys: AGUJA, costo: 950, precio: 2600, minimo: 40, existencia: 110, tipoClinico: "insumo" },
  { nombre: "Sutura absorbible 3-0", familia: "Material medico", cabys: AGUJA, costo: 2300, precio: 5800, minimo: 20, existencia: 52, tipoClinico: "insumo" },
  { nombre: "Sutura no absorbible 2-0", familia: "Material medico", cabys: AGUJA, costo: 2100, precio: 5400, minimo: 20, existencia: 47, tipoClinico: "insumo" },
  { nombre: "Gasa esteril 10x10 cm x10", familia: "Material medico", cabys: GASA, costo: 650, precio: 1900, minimo: 50, existencia: 165, tipoClinico: "insumo" },
  { nombre: "Venda elastica 10 cm", familia: "Material medico", cabys: GASA, costo: 780, precio: 2200, minimo: 40, existencia: 120, tipoClinico: "insumo" },
  { nombre: "Venda de algodon 15 cm", familia: "Material medico", cabys: GASA, costo: 690, precio: 2000, minimo: 40, existencia: 98, tipoClinico: "insumo" },
  { nombre: "Guantes de examen talla M x100", familia: "Material medico", cabys: GASA, costo: 5400, precio: 12000, minimo: 8, existencia: 17, tipoClinico: "insumo" },
  { nombre: "Guantes quirurgicos esteriles 7.5", familia: "Material medico", cabys: GASA, costo: 1100, precio: 2900, minimo: 30, existencia: 72, tipoClinico: "insumo" },
  { nombre: "Solucion salina 0.9% 500 ml", familia: "Material medico", cabys: MED, costo: 1400, precio: 3600, minimo: 30, existencia: 84, tipoClinico: "insumo" },
  { nombre: "Lactato de Ringer 500 ml", familia: "Material medico", cabys: MED, costo: 1600, precio: 4000, minimo: 30, existencia: 66, tipoClinico: "insumo" },
  { nombre: "Clorhexidina jabonosa 1 l", familia: "Material medico", cabys: MED, costo: 5200, precio: 11500, minimo: 6, existencia: 10, tipoClinico: "insumo" },
  { nombre: "Alcohol 70% 1 l", familia: "Material medico", cabys: MED, costo: 1800, precio: 4500, minimo: 12, existencia: 28, tipoClinico: "insumo" },
  { nombre: "Tira reactiva de orina x100", familia: "Material medico", cabys: MED, costo: 9800, precio: 21000, minimo: 3, existencia: 4, tipoClinico: "insumo", escena: "vence_30" },
  { nombre: "Test rapido parvovirus/coronavirus", familia: "Material medico", cabys: MED, costo: 3400, precio: 8500, minimo: 10, existencia: 23, tipoClinico: "insumo", escena: "vencido" },
  { nombre: "Test rapido leucemia/inmunodeficiencia felina", familia: "Material medico", cabys: MED, costo: 4600, precio: 11000, minimo: 8, existencia: 15, tipoClinico: "insumo" },
  { nombre: "Test rapido ehrlichia/anaplasma", familia: "Material medico", cabys: MED, costo: 4900, precio: 11500, minimo: 8, existencia: 12, tipoClinico: "insumo" },
];

export const PROVEEDORES = [
  { nombre: "Distribuidora Veterinaria Centroamericana S.A.", contacto: "Marcela Ruiz", telefono: "2290-4411", dias: 30 },
  { nombre: "AgroVet del Valle S.A.", contacto: "Jorge Lepiz", telefono: "2240-7788", dias: 15 },
  { nombre: "Importaciones Pet Care CR", contacto: "Karla Vindas", telefono: "2215-9032", dias: 30 },
  { nombre: "Suplidora Medica Tropical", contacto: "Esteban Mora", telefono: "2258-1120", dias: 45 },
  { nombre: "Nutricion Animal del Istmo", contacto: "Rebeca Solano", telefono: "2272-6640", dias: 30 },
  { nombre: "BioLab Insumos Veterinarios", contacto: "Allan Quesada", telefono: "2283-5517", dias: 8 },
];
