# Dziennik zmian

## 0.1.29 · 12 grudnia 2026

- CodexSwap wybiera najnowszą wykrytą wersję Codex CLI. Ponownie sprawdza instalacje przy otwieraniu czatu, konsoli lub lokalnej historii.

## 0.1.28 · 28 listopada 2026

- Konta, Limity i Przegląd pokazują liczbę dostępnych ręcznych resetów. Przycisk **Wykorzystaj reset** prosi o potwierdzenie wybranego konta i po wykonaniu odświeża limity.
- Gdy Codex nie potwierdzi wyniku, **Sprawdź wynik** ponawia to samo żądanie.
- Listy wyboru kont pokazują, ile limitu pozostało w głównych oknach, oraz oznaczają odczyty nieaktualne i niedostępne.

## 0.1.27 · 28 listopada 2026

- CodexSwap przekazuje interpretację ustawień `config.toml` zainstalowanemu Codexowi. Nowe sekcje zapisywane przez Codexa, w tym `[notice]`, mogą być wczytywane bez aktualizacji listy kluczy w CodexSwap.
- Komunikaty rozróżniają błędy składni TOML, ustawienia odrzucone przez Codexa i konflikty z izolacją kont.

## 0.1.26 · 28 listopada 2026

- Naprawiono błąd konfiguracji profilu, gdy Codex zapisze tryb zatwierdzania pojedynczego narzędzia połączonej aplikacji, np. GitHuba.

## 0.1.25 · 28 listopada 2026

- Odświeżanie limitów i sesji działa w tle. Wspólna historia pokazuje wyniki z kolejnych kont, gdy tylko są dostępne.
- Wspólna historia jest domyślnym widokiem w zakładce Sesje i w oknie otwierania sesji.
- Limity pokazują porównanie zużycia kont, kalendarz najbliższych resetów i konto z największym zapasem na nową sesję.
- Zakładka Skille ma wspólną listę, wyszukiwarkę i osobny wybór miejsca instalacji.
- Powiadomienia zawierają nazwę konta. W Automatyzacji można wysłać powiadomienie testowe Windows.
- Historia lokalnych zmian ustawień i profili wygasa po 10 minutach. Pozostałe zdarzenia są przechowywane przez ustawione od 1 do 7 dni.

## 0.1.24 · 28 listopada 2026

- Naprawiono otwieranie i wznawianie sesji **Codex CLI** oraz lokalnej historii CLI na Windows 11, uruchamiając konsolę bezpośrednio z flagą `CREATE_NEW_CONSOLE` i zachowując dokładne cytowanie argumentów oraz śledzenie PID procesu `codex.exe`.

## 0.1.23 · 27 listopada 2026

- Przy otwieraniu nowego lub zapisanego czatu można wybrać konto.
- W nagłówku czatu można wybrać model dla następnej wiadomości. Każda karta ma własny wybór modelu.
- Karty czatu mają tę samą wysokość co przycisk **Historia**.

## 0.1.22 · 27 listopada 2026

- Opcja **Inny komputer** na karcie konta pozwala potwierdzić logowanie Codexa z drugiego urządzenia przy użyciu jednorazowego kodu.

## 0.1.21 · 27 listopada 2026

- Przycisk **Kopiuj link** obok **Zaloguj** na karcie konta pozwala otworzyć logowanie Codexa w wybranej przeglądarce na tym komputerze.

## 0.1.20 · 27 listopada 2026

- W zakładce **Sesje** można rozpocząć nową rozmowę lub wznowić istniejącą w czacie CodexSwap.
- Otwórz kilka kart na różnych kontach. Każda karta ma własny szkic, odpowiedzi na żywo w Markdown i przycisk zatrzymania pracy Codexa.
- Czat wyświetla prośby Codexa o zgodę na wykonanie poleceń i zmiany plików. Rozmowę można też otworzyć jako powiązaną kopię na innym koncie.

## 0.1.19 · 27 listopada 2026

- Dodano mały przycisk w stopce bocznej do sprawdzania aktualizacji i instalowania wykrytej wersji.

