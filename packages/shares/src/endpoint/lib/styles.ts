export function styles(accent: string): string {
	return `
:root {
	--accent: ${accent};
	--bg: #f6f7f9;
	--card: #ffffff;
	--text: #172940;
	--muted: #6b7a90;
	--border: #e4e9f0;
	--subtle: #f0f4f9;
	--radius: 8px;
	--shadow: 0 1px 2px rgba(23, 41, 64, .06), 0 8px 24px rgba(23, 41, 64, .05);
}
@media (prefers-color-scheme: dark) {
	:root {
		--bg: #0f1419;
		--card: #161c24;
		--text: #e3e9f0;
		--muted: #90a0b3;
		--border: #262f3b;
		--subtle: #1c232c;
		--shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 8px 24px rgba(0, 0, 0, .3);
	}
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
	margin: 0;
	background: var(--bg);
	color: var(--text);
	font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
	font-size: 15px;
	line-height: 1.6;
	-webkit-font-smoothing: antialiased;
}
.wrap { max-width: 860px; margin: 0 auto; padding: 32px 20px 64px; }
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 28px; color: var(--muted); font-size: 13px; font-weight: 600; letter-spacing: .02em; }
.brand img { height: 24px; width: auto; border-radius: 4px; }
header.page { margin-bottom: 24px; }
header.page h1 { margin: 0 0 6px; font-size: 26px; line-height: 1.25; font-weight: 700; letter-spacing: -.01em; }
header.page .sub { color: var(--muted); font-size: 13px; margin: 0; }
.notice { display: flex; gap: 10px; align-items: flex-start; padding: 10px 14px; border-radius: var(--radius); font-size: 13px; margin-bottom: 20px; border: 1px solid var(--border); background: var(--subtle); color: var(--muted); }
.notice.warn { border-color: color-mix(in srgb, #ffa439 40%, var(--border)); background: color-mix(in srgb, #ffa439 10%, var(--card)); color: var(--text); }
.notice.error { border-color: color-mix(in srgb, #e35169 40%, var(--border)); background: color-mix(in srgb, #e35169 10%, var(--card)); color: var(--text); }
.card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
.field { padding: 16px 20px; border-bottom: 1px solid var(--border); }
.field:last-child { border-bottom: 0; }
.field > .label { font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
.field > .note { font-size: 12px; color: var(--muted); margin-top: 6px; }
.value { overflow-wrap: anywhere; }
.value p { margin: 0 0 10px; }
.value p:last-child { margin-bottom: 0; }
.empty { color: var(--muted); font-style: italic; }
.badge { display: inline-block; padding: 1px 9px; border-radius: 99px; font-size: 12px; font-weight: 600; background: var(--subtle); border: 1px solid var(--border); }
.badge.yes { background: color-mix(in srgb, #2ecda7 16%, var(--card)); border-color: color-mix(in srgb, #2ecda7 40%, var(--border)); }
.badge.no { background: color-mix(in srgb, #e35169 14%, var(--card)); border-color: color-mix(in srgb, #e35169 36%, var(--border)); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
pre.code { margin: 0; padding: 12px 14px; background: var(--subtle); border: 1px solid var(--border); border-radius: 6px; overflow-x: auto; font-size: 12.5px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.5; }
a { color: var(--accent); }
figure.file { margin: 0; }
figure.file img { display: block; max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--border); background: var(--subtle); }
figure.file figcaption { margin-top: 6px; font-size: 12px; color: var(--muted); }
.filerow { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--subtle); }
.filerow .meta { min-width: 0; }
.filerow .name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.filerow .size { font-size: 12px; color: var(--muted); }
.filerow .dl { margin-left: auto; font-size: 13px; font-weight: 600; white-space: nowrap; }
.ext { flex: none; width: 36px; height: 36px; border-radius: 6px; display: grid; place-items: center; background: var(--card); border: 1px solid var(--border); font-size: 10px; font-weight: 700; color: var(--muted); text-transform: uppercase; }
.nested { border: 1px solid var(--border); border-radius: 6px; background: var(--subtle); }
.nested + .nested { margin-top: 8px; }
.nested .field { padding: 10px 14px; }
.grid { display: grid; gap: 8px; }
iframe.rich { width: 100%; border: 1px solid var(--border); border-radius: 6px; background: var(--card); display: block; }
form.auth { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); padding: 24px; }
form.auth label { display: block; font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); margin-bottom: 8px; }
form.auth input { width: 100%; padding: 10px 12px; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--border); border-radius: 6px; }
form.auth input:focus { outline: 2px solid color-mix(in srgb, var(--accent) 50%, transparent); outline-offset: 1px; border-color: var(--accent); }
form.auth button { margin-top: 14px; width: 100%; padding: 10px 16px; font: inherit; font-weight: 600; color: #fff; background: var(--accent); border: 0; border-radius: 6px; cursor: pointer; }
form.auth button:hover { filter: brightness(1.08); }
footer.page { margin-top: 28px; text-align: center; font-size: 12px; color: var(--muted); }
.center { max-width: 460px; margin: 10vh auto 0; }
.center header.page { text-align: center; }
`;
}
