# Tarifas de IVA que contradicen su CABYS — Medicavet y Medicavet Pruebas

Medido contra **producción** el 30 de diciembre de 2026, en solo lectura.
**Nada de esto se cambió**: la lista es para que Miguel y Fiorela la aprueben.

La columna «propuesta» es la tarifa que el **CABYS del propio ítem** determina según el
catálogo de Hacienda. No es una opinión: es el código que ya está escrito en la ficha.
Donde la propuesta diga algo raro, lo que puede estar mal es el **CABYS**, no la tarifa —y
esa es justamente la decisión que no me corresponde.

## Antes de la lista: lo que ya se vendió así

Desde el 23 de diciembre hay **7 cuentas** con líneas cuya tarifa contradice su CABYS. Lo
importante es de dónde salen:

| Clínica | Cuentas | Qué son |
|---|---|---|
| Medicavet | #21484, #21487, #21489, #21490, #21498 | **Ventas importadas de Digital Vet** (`origen_sistema = 'digital_vet'`), sin sesión de caja y con **cero cobros** en Vetline |
| Medicavet Pruebas | #50, #51 | Cuentas **abiertas** del 28 y el 30 de diciembre, sin cobrar |

**Ningún cliente pagó de menos por esto.** A los de Medicavet les cobró Digital Vet con su propio
cálculo; lo que quedó mal es la copia que Vetline guardó de esa venta. Y las dos de Pruebas son
cuentas de prueba que nunca se cobraron.

Las líneas, para el registro:

| Clínica | Ítem | Tarifa | Debía ser | Cobrado | Debía ser | Diferencia |
|---|---|---|---|---|---|---|
| Medicavet | GROOMING COMPLETO (3 líneas) | 04 | 08 | ₡26 230,09 | ₡28 500,00 | ₡2 269,91 |
| Medicavet | CORTE DE UÑAS PERRO GRANDE | 04 | 08 | ₡4 141,59 | ₡4 500,00 | ₡358,41 |
| Medicavet | CORTE DE UÑAS PERRO PEQUEÑO | 04 | 08 | ₡2 300,89 | ₡2 500,00 | ₡199,11 |
| Medicavet | 1080 CATETER IV | 10 | 08 | ₡1 830,00 | ₡2 067,90 | ₡237,90 |
| Medicavet | 1144 RINGER LACTATO 1000 ML | 03 | 08 | ₡1 855,00 | ₡2 055,05 | ₡200,05 |
| Medicavet | 1094 Extensión de venoclisis | 10 | 08 | ₡515,00 | ₡581,95 | ₡66,95 |
| Medicavet Pruebas | GROOMING COMPLETO (2 líneas) | 04 | 08 | ₡25 217,69 | ₡27 399,99 | ₡2 182,30 |

## El grooming, que fue el caso reportado

**Tiene CABYS**, al contrario de lo que supuse sin el dato: `8612900000300`, que según Hacienda va
al **13 %**. Y acá está lo interesante:

| Servicio | Medicavet | Medicavet Pruebas |
|---|---|---|
| GROOMING COMPLETO y sus 7 variantes | **08 (13 %)** ✔ | **04 (4 %)** ✘ |
| GROOMING PERRO PEQUEÑO | 08, pero su CABYS (`8351000000000`) dice 04 | 04, sin CABYS |
| GROOMING PERRO GRANDE (GOLDEN RETRIVER) | 04, con CABYS `8351000000000` → 04 ✔ | 04, sin CABYS |

O sea: **en Medicavet el grooming ya está al 13 %** y en **Pruebas sigue al 4 %**. Por eso el
defecto se vio en Pruebas. Los precios lo confirman: ₡12 123,89 × 1,13 = **₡13 700,00** exacto, y
× 1,04 = ₡12 608,85. Las ocho variantes dan redondo al 13 % y ninguna al 4 %.

Dos grooming apuntan a un CABYS distinto (`8351000000000`, que Hacienda pone al 4 %). Eso es una
**decisión de clasificación**, no un error aritmético: si el grooming es estética, va al 13 %; el
CABYS de esos dos puede ser el que está mal. Es exactamente lo que ustedes dos tienen que mirar.

