// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { SITE_URL, REPO_URL, TITLE, TAGLINE } from './src/site.mjs';

// https://astro.build/config
export default defineConfig({
	site: SITE_URL,
	// Astro 7's default, 'jsx', strips whitespace between elements, which glues inline text together. `true` keeps
	// the HTML-aware rules.
	compressHTML: true,
	integrations: [
		sitemap(),
		starlight({
			title: TITLE,
			description: TAGLINE,
			customCss: ['@fontsource/assistant/400.css', '@fontsource/assistant/600.css', '@fontsource/assistant/700.css', './src/styles/custom.css'],
			// The mark is COPIED from ../brand on every build (scripts/copy-from-repo.mjs). It's drawn on a transparent
			// background with a pale region fill, so one file works on both themes. The title stays beside it.
			logo: {
				src: './src/assets/mark.svg',
				alt: '',
			},
			favicon: '/favicon.svg',
			head: [
				// .ico fallback for the browsers and crawlers that ignore SVG icons.
				{ tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '32x32' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
				// Excalifont for headings comes from the player's own copy, so it's fetched once for both.
				{ tag: 'link', attrs: { rel: 'preload', href: '/player/fonts/Excalifont-Latin.woff2', as: 'font', type: 'font/woff2', crossorigin: '' } },
				// Social-share image. Starlight already emits per-page og:title, og:description, og:url and
				// twitter:card=summary_large_image, and a `head` entry here would override those, so only the image is
				// added.
				{ tag: 'meta', attrs: { property: 'og:image', content: `${SITE_URL}/og-image.png` } },
				{ tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
				{ tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
				{ tag: 'meta', attrs: { property: 'og:image:alt', content: `${TITLE}: ${TAGLINE}` } },
				{ tag: 'meta', attrs: { name: 'twitter:image', content: `${SITE_URL}/og-image.png` } },
			],
			social: [{ icon: 'github', label: 'GitHub', href: REPO_URL }],
			editLink: {
				baseUrl: `${REPO_URL}/edit/main/website/`,
			},
			// Hand-maintained: Starlight does NOT auto-discover pages. Add new ones here (test/website.test.mjs checks).
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'Getting started', slug: 'getting-started' },
						{ label: 'Make decks with Claude Code', slug: 'claude-code' },
						{ label: 'Make decks in Excalidraw', slug: 'by-hand' },
						{ label: 'Write decks as code', slug: 'decks-as-code' },
						{ label: 'Open with a topic board', slug: 'board' },
						{ label: 'Edit in the slide editor', slug: 'editor' },
						{ label: 'The deck format', slug: 'deck-format' },
						{ label: 'Edit a deck by hand', slug: 'hand-editing' },
						{ label: 'What makes a good deck', slug: 'good-decks' },
					],
				},
				{
					label: 'How it works',
					items: [
						{ label: 'Matching shapes', slug: 'matching' },
						{ label: 'Transitions', slug: 'transitions' },
						{ label: 'The layout checker', slug: 'checking' },
						{ label: 'How it draws', slug: 'how-it-draws' },
					],
				},
				{
					label: 'Presenting',
					items: [
						{ label: 'Presenting a deck', slug: 'presenting' },
						{ label: 'Your deck library', slug: 'library' },
						{ label: 'On a home server', slug: 'home-server' },
						{ label: 'PNGs and video', slug: 'render-and-record' },
					],
				},
				{
					label: 'Reference',
					items: [
						{ label: 'Builder API', slug: 'reference/builder-api' },
						{ label: 'Command line', slug: 'reference/cli' },
						{ label: 'Installing and updating', slug: 'installing' },
						{ label: 'Limits', slug: 'limits' },
					],
				},
			],
		}),
	],
});
