# Znane ograniczenia

- Wydanie i testy obejmują Windows x64. Nie przygotowano pakietów macOS/Linux, kompilacji Rust/Tauri ani rozszerzenia VS Code Companion.
- Zarządzane operacje CLI wymagają sprawdzonego protokołu wersji 0.172.0. Nowsze i starsze wersje są wykrywane, ale ich funkcje zarządzania pozostają niedostępne do weryfikacji.
- Adapter VS Code sprawdza domyślną lokalną instalację i indeks rozszerzeń. Nie wykrywa zdalnego hosta rozszerzeń, własnych katalogów rozszerzeń, liczby okien ani postępu zadań. Adapter Desktop szuka lokalnego wpisu aplikacji OpenAI w menu Start. Na komputerze testowym nie wykryto oficjalnego Desktop.
- Manager uruchamia zwykłe lokalne VS Code po weryfikacji zapisanego profilu. Wcześniej otwarte okna VS Code trzeba zamknąć. Desktop używa wspólnego logowania Windows. Aktywne konto w już uruchomionym oknie IDE lub Desktop jest widoczne w samym kliencie.
- Manager ochrania własne okna CLI na podstawie PID konsoli. Status zadań w oknach otwartych poza managerem jest nieznany. Ponowne użycie PID przez system może zachowawczo zablokować operację.
- App Server nie przekazuje w tym przepływie niezawodnych typowanych kodów HTTP ani nagłówka Retry-After. Manager stosuje lokalny backoff i odróżnia nieudane odczyty od potwierdzonych limitów. Nie klasyfikuje błędu jako awarii usługi lub tymczasowego throttlingu bez potwierdzenia.
- Instalacje klientów są wykrywane z przewidzianych ścieżek i PATH. W tej wersji nie ma edytora ścieżek, alternatywnego terminala ani konfigurowalnego hosta zdalnego.
- Tryb DEMO przedstawia przypadki wykorzystania i integracji. Powiadomienie w tym trybie pojawia się w interfejsie. Natywne powiadomienia są dostępne dla rzeczywistych zdarzeń monitoringu.
- Odczyt limitów sprawdzono z zalogowanymi profilami i rzeczywistym kontem zwykłego CLI. Lista wysokiego zużycia obejmuje lokalne pliki rollout JSONL ze standardowego katalogu, w folderach z ostatnich ośmiu dni. Manager sprawdza do 12 ostatnio modyfikowanych spośród 100 najnowszych nazw i ostatnie 4 MiB każdego pliku. Starsze, zarchiwizowane, skompresowane i zdalne sesje mogą być pominięte. Publikowany EXE nie jest podpisany.
