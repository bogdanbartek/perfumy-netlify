# Zamówienia perfum

Strona do zbierania zamówień perfum od znajomych i panel do ich ogarniania. Działa na darmowym planie Netlify.

- **Strona dla klientów** (`/`): link można wysyłać i przesyłać dalej. Klient szuka zapachów (wyszukiwarka, filtry, marki), dodaje je do koszyka, wpisuje nick i wysyła. Nie widzi żadnych cen ani dopłat. Na tym samym urządzeniu może wrócić i zmienić albo anulować zamówienie.
- **Panel** (`/admin/`, na hasło): lista osób i ich zamówień, stawki na osobę (flakon, tester, Sospiro), automatyczne dopłaty z katalogu (+25 zł itd.), ręczna cena pojedynczej pozycji, status "zapłacone", suma całości, wiadomość do hurtowni, aktualizacja katalogu z eksportu Telegrama. Można też dodać osobę ręcznie.
- **Powiadomienia na Telegramie** (opcjonalne): dostajesz wiadomość, gdy ktoś złoży, zmieni albo anuluje zamówienie. Klienci nie potrzebują Telegrama.

Dane trzymane są w Netlify Blobs, więc nie trzeba zakładać żadnej bazy.

## Wdrożenie na Netlify

1. Wrzuć ten folder do repozytorium na GitHubie (może być prywatne).
2. Na [app.netlify.com](https://app.netlify.com) wybierz **Add new site → Import an existing project** i wskaż repozytorium. Ustawienia builda zostaw domyślne, wszystko jest w `netlify.toml`.
3. Wejdź w **Site configuration → Environment variables** i dodaj:
   - `ADMIN_PASSWORD` - hasło do panelu (wymagane).
   - `TELEGRAM_BOT_TOKEN` - token bota (opcjonalnie, patrz niżej).
   - `TELEGRAM_CHAT_ID` - numer Twojego czatu z botem (opcjonalnie, patrz niżej).
4. Zrób ponowny deploy (**Deploys → Trigger deploy**), żeby zmienne zaczęły działać.
5. Gotowe: strona dla klientów to `https://twoja-nazwa.netlify.app/`, panel to `https://twoja-nazwa.netlify.app/admin/`. Nazwę strony zmienisz w **Site configuration → Change site name**.

Przeciągnięcie folderu na Netlify Drop nie wystarczy, bo nie uruchamia funkcji serwerowych. Wdrażaj przez GitHuba albo Netlify CLI (`npx netlify deploy --prod`).

## Powiadomienia na Telegramie

1. Na Telegramie napisz do **@BotFather**, wyślij `/newbot` i wybierz nazwę. Dostaniesz token.
2. Dodaj token na Netlify jako `TELEGRAM_BOT_TOKEN` i zrób ponowny deploy.
3. Otwórz swojego nowego bota i wyślij mu `/start`.
4. W panelu kliknij **Telegram**. Bot zapamięta Twój czat i wyśle wiadomość testową.

Bot nie odpowiada na `/start` sam z siebie, odezwie się dopiero po kliknięciu **Telegram** w panelu. Jeśli łączenie nie chce zadziałać, napisz do **@userinfobot**, skopiuj numer `Id` i dodaj go na Netlify jako `TELEGRAM_CHAT_ID`. Wtedy strona nie musi szukać Twojego czatu.

## Codzienne użycie

- Link dla klientów kopiujesz przyciskiem **Kopiuj link dla klientów**.
- Nowe zamówienia pojawiają się w panelu same (odświeżanie co 15 s) z plakietką "nowe".
- Nowe osoby dostają **stawki dla nowych osób** z lewej kolumny. Gdy zmienisz komuś stawkę, zostaje ona przy tej osobie.
- **Ceny hurtowni** (flakon, tester, Sospiro) i koszt wysyłki wpisujesz w lewej kolumnie pod stawkami. Panel liczy z nich koszt w hurtowni i zysk: na górze dla całego zamówienia, pod zamówieniem dla każdej osoby. Dopłaty z katalogu (+25 zł itd.) są doliczane i klientowi, i do kosztu hurtowni. Te same ceny trafiają do wiadomości do hurtowni.
- Przy każdym zapachu jest link **Fragrantica ↗**, który otwiera wyszukiwanie tego zapachu na Fragrantice (w panelu i na stronie dla klientów).
- Po złożeniu zamówienia w hurtowni kliknij **Usuń wszystkie zamówienia**, żeby zacząć nową turę.
- Nowy katalog: wyeksportuj kanał z Telegram Desktop (HTML), w panelu kliknij **Aktualizuj katalog** i wybierz `messages.html`. Strona dla klientów od razu pokaże nową listę.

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
public/shared.js              parser eksportu Telegrama i wspólne funkcje
public/styles.css, fonts/     wygląd
test/run.mjs                  testy
```
