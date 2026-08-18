'use strict';

/**
 * PictView-DocHistoryTimeline
 * ---------------------------
 * The list of versions of a document tree, newest first. Each row says WHO changed it, from
 * WHICH side (edited here, pulled from the repository, merged, a tool, an import), when, and
 * what the change was called.
 *
 * It owns no transport. The host supplies onLoadHistory and the view renders whatever comes
 * back, so the same section works over any store that can answer "what versions are there".
 *
 * Selection is the seam to the diff view: clicking a version calls onSelectVersion with the
 * chosen event and the one before it, which is exactly the (from, to) pair a diff needs. A
 * host that wants them side by side registers both views and wires this callback to
 * DiffView.showDiff.
 *
 * Rendering follows the pict conventions: state is published to AppData before each render so
 * the templates read it and the engine bakes this instance's view hash into every inline
 * handler, iteration is {~TS:~}, every interaction is an inline handler, and all colors are
 * theme tokens so an active pict-section-theme recolors the control.
 *
 * @author Steven Velozo <steven@velozo.com>
 * @license MIT
 */

const libPictView = require('pict-view');
const libModel = require('../DocHistoryModel.js');

const _DefaultConfiguration =
{
	ViewIdentifier: 'DocHistory-Timeline',
	DefaultRenderable: 'DocHistory-Timeline-Section',
	DefaultDestinationAddress: '#DocHistory-Timeline-Container',
	AutoRender: false,

	// ---- options a host overrides ----
	// The document this timeline is for. Empty string means the whole tree's history.
	Path: '',
	// Heading above the list. Empty hides the header row entirely.
	Title: 'Version history',
	// How many versions to ask the host for.
	PageSize: 40,
	// Show each version's short content address. Off by default: a hash is a machine's
	// handle, and the audience for a documentation timeline is not reading commit ids.
	ShowCommitHash: false,
	// Show the originating upstream commit for a pulled change (needs ShowCommitHash-style
	// appetite for detail; also off by default).
	ShowUpstreamRef: false,
	EmptyMessage: 'No versions yet. The first edit starts the history.',
	LoadingMessage: 'Loading history...',

	// ---- rendering ----
	CSS: /*css*/`
		.pdh-timeline { display: flex; flex-direction: column; min-height: 0; font-size: 13px; color: var(--theme-color-text-primary, #2c3140); }
		.pdh-timeline-head {
			display: flex; align-items: center; gap: 8px; padding: 10px 14px;
			border-bottom: 1px solid var(--theme-color-border-default, #e6e9ee);
			font-weight: 600;
		}
		.pdh-versions { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; flex: 1; }
		.pdh-ver {
			display: block; width: 100%; text-align: left; box-sizing: border-box;
			padding: 10px 14px; border: 0; border-bottom: 1px solid var(--theme-color-border-light, #e6e9ee);
			background: transparent; color: inherit; font: inherit; cursor: pointer;
			border-left: 3px solid transparent;
		}
		.pdh-ver:hover { background: var(--theme-color-background-hover, #f4f6fa); }
		.pdh-ver-selected {
			background: var(--theme-color-background-selected, #eef2ff);
			border-left-color: var(--theme-color-brand-primary, #4f95e8);
		}
		.pdh-ver-line1 { display: flex; align-items: baseline; gap: 8px; }
		.pdh-ver-author { font-weight: 600; }
		.pdh-ver-when { color: var(--theme-color-text-secondary, #5b6376); font-size: 12px; margin-left: auto; white-space: nowrap; }
		.pdh-ver-msg { color: var(--theme-color-text-secondary, #5b6376); margin-top: 3px; overflow-wrap: anywhere; }
		.pdh-ver-meta { display: flex; align-items: center; gap: 6px; margin-top: 5px; flex-wrap: wrap; }
		.pdh-src {
			display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px;
			border: 1px solid var(--theme-color-border-default, #e6e9ee);
			color: var(--theme-color-text-secondary, #5b6376);
		}
		/* The side a change came from. Colour is a hint, never the only signal: the label reads
		   in words, so this stays legible to anyone who cannot separate these hues. */
		.pdh-src-platform { border-color: var(--theme-color-brand-primary, #4f95e8); color: var(--theme-color-brand-primary, #4f95e8); }
		.pdh-src-github { border-color: var(--theme-color-status-info, #2f77c8); color: var(--theme-color-status-info, #2f77c8); }
		.pdh-src-merge { border-color: var(--theme-color-status-warning, #d0902f); color: var(--theme-color-status-warning, #d0902f); }
		.pdh-chip { font-size: 11px; color: var(--theme-color-text-secondary, #5b6376); }
		.pdh-hash { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--theme-color-text-secondary, #5b6376); }
		.pdh-note { padding: 16px 14px; color: var(--theme-color-text-secondary, #5b6376); }
		.pdh-error { padding: 16px 14px; color: var(--theme-color-status-error, #c8452f); }
	`,
	Templates:
	[
		{
			Hash: 'DocHistory-Timeline-Section',
			Template: /*html*/`
<div class="pdh-timeline">
	{~TS:DocHistory-Timeline-Head:AppData.DocHistoryTimelineState.TitleSlot~}
	{~TS:DocHistory-Timeline-Loading:AppData.DocHistoryTimelineState.LoadingSlot~}
	{~TS:DocHistory-Timeline-Error:AppData.DocHistoryTimelineState.ErrorSlot~}
	{~TS:DocHistory-Timeline-Empty:AppData.DocHistoryTimelineState.EmptySlot~}
	<ul class="pdh-versions">{~TS:DocHistory-Timeline-Version:AppData.DocHistoryTimelineState.Rows~}</ul>
</div>`
		},
		{
			Hash: 'DocHistory-Timeline-Head',
			Template: /*html*/`<div class="pdh-timeline-head">{~D:Record.Title~}</div>`
		},
		{
			Hash: 'DocHistory-Timeline-Loading',
			Template: /*html*/`<div class="pdh-note">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Timeline-Error',
			Template: /*html*/`<div class="pdh-error">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Timeline-Empty',
			Template: /*html*/`<div class="pdh-note">{~D:Record.Message~}</div>`
		},
		{
			Hash: 'DocHistory-Timeline-Version',
			Template: /*html*/`
<li><button type="button" class="{~D:Record.RowClass~}" title="{~D:Record.ExactWhen~}" onclick="_Pict.views['{~D:Record.ViewHash~}'].selectIndex({~D:Record.Index~})">
	<span class="pdh-ver-line1"><span class="pdh-ver-author">{~D:Record.Author~}</span><span class="pdh-ver-when">{~D:Record.When~}</span></span>
	<span class="pdh-ver-msg">{~D:Record.Message~}</span>
	<span class="pdh-ver-meta"><span class="pdh-src pdh-src-{~D:Record.SourceKind~}">{~D:Record.SourceLabel~}</span>{~TS:DocHistory-Timeline-Change:Record.ChangeSlot~}{~TS:DocHistory-Timeline-Hash:Record.HashSlot~}{~TS:DocHistory-Timeline-Upstream:Record.UpstreamSlot~}</span>
</button></li>`
		},
		{
			Hash: 'DocHistory-Timeline-Change',
			Template: /*html*/`<span class="pdh-chip">{~D:Record.Label~}</span>`
		},
		{
			Hash: 'DocHistory-Timeline-Hash',
			Template: /*html*/`<span class="pdh-hash">{~D:Record.ShortCommit~}</span>`
		},
		{
			Hash: 'DocHistory-Timeline-Upstream',
			Template: /*html*/`<span class="pdh-hash">from {~D:Record.UpstreamRef~}</span>`
		}
	],
	Renderables:
	[
		{
			RenderableHash: 'DocHistory-Timeline-Section',
			TemplateHash: 'DocHistory-Timeline-Section',
			DestinationAddress: '#DocHistory-Timeline-Container'
		}
	],

	// ---- host callbacks ----
	// REQUIRED. onLoadHistory(pPath, pLimit, fCallback) -> fCallback(error, { Events: [...], More: bool })
	// An Event is the documented shape:
	//   { Commit, Parent, Date, Source, AuthorName, AuthorEmail, IDUser,
	//     UpstreamCommitSHA, IDDocSyncBinding, Message, FilesChanged, PathChange }
	// Unknown extra fields are carried through untouched.
	onLoadHistory: null,
	// onSelectVersion(pEvent, pPreviousEvent, pPath) - a version was clicked. pPreviousEvent is
	// the next-older version in the list (null for the oldest), so (previous -> event) is the
	// change this version introduced.
	onSelectVersion: null,
	// onError(pError) - the host decides how to surface a failed load; without it the view
	// simply shows its error row.
	onError: null
};

