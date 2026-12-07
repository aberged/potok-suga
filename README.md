# potok šuga

Šuga za članove grupe koji su tu: primer igre na **uživo sobi** Potok aplikacije. Napravljena je po šablonu [potok-vite](https://github.com/aberged/potok-vite/tree/align-alt-descriptions): Vite, TypeScript, Tailwind, daisyUI sa prefiksom `d-` i lit-html.

Svi koji imaju igru otvorenu su krugovi sa svojom slikom u areni. Jedan je šuga, u crvenom krugu, i dodirom je prenosi na drugog. Ko je upravo postao šuga stoji sekund i po, pa onaj drugi stigne da pobegne. Runda traje minut, a pobeđuje ko je najkraće bio šuga.

- Tastatura: strelice ili WASD, kad se klikne u arenu.
- Miš: igrač trči ka pokazivaču dok se dugme drži. U celom ekranu klik zaključava pokazivač, a pokret miša vodi nišan.
- Telefon: prst prevučen bilo gde ispod trake je džojstik.

## Kako igra koristi sobu

Soba ništa ne čuva i nema server koji bi vodio igru, pa svaka strana sama vodi deo igre:

- **Svoj krug vodi svaka strana sama.** Pomera ga 60 puta u sekundi, a gde je javlja sa `broadcast` 20 puta u sekundi dok se kreće, inače jednom u sekundi. Ostale strane ga crtaju gde je verovatno sada, po poslednjoj poruci i brzini, i glatko ga dovode do sledeće. Limit je 60 poruka u sekundi po strani, ali svaka isporuka košta server, pa igra šalje koliko treba, a ne koliko sme.
- **Igru vodi domaćin**: član sa najmanjim `profile_id` u poslednjem `onPresence`. Svaka strana to izračuna iz iste liste, pa se ne dogovaraju. Samo domaćin odlučuje ko je šuga, kad počinje i kad se završava runda i koliko je ko bio šuga. Igru šalje pri svakoj promeni i ponavlja je svake sekunde, pa je dobije i onaj ko kasni. Vremena u poruci su ono što je ostalo, ne trenutak, jer se satovi uređaja razlikuju.
- **Kad domaćin ode**, domaćin postaje sledeći najmanji `profile_id`, koji već ima poslednju igru i nastavlja istu rundu. Nov domaćin bez igre sekund i po čeka staru, pa tek onda počinje ispočetka, i za to vreme ne šalje ništa.
- **Više strana istog profila**: `onPresence` ima jedan red po profilu, a gledaočeve druge strane čuju njegove poruke. Svaka poruka zato nosi nasumičan id strane i trenutak kad je ušla. Igra najnovija strana, a starija pokazuje „Igraš u drugom prozoru“ i dugme „Igraj ovde“. Domaćin koji tako ustupa mesto prvo pošalje igru, da nova strana nastavi istu rundu.
- **Strana koja nije na ekranu izlazi iz sobe** (`leaveLive`), a kad se vrati, ulazi opet (`joinLive`). Skrivena strana ništa ne šalje: kao domaćin bi zaustavila igru, a kao igrač bi stajala i čekala da je uhvate.
- **Sadržaju poruke se ne veruje.** Potok jamči pošiljaoca, a `data` je ono što je druga strana poslala: brojevi se proveravaju i seku na arenu, a poruka nekoga ko nije u sobi se ne gleda.
- **Ono što treba i sutra ide u vrednosti.** Na kraju runde domaćin upiše jednu vrednost `{kind: "suga-runda", round, ended_at, players}`, a „Rezultati“ pokazuju poslednjih deset rundi svima, i onima koji dođu kasnije. Ako su dve strane na trenutak mislile da su domaćin, ista runda se pokaže jednom.

Igru igraju samo članovi grupe. Gost dobija „Prijavi se da igraš“, a član koji nije u grupi poruku da igraju samo članovi.

Ceo ekran radi na webu. Potokova aplikacija za telefon ga odbije ili odmah zatvori, i igra tada ostaje u okviru kao pre.

## Brzi start

```sh
npm install
npm run dev      # lokalno, na portu 5182, uz dev mock potok API-ja
npm test
npm run build    # tsc + vite build → dist/potok-build.html
```

U dev mock-u uživo soba su kartice istog pregledača. Otvori `/` i `/?viewer=member` jednu pored druge: to su dva igrača. Sa `?bot=1` kartica igra sama, pa se runda može probati i u jednom pregledaču, na primer `/?viewer=reader&bot=1`.

Objavljivanje: u grupi otvori **Uredi grupu**, na kartici **Opis** uključi **Opis je aplikacija (API)**, klikni **Otpremi ZIP**, izaberi `dist/potok-build.html` i sačuvaj.

## Jezici

Stranica Potoka upisuje jezik u `<html lang>` okvira: `sr`, `sr-Cyrl` ili `en`. Reči su u `src/i18n.ts`. Srpski je referenca, a ćirilica se računa iz njega i važi samo za reči aplikacije, nikad za imena igrača ni tastere.

U dev režimu jezik se bira sa `?lang=en` ili `?lang=sr-Cyrl`.

## Struktura

| Fajl | Šta je |
|---|---|
| [index.html](index.html) | koren aplikacije i opis za karticu linka, koji mora da bude u `<body>` |
| [src/main.ts](src/main.ts) | ulaz |
| [src/app.ts](src/app.ts) | petlja igre: pomera svoj krug, pušta sobu da odluči i pošalje, crta |
| [src/net.ts](src/net.ts) | uživo soba: ko je tu, šta se šalje i prima, domaćin, strane istog profila |
| [src/game.ts](src/game.ts) | pravila i oblik poruka |
| [src/physics.ts](src/physics.ts) | arena, stubovi i kretanje |
| [src/input.ts](src/input.ts) | tastatura, miš, zaključan pokazivač i džojstik |
| [src/render.ts](src/render.ts) | arena na canvasu, u bojama teme stranice |
| [src/hud.ts](src/hud.ts) | traka, kartice i rezultati (lit-html) |
| [src/results.ts](src/results.ts) | odigrane runde u vrednostima |
| [src/i18n.ts](src/i18n.ts) | reči |
| `src/*.test.ts` | vitest testovi; `net.test.ts` igra sobu sa više strana u jednom procesu |
| [src/dev-tools.ts](src/dev-tools.ts), [src/dev-theme.css](src/dev-theme.css) | samo za dev: jezik, bot i `window.sugaDebug()` |
| [src/potok.ts](src/potok.ts), [src/potok-dev.ts](src/potok-dev.ts), [vite.config.ts](vite.config.ts) | iz šablona (potok-vite 99bf504), bez izmena |

## Licenca

MIT, vidi [LICENSE](LICENSE).

Build nosi i licence koda koji pakuje: pun tekst licence lit-html-a (BSD-3-Clause) na vrhu skripte, a u CSS-u napomene Tailwind CSS-a i daisyUI-ja (MIT).
