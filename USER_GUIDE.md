# Podręcznik

1. Otwórz **Integrations** i wybierz **Scan clients**. Przy zgodnym Codex CLI pojawi się wsparcie zarządzanego logowania.
2. W **Accounts** wybierz **Add account**, wpisz nazwę, wybierz kolor i kliknij **Continue**. Następnie wybierz **Sign in with OpenAI**. Zakończ logowanie w przeglądarce, używając konta odpowiadającego profilowi.
3. **Wybierz konto** na karcie zapisuje profil w Managerze i otwiera opcje uruchomienia. **Otwórz nową sesję CLI** wyświetla zapisane sesje profilu i pozwala rozpocząć sesję w wybranym folderze. **Otwórz VS Code z tym kontem** używa zapisanego logowania profilu oraz zwykłych ustawień VS Code. Zamknij istniejące okna edytora, aby uruchomić go na wybranym koncie. W trybie niezależnym domyślny profil integracji CLI ustawia się w **Automatyzacja**.
4. W **Limity** kliknij **Odśwież**, aby pobrać limity również przy otwartej konsoli. Na karcie rozwiń **ChatGPT workspace**, żeby porównać identyfikator z polem o tej samej nazwie w `/status`. Dymek nad paskiem zawiera czas resetu. Ręczne odświeżenie od razu pobiera nową próbkę. Automatyczne odczyty zwalniają po błędach.
5. W **Sessions** wybierz profil albo przejdź z menu konta przez **Recent sessions**. Lista wczytuje się automatycznie i zaczyna od ostatnio aktualizowanych sesji. Możesz wyszukiwać sesje, oznaczyć ulubione, otworzyć katalog lub kontynuować sesję CLI w przypisanym profilu. **Open local CLI history** otwiera oficjalny wybór sesji z katalogu używanego przez CLI poza Managerem.
6. Wybierz **Explore demo**, aby wypróbować sześć fikcyjnych kont, ostrzeżenia i awarię integracji. **Exit demo** przywraca widok rzeczywisty.

Ctrl+K otwiera wyszukiwarkę ekranów i profili. W **Settings** możesz przełączyć język i motyw, włączyć zasobnik oraz ustawić retencję historii.

## Wspólna historia

W **Sesje → Wspólna historia** zobaczysz rozmowy zapisane w zalogowanych profilach, a także w historii Desktop, jeśli jego wspólne logowanie odpowiada dodanemu profilowi. Wybierz **Otwórz na wybranym koncie**, a następnie wskaż konto i aplikację. Lista łączy powiązane kopie rozmowy i pokazuje ostatnio zapisaną wersję.

Jeśli konto lub aplikacja korzysta z innego katalogu, Manager zapisuje w nim powiązaną kopię wiadomości tekstowych i otwiera klienta. Każda kopia ma własny identyfikator Codexa. W VS Code rozmowa jest dostępna w historii panelu Codexa. Desktop korzysta z konta ustawionego we wspólnym logowaniu. Wspólna historia jest dostępna w Managerze i w oknie wyboru sesji CLI.

## Gdy czat zgłasza wyczerpanie limitu

W **Limity → Odśwież** sprawdź **Zwykły Codex CLI** oraz karty zarządzanych profili. Manager dopasowuje standardowe logowanie po użytkowniku i przestrzeni roboczej. Dwie osoby w tej samej przestrzeni mogą mieć różne odczyty. Na ekranie widać procent wykorzystany oraz pozostały w każdym oknie.

W sekcji **Wysokie zużycie odnotowane w sesjach** porównaj czas resetu z komunikatem w czacie. Sekcja pokazuje pomiary od 80% z lokalnych sesji, czas pomiaru i workspace zapisany przy utworzeniu wątku. Historia pomiarów przeżywa zmianę logowania w kliencie. Po czasie resetu pomiar znika z listy.

Jeśli na liście kont brakuje logowania, w czacie CLI odczytaj e-mail i pełne **ChatGPT workspace** przez `/status`. W **Konta → Dodaj konto** wpisz identyfikator workspace i zaloguj się wskazanym e-mailem. Z ekranu **Limity** przy dowolnym zalogowanym profilu można wybrać **Otwórz nową sesję CLI**.

## Wspólne logowanie zwykłego Codex CLI

W oknie **Użyj wybranego konta** użyj **Zamknij wszystkie procesy Codexa**, jeśli aplikacje blokują zmianę wspólnego konta. Zapisz pracę przed potwierdzeniem. Manager poprosi VS Code o zamknięcie, zakończy procesy Codexa i wskaże pozostałe blokady. **Otwórz Codex Desktop** i **Zaktualizuj wspólne logowanie** najpierw próbują użyć zapisanej wspólnej sesji. Gdy potrzebna jest autoryzacja, wybierz **Autoryzuj wspólne logowanie w przeglądarce**. Manager potwierdzi konto oraz obszar roboczy i zapisze nowe logowanie we wspólnym magazynie systemowym Codexa.

Potwierdzone konto jest dostępne przy kolejnym uruchomieniu zwykłego CLI i rozszerzenia VS Code korzystającego z tego samego katalogu. **Otwórz Codex CLI** uruchamia CLI w osobnym katalogu wybranego profilu. Codex Desktop na Windows używa domyślnego katalogu `%USERPROFILE%\.codex`. [Dokumentacja aplikacji Windows](https://learn.chatgpt.com/docs/windows/windows-app#share-config-auth-and-sessions-with-wsl)