## 0.1.18 · 27 listopada 2026

- Usunięto tryb demonstracyjny i jego symulowane działania z aplikacji.
- Odświeżono wygląd interfejsu i zrzuty ekranu w repozytorium.
- Usunięto poświaty i liczbę maksymalną z licznika klientów w panelu bocznym.

## 0.1.17 · 27 listopada 2026

- Menedżer akceptuje ustawienia modelu, poziomu rozumowania, podsumowania i szczegółowości zapisane przez Codexa w konfiguracji profilu.

## 0.1.16 · 27 listopada 2026

- Aplikacja sprawdza wydania na GitHubie, informuje o aktualizacji i uruchamia instalator po zatwierdzeniu i sprawdzeniu SHA-256.
- Zakładka **Sesje** pozwala trwale usunąć wybrany lokalny zapis rozmowy po potwierdzeniu.
- Lista pokazuje datę i godzinę ostatniej aktywności i pozwala sortować sesje według czasu, nazwy, konta lub ulubionych.
- Przycisk **Nowa sesja** otwiera uruchamianie CLI dla wybranego profilu.

## 0.1.15 · 27 listopada 2026

- **Importuj wszystkie** kopiuje skille z wybranego repozytorium do wskazanego katalogu Codexa.
- Import zastępuje zainstalowany skill, gdy jego nowa wersja numeryczna w pliku SKILL.md jest wyższa.
- Zakładka **Limity** pokazuje adresy e-mail pod nazwami kont.

## 0.1.14 · 27 listopada 2026

- Zakładka **Skille** pokazuje skille standardowego Codexa, zarządzanych profili i wybranego lokalnego repozytorium.
- Skille można importować z lokalnego repozytorium lub z publicznego linku na GitHubie. Import zachowuje pliki pomocnicze i chroni istniejące skille przed nadpisaniem.
- Uproszczono nagłówki i uporządkowano nawigację.

## 0.1.13 · 27 listopada 2026

- Historia sesji akceptuje liczniki podpowiedzi o dostępności modeli zapisywane przez Codex w konfiguracji profilu.
- Lista sesji odświeża się po powrocie do Managera. Jeśli odczyt historii się nie uda, Manager wskazuje profil i przyczynę.

## 0.1.12 · 27 listopada 2026

- Manager akceptuje decyzje o zaufaniu do projektu zapisywane przez Codex w konfiguracji profilu.
- **Wspólna historia** pokazuje rozmowy z profili i grupuje powiązane kopie według ostatniej aktywności. Można otworzyć rozmowę na wybranym koncie w CLI, VS Code lub Codex Desktop.

## 0.1.11 · 27 listopada 2026

- **Otwórz VS Code z tym kontem** uruchamia zwykłe VS Code z zapisanym profilem Codexa i dotychczasowymi ustawieniami edytora.
- Aktualizacja wspólnego logowania i otwieranie Codex Desktop proponują osobne logowanie w przeglądarce, gdy trzeba autoryzować konto we wspólnym katalogu.

## 0.1.10 · 27 listopada 2026

- **Zamknij wszystkie procesy Codexa** w oknie wyboru konta prosi VS Code o zamknięcie, kończy procesy Codexa i wskazuje ewentualne pozostałe blokady.
- **Otwórz Codex Desktop** stosuje zweryfikowane wspólne konto przed uruchomieniem klienta.

## 0.1.9 · 27 listopada 2026

- **Kontynuuj na innym koncie** otwiera nową sesję CLI na wybranym profilu i kopiuje ostatnie wiadomości tekstowe z sesji źródłowej.
- **Otwórz VS Code z tym kontem** stosuje wybrane wspólne logowanie i uruchamia zwykłe VS Code z jego ustawieniami.
- Komunikat o blokadzie wspólnego logowania wskazuje wykryte procesy. Manager czeka na zakończenie własnego serwera przed sprawdzeniem procesów.

## 0.1.8 · 27 listopada 2026