## Probado en Medicavet Pruebas, con el usuario de recepción

Con el desechable `probe-precio@probe.test` (rol recepción, Medicavet Pruebas), contra producción,
**sin corregir la tarifa** —tal como está hoy—:

| Forma de pago | Neto | Impuesto | Total | IVA devuelto | **Se cobra** |
|---|---|---|---|---|---|
| Efectivo | ₡12 123,89 | ₡484,96 (4 %) | ₡12 608,85 | ₡0 | **₡12 608,85** |
| Tarjeta | ₡12 123,89 | ₡484,96 (4 %) | ₡12 608,85 | **₡484,96** | **₡12 123,89** |

Debería ser **₡13 700,00 en los dos casos**.

Y aparece un efecto que no habíamos visto: **con tarjeta cobra menos todavía**. Como la tarifa 04
es la de servicios de salud, dispara la devolución del IVA de la Ley 9635 y se le descuentan al
cliente otros ₡484,96. El grooming con tarjeta se cobra a **₡12 123,89**: ₡1 576,11 por debajo del
precio real.

En cuanto la tarifa pase a 08, los dos casos dan ₡13 700,00 y no hay devolución —el 13 % no entra
en la Ley 9635—. Eso está fijado por aserciones en `verificar_tarifa_del_catalogo.ts` (secciones 5
y 6) y es lo que la prueba repetirá cuando ustedes aprueben el cambio.

