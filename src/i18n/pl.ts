import type { Messages } from './en';

/** Polish UI strings. Must define every key from `en`. */
export const pl: Messages = {
  'app.name': 'Pixio',
  'app.tagline': 'Edytor pixel fontów',

  'menu.file': 'Plik',
  'menu.edit': 'Edycja',
  'menu.glyph': 'Glif',
  'menu.font': 'Font',
  'menu.tools': 'Narzędzia',
  'menu.view': 'Widok',
  'menu.help': 'Pomoc',

  'cmd.file.new': 'Nowy…',
  'cmd.file.open': 'Otwórz…',
  'cmd.file.save': 'Zapisz',
  'cmd.file.saveAs': 'Zapisz jako…',
  'cmd.file.export': 'Eksportuj…',

  'cmd.edit.undo': 'Cofnij',
  'cmd.edit.redo': 'Ponów',
  'cmd.edit.cut': 'Wytnij',
  'cmd.edit.copy': 'Kopiuj',
  'cmd.edit.paste': 'Wklej',
  'cmd.edit.delete': 'Usuń',
  'cmd.edit.selectAll': 'Zaznacz wszystko',
  'cmd.edit.deselect': 'Odznacz',

  'cmd.glyph.prev': 'Poprzedni glif',
  'cmd.glyph.next': 'Następny glif',
  'cmd.glyph.flipH': 'Odbij w poziomie',
  'cmd.glyph.flipV': 'Odbij w pionie',
  'cmd.glyph.invert': 'Odwróć piksele',
  'cmd.glyph.clear': 'Wyczyść',
  'cmd.glyph.trim': 'Przytnij szerokość do zawartości',
  'cmd.glyph.add': 'Dodaj glify…',
  'cmd.glyph.remove': 'Usuń glif',

  'cmd.glyph.addColumnLeft': 'Dodaj kolumnę z lewej',
  'cmd.glyph.addColumnRight': 'Dodaj kolumnę z prawej',
  'cmd.glyph.removeColumnLeft': 'Usuń kolumnę z lewej',
  'cmd.glyph.removeColumnRight': 'Usuń kolumnę z prawej',
  'cmd.glyph.shift': 'Przesuń zawartość glifu',
  'cmd.selection.nudge': 'Przesuń zaznaczenie',
  'cmd.view.setReference': 'Ustaw bieżący glif jako referencyjny',
  'canvas.label': 'Płótno edytora glifu',

  'cmd.font.settings': 'Ustawienia fontu…',
  'cmd.font.validate': 'Sprawdź poprawność',

  'cmd.view.zoomIn': 'Powiększ',
  'cmd.view.zoomOut': 'Pomniejsz',
  'cmd.view.zoomFit': 'Dopasuj do widoku',
  'cmd.view.grid': 'Siatka pikseli',
  'cmd.view.guides': 'Linie pomocnicze',
  'cmd.view.neighbors': 'Sąsiednie glify',
  'cmd.view.reference': 'Glif referencyjny',

  'cmd.help.shortcuts': 'Skróty klawiszowe',
  'cmd.help.api': 'API automatyzacji',
  'cmd.help.about': 'O programie Pixio',

  'lang.en': 'English',
  'lang.pl': 'Polski',

  'tool.pencil': 'Ołówek',
  'tool.eraser': 'Gumka',
  'tool.line': 'Linia',
  'tool.rectangle': 'Prostokąt',
  'tool.rectangleFilled': 'Prostokąt wypełniony',
  'tool.fill': 'Wypełnienie',
  'tool.selection': 'Zaznaczenie',
  'tool.toolbar': 'Narzędzia',

  'panel.glyphs': 'Glify',
  'panel.glyph': 'Glif',
  'panel.font': 'Font',
  'panel.preview': 'Podgląd',

  'placeholder.glyphs': 'Brak glifów.',
  'placeholder.canvas': 'Wybierz glif, aby zacząć rysować.',
  'placeholder.properties': 'Nie wybrano glifu.',
  'placeholder.font': 'Brak otwartego fontu.',
  'placeholder.preview': 'Tu pojawi się podgląd.',

  'project.unsaved': 'Niezapisane zmiany',

  'dialog.cancel': 'Anuluj',
  'confirm.discard.title': 'Porzucić niezapisane zmiany?',
  'confirm.discard.message':
    'Bieżący projekt ma zmiany niezapisane do pliku. Otwarcie innego projektu go zastąpi.',
  'confirm.discard.confirm': 'Porzuć i otwórz',

  'toast.saved': 'Zapisano {name}',
  'toast.opened': 'Otwarto {name}',
  'error.open': 'Nie udało się otworzyć {name}.',
  'error.save': 'Nie udało się zapisać pliku.',
  'error.file.invalidJson': 'Plik nie jest poprawnym JSON-em.',
  'error.file.notPixio': 'To nie jest plik projektu Pixio.',
  'error.file.unsupportedVersion': 'Ten projekt powstał w nowszej wersji Pixio.',
  'error.file.invalidData': 'Plik projektu jest uszkodzony: {detail}',

  'common.comingSoon': 'Wkrótce',
};
