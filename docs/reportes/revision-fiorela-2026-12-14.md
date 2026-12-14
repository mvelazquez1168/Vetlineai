# Revisión de Fiorela — lo aplicado y lo que espera su visto bueno

**14 de diciembre de 2026.** Decisiones de Miguel sobre la revisión de Fiorela de los
recordatorios del lunes. Respaldos previos verificados: `vetplatform-20261214-215746.dump`
y `vetplatform-20261214-222926.dump`, los dos restaurados enteros en un Postgres limpio.

La cola del arranque quedó en **24 clientes / 25 mascotas / 48 dosis**, que es el número
que Fiorela revisó.

---

## 1. Los cuatro que no salen en la primera tanda

Entraron a la cola **después** del informe de anoche: dos por los datos cargados y dos
porque la ventana de 7 días corrió al 16. Están **fuera de la primera tanda** y aparecen
en «Vacunas por vencer» marcados como quitados, con la nota de por qué.

**Para devolverlos a la cola**: Clínica → Vacunas por vencer, filtrar por quitadas, y
«Aceptar». Vuelven a la cola de inmediato.

> No existe un estado «siguiente tanda» en el sistema: `preventivos_revision.estado` solo
> admite `aceptada` o `eliminada`. Sacarlos con nota es lo que más se parece a posponerlos,
> y es reversible con un clic.

| Cliente | Mascota | N.º | Tipo | Qué | Vence | Correo |
|---|---|---|---|---|---|---|
| ANDREA PATRICIA GOMEZ MESEN | Candy | 1971 | vacunacion | ANUAL CANINA (MULTIPLE + RABIA) | 2026-12-06 | and.remesen@hotmail.com |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | VACUNA ANUAL (MULTIPLE+TOS+RABIA) | 2025-09-11 | and.remesen@hotmail.com |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | VACUNA ANUAL (MULTIPLE+TOS+RABIA) | 2025-09-11 | and.remesen@hotmail.com |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | VACUNA RABIA | 2027-03-20 | and.remesen@hotmail.com |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | 1040 VACUNA TOS BORDETELLA | 2027-03-20 | and.remesen@hotmail.com |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | 1035 VACUNA MULTIPLE | 2027-03-20 | and.remesen@hotmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | desparasitacion | externa | 2025-01-14 | facturafuentesarq@gmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | VACUNA ANUAL (MULTIPLE+TOS+RABIA) | 2025-12-14 | facturafuentesarq@gmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | VACUNA ANUAL (MULTIPLE+TOS+RABIA) | 2025-12-14 | facturafuentesarq@gmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | 1040 VACUNA TOS BORDETELLA | 2026-12-22 | facturafuentesarq@gmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | VACUNA RABIA | 2026-12-22 | facturafuentesarq@gmail.com |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | 1035 VACUNA MULTIPLE | 2026-12-22 | facturafuentesarq@gmail.com |
| SOFIA ESQUIVEL ARTEAGA | Bono | 1828 | vacunacion | VACUNA BORDETELLA (TOS DE PERRERAS) | 2026-05-15 | sofiesquivelarte@gmail.com |
| SOFIA ESQUIVEL ARTEAGA | Bono | 1828 | vacunacion | ANUAL CANINA (MULTIPLE + RABIA) | 2026-12-03 | sofiesquivelarte@gmail.com |
| TANIA AZARA SALAZAR | Nikki | 1910 | vacunacion | VACUNA RABIA | 2026-12-22 | arqtazara@gmail.com |
| TANIA AZARA SALAZAR | Nikki | 1910 | vacunacion | 1035 VACUNA MULTIPLE | 2026-12-22 | arqtazara@gmail.com |
| TANIA AZARA SALAZAR | Nikki | 1910 | vacunacion | 1040 VACUNA TOS BORDETELLA | 2026-12-22 | arqtazara@gmail.com |

---

## 2. Los 41 correos corregidos

Errores evidentes de dominio. **Cada corrección está escrita una por una en el guion**, no
calculada por distancia de edición: hay dominios reales a una letra de los grandes.

