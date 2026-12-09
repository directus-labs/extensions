import { escapeHtml } from './html.js';

/**
 * A deliberately small Markdown renderer for `input-rich-text-md` fields.
 *
 * Everything is HTML-escaped first and only our own tags are added afterwards, so no markup from
 * the stored content can survive into the page. It covers the common cases; anything it doesn't
 * understand simply renders as the plain text it already was.
 */
export function renderMarkdown(source: string, rewriteUrl: (url: string) => string): string {
	const lines = escapeHtml(source).replace(/\r\n?/g, '\n').split('\n');
	const out: string[] = [];

	let listType: 'ul' | 'ol' | null = null;
	let inCode = false;
	let paragraph: string[] = [];

	const closeList = () => {
		if (listType) {
			out.push(`</${listType}>`);
			listType = null;
		}
	};

	const closeParagraph = () => {
		if (paragraph.length > 0) {
			out.push(`<p>${inline(paragraph.join(' '), rewriteUrl)}</p>`);
			paragraph = [];
		}
	};

	for (const line of lines) {
		if (/^\s*```/.test(line)) {
			closeParagraph();
			closeList();
			out.push(inCode ? '</code></pre>' : '<pre class="code"><code>');
			inCode = !inCode;
			continue;
		}

		if (inCode) {
			out.push(line, '\n');
			continue;
		}

		if (line.trim() === '') {
			closeParagraph();
			closeList();
			continue;
		}

		const heading = /^(#{1,6})\s+(.*)$/.exec(line);

		if (heading) {
			closeParagraph();
			closeList();
			const level = Math.min(heading[1]!.length + 1, 6);
			out.push(`<h${level}>${inline(heading[2]!, rewriteUrl)}</h${level}>`);
			continue;
		}

		if (/^\s*([-*_])\s*\1\s*\1[\s-*_]*$/.test(line)) {
			closeParagraph();
			closeList();
			out.push('<hr>');
			continue;
		}

		const quote = /^\s*&gt;\s?(.*)$/.exec(line);

		if (quote) {
			closeParagraph();
			closeList();
			out.push(`<blockquote>${inline(quote[1]!, rewriteUrl)}</blockquote>`);
			continue;
		}

		const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
		const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);

		if (bullet || numbered) {
			closeParagraph();
			const wanted = bullet ? 'ul' : 'ol';

			if (listType !== wanted) {
				closeList();
				out.push(`<${wanted}>`);
				listType = wanted;
			}

			out.push(`<li>${inline((bullet ?? numbered)![1]!, rewriteUrl)}</li>`);
			continue;
		}

		closeList();
		paragraph.push(line.trim());
	}

	closeParagraph();
	closeList();
	if (inCode) out.push('</code></pre>');

	return out.join('');
}

function inline(text: string, rewriteUrl: (url: string) => string): string {
	return text
		.replace(/`([^`]+)`/g, '<code>$1</code>')
		.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) =>
			isSafeUrl(url) ? `<img src="${rewriteUrl(url)}" alt="${alt}">` : alt,
		)
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) =>
			isSafeUrl(url) ? `<a href="${url}" rel="noopener noreferrer nofollow">${label}</a>` : label,
		)
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<em>$2</em>')
		.replace(/\*([^*]+)\*/g, '<em>$1</em>')
		.replace(/~~([^~]+)~~/g, '<del>$1</del>');
}

function isSafeUrl(url: string): boolean {
	return /^(https?:\/\/|\/|#|mailto:)/i.test(url) && !/^javascript:/i.test(url.trim());
}