class PictViewDocHistoryTimeline extends libPictView
{
	constructor(pFable, pOptions, pServiceHash)
	{
		super(pFable, pOptions, pServiceHash);
		this._events = [];
		this._selectedCommit = '';
		this._loading = false;
		this._error = '';
		this._loaded = false;
	}

	// The shaped state the templates read, published to one shared address just before each
	// render (the convention this section family uses). Two timelines on one page do not
	// collide: each republishes immediately before its own render, and every inline handler
	// carries that instance's own ViewHash rather than reading the shared slice.
	_publishState()
	{
		let tmpViewHash = this.Hash;
		let tmpRows = this._events.map((pEvent, pIndex) =>
		{
			let tmpSource = pEvent.Source || '';
			return {
				ViewHash: tmpViewHash,
				Index: pIndex,
				RowClass: (this._selectedCommit && pEvent.Commit === this._selectedCommit) ? 'pdh-ver pdh-ver-selected' : 'pdh-ver',
				Commit: pEvent.Commit || '',
				ShortCommit: libModel.shortCommit(pEvent.Commit),
				Selected: (this._selectedCommit && pEvent.Commit === this._selectedCommit),
				Author: libModel.escapeHTML(pEvent.AuthorName || 'Someone'),
				SourceLabel: libModel.escapeHTML(libModel.sourceLabel(tmpSource)),
				SourceKind: libModel.sourceKind(tmpSource),
				When: libModel.escapeHTML(libModel.relativeDate(pEvent.Date)),
				ExactWhen: libModel.escapeHTML(pEvent.Date || ''),
				Message: libModel.escapeHTML(pEvent.Message || ''),
				PathChange: libModel.escapeHTML(pEvent.PathChange || ''),
				FilesChanged: Number(pEvent.FilesChanged) || 0,
				// Optional detail rides in as a zero-or-one slot, so the template stays logic-free.
				ChangeSlot: pEvent.PathChange ? [{ Label: libModel.escapeHTML(pEvent.PathChange) }] : [],
				HashSlot: this.options.ShowCommitHash ? [{ ShortCommit: libModel.shortCommit(pEvent.Commit) }] : [],
				UpstreamSlot: (this.options.ShowUpstreamRef && pEvent.UpstreamCommitSHA)
					? [{ UpstreamRef: libModel.escapeHTML(libModel.shortCommit(pEvent.UpstreamCommitSHA)) }] : []
			};
		});
		let tmpIsEmpty = (!this._loading && !this._error && this._loaded && tmpRows.length === 0);
		this.pict.AppData.DocHistoryTimelineState =
		{
			ViewHash: tmpViewHash,
			Title: libModel.escapeHTML(this.options.Title || ''),
			// Slots render zero or one time through {~TS:~}, which is how this family does a
			// conditional block without putting logic in a template.
			TitleSlot: (this.options.Title && String(this.options.Title).length) ? [{ Title: libModel.escapeHTML(this.options.Title) }] : [],
			LoadingSlot: this._loading ? [{ Message: libModel.escapeHTML(this.options.LoadingMessage || '') }] : [],
			ErrorSlot: this._error ? [{ Message: libModel.escapeHTML(this._error) }] : [],
			EmptySlot: tmpIsEmpty ? [{ Message: libModel.escapeHTML(this.options.EmptyMessage || '') }] : [],
			Rows: tmpRows
		};
		return this.pict.AppData.DocHistoryTimelineState;
	}

