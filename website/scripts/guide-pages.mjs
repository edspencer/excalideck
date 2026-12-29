// Makes the docs pages that are also `excalideck guide`'s text, from skills/excalideck/. Run it after changing one:
//   node website/scripts/guide-pages.mjs
// The pages are committed; test/website.test.mjs fails if one is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');

const PAGES = [
	{
		from: 'deck-folders.md',
		to: 'hand-editing.md',
		title: 'Editing a deck by hand',
		description: "How to change a deck folder's text files directly, for an agent or a person: the lines, what moves between slides, timing, and checking your work.",
		intro: 'This is what `excalideck guide` prints. [The deck format](/deck-format/) has every detail.',
	},
	{
		from: 'good-decks.md',
		to: 'good-decks.md',
		title: 'What makes a good deck',
		description: 'A few optional habits that make a deck easier to follow.',
		intro: 'This is what `excalideck guide good-decks` prints.',
	},
];

/** Each page as { file, text }. */
export const guidePages = () =>
	PAGES.map(({ from, to, title, description, intro }) => {
		const body = readFileSync(join(site, '../skills/excalideck', from), 'utf8').replace(/^# .*\n+/, '');
		return {
			file: join(site, 'src/content/docs', to),
			text: `---\ntitle: ${title}\ndescription: ${JSON.stringify(description)}\n---\n\n<!-- Made from skills/excalideck/${from} by website/scripts/guide-pages.mjs: change it there. -->\n\n${intro}\n\n${body}`,
		};
	});

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const { file, text } of guidePages()) writeFileSync(file, text);
