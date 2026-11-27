# Architektura

Electron 45 uruchamia lokalny interfejs React i TypeScript w odizolowanym rendererze. Preferowany Tauri wymagałby Rusta i narzędzi MSVC, których nie było na komputerze. SQLite pochodzi z wbudowanego `node:sqlite`. Vite buduje statyczne zasoby. Geist jest wbudowany lokalnie, a ikony pochodzą z Lucide.

| Komponent | Odpowiedzialność |
| --- | --- |
| `desktop/main.mjs` | Protokół lokalny, IPC, dialogi, okno, zasobnik, powiadomienia i diagnostyka środowiska |
| `desktop/preload.cjs` | Most z metodami dostępu do aplikacji, bez dostępu do Node w rendererze |
| `desktop/adapters/` | Niezależne adaptery CLI, VS Code i Desktop ze wspólnymi metodami wykrywania i otwierania |
| `desktop/platform.mjs` | Kontrola ścieżek, detekcja procesów i uruchamianie programów |
| `desktop/protocol.mjs` | App Server przez JSONL stdin/stdout, timeouty i projekcja jawnych pól |
| `desktop/service.mjs` | Koordynator profili, monitor, sesje, diagnostyka i wykluczanie równoległych operacji |
| `desktop/store.mjs` | Profile, ustawienia, cache, ulubione, historia, PID konsoli i powiązanie profilu z tożsamością |
| `src/` | Dziewięć ekranów, motywy, polski i angielski interfejs oraz demonstracja w pamięci |

Operacja CLI uzyskuje blokadę w procesie głównym. App Server startuje w katalogu profilu z ograniczonym środowiskiem, wymaganym trybem `keyring` i wyłączonymi eksporterami. Manager weryfikuje konto przez `account/read`. Nowy proces CLI używa tego samego katalogu profilu. Dotychczasowe procesy pozostają w swoich katalogach. Uwierzytelnienie podczas używania konsoli tego samego profilu jest blokowane.

Odczyt limitu jest oznaczony źródłem i czasem. Przy błędzie manager zachowuje poprzednią próbkę i wydłuża odstęp między kolejnymi odczytami. Powiadomienia są deduplikowane według zdarzenia i czasów resetu. Odnowienie wymaga potwierdzenia dostępności przez backend. Historia operacji przechowuje typ zdarzenia i czas.

DEMO używa własnego stanu w rendererze. Podczas DEMO backend wstrzymuje automatyczny monitoring i odrzuca polecenia modyfikujące rzeczywiste dane.
