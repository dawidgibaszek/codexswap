# Prywatność

Manager nie posiada własnego backendu internetowego, analityki, reklam ani webhooków. Zasoby interfejsu są lokalne. W trybie DEMO przetwarza wyłącznie dane demonstracyjne.

Zainstalowana aplikacja sprawdza publiczne wydania przez API GitHuba przy uruchomieniu i po wybraniu opcji w Ustawieniach. Po potwierdzeniu pobiera instalator z GitHuba. Zapytania o aktualizacje nie zawierają danych profili ani sesji.

Codex App Server i Codex CLI mogą nawiązywać własne połączenia potrzebne do odczytu danych konta, limitów i pracy użytkownika. Browser OAuth zaczyna się na `auth.openai.com` lub `chatgpt.com`, a oficjalny klient obsługuje lokalny callback. Manager nie wykonuje bezpośrednich żądań do usług ChatGPT. Domena zweryfikowana przy lokalnym uruchomieniu logowania to `auth.openai.com`. Po jawnym wyborze wspólnego logowania Codex może uaktualnić poświadczenia zwykłego CLI w systemowym magazynie i ustawić tryb magazynu w jego konfiguracji.

SQLite zawiera nazwę, kolor, inicjały, opcjonalny e-mail i plan, stan logowania, odcisk tożsamości, odczyty limitów, ustawienia, identyfikatory ulubionych sesji i typy zdarzeń z datami. Te dane pozostają w katalogu danych aplikacji i podlegają uprawnieniom użytkownika Windows. Logi i eksport aktywności zawierają wyłącznie identyfikator lokalnego zdarzenia, jego typ i czas. Odpowiedzi App Server mogą zawierać dodatkowe pola. Manager przekazuje do interfejsu wyłącznie wybrane metadane.

Ochrona SQLite na poziomie pliku zależy od systemu i szyfrowania dysku. Wyczyszczenie historii nie jest bezpiecznym nadpisaniem fizycznych bloków dysku. Katalogi Codexa mogą zawierać lokalną historię sesji.

Lista sesji wyświetla tytuł zwrócony przez Codexa, jeśli jest dostępny. Tytuły służą do wyszukiwania w bieżącym oknie. Manager nie zapisuje ich w SQLite ani w logach.

Po wybraniu innego miejsca docelowego Manager przekazuje Codexowi wiadomości tekstowe wybranej rozmowy przez tymczasowy plik w lokalnym katalogu docelowym. Docelowy Codex zapisuje nowy wątek. Manager usuwa plik tymczasowy po operacji. SQLite przechowuje identyfikatory powiązanych wątków i miejsc zapisu.

Pełne odświeżenie odczytuje również bieżące logowanie zwykłego CLI oraz lokalne pomiary limitów z katalogu `sessions` w jego katalogu stanu. Manager czyta nagłówek i końcowy fragment pliku, a do interfejsu przekazuje identyfikatory sesji i przestrzeni oraz metadane okien limitów. Treść rozmowy nie trafia do interfejsu, logu ani SQLite. Odczyt wspólnego konta i pomiary z sesji pozostają w pamięci Managera.
