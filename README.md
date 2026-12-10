# Zamówienia perfum

Strona do zbierania zamówień perfum od znajomych i panel do ich ogarniania. Działa na darmowym planie Netlify.

- **Strona dla klientów** (`/`): link można wysyłać i przesyłać dalej. Klient szuka zapachów (wyszukiwarka, filtry, marki), dodaje je do koszyka, wpisuje nick i wysyła. Nie widzi żadnych cen ani dopłat. Na tym samym urządzeniu może wrócić i zmienić albo anulować zamówienie.
- **Panel** (`/admin/`, na hasło): lista osób i ich zamówień, stawki na osobę (flakon, tester, Sospiro), automatyczne dopłaty z katalogu (+25 zł itd.), ręczna cena pojedynczej pozycji, status "zapłacone" (z dopłatą albo zwrotem, gdy coś się zmieni), suma całości, wiadomość do hurtowni, aktualizacja katalogu z eksportu Telegrama albo z Excela (.xlsx) / CSV. Można też dodać osobę ręcznie.
- **Wspólnicy**: każda osoba jest przypisana do wspólnika, panel liczy zarobek każdego z nich. Każdy wspólnik ma swój link dla klientów (`/?od=Imię`), więc zamówienia od jego znajomych trafiają od razu do niego.
- **Po dostawie**: zaznaczasz, czego nie przysłali, a panel liczy, ile zapłacić hurtowni, ile wziąć od osób i ile im oddać (podsumowanie dostawy do skopiowania).
- **Wymiana z aplikacją na komputer**: eksport i import osób w pliku `.json`, w tym samym formacie co aplikacja [zamowienia-perfum](https://github.com/bogdanbartek/zamowienia-perfum).
- **Powiadomienia na Telegramie** (opcjonalne): dostajesz wiadomość, gdy ktoś złoży, zmieni albo anuluje zamówienie. Klienci nie potrzebują Telegrama.

Dane trzymane są w Netlify Blobs, więc nie trzeba zakładać żadnej bazy.

## Wdrożenie na Netlify

1. Wrzuć ten folder do repozytorium na GitHubie (może być prywatne).
2. Na [app.netlify.com](https://app.netlify.com) wybierz **Add new site → Import an existing project** i wskaż repozytorium. Ustawienia builda zostaw domyślne, wszystko jest w `netlify.toml`.
3. Wejdź w **Site configuration → Environment variables** i dodaj:
   - `ADMIN_PASSWORD` - hasło do panelu (wymagane).
   - `TELEGRAM_BOT_TOKEN` - token bota (opcjonalnie, patrz niżej).
   - `TELEGRAM_CHAT_ID` - numer Twojego czatu z botem (opcjonalnie, patrz niżej).
   Najlepiej w polu **Scopes** zaznacz tylko **Functions**: zmienne są potrzebne wyłącznie funkcji serwerowej, a nie przy budowaniu strony.
4. Zrób ponowny deploy (**Deploys → Trigger deploy**), żeby zmienne zaczęły działać.
5. Gotowe: strona dla klientów to `https://twoja-nazwa.netlify.app/`, panel to `https://twoja-nazwa.netlify.app/admin/`. Nazwę strony zmienisz w **Site configuration → Change site name**.

Przeciągnięcie folderu na Netlify Drop nie wystarczy, bo nie uruchamia funkcji serwerowych. Wdrażaj przez GitHuba albo Netlify CLI (`npx netlify deploy --prod`).

### Build przerywa "Secrets scanning found secrets"

Netlify sprawdza, czy wartości zmiennych środowiskowych nie występują w plikach strony. Hasło i token są czytane tylko przez funkcję w chwili zapytania i nigdy nie trafiają do plików, więc takie "trafienie" to przypadkowa zbieżność, np. hasło będące kawałkiem nazwy perfum z katalogu. Dlatego `netlify.toml` wyłącza skanowanie dla `ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN` i `TELEGRAM_CHAT_ID` (`SECRETS_SCAN_OMIT_KEYS`). Mimo to warto mieć hasło dłuższe niż jedno słowo i nigdy nie wpisywać prawdziwych wartości do repozytorium.

## Powiadomienia na Telegramie

1. Na Telegramie napisz do **@BotFather**, wyślij `/newbot` i wybierz nazwę. Dostaniesz token.
2. Dodaj token na Netlify jako `TELEGRAM_BOT_TOKEN` i zrób ponowny deploy.
3. Otwórz swojego nowego bota i wyślij mu `/start`.
4. W panelu kliknij **Telegram**. Bot zapamięta Twój czat i wyśle wiadomość testową.

Bot nie odpowiada na `/start` sam z siebie, odezwie się dopiero po kliknięciu **Telegram** w panelu. Jeśli łączenie nie chce zadziałać, napisz do **@userinfobot**, skopiuj numer `Id` i dodaj go na Netlify jako `TELEGRAM_CHAT_ID`. Wtedy strona nie musi szukać Twojego czatu.

## Codzienne użycie

- Linki dla klientów kopiujesz przyciskiem **Linki dla klientów**: jest link ogólny i osobny dla każdego wspólnika. Wspólników wpisujesz po lewej w zakładce **Zamówienia osób** (oddzielone przecinkiem).
- Nowe zamówienia pojawiają się w panelu same (odświeżanie co 15 s) z plakietką "nowe".
- Nowe osoby dostają **stawki dla nowych osób** z lewej kolumny. Gdy zmienisz komuś stawkę, zostaje ona przy tej osobie.
- **Ceny hurtowni** (flakon, tester, Sospiro) i koszt wysyłki wpisujesz w lewej kolumnie pod stawkami. Panel liczy z nich koszt w hurtowni i zysk: na górze dla całego zamówienia, pod zamówieniem dla każdej osoby. Dopłaty z katalogu (+25 zł itd.) są doliczane i klientowi, i do kosztu hurtowni. Te same ceny trafiają do wiadomości do hurtowni.
- Przy każdym zapachu jest link **Fragrantica ↗**, który otwiera wyszukiwanie tego zapachu na Fragrantice (w panelu i na stronie dla klientów).
- Gdy przyjdzie paczka, włącz **Po dostawie: zaznaczam braki** i odznacz perfumy, których nie przysłali. **Podsumowanie dostawy** pokaże, ile zapłacić hurtowni, ile wziąć i ile oddać osobom, z podziałem na wspólników. **Wiadomość dla osoby** daje gotowy tekst z listą perfum i kwotą.
- Po rozliczeniu dostawy kliknij **Usuń wszystkie zamówienia**, żeby zacząć nową turę.
- **Eksportuj** / **Importuj osoby** zapisuje i wczytuje osoby w pliku `.json` (do wysłania wspólnikowi albo do aplikacji na komputer).

### Aktualizacja katalogu

Kliknij **Aktualizuj katalog** i wybierz plik. Strona dla klientów od razu pokaże nową listę, nowe perfumy są oznaczone zielonym "Nowe" (filtr **Tylko nowe**), a pozycje w zamówieniach są podpinane pod nowe nazwy tych samych perfum. To, czego już nie ma w katalogu, panel zaznacza na czerwono.

- **Telegram**: wyeksportuj kanał z Telegram Desktop (HTML) i wybierz `messages.html`.
- **Excel (.xlsx) albo CSV**, w jednym z dwóch układów:
  - **tabela z nagłówkiem**: wymagana kolumna `Nazwa` (albo `Produkt`, `Perfumy`). Opcjonalnie: `Marka`, `Pojemność`, `Stężenie` (EDP/EDT), `Płeć` (damskie / męskie / unisex / zestaw), `Tester` (tak / x / 1), `Sospiro` (tak), `Dopłata` (liczba w zł), `Dostępność` (wiersze z "brak" albo 0 są pomijane). Wiersz z samym `TESTERY DAMSKIE` itp. ustawia sekcję dla kolejnych wierszy, a nazwa zakładki (np. "Testery męskie") też jest brana pod uwagę.
  - **lista jak na Telegramie**: w jednej kolumnie nagłówki `DAMSKIE`, `MĘSKIE`, `UNISEX`, `TESTERY DAMSKIE`, `ZESTAWY`… i pod nimi nazwy perfum (z dopiskami typu `+25 ZŁ`).
  Stary format `.xls` trzeba najpierw zapisać w Excelu jako `.xlsx`. Przykłady są w `test/fixtures/`.

## Uruchomienie lokalnie

```
npm install
npx netlify dev
```

Testy (bez Netlify, na atrapie magazynu):

```
npm test
```

## Struktura

```
netlify.toml                  konfiguracja Netlify
netlify/functions/api.mjs     funkcja serwerowa pod /api/*
netlify/lib/core.mjs          logika API (zamówienia, panel, Telegram)
netlify/lib/default-catalog.json  katalog startowy (eksport z 23.11.2026)
public/index.html, shop.*     strona dla klientów
public/admin/                 panel
public/shared.js              parsery katalogu (Telegram, Excel, CSV) i wspólne funkcje
public/styles.css, fonts/     wygląd
test/run.mjs                  testy
test/fixtures/                przykładowe katalogi Excela (make.py je generuje)
```
