'use strict';

/**
 * pict-section-dochistory entry point.
 *
 * Version history for a document tree: a timeline of versions that says who changed what and
 * from which side, and a rendered line diff between any two of them.
 *
 * Two registerable views, so a host can place them independently (a timeline in a sidebar, a
 * diff in a main pane) rather than accepting one fixed layout:
 *
 *   const libDocHistory = require('pict-section-dochistory');
 *
 *   pict.addView('Doc-Timeline', Object.assign({}, libDocHistory.TimelineView.default_configuration,
 *       {
 *           Path: 'architecture/data-model.md',
 *           onLoadHistory: (pPath, pLimit, fCallback) => myAPI.history(pPath, pLimit, fCallback),
 *           onSelectVersion: (pEvent, pPrevious) =>
 *               pict.views['Doc-Diff'].showDiff(pPrevious ? pPrevious.Commit : '', pEvent.Commit, pEvent.Path)
 *       }), libDocHistory.TimelineView);
 *
 *   pict.addView('Doc-Diff', Object.assign({}, libDocHistory.DiffView.default_configuration,
 *       { onLoadDiff: (pFrom, pTo, pPath, fCallback) => myAPI.diff(pFrom, pTo, pPath, fCallback) }),
 *       libDocHistory.DiffView);
 *
 * The section ships NO transport: both views read through host callbacks, so it carries no
 * assumption about where the history lives or what the backing store is called.
 *
 * The event shape both views understand:
 *
 *   { Commit, Parent, Date, Source, AuthorName, AuthorEmail, IDUser,
 *     UpstreamCommitSHA, IDDocSyncBinding, Message, FilesChanged, PathChange }
 *
 * Source is an open string; platform | github | merge | agent | import get friendly labels and
 * their own style hook, and anything else is shown as given. Unknown extra fields are carried
 * through untouched, so a host can hang its own data off an event and read it back in a callback.
 *
 * @author Steven Velozo <steven@velozo.com>
 * @license MIT
 */

const libTimelineView = require('./views/PictView-DocHistoryTimeline.js');
const libDiffView = require('./views/PictView-DocHistoryDiff.js');
const libModel = require('./DocHistoryModel.js');

module.exports =
{
	// The two registerable views. Each carries its own default_configuration.
	TimelineView: libTimelineView,
	DiffView: libDiffView,

	// The pure, DOM-free helpers: the line differ, the collapse-context pass, and the small
	// presentation functions. Exported so a host can reuse them (or diff outside a view) and
	// so they can be tested with no browser.
	Model: libModel
};
