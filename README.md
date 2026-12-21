# Fél lény

Kétszemélyes játék két telefonra, böngészőben: https://blkvl01.github.io/fel-leny/

Egy lényt irányítotok ketten. Az egyikőtök látja a pályát, de nem mozog. A másik mozog, de a falakat nem látja.

## Így indul

1. Az egyik telefonon: **Szoba nyitása**.
2. A másik beolvassa a QR-kódot, vagy beírja az 5 betűt.
3. Legyetek ugyanazon a Wi-Fin. Ha az nem engedi a kapcsolatot, az egyik telefon osszon meg netet a másiknak.

Egy gépen, billentyűzettel: https://blkvl01.github.io/fel-leny/ketto.html

## Szobák

Három szobatípus váltja egymást, körönként nehezebben.

| Szoba | Mit kell tenni | Ami nehezedik |
|---|---|---|
| Járat | A Szem a zöld kapuhoz vezeti a Testet | több és mozgó tüske, nagyobb pálya, álkapuk |
| Alvó | Suttogva elosonni az alvó mellett | két alvó, tovább üldöznek |
| Rés | Egymás mellé tett telefonok között átdobni a lényt | gyorsabban omló szikla, tüske a két telefon között |

Sebzéskor a lény torzul, és szerepet cseréltek. A hetedik torzulásnál vége. A Rés teljesítése egyet meggyógyít.

## Felépítés

Nincs build és nincs külső programkönyvtár.

| Fájl | Feladat |
|---|---|
| `src/world.js` | pályák, távolságmező, végigjárhatóság |
| `src/sim.js` | játékszabályok, csak a szobát nyitó telefonon fut |
| `src/net.js` | WebRTC; az egymásra találáshoz a nyilvános PeerJS-közvetítőt használja |
| `src/render.js`, `src/shaders.js` | WebGL2: kőtextúrák, lágy árnyék, sugárkövetett falak és lény |
| `src/rig.js` | a lény járása és torzulásai |
| `src/main.js`, `src/input.js`, `src/audio.js`, `src/qr.js` | képernyők, döntés és mikrofon, hang, QR-kód |

A mikrofon jelét csak a telefon méri, a hangerő számértéke megy át a társhoz, hang nem.

## Látvány

- **Szín:** sötét petrol és csontszín, borostyán a lény fénye. Zöld csak a cél, vörös csak a veszély.
- **Betű:** Anybody, mert a szélessége változtatható: a cím ugyanúgy torzul, mint a lény.
- **Sötét téma:** a játék a fényről és a vakságról szól, ezért nincs világos változata.

## Ellenőrzés

`python -m http.server 8137`, majd `http://localhost:8137/tests/teszt.html`. Kész, ha az utolsó sor: „Minden rendben”.
