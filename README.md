# Texas Hold'em – pokerbord med kode

Et pokerbord med 6 pladser til dig og dine venner. Man opretter et bord, får en kode på 5 tegn og sender den videre. Vennerne skriver koden og deres navn. Ingen konto, intet login.

- Texas Hold'em, blinds 5/10 kr, buy-in 500 kr (spillepenge)
- Chips: 5 × 50 kr, 15 × 10 kr, 16 × 5 kr og 20 × 1 kr = 500 kr
- Synlig dealer og dealerknap
- Serveren blander og deler kortene, så ingen kan se de andres hulkort
- Mister man forbindelsen eller genindlæser siden, kommer man tilbage på sin plads
- 30 sekunder pr. tur

## Prøv det på din egen computer

1. Installér Node.js (version 18 eller nyere) fra nodejs.org.
2. Åbn en terminal i denne mappe og skriv:
   ```
   npm install
   npm start
   ```
3. Gå ind på http://localhost:3000

Vil du spille med andre på samme wifi, skal de bruge din computers IP-adresse i stedet for localhost, for eksempel http://192.168.1.23:3000.

## Læg det på nettet gratis (Render)

1. Opret en gratis konto på github.com, og læg mappen op som et nyt repository. Det er nemmest med "Add file → Upload files". Mappen `node_modules` skal ikke med.
2. Opret en gratis konto på render.com, og vælg **New → Web Service**.
3. Vælg dit repository, og udfyld:
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
4. Når Render er færdig, får du en adresse som `https://poker-bord.onrender.com`. Den sender du til dine venner.

Med den gratis plan går serveren i dvale efter 15 minutter uden besøg. Det første besøg derefter tager cirka et minut at vække. Bordene ligger i serverens hukommelse, så de forsvinder, hvis serveren genstarter eller går i dvale. Så opretter I bare et nyt bord.

Andre steder, der kan køre Node.js med WebSockets, virker også, for eksempel Railway eller Fly.io.

## Filer

- `server.js` – serveren, der styrer bordene, kortene og reglerne
- `public/engine.js` – pokerreglerne: indsatser, sidepuljer og hændernes styrke
- `public/index.html` – selve bordet i browseren