Las dos cuentas de la prueba (#52 y #53) quedaron **anuladas** y el usuario desechable,
desactivado. En Medicavet no se creó ni se tocó nada: solo lecturas.

## Los que NO aparecen, y por qué

- **515 productos y 2 servicios por clínica sin tarifa escrita.** No cobran mal: el sistema los
  pone en la **general (13 %)**, que es el piso documentado. Están en la lista de «completar», no
  en la de «corregir».
- **Sin CABYS y con tarifa escrita que contradiga el precio: ninguno.** Lo busqué con la prueba del
  precio redondo —si `precio × 1,13` da entero y `× 1,04` no, el precio se armó al 13 %— y no hay
  casos: los que no tienen CABYS tampoco tienen tarifa.

## Medicavet — 5 servicios y 125 productos

### Servicios

| Código | Nombre | Precio sin IVA | Tarifa actual | Propuesta | Sentido |
|---|---|---|---|---|---|
| DV-ALBEITARCOMB-11 | Albeitar combo #5: Tinción gram, cultivo micológico, cultivo bacteriológico, bascterías y antibiograma | ₡43 200.00 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| DV-CORTEDEUASPE-86 | CORTE DE UÑAS PERRO GRANDE | ₡3 982.30 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-CORTEDEUASPE-87 | CORTE DE UÑAS PERRO PEQUEÑO | ₡2 212.39 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGPERR-113 | GROOMING PERRO PEQUEÑO | ₡14 400.00 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| DV-PELUQUERIACA-149 | PELUQUERIA CANINA PAULINA | ₡26 548.67 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |

### Productos

| Código | Nombre | Precio sin IVA | Tarifa actual | Propuesta | Sentido |
|---|---|---|---|---|---|
| 1116 | ALGODON TORUNDAS 500GR | ₡7 015.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1470 | ARNE RUFFWEAR S(GRIS), M (SALMON) | ₡28 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1731 | BALANCE LB PUPPY SMALL | ₡7 482.30 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1047 | BATA QUIRÚRGICA ESTÉRIL | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1768 | BEBEDERO GRIS PETIT | ₡6 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1674 | BEBEDERO PORTATIL 500 ml | ₡3 106.19 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 920 | BLADURIL 200 MG | ₡699.12 | 08 (13.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1742 | BOTELLA GOTERO CELESTE | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1117 | CAJA DE CUBREBOCAS 100UNI | ₡3 450.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1693 | CAMA PUFF #50 GRIS OSCURO | ₡13 075.22 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1694 | CAMA PUFF MULTICOLOR #70 | ₡14 951.33 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1784 | CAPA ASAL S/M | ₡8 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1080 | CATETER IV | ₡610.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1770 | CHICKEN FINGER 6 UNDS | ₡2 206.73 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1778 | CINTURÓN DE SEGURIDAD | ₡3 513.27 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1081 | Cloruro de Sodio 0.9% 100 ML (Colega) | ₡1 168.27 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1102 | Coban 2 Pulgadas(Colega) | ₡1 490.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1691 | COBIJA DISEÑOS L PHILOZOO | ₡8 451.33 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1690 | COBIJA DISEÑOS M PHILOZOO | ₡6 371.68 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1782 | COBIJA MACA TALLA L | ₡4 455.75 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1550 | Collar Azul Ruffwear L | ₡11 876.11 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1462 | COLLAR DE NAYLON ROSADO S (ANI. FRIEND) | ₡4 628.32 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1463 | COLLAR NEGRO S NYLON (ANI.FRIEND) | ₡4 628.32 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1638 | COLLAR PETIT MORADO/ROSADO | ₡3 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1568 | Collar tela amarillo S | ₡2 088.50 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1769 | COMEDERO GRIS PETIT | ₡7 800.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1664 | CONIJA AZUL DISEÑO HUESOS | ₡5 535.40 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1720 | CORREA CELESTE MEDIUM EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1719 | CORREA / COLLAR AMARILLO MEDIUM EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1705 | CORREA / COLLAR VERDE SMALL EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1727 | CORREA EVERKING ROJA | ₡5 942.48 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1636 | CORREA PETIT AMARILLO M | ₡3 000.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1637 | CORREA PETIT MORADO L | ₡3 389.38 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1472 | CORTA UÑAS CON BAMBOO | ₡19 831.86 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1760 | DEDAL EN ESTUCHE | ₡1 079.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1683 | DESENREDANTE HYPONIC | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1588 | EASOTIC 10ML | ₡20 769.91 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| 1766 | ESPUMA SHAMPOO | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1728 | EVERKING ARNES NARANJA M | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1701 | EVERKING ARNES ROSADO L PHILOZOO | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1697 | EVERKING COLLAR NARANJA S PHILOZOO | ₡5 340.71 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1702 | EVERKING COLLAR ROSADO M PHILOZOO | ₡5 800.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1699 | EVERKING CORREA NARANJA/ROSADA M/ L PHILOZOO | ₡6 615.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1094 | Extensión de venoclisis | ₡515.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1792 | FELINE FULL | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1773 | FILTROS FUENTE DE AGUA | ₡1 619.47 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1738 | FRONT RANGE M/L RUFFWEAR | ₡32 402.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1427 | Gel de Ultrasonido | ₡12 000.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1018 | Guante Esteril | ₡365.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1354 | Guantes S, M, L nitrilo | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1793 | HEMO STOP | ₡24 300.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1680 | HILLS CANINE SENIOR 12KG | ₡68 650.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1114 | HILO PGA 0 COLEGA | ₡1 851.49 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-1356 | Hisopos Esteriles (Paq 2 unidades) | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1115 | HISOPOS LARGOS PAQUETE 100UNI | ₡1 040.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 788 | INYECTABLE DEXAMETASONA 1 ML | ₡1 336.63 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1053 | ISOFLURANO ANESTESICO 100 ML | ₡35 735.29 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1869 | ITRASKIN SUSP 120ML | ₡17 543.27 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1073 | Jeringa 60 ml | ₡615.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1790 | JUEGO OLFATORIO PIZZA | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1689 | JUEGO OLFATORIO ROJO/VERDE philozoo | ₡7 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1791 | JUEGO OLFATORIO ZANAHORIAS | ₡15 526.55 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1799 | KTD XL | ₡1 433.63 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1089 | LAMINAS PORTA OBJETOS (UNIDAD) | ₡100.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1657 | LAROO SLOW FEEDER 2 EN 1 PHILOZOO | ₡8 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1744 | LATA K/D FELINE 156g | ₡4 185.84 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1787 | LR BOLA LED ROSADA / AMARILLA | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1789 | LR MAT COLLAPSIBLE BOWL | ₡4 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1788 | LR NUT BLINKER ROSADO/ CAFÉ | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1160 | MALLA DE POLIPROPILENO DE REFUERZO ABDOMINAL 10CMS X 10 | ₡45 366.34 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1355 | Mariposas Insumos | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1658 | MAT LAROO DREAMY PHILOZOO | ₡6 561.95 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1659 | MAT LAROO STARRY PHILOZOO | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1084 | METRONIDAZOL 1 ML IV | ₡98.04 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1086 | MINICOLLECT LILA / VERDE / ROJO / CELESTE (COLEGA) | ₡325.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 7404000313932 | NEOWELL SPRAY 30 G | ₡3 816.83 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 786 | NEXIUM INY 1 ML | ₡3 573.53 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1708 | NUTRISOURCE CAT KITTEN CHICKEN RICE 3KG | ₡13 513.27 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1707 | NUTRISOURCE CAT KITTEN SALMON 3KG | ₡11 960.18 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1794 | NUTRI SOURCE LAMB 2.2 | ₡12 827.43 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1725 | NUTRISOURCE SEAFOOD SMALL BITES 6.8KG | ₡27 756.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1730 | NUTRISOURCE WEIGHT CANINO 11KG | ₡41 849.56 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 969 | OVISTOP BLISTER 5 KG | ₡2 026.55 | 08 (13.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1695 | PAÑALES DE TELA HEMBRA XS,S,M,L,XL | ₡7 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1020 | Paquete Gasas | ₡9 925.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1661 | PECHERA CON LUZ LED | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1465 | PELUCHE CASTOR MEDIANO (ANI.FRIEND) | ₡6 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1467 | PELUCHE MINI RANA(ANI.FRIEND) | ₡3 464.60 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1466 | PELUCHE PAJARO(ANI.FRIEND) | ₡4 823.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1468 | PELUCHE TORTUGA PRO(ANI.FRIEND) | ₡6 362.83 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1199 | PIMOBENDAN 1.5MG | ₡48 985.29 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1783 | PLATO ANTIHORMIGA VERDE/ROSADO | ₡6 615.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1726 | PLATO COMEDERO ATRACTIVO | ₡4 592.92 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1304 | PREGABALINA 27MG X 60 CAP | ₡45 201.92 | 04 (4.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1736 | PRO PLAN ADULTO SENS SKIN 13KG | ₡56 402.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1746 | PRO PLAN CANINO HA 3KG | ₡21 061.95 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1755 | PRO PLAN SKIN&STOMACH 3.5KG | ₡21 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1143 | PUNCH 4MM | ₡5 500.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1238 | PUNCH 5MM | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1237 | PUNCH 6MM | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 5703188222091 | Punch de biopsia 8mm | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-545 | QUERCETOL INYECTABLE 50 ML | ₡485.15 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1618 | RAMPA | ₡22 951.33 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| 1144 | RINGER LACTATO DE 1000 ML | ₡1 818.63 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-744 | RINGER LACTATO DE 500 ML | ₡1 500.00 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1626 | RUFFWEAR CORREA NARANJA | ₡15 809.73 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1604 | RUFFWEAR RANGE XS | ₡35 592.92 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1602 | RUFFWEAR XXS HARNESS | ₡28 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1461 | SENILPET CEREBRA | ₡14 853.98 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1801 | SHAMPOO PIEL SENCIBLE | ₡7 964.60 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| DV-620 | SUERO CLORURO SODIO 0.9% 1 L | ₡1 279.41 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1091 | Tanque de Oxigeno | ₡57 692.31 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1754 | TARJETERO CON IMAN | ₡2 026.55 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1090 | Transpore 2 colega (colega) | ₡3 390.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1745 | TRANSPORTADORA CELESTE | ₡12 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1729 | TREATS SKIN COAT 179GR | ₡3 039.82 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1288 | TRILOSTANO 3.5 MG X 60 CAPS | ₡49 794.12 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1098 | TUBO ENDOTRAQUEAL Todas las medidas | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1113 | TUBO ROJO / VERDE / LILA / CELESTE 6ML (Colega) | ₡175.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1105 | VENDA KLIN 4PLG | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1223 | VENOCLISIS BOMBA FOTOSENSIBLE | ₡640.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 957 | VETLAB SUERO OFTALMICO | ₡10 394.23 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1775 | VETLIFE HYPOALERGENICO PESCADO | ₡22 101.77 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1670 | VET LIFE HYPO CERDO FELINO 2KG | ₡23 115.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1757 | VET LIFE URINARY STRUVITA 2KG | ₡20 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |

## Medicavet Pruebas — 13 servicios y 125 productos

### Servicios

| Código | Nombre | Precio sin IVA | Tarifa actual | Propuesta | Sentido |
|---|---|---|---|---|---|
| DV-ALBEITARCOMB-11 | Albeitar combo #5: Tinción gram, cultivo micológico, cultivo bacteriológico, bascterías y antibiograma | ₡44 247.79 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| DV-CORTEDEUASPE-86 | CORTE DE UÑAS PERRO GRANDE | ₡3 982.30 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-CORTEDEUASPE-87 | CORTE DE UÑAS PERRO PEQUEÑO | ₡2 212.39 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-103 | GROOMING COMPLETO | ₡12 123.89 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-104 | GROOMING COMPLETO FELINO | ₡14 159.29 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-105 | GROOMING COMPLETO PELO MEDIO | ₡13 982.30 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-106 | GROOMING COMPLETO PERRO GRANDE PELO CORTO | ₡17 699.12 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-107 | GROOMING COMPLETO PERRO GRANDE PELO LARGO | ₡30 973.45 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-108 | GROOMING COMPLETO PERRO MEDIANO PELO CORTO | ₡14 867.26 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-109 | GROOMING COMPLETO PERRO MEDIANO PELO LARGO | ₡16 017.70 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGCOMP-110 | GROOMING COMPLETO PERRO PEQUEÑO PELO CORTO | ₡8 849.56 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-GROOMINGEXTR-111 | GROOMING EXTRACCION DE NUDOS MANTO LISO | ₡17 699.12 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-PELUQUERIACA-149 | PELUQUERIA CANINA PAULINA | ₡26 548.67 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |

### Productos

| Código | Nombre | Precio sin IVA | Tarifa actual | Propuesta | Sentido |
|---|---|---|---|---|---|
| 1116 | ALGODON TORUNDAS 500GR | ₡7 015.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1470 | ARNE RUFFWEAR S(GRIS), M (SALMON) | ₡28 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1731 | BALANCE LB PUPPY SMALL | ₡7 482.30 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1047 | BATA QUIRÚRGICA ESTÉRIL | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1768 | BEBEDERO GRIS PETIT | ₡6 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1674 | BEBEDERO PORTATIL 500 ml | ₡3 106.19 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 920 | BLADURIL 200 MG | ₡699.12 | 08 (13.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1742 | BOTELLA GOTERO CELESTE | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1117 | CAJA DE CUBREBOCAS 100UNI | ₡3 450.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1693 | CAMA PUFF #50 GRIS OSCURO | ₡13 075.22 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1694 | CAMA PUFF MULTICOLOR #70 | ₡14 951.33 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1784 | CAPA ASAL S/M | ₡8 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1080 | CATETER IV | ₡610.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1770 | CHICKEN FINGER 6 UNDS | ₡2 206.73 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1778 | CINTURÓN DE SEGURIDAD | ₡3 513.27 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1081 | Cloruro de Sodio 0.9% 100 ML (Colega) | ₡1 168.27 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1102 | Coban 2 Pulgadas(Colega) | ₡1 490.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1691 | COBIJA DISEÑOS L PHILOZOO | ₡8 451.33 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1690 | COBIJA DISEÑOS M PHILOZOO | ₡6 371.68 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1782 | COBIJA MACA TALLA L | ₡4 455.75 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1550 | Collar Azul Ruffwear L | ₡11 876.11 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1462 | COLLAR DE NAYLON ROSADO S (ANI. FRIEND) | ₡4 628.32 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1463 | COLLAR NEGRO S NYLON (ANI.FRIEND) | ₡4 628.32 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1638 | COLLAR PETIT MORADO/ROSADO | ₡3 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1568 | Collar tela amarillo S | ₡2 088.50 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1769 | COMEDERO GRIS PETIT | ₡7 800.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1664 | CONIJA AZUL DISEÑO HUESOS | ₡5 535.40 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1720 | CORREA CELESTE MEDIUM EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1719 | CORREA / COLLAR AMARILLO MEDIUM EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1705 | CORREA / COLLAR VERDE SMALL EVERKING PHILOZOO | ₡6 256.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1727 | CORREA EVERKING ROJA | ₡5 942.48 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1636 | CORREA PETIT AMARILLO M | ₡3 000.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1637 | CORREA PETIT MORADO L | ₡3 389.38 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1472 | CORTA UÑAS CON BAMBOO | ₡19 831.86 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1760 | DEDAL EN ESTUCHE | ₡1 079.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1683 | DESENREDANTE HYPONIC | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1588 | EASOTIC 10ML | ₡20 769.91 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| 1766 | ESPUMA SHAMPOO | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1728 | EVERKING ARNES NARANJA M | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1701 | EVERKING ARNES ROSADO L PHILOZOO | ₡12 203.54 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1697 | EVERKING COLLAR NARANJA S PHILOZOO | ₡5 340.71 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1702 | EVERKING COLLAR ROSADO M PHILOZOO | ₡5 800.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1699 | EVERKING CORREA NARANJA/ROSADA M/ L PHILOZOO | ₡6 615.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1094 | Extensión de venoclisis | ₡515.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1792 | FELINE FULL | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1773 | FILTROS FUENTE DE AGUA | ₡1 619.47 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1738 | FRONT RANGE M/L RUFFWEAR | ₡32 402.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1427 | Gel de Ultrasonido | ₡12 000.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1018 | Guante Esteril | ₡365.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1354 | Guantes S, M, L nitrilo | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1793 | HEMO STOP | ₡24 300.89 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1680 | HILLS CANINE SENIOR 12KG | ₡68 650.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1114 | HILO PGA 0 COLEGA | ₡1 851.49 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-1356 | Hisopos Esteriles (Paq 2 unidades) | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1115 | HISOPOS LARGOS PAQUETE 100UNI | ₡1 040.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 788 | INYECTABLE DEXAMETASONA 1 ML | ₡1 336.63 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1053 | ISOFLURANO ANESTESICO 100 ML | ₡35 735.29 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1869 | ITRASKIN SUSP 120ML | ₡17 543.27 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1073 | Jeringa 60 ml | ₡615.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1790 | JUEGO OLFATORIO PIZZA | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1689 | JUEGO OLFATORIO ROJO/VERDE philozoo | ₡7 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1791 | JUEGO OLFATORIO ZANAHORIAS | ₡15 526.55 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1799 | KTD XL | ₡1 433.63 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1089 | LAMINAS PORTA OBJETOS (UNIDAD) | ₡100.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1657 | LAROO SLOW FEEDER 2 EN 1 PHILOZOO | ₡8 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1744 | LATA K/D FELINE 156g | ₡4 185.84 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1787 | LR BOLA LED ROSADA / AMARILLA | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1789 | LR MAT COLLAPSIBLE BOWL | ₡4 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1788 | LR NUT BLINKER ROSADO/ CAFÉ | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1160 | MALLA DE POLIPROPILENO DE REFUERZO ABDOMINAL 10CMS X 10 | ₡45 366.34 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1355 | Mariposas Insumos | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1658 | MAT LAROO DREAMY PHILOZOO | ₡6 561.95 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1659 | MAT LAROO STARRY PHILOZOO | ₡5 672.57 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1084 | METRONIDAZOL 1 ML IV | ₡98.04 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1086 | MINICOLLECT LILA / VERDE / ROJO / CELESTE (COLEGA) | ₡325.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 7404000313932 | NEOWELL SPRAY 30 G | ₡3 816.83 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 786 | NEXIUM INY 1 ML | ₡3 573.53 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1708 | NUTRISOURCE CAT KITTEN CHICKEN RICE 3KG | ₡13 513.27 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1707 | NUTRISOURCE CAT KITTEN SALMON 3KG | ₡11 960.18 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1794 | NUTRI SOURCE LAMB 2.2 | ₡12 827.43 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1725 | NUTRISOURCE SEAFOOD SMALL BITES 6.8KG | ₡27 756.64 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1730 | NUTRISOURCE WEIGHT CANINO 11KG | ₡41 849.56 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 969 | OVISTOP BLISTER 5 KG | ₡2 026.55 | 08 (13.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1695 | PAÑALES DE TELA HEMBRA XS,S,M,L,XL | ₡7 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1020 | Paquete Gasas | ₡9 925.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1661 | PECHERA CON LUZ LED | ₡13 500.00 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1465 | PELUCHE CASTOR MEDIANO (ANI.FRIEND) | ₡6 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1467 | PELUCHE MINI RANA(ANI.FRIEND) | ₡3 464.60 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1466 | PELUCHE PAJARO(ANI.FRIEND) | ₡4 823.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1468 | PELUCHE TORTUGA PRO(ANI.FRIEND) | ₡6 362.83 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1199 | PIMOBENDAN 1.5MG | ₡48 985.29 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1783 | PLATO ANTIHORMIGA VERDE/ROSADO | ₡6 615.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1726 | PLATO COMEDERO ATRACTIVO | ₡4 592.92 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1304 | PREGABALINA 27MG X 60 CAP | ₡45 201.92 | 04 (4.00 %) | **03 (2.00 %)** | cobra de **más** |
| 1736 | PRO PLAN ADULTO SENS SKIN 13KG | ₡56 402.65 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1746 | PRO PLAN CANINO HA 3KG | ₡21 061.95 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1755 | PRO PLAN SKIN&STOMACH 3.5KG | ₡21 774.34 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1143 | PUNCH 4MM | ₡5 500.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1238 | PUNCH 5MM | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1237 | PUNCH 6MM | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 5703188222091 | Punch de biopsia 8mm | ₡4 320.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-545 | QUERCETOL INYECTABLE 50 ML | ₡485.15 | 02 (1.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1618 | RAMPA | ₡22 951.33 | 08 (13.00 %) | **04 (4.00 %)** | cobra de **más** |
| 1144 | RINGER LACTATO DE 1000 ML | ₡1 818.63 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| DV-744 | RINGER LACTATO DE 500 ML | ₡1 500.00 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1626 | RUFFWEAR CORREA NARANJA | ₡15 809.73 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1604 | RUFFWEAR RANGE XS | ₡35 592.92 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1602 | RUFFWEAR XXS HARNESS | ₡28 323.01 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1461 | SENILPET CEREBRA | ₡14 853.98 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1801 | SHAMPOO PIEL SENCIBLE | ₡7 964.60 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| DV-620 | SUERO CLORURO SODIO 0.9% 1 L | ₡1 279.41 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1091 | Tanque de Oxigeno | ₡57 692.31 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1754 | TARJETERO CON IMAN | ₡2 026.55 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1090 | Transpore 2 colega (colega) | ₡3 390.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1745 | TRANSPORTADORA CELESTE | ₡12 557.52 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1729 | TREATS SKIN COAT 179GR | ₡3 039.82 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1288 | TRILOSTANO 3.5 MG X 60 CAPS | ₡49 794.12 | 03 (2.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1098 | TUBO ENDOTRAQUEAL Todas las medidas | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1113 | TUBO ROJO / VERDE / LILA / CELESTE 6ML (Colega) | ₡175.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1105 | VENDA KLIN 4PLG | ₡0.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1223 | VENOCLISIS BOMBA FOTOSENSIBLE | ₡640.00 | 10 (0.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 957 | VETLAB SUERO OFTALMICO | ₡10 394.23 | 04 (4.00 %) | **08 (13.00 %)** | cobra de **menos** |
| 1775 | VETLIFE HYPOALERGENICO PESCADO | ₡22 101.77 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1670 | VET LIFE HYPO CERDO FELINO 2KG | ₡23 115.04 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
| 1757 | VET LIFE URINARY STRUVITA 2KG | ₡20 150.44 | 08 (13.00 %) | **02 (1.00 %)** | cobra de **más** |
