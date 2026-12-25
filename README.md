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

## Következő lépések

1. Ereszkinyúlás (a poligon kifelé tolása a skeleton előtt).
2. Szarufakiosztás és elemgenerálás.
3. Műveletközpontú elemmodell: minden megmunkálás típussal és szerszámmal
   (fúrás fúróval, vágás fűrésszel).
4. BTL-export a Weinmann gerendaszabászra, később BVN a Hundegger K1-re.
5. Dormer és becsatlakozó tetősíkok külön poligonról, síkösszemetszéssel.

Tervezési segédlet: statikai méretezést és engedélyezési tervet nem helyettesít.
