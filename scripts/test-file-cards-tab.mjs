// The student file stickers are a page of the "Students" section (a tab like its siblings), not an overlay on top of the app.
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const component = read('app/student-file-cards.tsx');
const css = read('app/student-file-cards.css');
const dashboard = read('app/dashboard.tsx');
const navigation = read('lib/navigation.ts');

// The screen is no dialog: no modal role, no close callback, no fixed full-screen layer, no scroll lock.
ok(!/role="dialog"|aria-modal/.test(component), 'the stickers screen is not a dialog');
ok(!/onClose|overflow\s*=\s*'hidden'/.test(component), 'it has no close button and does not lock the page scroll');
ok(!/student-file-portal|position:\s*fixed/.test(css), 'its styles hold no full-screen layer');
ok(/export default function StudentFileCards\(\{students,school\}/.test(component), 'it takes only the students and the school name');
ok(/<section className="panel no-print student-file-controls"/.test(component), 'it is a panel, like the other pages of the section');

// The dashboard opens it as the page "file-cards"; nothing keeps a separate open/closed flag any more.
ok(!/fileCardsOpen|setFileCardsOpen/.test(dashboard), 'no overlay flag is left in the dashboard');
ok(dashboard.includes("{tab==='file-cards'&&<StudentFileCards "), "the page 'file-cards' renders the stickers");
ok(dashboard.includes("onClick={()=>go('file-cards')}"), 'the button in the students list goes to the page');
ok(/pages:\[[^\]]*'file-cards'[^\]]*\]/.test(navigation), "the page is one of the Students section's tabs");

// Printing still works: the sheets are drawn into the body for print, because printing hides the whole app shell.
ok(component.includes('createPortal(') && component.includes('student-file-print-copy'), 'a print copy of the sheets is drawn into the body');
ok(/\.student-file-print-copy\{display:none\}/.test(css), 'the print copy is hidden on screen');
ok(/body\.student-file-print-mode \.app-shell[^{]*\{display:none!important\}/.test(css), 'printing hides the app shell');
ok(/body\.student-file-print-mode \.student-file-print-copy\{[^}]*display:block!important/.test(css), 'printing shows the print copy');
eq((css.match(/grid-template-rows:repeat\(8,37mm\)/g) || []).length, 2, 'the sticker sheet keeps its 2 x 8 grid of 105 x 37 mm on screen and in print');
ok(/\.student-file-card\{[^}]*width:105mm;height:37mm/.test(css), 'a sticker is still 105 x 37 mm');

console.log(`File stickers as a tab: ${checks} checks passed.`);