| Cliente | Antes | Después |
|---|---|---|
| LEDA MARIA LORENZO MONTERO | lorenzoleda@7gmail.com | lorenzoleda@gmail.com |
| ADRIAN REGUEYRA CHAVES | adrregecha@gamil.com | adrregecha@gmail.com |
| ANDREA RODRIGUEZ | aars04@gamil.com | aars04@gmail.com |
| AZUCENA DE LOS ANGELES MASIS ARGUEDAS | azumasisa14@gamil.com | azumasisa14@gmail.com |
| CAROL AVELLAN BERROCAL | orre.avelcanutricion@gamil.com | orre.avelcanutricion@gmail.com |
| DANIELA BADILLA SANABRIA | badilla.daniel@gamil.com | badilla.daniel@gmail.com |
| EDWIN GILBERTO GONZALEZ | jenkins.edwin@gamil.com | jenkins.edwin@gmail.com |
| INGRID MARIA ROJAS SABORIO | ingrid.rojassaborio@gamil.com | ingrid.rojassaborio@gmail.com |
| ISABEL CORDOBA ARAYA | icordobaaraya@gamil.com | icordobaaraya@gmail.com |
| JOHANNA BONILLA | giovayad3107@gamil.com | giovayad3107@gmail.com |
| JOSE PABLO GOMEZ MATA | jpgomezma@gamil.com | jpgomezma@gmail.com |
| LUIS TENORIO QUESADA | luisdtq034@gamil.com | luisdtq034@gmail.com |
| MARIA DE LOS ANGELES FONSECA ALVAREZ | marielos.fonseca@gamil.com | marielos.fonseca@gmail.com |
| MARIA FERNANDA RIVERA VILLAREAL | mariiia0297@gamil.com | mariiia0297@gmail.com |
| MAYBELL PAOLA NAVARRO SOLANO | meybell81@gamil.com | meybell81@gmail.com |
| Melania Quiros Mata | melaquiros@gamil.com | melaquiros@gmail.com |
| MELISSA GONZALEZ GOVIN | meli.gonzalezgovin@gamil.com | meli.gonzalezgovin@gmail.com |
| NATALIA UGALDE ALVAREZ | ugalde.n@gamil.com | ugalde.n@gmail.com |
| PABLO ALEXANDER CALDERON VARGAS | pcaldevar@gamil.com | pcaldevar@gmail.com |
| PABLO SOTO ACOSTA | pablosoto26@gamil.com | pablosoto26@gmail.com |
| ROMINA SEGOBIO RIVERA | romiluka@gamil.com | romiluka@gmail.com |
| ROSA VARGAS | vargrma77@gamil.com | vargrma77@gmail.com |
| VIVIANA BEATRIZ ACEVEDO ALFARO | vivianacompras1984@gamil.com | vivianacompras1984@gmail.com |
| ANTHONY SERRANO TORRES | anthonyserranot@gmai,com | anthonyserranot@gmail.com |
| ANDRES JIMENEZ CALDERON | andresjimcal@gmai.com | andresjimcal@gmail.com |
| JESSICA O DELL | lochdellfarm@gmai.com | lochdellfarm@gmail.com |
| LAURA DANIELA GUERRERO CEDEÑO | lauraguerrero11@gmaill.com | lauraguerrero11@gmail.com |
| CRISTAL VIVIANA GOMEZ ROJAS | 10.08.99gc@gmal.com | 10.08.99gc@gmail.com |
| ITZA FALLAS ZUÑIGA | ifz1128@gmial.com | ifz1128@gmail.com |
| LISAY HERNANDEZ GRANADOS | lipris22@gmil.com | lipris22@gmail.com |
| ADRIAN RICARDO GUERRERO CEDEÑO | aguerreroc20@gmmail.com | aguerreroc20@gmail.com |
| MERY SALAZAR GOMEZ | marysalazar177@hayoo.com | marysalazar177@yahoo.com |
| FIORELLA APUY RODRIGUEZ | fio.apuy@hhotmail.com | fio.apuy@hotmail.com |
| PAOLA REBECA ARAYA ZUÑIGA | parayaz_0402@hotmai.com | parayaz_0402@hotmail.com |
| STEPHANIE MASIS ARLEY | stephanie_masis@hotmai.com | stephanie_masis@hotmail.com |
| NATALIA LOPEZ RODRIGUEZ | nlf83@hotmail.con | nlf83@hotmail.com |
| CRISTIAN JOAN MELENDEZ GARCIA | crdez92@iclod.com | crdez92@icloud.com |
| LISA QUIROS GUELL | lisaqui224@mgmail.com | lisaqui224@gmail.com |
| LUIS DIEGO CORDOBA GOMEZ | diegocordoba45@outlock.com | diegocordoba45@outlook.com |
| LUIS DIEGO FERRETO VEGA | dferreto@outlock.com | dferreto@outlook.com |
| Melissa Segura Bonilla | msegurabonilla@yaho.com | msegurabonilla@yahoo.com |

### Lo que NO se tocó, y por qué

| Dominio | Clientes | Por qué |
|---|---|---|
| `msn.com` | 2 | Dominio real de Microsoft. |
| `yahoo.ca` | 2 | Dominio real de Yahoo Canadá. |
| `mac.com` | 1 | Dominio real de Apple. |
| `ymail.com` | 1 | Dominio real de Yahoo. |
| `hamail.com` | 1 | **Ambiguo**: está a dos letras tanto de `gmail.com` como de `hotmail.com`. Adivinar el correo de un cliente es mandarle el aviso a otra persona. Lo mira Fiorela. |

---

## 3. Las 256 filas de preventivos duplicados — NO SE TOCAN

La importación de Digital Vet cargó la misma aplicación hasta cuatro veces: misma mascota,
misma serie de vacuna, misma fecha de próxima dosis. **251 grupos, 256 filas de más, 221 mascotas.**

El **mensaje** ya no las repite (la dosis se nombra una sola vez), pero **las filas siguen
en la ficha**. Borrarlas es borrar registros clínicos reales y espera la aprobación de Fiorela.

