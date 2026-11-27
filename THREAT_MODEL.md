# Model zagrożeń

Chronione dane to poświadczenia OAuth, metadane profili, ścieżki projektów i identyfikatory sesji. Codex obsługuje poświadczenia w systemowym magazynie. Manager otrzymuje z IPC Codexa wyłącznie dane potrzebne do wyświetlenia i sterowania logowaniem. Parametry przeglądarkowego OAuth pozostają w procesie głównym.

Renderer ma własne źródło lokalne, ograniczoną listę komend i nie ma dostępu do Node. Wejścia z renderera i z App Server są nieufne. Akceptowane są stałe metody oraz identyfikatory powiązane z bazą. Uruchomienia klientów używają listy argumentów bez powłoki. Wybór projektu przechodzi przez dialog systemowy. Otwieranie adresu logowania wymaga HTTPS i dokładnej domeny oficjalnego dostawcy.

Systemowy magazyn i uprawnienia katalogów nie izolują procesów z tymi samymi uprawnieniami użytkownika. Złośliwy proces tego użytkownika może podmienić ustawienia lub pliki pomiędzy sprawdzeniem ścieżki i wykonaniem operacji. Klienci uruchomieni poza managerem pozostają poza jego kontrolą. Administrator systemu i zaufana instalacja Codexa znajdują się poza modelem ochrony aplikacji.
