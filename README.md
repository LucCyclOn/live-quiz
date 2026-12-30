# Live Quiz

Antwoordformulier en scorebord voor een quizavond. De vragen staan in je eigen PowerPoint op de tv;
je vrienden lezen ze ook op hun telefoon en vullen daar hun antwoord in. De app kijkt na en houdt de stand bij.
Gemaakt met React, Vite, TypeScript en Supabase.

## Zo speel je

1. Zet je vragen en antwoorden klaar op `#/host`, in dezelfde volgorde als je PowerPoint.
2. Klik op **Open tv-scherm** en sleep dat venster naar de tv. Je vrienden scannen de QR-code.
3. Klik op **Start** (de eerste vraag gaat meteen open) en toon de vraag in je PowerPoint. Spelers sturen
   één antwoord in; dat staat vast en ze kunnen niet vooruit.
4. In de bediening zie je wie er klaar is. De vraag blijft open tot jij op **Sluit vraag 1** klikt; dan ziet
   iedereen op de telefoon goed of fout. Is iemand weg, klik dan op **Doet niet mee**.
5. Ga in PowerPoint naar de volgende vraag en klik in de bediening op **Open vraag 2**, enzovoort.
   Een fout antwoord alsnog goedkeuren kan altijd; de speler ziet dat meteen.
6. Klik na de laatste vraag van een ronde op **Toon de stand**. Na de laatste ronde toon je het podium.

Gebruik in Windows **Win + P > Uitbreiden** (Mac: gebruik de tv als apart beeldscherm). Zo staan PowerPoint
en het tv-scherm op de tv en blijft de bediening, met alle antwoorden, op je laptop.

Bedien het spel steeds in dezelfde browser: die onthoudt dat jij de host bent.

## Vragen invoeren

```
# Aardrijkskunde
Hoofdstad van Frankrijk ; Parijs / Paris
# Muziek
Band van Highway to Hell ; AC\/DC
# Inschatten
Hoeveel procent van de aarde is water? ; 71% [65-75]
```

- Eén vraag per regel: `vraag ; antwoord`. Een regel met `#` begint een ronde. Zonder zulke regels
  verdeelt de app de vragen zelf, standaard 10 per ronde.
- Begin een vraag met je eigen nummer (`2.1 Hoeveel…` of `5. Hoeveel…`) en de app toont dat nummer. Zonder eigen
  nummer telt de app door over alle rondes.
- Spelers zien de tekst van een vraag zodra jij hem opent. Het antwoord en de marge zien ze pas na het sluiten.
- Zet `[2 punten]` achter de naam van een ronde, zoals `# AI slop [2 punten]`, en elk goed antwoord in die ronde
  levert 2 punten op. Zonder toevoeging is het 1 punt. Het maximum is 10.
- `/` scheidt meerdere goede antwoorden. Hoort de streep bij het antwoord, typ dan `\/`. Een puntkomma wordt `\;`.
- Bij een inschattingsvraag zet je de marge tussen blokhaken achter het antwoord: `99% [95-100]`. Elk getal van
  95 t/m 100 is dan goed, ook als `95%`, `95,5` of `ongeveer 96`. Twee getallen (`90 of 95`) is fout. Na het
  sluiten zien spelers het precieze antwoord en de marge.
- Bij een vraag met marge zien jij en de spelers ook wie er het verst naast zat: die neemt 3 slokken. Bij gelijke
  afstand zijn dat er meer. Wie geen getal invult, telt niet mee.
- Hoofdletters, accenten en leestekens tellen niet mee. Eén typefout mag bij antwoorden vanaf 5 tekens.
  Getallen moeten kloppen; `5` en `vijf` zijn gelijk.

## Slok uitdelen

- Wie als eerste het goede antwoord gaf, krijgt na het sluiten van de vraag een melding en tikt aan wie een slok
  moet nemen. Daarna ziet iedereen op de telefoon wie er drinkt; jij ziet het in de bediening.
- Kiezen kan tot je de volgende vraag opent of de stand toont. In de bediening zie je of er nog gekozen wordt.
- Keur je een eerder antwoord alsnog goed, dan mag die speler uitdelen, tenzij de slok al vergeven is.
- Niet bij inschattingsvragen (daar drinkt wie er het verst naast zit) en niet in een stemronde.

## Stemronde

```
# Who's most likely to [stemmen]
Wie komt altijd te laat?
Wie wordt als eerste beroemd?
```

- Zet `[stemmen]` achter de naam van de ronde en typ daaronder alleen de vragen, zonder antwoord.
- Open je een vraag, dan zien de spelers alle namen, ook hun eigen naam. Een verstuurde stem staat vast.
- Sluit jij de vraag, dan tonen de telefoons en de bediening wie de meeste stemmen kreeg, met de aantallen.
  Die speler moet drinken; bij een gelijke stand iedereen met de meeste stemmen. Wie op wie stemde ziet niemand in de app, ook de host niet.
- Een stemronde levert geen punten op. Wie op 'Doet niet mee' staat, is niet te kiezen.

## Supabase instellen

1. Maak een gratis project op [supabase.com](https://supabase.com), bij voorkeur in een Europese regio.
2. Open **SQL Editor**, plak de inhoud van [`supabase/schema.sql`](supabase/schema.sql) en klik op **Run**.
3. Zet bij **Authentication > Sign In / Providers** de optie **Anonymous sign-ins** aan.
4. Zoek bij **Project Settings** de project-URL en de **publishable** (of **anon**) sleutel op.

Komt er een nieuwe versie van `schema.sql`, voer hem dan opnieuw uit. Bestaande quizzen blijven staan.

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

## Online zetten met Vercel

1. Log op [vercel.com](https://vercel.com) in met GitHub en kies **Add New > Project**.
2. Importeer deze repository. Vercel herkent Vite; de instellingen kun je laten staan.
3. Voeg bij **Environment Variables** `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` toe.
4. Klik op **Deploy**. Elke push naar `main` zet daarna automatisch een nieuwe versie online.

Wijzig je de variabelen later, start dan een nieuwe deploy: ze worden tijdens het bouwen ingelezen.