| Cliente | Mascota | N.º | Tipo | Serie | Vence | Copias |
|---|---|---|---|---|---|---|
| JONATHAN GUSTAVO MENDEZ SOLANO | Duque | 2118 | desparasitacion | interna | 2027-01-09 | 4 |
| JONATHAN GOMEZ ARIAS | Bruno | 1314 | desparasitacion | interna | 2023-04-09 | 3 |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | desparasitacion |  | 2027-03-11 | 3 |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | desparasitacion | interna | 2026-10-20 | 3 |
| ABIGAIL MARIA GUILLEN ONDOY | Lilo | 2100 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-01 | 2 |
| ADRIANA DE LOS ANGEL ALVAREZ FIGUEROA | Stufillo | 1633 | vacunacion | multiple_canina+rabia | 2025-11-28 | 2 |
| ADRIANA MARIA CALDERON BARBOZA | Macchiato | 1570 | vacunacion | leucemia_felina+triple_felina | 2025-01-08 | 2 |
| ADRIANA SCHMITT MATA | VADER | 615 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-02-01 | 2 |
| ADRIAN EDUARDO CAMACHO BOGANTES | Bubba | 1467 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-11 | 2 |
| AIDA RITA DE LA TRINIDAD SOSA ULATE | Estela | 810 | vacunacion | multiple_canina+rabia | 2023-07-19 | 2 |
| ALBAN RANSES CALDERON AGUILAR | Fendy | 1250 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-08-03 | 2 |
| ALEXANDER MONESTEL RAMOS | Melina | 1505 | vacunacion | multiple_canina | 2024-09-09 | 2 |
| ALEXANDER ZUÑIGA PACHECO | Thanus | 1053 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-12-26 | 2 |
| ALEXIA SANCHEZ MENA | Mia | 1706 | vacunacion | multiple_canina+rabia | 2025-06-15 | 2 |
| ALEXIS JOSE RODRIGUEZ LEON | Juve | 1638 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-07-19 | 2 |
| ALONSO JOEL CAMACHO RAMIREZ | Zeus | 1044 | vacunacion | multiple_canina+rabia | 2022-07-08 | 2 |
| ALVARO ALEXANDER GOCHEZ MURILLO | Sam | 1216 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-05 | 2 |
| ALVARO LUIS CASTRO QUESADA | Megan | 1872 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-05 | 2 |
| ANA CAROLINA CAMACHO MATA | Tobby | 1263 | vacunacion | multiple_canina+rabia | 2023-08-17 | 2 |
| ANA GABRIELA MONESTEL ROMAN | Gigi | 1223 | desparasitacion | externa | 2025-02-18 | 2 |
| ANA GABRIELA MONESTEL ROMAN | Gigi | 1223 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-09-04 | 2 |
| ANA GABRIELA MONESTEL ROMAN | Gigi | 1223 | desparasitacion | interna | 2025-01-18 | 2 |
| ANA MARGARITA PEREZ DE LA CRUZ | Mary Jane | 1091 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-12-14 | 2 |
| ANA MARIA GONZALEZ MARIN | Blanquita | 975 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-02-01 | 2 |
| Ana Vargas Tames | Benjamin | 1688 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-05-17 | 2 |
| ANDREA DIAZ QUESADA | Eva | 1726 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-06 | 2 |
| ANDREA DILANA VASQUEZ BEITA | Cala | 1434 | vacunacion | leucemia_felina+triple_felina | 2024-05-10 | 2 |
| ANDREA PATRICIA GOMEZ MESEN | Estrellita | 1039 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-09-11 | 2 |
| ANDREA RETANA ROJAS | Cora | 1651 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-04-06 | 2 |
| ANGIE MARIA ZAMORA ZAMORA | Taquito | 854 | vacunacion | multiple_canina+rabia | 2026-08-23 | 2 |
| ANNIA GABRIELA MOLINA ANGULO | Luna | 1777 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-10 | 2 |
| ARIANA JOSEFINA MARTINEZ GOMEZ | TEQUILA | 1097 | vacunacion | multiple_canina+rabia | 2022-11-03 | 2 |
| ARIANNA JIMENEZ COOK | Lorenzo | 1764 | vacunacion | multiple_canina+rabia | 2024-12-14 | 2 |
| ARLO DEAN STERLING CAMPBELL | Pequis | 947 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-01-24 | 2 |
| ARLO DEAN STERLING CAMPBELL | Pequis | 947 | vacunacion | multiple_canina | 2024-12-27 | 2 |
| ARLO DEAN STERLING CAMPBELL | Pequis | 947 | desparasitacion | interna | 2024-03-27 | 2 |
| ARNOLDO MATAMOROS PRENDAS | Coco | 654 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-11-28 | 2 |
| AURALILA MURILLO MUNGIA | Zoe | 1295 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-12-18 | 2 |
| BEATRIZ CALVO GARRO | Jun | 1583 | vacunacion | tos_bordetella | 2025-01-26 | 2 |
| CARLOS DANIEL CHACON NAVARRO | Mayla | 1441 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-11-23 | 2 |
| CARMEN EUGENIA VEGA MUÑOZ | Luna | 765 | vacunacion | multiple_canina+rabia | 2022-01-08 | 2 |
| CARMEN ISABEL HERNANDEZ ALVARADO | Lola | 1588 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-06-24 | 2 |
| CAROLINA UMAÑA SALAZAR | Snow | 1118 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-05-03 | 2 |
| Catalina Cedeño Bonilla | Giorgio | 570 | vacunacion | rabia+triple_felina | 2025-06-18 | 2 |
| Catalina Cedeño Bonilla | Giorgio | 570 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-06-16 | 2 |
| CATALINA ULLOA VARGAS | Coco | 678 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-02-28 | 2 |
| CATALINA ULLOA VARGAS | Coco | 678 | desparasitacion | externa | 2025-07-03 | 2 |
| CATHERINE MARIELA SMART CORDERO | Mila | 1024 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-12-21 | 2 |
| CESAR ANDRES CARRANZA QUESADA | Doggy | 1721 | vacunacion | multiple_canina | 2025-07-16 | 2 |
| CESAR FRANCISCO QUESADA CHAVARRIA | Cookie | 919 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-11-11 | 2 |
| CHANTEL DANISA YUBAN CARMONA | Osito | 1714 | vacunacion | multiple_canina | 2025-08-17 | 2 |
| CINTHIA JOHANA VIQUEZ VARGAS | Tobby | 831 | vacunacion | multiple_canina+rabia | 2026-07-11 | 2 |
| CLAUDIA ELIZABETH CASTRO ESCOBAR | Cookie | 1762 | vacunacion | multiple_canina | 2025-10-10 | 2 |
| CRISTAL VIVIANA GOMEZ ROJAS | Chloe | 806 | vacunacion | multiple_canina+rabia | 2021-03-17 | 2 |
| CRISTIAN ALFREDO DIAZ JIMENEZ | Sammy | 1649 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-05 | 2 |
| CRYSTAL DEFREITAS | Allegro | 1719 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-06-28 | 2 |
| DANIELA DE LOS ANGELES MORALES SALAZAR | Boo | 1317 | vacunacion | rabia+triple_felina | 2026-01-25 | 2 |
| DANIELA DE LOS ANGELES MORALES SALAZAR | Omelette | 1921 | vacunacion | leucemia_felina+triple_felina | 2026-08-26 | 2 |
| DANIELA WONG CAMPOS | Chester | 2172 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-01-21 | 2 |
| DANIEL MONTOYA MADRIZ | Luna | 1333 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-06-29 | 2 |
| DANIEL RODRIGUEZ LEAL | Molly | 1634 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-08 | 2 |
| DANIEL RODRIGUEZ LEAL | Nala | 1858 | vacunacion | tos_bordetella | 2026-08-28 | 2 |
| DIANA ULATE CALVO | Kira | 1510 | vacunacion | multiple_canina+rabia | 2024-08-23 | 2 |
| DIEGO ARMANDO MOYA VARGAS | Chito | 1690 | vacunacion | leucemia_felina+triple_felina | 2025-07-01 | 2 |
| EDGAR HERNANDEZ MORA | Cookie | 1435 | vacunacion | rabia | 2024-06-17 | 2 |
| EDGAR HERNANDEZ MORA | Cookie | 1435 | vacunacion | multiple_canina | 2024-05-20 | 2 |
| EDGAR HERNANDEZ MORA | Cookie | 1435 | vacunacion | tos_bordetella | 2024-07-01 | 2 |
| EDWIN CHAVARRIA SOTO | AMIRA | 174 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-02-27 | 2 |
| ELENA MATA ASTORGA | Stella | 1630 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-07-31 | 2 |
| ELISETH VARGAS FAGRE | WHISKY | 896 | desparasitacion | interna | 2022-01-16 | 2 |
| ELIZABETH ELENA CARTAGENA ALVAREZ | Onyx | 1522 | vacunacion | rabia+triple_felina | 2025-09-14 | 2 |
| ELIZABETH ELENA CARTAGENA ALVAREZ | Onyx | 1522 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-09-16 | 2 |
| ELKI JOHANNA CHINCHILLA CAMACHO | Cruella | 1790 | vacunacion | multiple_canina+rabia | 2026-07-08 | 2 |
| ELMER JIMENEZ CALVO | Tessa | 1309 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-11-09 | 2 |
| EMILIO GERARDO RAMIREZ ALVAREZ | Cookie | 1484 | vacunacion | multiple_canina+rabia | 2025-04-27 | 2 |
| ERICK JIMENEZ ARGUEDAS | Dogui | 1128 | vacunacion | multiple_canina+rabia | 2022-12-20 | 2 |
| ERIKA MARGARITA ARAYA CARDENAS | Alma | 1571 | vacunacion | multiple_canina+rabia | 2024-12-06 | 2 |
| ESTEBAN BRENES CABALCETA | NAMI | 359 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-02 | 2 |
| ESTEBAN CARRION SALAS | Nala | 1577 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-12-14 | 2 |
| FABIAN DE LOS ANGELES SALAS CHAVARRIA | Ringo | 1081 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-06-21 | 2 |
| FABIO DAVID RODRIGUEZ BARRIOS | Mango | 1436 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-12 | 2 |
| FABIOLA CHAVARRIA CRUZ | Phoebe | 1313 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-05 | 2 |
| FERNANDO JOSE CHAVES MARIN | Sam | 1681 | vacunacion | leucemia_felina+triple_felina | 2025-05-11 | 2 |
| FLANERY YACHIRA DOUGLAS CERDAS | Capitan | 904 | vacunacion | multiple_canina+rabia | 2021-10-08 | 2 |
| FLORANA JIMENEZ GUTIERREZ | Cookie | 891 | vacunacion | multiple_canina+rabia | 2022-11-05 | 2 |
| FLOR DE MARIA DE LOS ANGELES OVARES MARTINEZ | Toby | 801 | vacunacion | multiple_canina+rabia | 2021-03-05 | 2 |
| FLORIA TERESITA DE J RUIZ ECHEVERRIA | Mia | 1381 | vacunacion | multiple_canina+rabia | 2023-05-23 | 2 |
| FOVET REHABILITACION VETERINARIA SOCIEDAD ANONIMA | Valentina | 2177 | vacunacion | multiple_canina+rabia | 2022-11-13 | 2 |
| FRANCISCO JOSE LONGHI GUTIERREZ | Bilbo | 913 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-17 | 2 |
| FRANK BENAVIDES | Jack | 1926 | vacunacion | multiple_canina | 2026-08-30 | 2 |
| FRESSY MELISSA JIMENEZ ABARCA | MAX | 1023 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-09-15 | 2 |
| GABRIELA ROMAN MENDEZ | Spock | 1771 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-09-24 | 2 |
| GABRIELA ROMAN MENDEZ | Spock | 1771 | vacunacion | multiple_canina+rabia | 2025-12-21 | 2 |
| GABRIEL PIEDRA CAMACHO | MISHA | 680 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-07-03 | 2 |
| GEORGA CRUZ HIDALGO | Koby | 1702 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-08 | 2 |
| GEORGINA BRENES VARGAS | Mufasa | 895 | vacunacion | leucemia_felina+rabia+triple_felina | 2021-10-06 | 2 |
| GINETTE CALDERON MELENDEZ | Nala | 1165 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-04-02 | 2 |
| GIOVANNI JOSUE VILLALOBOS QUIROS | Mandarino | 2089 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-09-04 | 2 |
| GLORIANA SEQUEIRA CANTILLANO | Chimi | 1920 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-22 | 2 |
| GUILLERMO ANTONIO SANCHEZ CUBILLO | Teo | 1661 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-21 | 2 |
| GUSTAVO ADOLFO HERRERA ELIZONDO | Andy Clarita | 1642 | vacunacion | multiple_canina+rabia | 2026-03-15 | 2 |
| HANNIA RETANA ZUÑIGA | Tomillo | 1608 | vacunacion | leucemia_felina+triple_felina | 2025-03-16 | 2 |
| HANNIA RETANA ZUÑIGA | Tomillo | 1608 | vacunacion | rabia+triple_felina | 2026-06-06 | 2 |
| IAN ALEXANDER WONG AMAYA | Mantequilla | 1626 | vacunacion | triple_felina | 2025-03-06 | 2 |
| INGRID ROSENBERG ARBENZ | Caramelo | 2042 | vacunacion | leucemia_felina+rabia+triple_felina | 2021-10-24 | 2 |
| INGRID ROSENBERG ARBENZ | Caramelo | 2042 | vacunacion | rabia+triple_felina | 2026-02-08 | 2 |
| IRENE DE LOS ANGELES VELASQUEZ SANDINO | Cheira | 800 | desparasitacion | interna | 2025-02-01 | 2 |
| IRMA GUISELA MONTERO VARGAS | Bati Chica | 1178 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-07-16 | 2 |
| ISMAEL ALBERTO ZUÑIGA JIMENEZ | Bali | 1562 | vacunacion | multiple_canina+rabia | 2026-04-01 | 2 |
| JACOB FOLK | ZORRO | 690 | desparasitacion | interna | 2022-07-23 | 2 |
| JAYKOB ALBERTO FUENTES MORA | Kai | 1342 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-12-14 | 2 |
| Jefry Mendoza Robles | Vinny | 1729 | vacunacion | multiple_canina+rabia | 2024-12-13 | 2 |
| JENNYFER DE LOS ANGELES NAVARRO CARVAJAL | Jack | 998 | vacunacion | multiple_canina+rabia | 2022-04-17 | 2 |
| JESSICA ALEJANDRA PORTILLA CHINCHILLA | Manchis | 989 | desparasitacion | interna | 2024-11-24 | 2 |
| JESSICA ALEJANDRA PORTILLA CHINCHILLA | Manchis | 989 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-08-24 | 2 |
| JESSICA NAVARRO VALVERDE | Joy | 1597 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-09-03 | 2 |
| JOHAN MANUEL BALTODANO CAMPOS | Nana | 1477 | vacunacion | multiple_canina | 2024-09-18 | 2 |
| JORGE ENRIQUE JIMENEZ ROBLES | Leia | 1716 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-07-08 | 2 |
| JOSE GUILLERMO MONGE MONGE | Suri Mìa | 1373 | desparasitacion | interna | 2025-06-22 | 2 |
| JOSE GUILLERMO MONGE MONGE | Suri Mìa | 1373 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-05 | 2 |
| JOSELINE LEITON PEREZ | Fifi | 1724 | vacunacion | multiple_canina | 2025-07-18 | 2 |
| JOSELYN PORRAS BONILLA | Ares | 1751 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-08-29 | 2 |
| JOSELYN PORRAS BONILLA | Nala | 1750 | desparasitacion | externa | 2025-08-15 | 2 |
| JOSE PABLO VEGA MATA | Savoy | 1323 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-10-18 | 2 |
| JUAN CARLOS GOMEZ QUESADA | Akedo | 1204 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-30 | 2 |
| JUAN CARLOS GOMEZ QUESADA | Lulu | 1163 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-02-08 | 2 |
| JUAN JOSE CASTILLO ROJAS | Mila | 885 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-10-05 | 2 |
| JUAN JOSE FERNANDEZ ESPINOZA | Pipa | 1400 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-15 | 2 |
| KAREN OVARES GARRO | Fiorella | 1232 | vacunacion | rabia+triple_felina | 2026-03-29 | 2 |
| KARLA MONESTEL ROMAN | Tilli | 923 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-01-08 | 2 |
| KAROL MONTERO ALFARO | Lilly | 626 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-30 | 2 |
| KATHERINE CAMPOS VARELA | Gummy | 1385 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-09-30 | 2 |
| KATHERINE CAMPOS VARELA | Gummy | 1385 | desparasitacion | interna | 2023-12-21 | 2 |
| KATHERINE SOLANO ALVARADO | Tobby | 1486 | desparasitacion | interna | 2025-09-21 | 2 |
| KATHERINNE MARIA MOLINA VARGAS | Tommy | 1210 | vacunacion | multiple_canina+rabia | 2024-08-10 | 2 |
| KATHIA MARIA JOHNSON ZAPATA | Marley | 1062 | vacunacion | multiple_canina+rabia | 2022-08-19 | 2 |
| KATTIA ROMAN AGUILAR | Sally | 1581 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-12-26 | 2 |
| KENIA YAMILETH AGUIRRE MARTINEZ | ZEUS | 916 | vacunacion | multiple_canina+rabia | 2022-11-20 | 2 |
| KEVIN ANDRES RIVERA OSES | Baki | 1647 | vacunacion | multiple_canina | 2025-04-05 | 2 |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | vacunacion | multiple_canina+rabia | 2025-12-14 | 2 |
| KRISTEL FERNANDA CASTILLO VELASQUEZ | SKY | 1504 | vacunacion | multiple_canina | 2024-09-12 | 2 |
| LAURA MELISSA MEDINA QUIJANO | Pee Wee | 1846 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-15 | 2 |
| LAURA RIVERA ALFARO | Tobby | 1520 | vacunacion | multiple_canina | 2024-09-14 | 2 |
| LEONARDO ENRIQUE MONTERO PIZARRO | Lucy | 1266 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-16 | 2 |
| LEONARDO ENRIQUE MONTERO PIZARRO | Lucy | 1266 | desparasitacion | interna | 2025-03-24 | 2 |
| LINDA RODRIGUEZ | Duke | 707 | vacunacion | multiple_canina+rabia | 2022-08-26 | 2 |
| LISANDRO CRISTOBAL POVEDA GONZALEZ | Churro | 1147 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-13 | 2 |
| LIZ VARGAS VEGA | Kayla | 1123 | desparasitacion | interna | 2024-02-15 | 2 |
| LIZ VARGAS VEGA | Kayla | 1123 | vacunacion | multiple_canina+rabia | 2024-10-05 | 2 |
| LIZ VARGAS VEGA | Kayla | 1123 | vacunacion | coronavirus | 2024-10-16 | 2 |
| LORENA LARA BRITO | PISQUITA | 2180 | vacunacion | rabia+triple_felina | 2025-10-18 | 2 |
| LORENA LARA BRITO | PISQUITA | 2180 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-10-21 | 2 |
| LUANA VALERIA PADUA NUÑEZ | Milo | 1805 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-11-30 | 2 |
| LUIS DIEGO BUSTAMANTE FERNANDEZ | Rosita | 1975 | desparasitacion | externa | 2026-05-30 | 2 |
| LUIS DIEGO CALDERON MURILLO | Perla | 1676 | vacunacion | multiple_canina | 2025-06-24 | 2 |
| LUIS ERNESTO CAMPOS MONGE | Sammy | 966 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-08-03 | 2 |
| LUIS GERARDO FIGUEROA VEGA | Suko | 1067 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-02-24 | 2 |
| LUIS GERARDO FIGUEROA VEGA | Suko | 1067 | desparasitacion | interna | 2022-12-01 | 2 |
| LUIS HUMBERTO VEGA DUARTE | Tiny | 1037 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-20 | 2 |
| LUIS MAURICIO TREJOS GONGORA | LOLA | 968 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-03-23 | 2 |
| LUIS MIGUEL BRENES PIEDRA | Valentina | 1257 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-23 | 2 |
| LUIS TENORIO QUESADA | Brown | 1291 | vacunacion | multiple_canina+rabia | 2023-08-05 | 2 |
| MARCELA SIMEONE VICENTE | Milo | 1497 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-06-18 | 2 |
| MARCO ANTONIO ANDERSON ESPINOZA | Tutty Two | 1020 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-26 | 2 |
| MARCO ANTONIO RAMIREZ CERVANTES | Diana | 1531 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-09-30 | 2 |
| MARIA AMALIA CRUZ MORERA | Simon | 2178 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-05-04 | 2 |
| MARIA FERNANDA BOLAÑOS ECHAVARRIA | Camila | 1670 | desparasitacion | interna | 2026-10-31 | 2 |
| MARIA FERNANDA BOLAÑOS ECHAVARRIA | Camila | 1670 | desparasitacion |  | 2027-03-11 | 2 |
| MARIA FERNANDA BOLAÑOS ECHAVARRIA | Camila | 1670 | vacunacion | multiple_canina+rabia | 2026-02-08 | 2 |
| MARIA GABRIELA MATA ARIAS | Vitto | 1459 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-09-20 | 2 |
| MARIA GABRIELA MONGE POLTRONIERI | Abby | 1065 | vacunacion | multiple_canina+rabia+tos_bordetella | 2022-08-28 | 2 |
| MARIA GABRIELA ROMAN ULLOA | Cookie | 1578 | vacunacion | multiple_canina | 2025-03-01 | 2 |
| MARIA JOSE RAMIREZ VASQUEZ | Coco | 878 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-01-28 | 2 |
| MARIA LETICIA ARGUEDAS SOLIS | Brownie | 591 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-12-21 | 2 |
| MARIANA DE JESUS SANTIESTEBAN GONZALEZ | Maya | 1509 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-10 | 2 |
| MARIANA FERNANDEZ GONZALEZ | Pepegrillo | 1619 | desparasitacion | externa | 2023-11-28 | 2 |
| MARIANA RODRIGUEZ PICON | Angel | 834 | vacunacion | multiple_canina+rabia | 2022-06-25 | 2 |
| MARIANA ROJAS FERNANDEZ | Macarena | 1174 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-08-18 | 2 |
| MARIANA SIMEONE VICENTE | Tutti | 1555 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-12-02 | 2 |
| MARIANO GREGORIO JIMENEZ ROJAS | Toby | 1493 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-08-04 | 2 |
| MARIANO GREGORIO JIMENEZ ROJAS | Wanda | 1472 | desparasitacion | interna | 2026-01-11 | 2 |
| Mariell Pineda Alvarez | Púa | 697 | vacunacion | multiple_canina+rabia | 2022-03-30 | 2 |
| MARINA BARRERO CASTRO | Leia | 879 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-01-22 | 2 |
| MARIO ALBERTO GONZALEZ BOLAÑOS | Rex | 1986 | desparasitacion | externa | 2026-02-10 | 2 |
| MARLENE GISELLE DE L PRENDAS ARCE | Negrito | 1072 | vacunacion | multiple_canina+rabia+tos_bordetella | 2022-12-13 | 2 |
| MARTHA DIAZ CALLE | SANDY | 451 | vacunacion | multiple_canina+rabia | 2023-04-18 | 2 |
| MARTHA DIAZ CALLE | SANDY | 451 | desparasitacion | externa | 2022-01-06 | 2 |
| MAUREEN MONGE ROSALES | Peyi | 950 | vacunacion | multiple_canina+rabia | 2025-02-24 | 2 |
| MAUREEN MONGE ROSALES | Peyi | 950 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-01-03 | 2 |
| MELANY DE LOS ANGELES SALAZAR MUÑOZ | Franchesco Alexander | 1430 | vacunacion | multiple_canina+rabia | 2025-03-15 | 2 |
| MELANY PAOLA QUIROS GONZALEZ | Bruno | 1485 | vacunacion | multiple_canina | 2024-07-29 | 2 |
| MELISSA ARTAVIA HERRERA | Maylo | 1015 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-16 | 2 |
| MELISSA LEON BUSTAMANTE | Brisa | 1148 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-10-12 | 2 |
| MELISSA VILLALOBOS ZAMORA | Kisha | 1752 | desparasitacion | interna | 2025-01-25 | 2 |
| MICHAEL ALBERTO ALVAREZ ONDOY | Sora | 1059 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-03-02 | 2 |
| MICHAEL ANDRES BARQUERO GONZALEZ | ANUK | 976 | vacunacion | multiple_canina+rabia | 2022-03-05 | 2 |
| MICHAEL VILLALOBOS ZAMORA | Lucio | 1403 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-17 | 2 |
| MONICA DE JESUS SOTO FLORES | Olivia | 1297 | vacunacion | tos_bordetella | 2023-12-17 | 2 |
| MONICA DE JESUS SOTO FLORES | Olivia | 1297 | vacunacion | multiple_canina | 2023-10-15 | 2 |
| MONICA ISABEL CALDERON ANTILLON | Max | 1299 | vacunacion | tos_bordetella | 2023-10-15 | 2 |
| MONICA SOLIS CHAN | LUNA | 658 | vacunacion | multiple_canina+rabia | 2023-05-21 | 2 |
| NATALIA VANESSA ROJAS JUAREZ | Camila | 1220 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-05-03 | 2 |
| NATALI SAENZ CRUZ | Viki | 1551 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-04-26 | 2 |
| NELSON MARTINEZ BARBOZA | Nina | 1229 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-08-07 | 2 |
| NICOLE CRISTINA MIRANDA RODRIGUEZ | Aldo | 1304 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-05-23 | 2 |
| NICOLE PAOLA CERDAS ESQUIVEL | Yuli | 1328 | vacunacion | multiple_canina+rabia | 2026-09-04 | 2 |
| OMAR ENRIQUE CARVAJAL FLORES | HOKO | 1418 | vacunacion | multiple_canina+rabia | 2025-03-16 | 2 |
| ORLANDO GONZALEZ ALVAREZ | Lorenzzo | 1396 | vacunacion | leucemia_felina+triple_felina | 2024-03-07 | 2 |
| PABLO SOTO ACOSTA | Totto | 1718 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-07-10 | 2 |
| PAOLA GONZALEZ BADELL | TOMMY | 852 | vacunacion | multiple_canina+rabia | 2022-10-16 | 2 |
| PINTO TOMAS MARTA EUGENIA | Romeo | 1207 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-09 | 2 |
| PRISCILA DE LOS ANGELES LEITON NAJERA | Memo | 1049 | vacunacion | multiple_canina+rabia | 2024-11-25 | 2 |
| PRISCILA ISABEL PICADO ZUÑIGA | Oriana | 1745 | vacunacion | leucemia_felina+rabia+triple_felina | 2026-08-16 | 2 |
| PRISCILLA PEREZ VARGAS | Oliva | 1311 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-18 | 2 |
| RANDY AGUILAR PICADO | Balú | 912 | vacunacion | multiple_canina+rabia | 2022-02-26 | 2 |
| RINA CAROLINA ARTAVIA JUAREZ | Claire | 1303 | vacunacion | multiple_canina+rabia | 2023-09-02 | 2 |
| ROBERTO CASTRO VARGAS | Morita | 886 | vacunacion | multiple_canina+rabia | 2023-05-14 | 2 |
| ROGER ANDRES MONTERO BRENES | Akira | 979 | vacunacion | leucemia_felina+triple_felina | 2024-10-13 | 2 |
| ROSA ELENA ZUÑIGA CALVO | Figo | 1427 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-04-28 | 2 |
| ROSA MARIA QUIROS PASTRAN | Sasha | 846 | vacunacion | multiple_canina+rabia+tos_bordetella | 2023-09-23 | 2 |
| ROY ALBERTO COLE BENAVIDES | Koby | 856 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-22 | 2 |
| ROYNER FERNANDO CHAVARRIA ROJAS | Teo | 1677 | vacunacion | multiple_canina+rabia | 2026-01-21 | 2 |
| SANTIAGO JOSE HERNANDEZ SOLANO | Sumi | 1552 | vacunacion | leucemia_felina+triple_felina | 2024-12-09 | 2 |
| SANTIAGO JOSE HERNANDEZ SOLANO | Sumi | 1552 | vacunacion | rabia+triple_felina | 2026-05-29 | 2 |
| SARA FERNANDEZ STELLER | Ewok | 1306 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-01-14 | 2 |
| SEBASTIAN COTO CONEJO | Sorbeto | 1445 | vacunacion | leucemia_felina+triple_felina | 2024-06-05 | 2 |
| SEBASTIAN ECHEVERRIA ROJAS | Mini | 1833 | vacunacion | multiple_canina+rabia+tos_bordetella | 2021-09-16 | 2 |
| SEBASTIAN NOE SOTO MADRIGAL | Obi | 1308 | vacunacion | multiple_canina | 2023-10-10 | 2 |
| SILVIA ELENA GAMBOA CORDERO | Stella | 1580 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-12-23 | 2 |
| SILVIA ELENA MONESTEL ROMAN | Hercules | 910 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-17 | 2 |
| SILVIA GONZALEZ AMADOR | Arenita | 1969 | desparasitacion | interna | 2021-09-26 | 2 |
| SILVIA MARIA MARTINEZ MONTOYA | Duko | 1526 | vacunacion | multiple_canina | 2024-09-25 | 2 |
| SILVIA ZUÑIGA JIMENEZ | Luna | 1293 | vacunacion | multiple_canina+rabia+tos_bordetella | 2024-12-20 | 2 |
| SOFIA LARA BRITO | Tambito | 1409 | vacunacion | leucemia_felina+triple_felina | 2024-04-01 | 2 |
| SOREL JULIANA MESEN PICADO | Leia | 1929 | desparasitacion | interna | 2025-12-12 | 2 |
| SOREL JULIANA MESEN PICADO | Leia | 1929 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-09-12 | 2 |
| SUSANA CINDY CASTILLO JIMENEZ | Nico | 1778 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-28 | 2 |
| SUSANA MARIA TORRES VARGAS | Milo | 1185 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-03-25 | 2 |
| SUSAN MARIA VILLALOBOS ZAMORA | Macarena | 1697 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-08-08 | 2 |
| TATIANA DEL PILAR SEGURA LOPEZ | Lilly | 1521 | vacunacion | leucemia_felina+triple_felina | 2024-09-15 | 2 |
| TATIANA MERINO LEON PAEZ | Nala | 1533 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-01-16 | 2 |
| TATIANA MERINO LEON PAEZ | Nala | 1533 | desparasitacion | interna | 2026-04-09 | 2 |
| VANESSA VILLALOBOS BRENES | Tokio | 1515 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-12-09 | 2 |
| VERNY JAVIER MORALES SOTO | Baggy | 1715 | vacunacion | multiple_canina+rabia | 2026-07-31 | 2 |
| VICTOR DANIEL DIAZ RIVEL | Lilo | 1815 | vacunacion | multiple_canina | 2026-02-24 | 2 |
| VICTORIA EUGENIA KIKUT GUTIERREZ | Bella | 1038 | vacunacion | leucemia_felina+rabia+triple_felina | 2025-12-02 | 2 |
| VICTORIA EUGENIA KIKUT GUTIERREZ | Nicole | 1057 | vacunacion | leucemia_felina+rabia+triple_felina | 2024-04-03 | 2 |
| WILFREDO DIAZ CRUZ | Cocoa | 1144 | vacunacion | multiple_canina+rabia+tos_bordetella | 2026-02-13 | 2 |
| YIRLANE PATRICIA VEGA ARTAVIA | NALA | 1007 | vacunacion | multiple_canina+rabia | 2023-03-19 | 2 |
| YULIETH GRACIELA AVILA SALAZAR | Hachi | 1803 | vacunacion | multiple_canina+rabia+tos_bordetella | 2025-12-02 | 2 |
| ZAIDA RODRIGUEZ RAYO | Candy | 613 | vacunacion | multiple_canina+rabia | 2024-05-13 | 2 |