- **Wybierz konto** zapisuje profil w Managerze także przy otwartych sesjach. Menu uruchomienia oferuje CLI i osobną instancję lokalnego VS Code na tym profilu.
- **Zaktualizuj wspólne logowanie** ustawia i weryfikuje konto dla kolejnych uruchomień klientów ze wspólnym katalogiem Codexa. Start Desktop z wybranego profilu wymaga potwierdzenia konta w domyślnym katalogu Windows.

## 0.1.7 · 27 listopada 2026

- **Otwórz nową sesję CLI** wyświetla ostatnie sesje profilu z wyszukiwaniem i pozwala rozpocząć od zera w wybranym folderze. Okno zawiera także skrót do historii zwykłego CLI.
- Przeorganizowano nawigację i karty kont. Główny przycisk uruchamia wybór sesji, a identyfikator workspace jest dostępny w rozwijanych szczegółach.

## 0.1.6 · 27 listopada 2026

- Manager odświeża profile, w których Codex zapisał stan wykrywania czytnika ekranu i tryb piaskownicy Windows. Karty i ekran limitów pokazują przyczynę rozpoznanych błędów odświeżania.

## 0.1.5 · 27 listopada 2026

- Ekran limitów odczytuje konto zwykłego CLI z jego magazynu i pokazuje, czy odpowiada ono któremuś z zarządzanych profili. Pokazuje wykorzystane i pozostałe procenty, osobne pule oraz blokady zgłoszone przez Codexa.
- Ostatnie wysokie pomiary zapisane przez sesje są widoczne do czasu resetu, z datą pomiaru i przestrzenią przy utworzeniu. Można otworzyć konsolę wybranego profilu bezpośrednio z ekranu limitów.
- Przy dodawaniu konta można podać identyfikator przestrzeni z `/status`, aby ograniczyć logowanie do właściwej przestrzeni.

## 0.1.4 · 27 listopada 2026

- **Wybierz dla CLI** w trybie globalnym sprawdza rzeczywisty identyfikator przestrzeni w standardowym katalogu Codexa. Nowy proces weryfikuje zapisane logowanie przed oznaczeniem wyboru.
- **Otwórz nową sesję CLI** uruchamia konsolę w profilu z karty, również gdy otwarte są inne sesje tego profilu.
- Ręczne odświeżenie pobiera limity przy otwartej konsoli. Manager porównuje tożsamość użytkownika i identyfikator przestrzeni z odczytem limitów. Po aktualizacji usuwa próbki zapisane przed tą weryfikacją.

## 0.1.3 · 27 listopada 2026

- **Ustaw w zwykłym CLI** aktualizuje po potwierdzeniu logowanie używane przy standardowym uruchomieniu Codexa. Przy zmianie konta otwiera oficjalne logowanie, sprawdza konto i przestrzeń roboczą, a w razie potrzeby zapisuje ustawienie systemowego magazynu.
- Manager wstrzymuje zmianę, jeśli wykrywa uruchomione klienty.

## 0.1.2 · 27 listopada 2026

- Sesje zarządzanego profilu wczytują się automatycznie i są sortowane według ostatniej aktywności. Lista uwzględnia lokalne źródła CLI, IDE, exec i App Server w katalogu profilu.
- Menu konta otwiera jego ostatnie sesje. Osobny skrót uruchamia oficjalny wybór sesji CLI spoza Managera.

## 0.1.1 · 27 listopada 2026

- Okna limitów pokazują procent pozostały do wykorzystania, zgodnie z Codex `/status`. Dymek podaje również rzeczywisty procent zużycia.
- Ręczne odświeżenie informuje o profilach pominiętych z powodu otwartej konsoli. Czas synchronizacji zmienia się po pobraniu danych o limitach.

## 0.1.0 · 27 listopada 2026

- Pierwsze wydanie Windows x64 z dziewięcioma ekranami, lokalnym SQLite i demonstracją.
- Izolowane profile i oficjalny przepływ logowania, limity oraz sesje CLI.
- Osobne adaptery lokalnej diagnostyki CLI, VS Code i Codex Desktop.
- Zasobnik, powiadomienia, historia, eksport aktywności i kontrola środowiska aplikacji.
