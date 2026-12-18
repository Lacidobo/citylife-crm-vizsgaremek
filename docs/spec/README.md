# Modul-specifikációk

Minden modulhoz egy fájl készül a régi Worker kódjából kinyert viselkedés alapján:
végpont/akció, bemenet (zod), kimenet, érintett táblák, jogosultság, mellékhatások, hibakódok
(magyar üzenetekkel), állapotgép. A szándékos eltéréseket a `DEVIATIONS.md` gyűjti.

Sorrend: auth → lead-életciklus → párosítás → ingatlanok → SMS/naptár → értesítések → dokumentumok
→ Fresh Meat → névnap → audit → admin.
