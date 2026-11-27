# Raport z testów i weryfikacji wizualnej

Windows 10 x64 · 27 listopada 2026 · Codex CLI 0.172.0.

| Sprawdzenie | Zakres |
| --- | --- |
| Node Test Runner | 19 testów. Obejmują również odczyt po zapisaniu ustawień Codexa na Windows, odrzucenie nieobsługiwanej konfiguracji, dwóch użytkowników wspólnej przestrzeni, wymaganie wskazanej przestrzeni przy logowaniu, odrębne pule i blokady oraz odczyty z sesji o różnych czasach resetu |
| Vitest | 7 testów. Stan DEMO, reset okien limitu oraz dostępny pasek pozostałego limitu, w tym zaokrąglanie i wartości graniczne |
| Playwright | 4 testy. Obejmują nawigację, odczyty limitów, wyszukiwanie i wybór sesji CLI, przekazanie profilu i identyfikatora sesji do backendu, zachowanie po anulowaniu wyboru folderu, start aplikacji oraz izolację IPC |
| Oficjalny klient | Zainicjowano lokalny proces App Server w pustym katalogu i odczytano stan bez konta oraz listę sesji. Rozpoczęto i anulowano logowanie, weryfikując domenę zwracaną przez klienta |
| Konsola Windows | Oficjalny mechanizm startu konsoli otrzymał ścieżkę programu i katalog projektu ze spacjami. Testowy proces potwierdził oczekiwany katalog roboczy |
| VS Code | Testowy proces potwierdził katalog profilu i osobny katalog konfiguracji edytora. Zainstalowane rozszerzenie Codex uruchomiło się w izolowanej instancji z pustym magazynem testowym |
| Zależności | Pełny i produkcyjny npm audit bez znanych luk w dniu testu |
| Pakiet Windows | Uruchomiono EXE z katalogu win-unpacked z tymczasowym katalogiem danych. Potwierdzono otwarcie SQLite i załadowanie aplikacji przez wpis diagnostyczny zapisywany po inicjalizacji okna. Odczytano fuses z gotowej binarki |

Poza testami automatycznymi sprawdzono ścieżkę odświeżania Managera na czterech już zalogowanych profilach oraz odrębnym logowaniu zwykłego CLI, używając tymczasowej bazy Managera. W oknie aplikacji potwierdzono widoczność rzeczywistego odczytu sesji oraz jego czasu resetu. Test nie wysyłał wiadomości ani nie zmieniał logowania. Nie wykonywano testów zdalnego hosta VS Code, zainstalowanego Codex Desktop, TLS i Retry-After, instalacji i odinstalowania systemowego ani testów na macOS/Linux.

## Publiczne zrzuty trybu DEMO

- [Przegląd](artifacts/screenshots/public/overview.png)
- [Konta](artifacts/screenshots/public/accounts.png)
- [Wybór aplikacji](artifacts/screenshots/public/open-account.png)
- [Limity](artifacts/screenshots/public/usage.png)
- [Sesje](artifacts/screenshots/public/sessions.png)
