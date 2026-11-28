# Bezpieczeństwo

Logowanie obsługuje oficjalny Codex App Server. Sekrety OAuth pozostają w Codexie i systemowym magazynie. Manager przechowuje odcisk tożsamości konta i obszaru roboczego. Jeśli operator poda inne konto podczas ponownego logowania, manager blokuje użycie profilu i próbuje wylogować nowo zalogowane konto.

Renderer używa sandboxa, izolacji kontekstu i restrykcyjnego CSP. Główne okno ładuje zasoby z własnego protokołu, a filtr WebRequest blokuje ruch HTTP, HTTPS i WebSocket z renderera. Polecenia IPC mają zamkniętą listę funkcji i sprawdzają źródło, identyfikatory, typy i dozwolone wartości. Adres logowania trafia ze zweryfikowanego wywołania App Server do przeglądarki systemowej. Stan i parametry OAuth pozostają w procesie głównym.

Manager sprawdza ścieżkę profilu i blokuje operację przy wykryciu pliku `auth.json`. Dla zarządzanego `config.toml` sprawdza składnię TOML, lokalizację danych profilu, adresy usług OpenAI i magazyn poświadczeń `keyring`. Odrzuca przekierowania, dowiązania twarde konfiguracji i pliki powyżej 2 MiB. Pozostałe ustawienia interpretuje zainstalowana wersja Codexa. Po inicjalizacji serwera Manager sprawdza, czy Codex wczytał konfigurację. SQLite używa transakcji i dziennika WAL.

Zmiana wspólnego logowania zwykłego CLI wymaga potwierdzenia w natywnym oknie. Wykryte procesy CLI, VS Code i Desktop blokują operację. Po oficjalnym logowaniu Manager weryfikuje konto i przestrzeń roboczą, a ustawienie magazynu zapisuje przez App Server z kontrolą wersji pliku konfiguracji. Codex może usunąć swój dotychczasowy plik logowania po zapisie do magazynu systemowego. Zmiana konfiguracji i logowanie przeglądarkowe są odrębnymi operacjami. Kontrola procesów nie blokuje ponownego uruchomienia klienta w trakcie logowania.

Zgłoszenie problemu powinno zawierać wersję managera i klienta, platformę i rodzaj operacji. Usuń sekrety, dane profili i treść sesji z materiałów diagnostycznych.

[Model zagrożeń](THREAT_MODEL.md) · [Wynik audytu](SECURITY_AUDIT.md)
