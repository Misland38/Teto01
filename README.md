# Teto01 – online 3D tetőtervező

Szabad alaprajzú tetőtervező böngészőben, SketchUp-jellegű felülettel:
nagy 3D tér, bal oldali eszköztár, ereszpoligon rajzolása a talajon,
szakaszonkénti hajlásszög (vagy oromfal), a tető weighted straight
skeletonnal generálódik.

## Futtatás

```bash
npm start
# majd böngészőben: http://localhost:8000
```

VS Code-ban a Live Server bővítménnyel is indítható (`index.html`).

## Tesztek

```bash
npm test
```

A geometriai mag (`src/geometry.js`) tesztei: téglalap azonos és eltérő
hajlásszögekkel, oromfal, sátortető, L alak homorú sarokkal.

## Felépítés

- `src/geometry.js` – weighted straight skeleton hullámfront-szimulációval:
  minden szakasz `s = cot(alfa)` sebességgel tolódik befelé, az események
  szakasz-összeomlások és homorú csúcsok osztódásai. A skeleton gráf lapjai
  a tetőfelületek.
- `src/app.js` – Three.js 3D nézet, rajzolás, kiválasztás, panel.
- `index.html`, `src/styles.css` – felület.

## Megvalósítva

- Ereszpoligon rajzolása, szakaszonkénti hajlásszög és oromfal-jelölés;
  az oromfal a gerincig fel van töltve fallal.
- Ereszkinyúlás (alapból 0,6 m), oromkinyúlással együtt.
- Külön Szaruzat fül kézi fapakolással, áttetsző tetősíkokkal. Automata
  szarufa nincs: először szelemenek tehetők be (talp-, közép- és
  taréjszelemen), paraméteresen, a tető módosítását követve.

## Következő lépések

1. Szarufák kézi bepakolása a Szaruzat fülön, madárszájjal és
   csatlakozásokkal, műveletlistával.
2. BTL-export a Weinmann gerendaszabászra, később BVN a Hundegger K1-re.
3. Dormer és becsatlakozó tetősíkok külön poligonról, síkösszemetszéssel.

Tervezési segédlet: statikai méretezést és engedélyezési tervet nem helyettesít.