	// Point the timeline at a different document (or at '' for the whole tree) and reload.
	setPath(pPath)
	{
		this.options.Path = String(pPath || '');
		this._events = [];
		this._selectedCommit = '';
		this._loaded = false;
		return this.loadHistory();
	}

	// Ask the host for the versions and render them. Returns a promise so a host can await it;
	// errors land in the view rather than escaping as an unhandled rejection.
	loadHistory()
	{
		let tmpCallback = this.options.onLoadHistory;
		if (typeof tmpCallback !== 'function')
		{
			this._error = 'This history view has no onLoadHistory callback wired.';
			this._loading = false;
			this.render();
			return Promise.resolve(null);
		}
		this._loading = true;
		this._error = '';
		this.render();
		return new Promise((resolve) =>
		{
			tmpCallback(this.options.Path || '', Number(this.options.PageSize) || 40, (pError, pResult) =>
			{
				this._loading = false;
				this._loaded = true;
				if (pError)
				{
					this._error = (pError && pError.message) || String(pError);
					if (typeof this.options.onError === 'function') { this.options.onError(pError); }
				}
				else
				{
					this._events = ((pResult && pResult.Events) || []).slice();
					// Default the selection to the newest version so a host that wires a diff
					// pane has something to show the moment the timeline lands.
					if (!this._selectedCommit && this._events.length) { this._selectedCommit = this._events[0].Commit || ''; }
				}
				this.render();
				resolve(pResult || null);
			});
		});
	}

	// The versions currently loaded (newest first), for a host driving its own layout.
	events() { return this._events.slice(); }

	selectedEvent()
	{
		return this._events.filter((pEvent) => pEvent.Commit === this._selectedCommit)[0] || null;
	}

	// Inline handler target: a version row was clicked.
	selectIndex(pIndex)
	{
		let tmpIndex = Number(pIndex);
		let tmpEvent = this._events[tmpIndex];
		if (!tmpEvent) { return; }
		this._selectedCommit = tmpEvent.Commit || '';
		this.render();
		if (typeof this.options.onSelectVersion === 'function')
		{
			// The next entry is the next-older version, so (previous -> selected) is the change
			// this version introduced. Falling back to the event's own Parent keeps that true at
			// the end of a page, where the older version is real but simply not loaded.
			let tmpPrevious = this._events[tmpIndex + 1] || (tmpEvent.Parent ? { Commit: tmpEvent.Parent } : null);
			this.options.onSelectVersion(tmpEvent, tmpPrevious, this.options.Path || '');
		}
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

module.exports = PictViewDocHistoryTimeline;
module.exports.default_configuration = _DefaultConfiguration;
