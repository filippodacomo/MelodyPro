# Melody Pro

Arrangiatore musicale personale: web app installabile su iPhone e PC.
Requisiti: repository `filippodacomo/requisiti`, cartella `melody-pro`.

## Stato: fasi 2–3 — generatore e interfaccia
- Schermate: Home, Parametri generali, Regole melodiche (semplice e avanzata), Strumenti e mix, Player.
- Generatore di melodia con regole; accompagnamento Rock, Pop, Blues, Jazz.
- Suoni per accordi e melodia: chitarra acustica, elettrica pulita, saturata, distorta, metal, pianoforte.
- Salvataggio automatico sul dispositivo.

## Sviluppo
```bash
npm install
npm run dev      # server locale
npm test         # test della logica musicale
npm run build    # versione da pubblicare in dist/
```

Crediti dei suoni: `public/samples/CREDITS.md`.
