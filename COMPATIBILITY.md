# Zgodność integracji

Analiza lokalna z 27 listopada 2026 — Windows 10 22H2, kompilacja 19045, x64. Codex CLI 0.172.0, VS Code 1.148.0 x64 i `openai.chatgpt` 26.1120.50957. Uruchomionych było 16 procesów Code, co nie określa liczby okien. W katalogu `Programs/OpenAI/Codex` znaleziono tylko podkatalog binarny CLI. Wstępna kontrola AppX nie wykazała aplikacji ChatGPT/Codex. Node 24.22.3 i npm 11.19.1 były dostępne. Cargo, Rust i narzędzia MSVC nie były dostępne.

| Operacja | CLI zarządzany przez manager | VS Code lokalny | Codex Desktop |
| --- | --- | --- | --- |
| Wykrywanie | Wersja z oficjalnej binarki | Wersja edytora i rozszerzenia z listy instalacji | Znane instalacje i wpisy Start w Windows |
| Uruchamianie | Nowa konsola w wybranym projekcie | Otwórz edytor | Otwórz wykrytą aplikację |
| Konto | App Server z osobnym CODEX_HOME na profil | Logowanie z poziomu rozszerzenia | Logowanie z poziomu aplikacji |
| Zmiana konta | Nowa konsola z karty profilu. Wspólne logowanie można zaktualizować po zamknięciu klientów | Manager weryfikuje zapisane logowanie profilu i otwiera zwykłe VS Code z tym katalogiem Codexa. Wymagane jest zamknięcie istniejącego edytora | Manager próbuje użyć wspólnego logowania lub wyświetla opcję autoryzacji w przeglądarce |
| Limity | account/rateLimits/read za pośrednictwem App Server | Niedostępne z managera | Niedostępne z managera |
| Sesje | thread/list i codex resume w obrębie profilu. Skrót do codex resume --all dla historii zwykłego CLI | Historia w rozszerzeniu | Historia w aplikacji |

`CODEX_HOME` jest dokumentowany dla CLI, rozszerzenia IDE i App Server. Samo istnienie zmiennej nie potwierdza kontroli nad profilem już działającego rozszerzenia, jego hostem zdalnym ani niezależnym oknem. WSL, SSH, Dev Containers i inne hosty zdalne pozostają poza lokalnym wykrywaniem. Nie potwierdzono sposobu przeładowania uwierzytelnienia dla trwających sesji IDE ani Desktop. Manager nie wymusza restartu.

Tryb `keyring` zleca przechowywanie Codexowi i zwraca błąd przy niedostępnym magazynie. Publiczny kod wydziela wpisy na podstawie kanonicznego katalogu Codexa. Tryb `auto` może zapisać plik awaryjny i nie jest używany przez Managera. Zmiana wspólnego logowania wymaga potwierdzenia. Monitorowanie korzysta z izolowanych katalogów.

### Przełączanie konta w otwartej sesji

`ccswap codex switch` podmienia plik `auth.json` i przy wykryciu uruchomionego Codexa wypisuje komunikat o ponownym uruchomieniu. Tryb `ccswap codex run` uruchamia osobny proces z prywatnym `CODEX_HOME`. Opis przełączenia w locie w dokumentacji ccswap dotyczy Claude Code. [Kod przełączania ccswap](https://github.com/errhythm/ccswap/blob/6fdecc116bf4eb9ab80afee4ac58f87e436ba70d/src/ccswap/codex.py#L819-L849) · [Tryb sesji ccswap](https://github.com/errhythm/ccswap/blob/6fdecc116bf4eb9ab80afee4ac58f87e436ba70d/docs/codex.md#session-mode-codex-run)

Eksperymentalne `accountSession/switch` w Codex 0.172.0 wybiera przestrzeń roboczą w obrębie istniejącego logowania i zatrzymuje załadowane wątki przy zmianie przestrzeni. Nie potwierdzono oficjalnego mechanizmu przeniesienia trwającego zadania pomiędzy dwoma kontami. [Codex 0.172.0 — przełączanie przestrzeni roboczej](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/README.md#workspace-switching-experimental)

W CLI z włączoną funkcją `CliResumeAccountCheck` wznowienie lub dołączenie do oznaczonego wątku wymaga zgodności zapisanej tożsamości użytkownika i przestrzeni roboczej z bieżącym logowaniem ChatGPT. Manifest rozszerzenia VS Code 26.1120.50957 udostępnia polecenia otwierania i tworzenia czatu. Wśród jego poleceń i w dokumentacji Desktop brak potwierdzonej operacji zmieniającej konto istniejącej rozmowy z zewnętrznego Managera. [Sprawdzenie konta przy wznawianiu w CLI](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/src/request_processors/thread_resume_account.rs) · [Polecenia Desktop](https://learn.chatgpt.com/docs/reference/commands)

- [OpenAI — uwierzytelnianie](https://learn.chatgpt.com/docs/auth)
- [OpenAI — App Server](https://learn.chatgpt.com/docs/app-server)
- [OpenAI — zmienne środowiskowe](https://learn.chatgpt.com/docs/config-file/environment-variables)
- [OpenAI — rozszerzenie IDE](https://learn.chatgpt.com/docs/codex/ide)
- [OpenAI — aplikacja desktopowa](https://learn.chatgpt.com/docs/app)
- [OpenAI — kod magazynu poświadczeń](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/storage.rs)
