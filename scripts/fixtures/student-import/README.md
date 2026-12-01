Small real files made by other programs, used by `scripts/test-student-import.mjs`:

| File | Made by | What it checks |
| --- | --- | --- |
| `openpyxl.xlsx` | openpyxl | Arabic text, a blank row, a phone typed as a number (leading zero lost), `+966 ...`, Arabic-Indic digits, a note with `& < > " '` |
| `openpyxl-hidden-first.xlsx` | openpyxl | the first sheet is hidden; the first visible sheet is read |
| `xlsxwriter.xlsx` | XlsxWriter | shared strings, a different writer's XML |
| `libreoffice.xlsx` | LibreOffice | a note with a comma and a line break; a phone as a number |
| `old-format.xls` | LibreOffice | the same list as `openpyxl.xlsx`, saved as Excel 97-2003: it reads as the same table |
| `noor-guidance.xls` | openpyxl, then LibreOffice | the shape of the Noor "student guidance" export: the school's information on the first sheet, the students on the second (title in row 3, headings in row 4, text cells, grade `0430`, class `1`, mobile `966…`, a student number), an empty third sheet |
| `opendocument.ods` | LibreOffice | OpenDocument is refused with a clear reason |

The people in them are invented (the Noor-shaped file uses obvious test names and numbers: a real export has real children's names and must never be committed). The other files are real student lists in other layouts: they read fine, but the import refuses them because they are not the Noor file.
