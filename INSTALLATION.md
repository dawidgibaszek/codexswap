# Instalacja

Pobierz instalator dla Windows x64 z [najnowszego wydania na GitHubie](https://github.com/dawidgibaszek/codexswap/releases/latest). Instalator NSIS jest niepodpisany. Porównaj sumę SHA-256 pobranego pliku z plikiem `SHA256SUMS.txt` dostępnym w tym samym wydaniu.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\CodexSwap-Setup-0.1.29-win-x64.exe'
```

Uruchom instalator, wybierz katalog i otwórz **Codex Manager** z menu Start. Do uruchomienia potrzebny jest tylko Windows. Zarządzanie kontami wymaga osobnej instalacji Codex CLI. CodexSwap wybiera najnowszą wykrytą wersję.

## Odinstalowanie i dane

Przed odinstalowaniem zatrzymaj monitorowanie, wyłącz autostart i zamknij własne konsole CLI. Jeśli chcesz usunąć poświadczenia z systemowego magazynu, usuń profile z interfejsu. Dla profili, które korzystały z logowania, aplikacja wykona oficjalne wylogowanie. Powodzenie operacji wymaga dostępności zgodnego klienta.

Odinstaluj aplikację z ustawień **Aplikacje** systemu Windows. Instalator pozostawia historię i dane profili. Katalog danych wydania to `%APPDATA%\Codex Manager`, a uruchomienia z kodu źródłowego używają `%APPDATA%\codex-manager`. Jeżeli dane nie są potrzebne i użytkownik wylogował profile, można usunąć odpowiedni katalog aplikacji. Nie usuwaj domyślnego katalogu Codexa w katalogu domowym.

## Kopia i odzyskiwanie

Zamknij managera i uruchomione przez niego konsole. Kopia katalogu danych zawiera sesje i metadane osobowe. Zachowaj ją na szyfrowanym nośniku. Po przywróceniu na ten sam komputer użyj tej samej ścieżki katalogu danych. Klucze systemowe są związane z użytkownikiem i środowiskiem, więc po przeniesieniu na inny komputer może być konieczne ponowne logowanie. Przed działaniami na niespójnej bazie zachowaj pliki SQLite razem z ewentualnym WAL.