---

## 4. Las desparasitaciones sin subtipo — NO SE TOCAN

Una desparasitación sin subtipo **no cierra el esquema anterior**: la vista de preventivos
vigentes compara `interna` con `interna` y `externa` con `externa`, así que una fila sin
subtipo deja la anterior viva y el recordatorio se vuelve a disparar. Es lo que pasaba con
Franco, que sí se corrigió porque Fiorela lo revisó.

La columna **«Subtipos del paciente»** dice qué subtipo usa esa mascota en el resto de su
historial; normalmente es el que corresponde, pero lo confirma Fiorela.

| Cliente | Mascota | N.º | Producto | Aplicada | Próxima | Subtipos del paciente |
|---|---|---|---|---|---|---|
| EIMY ARROYO MELENDEZ | Max | 2099 | 7502010421125  ENDOGARD 10 kg | 2026-12-11 | 2027-03-11 | interna |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | 7502010421125  ENDOGARD 10 kg | 2026-12-11 | 2027-03-11 | externa, interna |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | 7441003110977 DRONTAL PLUS 10KG | 2026-12-11 | 2027-03-11 | externa, interna |
| KHALIL AHMED TABASH MATAMOROS | Dante | 1617 | 7502010421125  ENDOGARD 10 kg | 2026-12-11 | 2027-03-11 | externa, interna |
| MARIA FERNANDA BOLAÑOS ECHAVARRIA | Camila | 1670 | 969 OVISTOP BLISTER 5 KG | 2026-12-11 | 2027-03-11 | interna |
| MARIA FERNANDA BOLAÑOS ECHAVARRIA | Camila | 1670 | 411 OVISTOP BLISTER 2 KG | 2026-12-11 | 2027-03-11 | interna |

