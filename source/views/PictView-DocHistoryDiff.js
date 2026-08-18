'use strict';

/**
 * PictView-DocHistoryDiff
 * -----------------------
 * The change between two versions of ONE document, rendered as a line diff: removed lines,
 * added lines, and enough unchanged context to read them in. Long unchanged stretches
 * collapse to a gap marker so a one-line edit in a long document does not bury the change.
 *
 * It owns no transport. The host supplies onLoadDiff and this view renders what comes back,
 * so it works over any store that can answer "what did this document look like at these two
 * versions". Pair it with PictView-DocHistoryTimeline by wiring that view's onSelectVersion
 * to this one's showDiff.
 *
 * A binary path (an image, a PDF) has no line diff and says so rather than rendering bytes.
 * A version where the document did not yet exist, or was deleted, is stated in words too.
 *
 * Rendering follows the pict conventions: state is published to AppData before each render,
 * iteration is {~TS:~}, and all colors are theme tokens. Document text is escaped on the way
 * in (DocHistoryModel.escapeHTML), because a diff renders an author's prose, which may
 * legitimately contain markup.
 *
 * @author Steven Velozo <steven@velozo.com>
 * @license MIT
 */

const libPictView = require('pict-view');
const libModel = require('../DocHistoryModel.js');

const _DefaultConfiguration =
{
	ViewIdentifier: 'DocHistory-Diff',
	DefaultRenderable: 'DocHistory-Diff-Section',
	DefaultDestinationAddress: '#DocHistory-Diff-Container',
	AutoRender: false,

	// ---- options a host overrides ----
	// Unchanged lines kept either side of a change. 0 shows the whole document.
	ContextLines: 3,
	// Show original / new line numbers beside each line.
	ShowLineNumbers: true,
	EmptyMessage: 'Pick a version to see what changed.',
	IdenticalMessage: 'Nothing changed in this document in that version.',
	BinaryMessage: 'This is an image or other binary file, so there is no line-by-line comparison.',
	LoadingMessage: 'Loading changes...',

	// ---- rendering ----
	CSS: /*css*/`
		.pdh-diff { display: flex; flex-direction: column; min-height: 0; height: 100%; color: var(--theme-color-text-primary, #2c3140); }
		.pdh-d-head {
			display: flex; align-items: baseline; gap: 10px; padding: 10px 14px;
			border-bottom: 1px solid var(--theme-color-border-default, #e6e9ee);
			font-size: 13px; flex-wrap: wrap;
		}
		.pdh-d-path { font-weight: 600; overflow-wrap: anywhere; }
		.pdh-d-count-add { color: var(--theme-color-status-success, #2e9e5b); font-size: 12px; }
		.pdh-d-count-del { color: var(--theme-color-status-error, #c8452f); font-size: 12px; }
		.pdh-d-note { color: var(--theme-color-text-secondary, #5b6376); font-size: 12px; }
		.pdh-d-body {
			flex: 1; min-height: 0; overflow: auto; margin: 0; padding: 0;
			font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; line-height: 1.55;
		}
		.pdh-d-line { display: flex; align-items: flex-start; white-space: pre-wrap; overflow-wrap: anywhere; }
		.pdh-d-num {
			flex: none; width: 3.2em; padding: 0 6px; text-align: right; user-select: none;
			color: var(--theme-color-text-muted, #98a2ae); background: var(--theme-color-background-tertiary, #f7f9fc);
			border-right: 1px solid var(--theme-color-border-light, #e6e9ee);
		}
		.pdh-d-marker { flex: none; width: 1.6em; text-align: center; user-select: none; color: var(--theme-color-text-muted, #98a2ae); }
		.pdh-d-text { flex: 1; padding-right: 10px; }
		/* Added and removed carry a marker character AND a tint, so the diff is still readable
		   without colour vision. */
		/* Tint from the theme's own status hue at low alpha rather than a fixed pale fill: the
		   row has to read on a dark panel as well as a light one, and the line text keeps the
		   inherited body colour either way. */
		.pdh-d-add { background: color-mix(in srgb, var(--theme-color-status-success, #2e9e5b) 18%, transparent); }
		.pdh-d-add .pdh-d-marker { color: var(--theme-color-status-success, #2e9e5b); }
		.pdh-d-del { background: color-mix(in srgb, var(--theme-color-status-error, #c8452f) 18%, transparent); }
		.pdh-d-del .pdh-d-marker { color: var(--theme-color-status-error, #c8452f); }
		.pdh-d-gap {
			padding: 3px 0 3px 4.8em; color: var(--theme-color-text-muted, #98a2ae);
			background: var(--theme-color-background-tertiary, #f7f9fc);
			border-top: 1px solid var(--theme-color-border-light, #e6e9ee);
			border-bottom: 1px solid var(--theme-color-border-light, #e6e9ee);
			font-size: 11.5px;
		}
		.pdh-d-note-block { padding: 16px 14px; color: var(--theme-color-text-secondary, #5b6376); font-size: 13px; }
		.pdh-d-error { padding: 16px 14px; color: var(--theme-color-status-error, #c8452f); font-size: 13px; }
	`,
	Templates:
	[
		{
			Hash: 'DocHistory-Diff-Section',
			Template: /*html*/`
<div class="pdh-diff">
	{~TS:DocHistory-Diff-Head:AppData.DocHistoryDiffState.HeaderSlot~}
	{~TS:DocHistory-Diff-Loading:AppData.DocHistoryDiffState.LoadingSlot~}
	{~TS:DocHistory-Diff-Error:AppData.DocHistoryDiffState.ErrorSlot~}
	{~TS:DocHistory-Diff-Note:AppData.DocHistoryDiffState.EmptySlot~}
	{~TS:DocHistory-Diff-Note:AppData.DocHistoryDiffState.BinarySlot~}
	{~TS:DocHistory-Diff-Note:AppData.DocHistoryDiffState.IdenticalSlot~}
	<div class="pdh-d-body">{~TS:DocHistory-Diff-Row:AppData.DocHistoryDiffState.Rows~}</div>
</div>`
		},
		{
			Hash: 'DocHistory-Diff-Head',
			Template: /*html*/`<div class="pdh-d-head"><span class="pdh-d-path">{~D:Record.Path~}</span><span class="pdh-d-count-add">+{~D:Record.Added~}</span><span class="pdh-d-count-del">-{~D:Record.Removed~}</span><span class="pdh-d-note">{~D:Record.Note~}</span></div>`
		},
		{
			Hash: 'DocHistory-Diff-Loading',
			Template: /*html*/`<div class="pdh-d-note-block">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Diff-Error',
			Template: /*html*/`<div class="pdh-d-error">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Diff-Note',
			Template: /*html*/`<div class="pdh-d-note-block">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Diff-Row',
			Template: /*html*/`{~TS:DocHistory-Diff-Gap:Record.GapSlot~}{~TS:DocHistory-Diff-Line:Record.LineSlot~}`
		},
		{
			Hash: 'DocHistory-Diff-Gap',
			Template: /*html*/`<div class="pdh-d-gap">{~D:Record.Text~}</div>`
		},
		{
			Hash: 'DocHistory-Diff-Line',
			Template: /*html*/`<div class="{~D:Record.RowClass~}"><span class="pdh-d-num">{~D:Record.FromLine~}</span><span class="pdh-d-num">{~D:Record.ToLine~}</span><span class="pdh-d-marker">{~D:Record.Marker~}</span><span class="pdh-d-text">{~D:Record.Text~}</span></div>`
		}
	],
	Renderables:
	[
		{
			RenderableHash: 'DocHistory-Diff-Section',
			TemplateHash: 'DocHistory-Diff-Section',
			DestinationAddress: '#DocHistory-Diff-Container'
		}
	],

	// ---- host callbacks ----
	// REQUIRED. onLoadDiff(pFrom, pTo, pPath, fCallback) -> fCallback(error, {
	//     FromContent, ToContent, Binary, FromExists, ToExists, Changes })
	// FromContent/ToContent are the document's full text at each version (null when it did
	// not exist there, or when the path is binary).
	onLoadDiff: null,
	onError: null
};

class PictViewDocHistoryDiff extends libPictView
{
	constructor(pFable, pOptions, pServiceHash)
	{
		super(pFable, pOptions, pServiceHash);
		this._from = '';
		this._to = '';
		this._path = '';
		this._result = null;
		this._loading = false;
		this._error = '';
	}

	/**
	 * Show the change from pFrom to pTo for pPath. pFrom may be empty (the document's first
	 * version, so everything is an addition). Returns a promise a host can await.
	 */
	showDiff(pFrom, pTo, pPath)
	{
		this._from = String(pFrom || '');
		this._to = String(pTo || '');
		this._path = String(pPath || '');
		this._result = null;
		this._error = '';

		let tmpCallback = this.options.onLoadDiff;
		if (typeof tmpCallback !== 'function')
		{
			this._error = 'This diff view has no onLoadDiff callback wired.';
			this.render();
			return Promise.resolve(null);
		}
		if (!this._to)
		{
			this.render();
			return Promise.resolve(null);
		}

		this._loading = true;
		this.render();
		return new Promise((resolve) =>
		{
			tmpCallback(this._from, this._to, this._path, (pError, pResult) =>
			{
				this._loading = false;
				if (pError)
				{
					this._error = (pError && pError.message) || String(pError);
					if (typeof this.options.onError === 'function') { this.options.onError(pError); }
				}
				else { this._result = pResult || null; }
				this.render();
				resolve(pResult || null);
			});
		});
	}

	// Clear back to the empty state (a host switching documents).
	clear()
	{
		this._from = ''; this._to = ''; this._path = '';
		this._result = null; this._error = ''; this._loading = false;
		this.render();
	}

	// The line diff for the current result, as plain data (also what the template renders).
	diffRows()
	{
		if (!this._result || this._result.Binary) { return []; }
		let tmpDiff = libModel.diffLines(this._result.FromContent, this._result.ToContent);
		return libModel.collapseUnchanged(tmpDiff, this.options.ContextLines);
	}

	_publishState()
	{
		let tmpViewHash = this.Hash;
		let tmpState =
		{
			ViewHash: tmpViewHash,
			Path: libModel.escapeHTML(this._path),
			LoadingSlot: this._loading ? [{ Message: libModel.escapeHTML(this.options.LoadingMessage || '') }] : [],
			ErrorSlot: this._error ? [{ Message: libModel.escapeHTML(this._error) }] : [],
			EmptySlot: [], BinarySlot: [], IdenticalSlot: [], HeaderSlot: [],
			Rows: []
		};

		if (!this._loading && !this._error)
		{
			if (!this._result)
			{
				tmpState.EmptySlot = [{ Message: libModel.escapeHTML(this.options.EmptyMessage || '') }];
			}
			else if (this._result.Binary)
			{
				tmpState.BinarySlot = [{ Message: libModel.escapeHTML(this.options.BinaryMessage || '') }];
			}
			else
			{
				let tmpRows = this.diffRows();
				let tmpStats = libModel.diffStats(tmpRows);
				if (!tmpStats.Added && !tmpStats.Removed)
				{
					tmpState.IdenticalSlot = [{ Message: libModel.escapeHTML(this.options.IdenticalMessage || '') }];
				}
				else
				{
					tmpState.HeaderSlot = [{
						Path: libModel.escapeHTML(this._path),
						Added: tmpStats.Added,
						Removed: tmpStats.Removed,
						// "created" and "removed" say what happened without needing git words.
						Note: libModel.escapeHTML(!this._result.FromExists ? 'this version created the document'
							: (!this._result.ToExists ? 'this version removed the document' : ''))
					}];
					let tmpShowNumbers = !!this.options.ShowLineNumbers;
					tmpState.Rows = tmpRows.map((pRow) =>
					{
						if (pRow.Kind === 'gap')
						{
							return { RowClass: 'pdh-d-gap', Marker: '', FromLine: '', ToLine: '', Text: pRow.Skipped + ' unchanged lines', IsGap: true, GapSlot: [{ Text: pRow.Skipped + ' unchanged lines' }], LineSlot: [] };
						}
						let tmpMarker = (pRow.Kind === 'add') ? '+' : ((pRow.Kind === 'del') ? '-' : ' ');
						return {
							IsGap: false,
							GapSlot: [],
							LineSlot: [{
								RowClass: 'pdh-d-line pdh-d-' + pRow.Kind,
								Marker: tmpMarker,
								FromLine: tmpShowNumbers ? (pRow.FromLine || '') : '',
								ToLine: tmpShowNumbers ? (pRow.ToLine || '') : '',
								// Escaped: this is an author's prose, not markup.
								Text: libModel.escapeHTML(pRow.Text)
							}]
						};
					});
				}
			}
		}

		this.pict.AppData.DocHistoryDiffState = tmpState;
		return tmpState;
	}

	onBeforeRender()
	{
		this._publishState();
		return super.onBeforeRender();
	}

	onAfterRender(pRenderable, pAddress, pRecord, pContent)
	{
		if (this.pict.CSSMap) { this.pict.CSSMap.injectCSS(); }
		return super.onAfterRender(pRenderable, pAddress, pRecord, pContent);
	}
}

module.exports = PictViewDocHistoryDiff;
module.exports.default_configuration = _DefaultConfiguration;
