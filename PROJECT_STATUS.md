# Stan projektu

Stan wydania 0.1.8 dla Windows x64, 27 listopada 2026. Menu konta może po potwierdzeniu i oficjalnym logowaniu zaktualizować konto zwykłego Codex CLI.

1. Zidentyfikowano CLI, VS Code i rozszerzenie oraz brak wykrytej aplikacji Desktop. Brak lokalnego toolchaina Tauri.
2. Zweryfikowano udokumentowany App Server, tryb keyring oraz izolację CODEX_HOME.
3. Macierz zapisana w [COMPATIBILITY.md](COMPATIBILITY.md).
4. Model zagrożeń zapisany w [THREAT_MODEL.md](THREAT_MODEL.md).
5. Wdrożono Electron, React, TypeScript i SQLite z kontrolowanym IPC.
6. Przygotowano lokalne fonty, motywy, obsługę klawiatury i dostępne elementy GUI.
7. Powierzono zapis sekretów systemowemu magazynowi oficjalnego Codexa.
8. Wdrożono tworzenie profili, wyszukiwanie, sortowanie, filtr, edycję i usuwanie.
9. Adapter CLI wykrywa obsługiwaną wersję i otwiera konsole w kontekście profilu.
10. Adapter VS Code wykrywa lokalny edytor i rozszerzenie i otwiera klienta.
11. Adapter Desktop obsługuje wykrywanie i otwieranie wpisu OpenAI na Windows.
12. Monitor odczytuje limity CLI przez oficjalny interfejs, z pamięcią próbek i backoff.
13. Koordynator rozróżnia wybór w managerze, domyślny profil CLI i uruchomione konsole.
14. Dostarczono dziewięć ekranów i kreator.
15. DEMO działa na osobnym stanie i blokuje rzeczywiste operacje managera.
16. Wdrożono natywne powiadomienia CLI, zasobnik i preferencje monitorowania.
17. Przeszły testy funkcjonalne i integracyjne.
18. Przeszły testy zabezpieczeń i odzyskiwania transakcji wymienione w [TEST_REPORT.md](TEST_REPORT.md).
19. Sprawdzono wszystkie ekrany i wygenerowano 17 zrzutów.
20. Zakończono wewnętrzny [audyt bezpieczeństwa](SECURITY_AUDIT.md).
21. Usunięto wykazane problemy pakowania, izolacji testów i obsługi procesu testowego.
22. Zbudowano niepodpisany instalator NSIS, sprawdzono spakowaną aplikację i przygotowano hashe oraz SBOM.
23. Dodano instrukcje instalacji, użytkowania, prywatności i dokumentację techniczną.
24. Wyniki i luki funkcjonalne zapisano w [raporcie testów](TEST_REPORT.md) i [ograniczeniach](KNOWN_LIMITATIONS.md).
