# Audyt bezpieczeństwa · 0.1.0

Przegląd i testy przeprowadzono 27 listopada 2026 na Windows x64. Zakres objął renderer, IPC, uruchamiane procesy, poświadczenia, ścieżki, bazę, monitoring, zewnętrzne wywołania, adaptery i pakiet NSIS. Audyt jest wewnętrzny i nie stanowi certyfikacji.

| Ryzyko | Lokalizacja i skutek | Zmiana | Ponowna weryfikacja |
| --- | --- | --- | --- |
| Wysokie | Renderer mógłby wystawić dane i operacje procesu głównego | Sandbox, izolowany preload, kontrola pochodzenia IPC, stałe polecenia, CSP, blokada zewnętrznych żądań i nawigacji | E2E sprawdza brak Node w rendererze, odrzucenie niedozwolonego polecenia i blokadę połączenia |
| Wysokie | Nieprawidłowe konto po ponownym logowaniu mogłoby otrzymać historię poprzedniego konta | Weryfikacja tożsamości i obszaru roboczego przed użyciem profilu, próba wylogowania nowej tożsamości przy niezgodności | Test odrzuca drugi obszar roboczy i sprawdza pozostawienie pierwotnego powiązania |
| Wysokie | Przekierowany katalog lub awaryjny plik uwierzytelniania mógłby zmienić miejsce zapisu | Oddzielny CODEX_HOME, wymagany keyring i walidacja kanonicznej ścieżki. Przerwanie przy nieoczekiwanym config.toml lub auth.json | Testy odrzucają przejście do katalogu nadrzędnego, junction i podstawiony plik |
| Średnie | Argumenty powłoki i niesprawdzone adresy logowania mogłyby uruchomić niewłaściwą operację | Tablice argumentów bez shell, ścisłe identyfikatory wznowienia, dokładne domeny HTTPS | Testy wykluczają podstawione identyfikatory i adresy. Próba konsoli sprawdziła projekt ze spacjami |
| Średnie | Dwie operacje mogłyby przeplatać zmiany poświadczeń lub dane testowe | Jedna instancja, blokada operacji, zapamiętanie PID konsoli, odmowa rzeczywistych komend w DEMO | Test backendu obejmuje aktywną konsolę. Test natywny próbuje dodać profil w DEMO przez IPC i dostaje odmowę |
| Średnie | Błąd sieci mógłby zostać uznany za wyczerpanie subskrypcji | Ocena na podstawie potwierdzonej próbki, bez klasyfikacji surowych błędów jako limitu. Backoff i oznaczenie starych danych | Testy mock App Server obejmują błąd, timeout, brak danych oraz deduplikację limitu |
| Średnie | GHSA-g3hv-75wg-m249 dotyczył minimatch w narzędziu pakującym | Lockfile wymusza poprawioną wersję 11.0.1 tylko dla zakresu objętego zgłoszeniem | Powtórzono budowę NSIS po korekcie. npm audit pełny i produkcyjny nie wykazały znanych luk |
| Niskie | Raport lub log mógłby zawierać sekrety z odpowiedzi Codexa | Projekcja pól, stałe komunikaty i eksport typów zdarzenia z czasem, bez surowych odpowiedzi i treści sesji | Testy używają sztucznych sekretów i sprawdzają wynik projekcji oraz komunikat błędu |

W wydaniu Windows wyłączono uruchamianie jako Node, argumenty inspektora Node, opcje Node z otoczenia i dodatkowe uprawnienia `file://`. Pakiet wymaga ASAR i sprawdzania jego integralności. Instalator jest niepodpisany, a opublikowany hash potwierdza zgodność plików z tą kompilacją, nie tożsamość wydawcy.

Pozostałe ograniczenia obejmują procesy z uprawnieniami tego samego użytkownika, możliwość zmiany ścieżki pomiędzy kontrolą i użyciem, zaufanie do lokalnych programów z PATH, brak inwentaryzacji ruchu oficjalnych klientów i brak niezależnego przeglądu. Diagnostyka ACL sprawdza reguły typu Allow dla trzech szerokich grup Windows. Nie oblicza efektywnych uprawnień wszystkich użytkowników i całej hierarchii. Wynik dostępności szyfrowania systemowego nie potwierdza utworzenia wpisu w magazynie Codexa.

[Model zagrożeń](THREAT_MODEL.md) · [Wyniki testów](TEST_REPORT.md) · [Zgłoszenie biblioteki minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249)
