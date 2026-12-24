# Live Quiz

Antwoordformulier en scorebord voor een quizavond. De vragen staan in je eigen PowerPoint op de tv;
je vrienden vullen hun antwoorden in op hun telefoon. De app kijkt na en houdt de stand bij.
Gemaakt met React, Vite, TypeScript en Supabase.

## Zo speel je

1. Zet je vragen en antwoorden klaar op `#/host`, in dezelfde volgorde als je PowerPoint.
2. Klik op **Open tv-scherm** en sleep dat venster naar de tv. Je vrienden scannen de QR-code.
3. Start de ronde en ga naar je PowerPoint. Spelers gaan zelf naar de volgende vraag en kunnen
   antwoorden aanpassen tot jij de ronde sluit.
4. Klik op **Sluit de ronde**, controleer de foute antwoorden en klik op **Toon de uitslag**.
5. Herhaal per ronde. Na de laatste ronde toon je het podium.

Gebruik in Windows **Win + P > Uitbreiden** (Mac: gebruik de tv als apart beeldscherm). Zo staan PowerPoint
en het tv-scherm op de tv en blijft de bediening, met alle antwoorden, op je laptop.

Bedien het spel steeds in dezelfde browser: die onthoudt dat jij de host bent.

## Vragen invoeren

```
# Aardrijkskunde
Hoofdstad van Frankrijk ; Parijs / Paris
# Muziek
Band van Highway to Hell ; AC\/DC
```

- Eén vraag per regel: `vraag ; antwoord`. Een regel met `#` begint een ronde. Zonder zulke regels
  verdeelt de app de vragen zelf, standaard 10 per ronde.
- `/` scheidt meerdere goede antwoorden. Hoort de streep bij het antwoord, typ dan `\/`. Een puntkomma wordt `\;`.
- Hoofdletters, accenten en leestekens tellen niet mee. Eén typefout mag bij antwoorden vanaf 5 tekens.
  Getallen moeten kloppen; `5` en `vijf` zijn gelijk.

## Supabase instellen

1. Maak een gratis project op [supabase.com](https://supabase.com), bij voorkeur in een Europese regio.
2. Open **SQL Editor**, plak de inhoud van [`supabase/schema.sql`](supabase/schema.sql) en klik op **Run**.
3. Zet bij **Authentication > Sign In / Providers** de optie **Anonymous sign-ins** aan.
4. Zoek bij **Project Settings** de project-URL en de **publishable** (of **anon**) sleutel op.

Gebruik nooit de `secret`- of `service_role`-sleutel. De publieke sleutel is zichtbaar in de browser;
dat hoort zo, de RLS-regels beveiligen de gegevens.

- Gratis projecten pauzeren na ongeveer een week zonder gebruik. Controleer je project een dag voor de quiz.
- Supabase beperkt het aantal anonieme aanmeldingen per uur per internetverbinding (standaard 30).
  Dat is genoeg voor een quizavond, maar let erop als je vaak test in privévensters.

## Lokaal draaien

Nodig: Node.js 22.12 of nieuwer.

```
npm install
cp .env.example .env    # vul de URL en publieke sleutel in
npm run dev
```

Testen met telefoons op dezelfde wifi: `npm run dev -- --host` en open op je laptop het **Network**-adres,
niet `localhost`. Anders werkt de QR-code niet.

`npm test` draait de tests, inclusief het echte SQL-script in een lokale Postgres.

## Demo zonder installatie

`npm run demo` maakt `dist/pubquiz-demo.html`: één bestand met laptop, tv en telefoon naast elkaar. De schermen zijn
de echte app; de database, de QR-scan, de PowerPoint en drie medespelers zijn nagebootst (map `demo/`).

## Online zetten met Vercel

1. Log op [vercel.com](https://vercel.com) in met GitHub en kies **Add New > Project**.
2. Importeer deze repository. Vercel herkent Vite; de instellingen kun je laten staan.
3. Voeg bij **Environment Variables** `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` toe.
4. Klik op **Deploy**. Elke push naar `main` zet daarna automatisch een nieuwe versie online.

Wijzig je de variabelen later, start dan een nieuwe deploy: ze worden tijdens het bouwen ingelezen.
