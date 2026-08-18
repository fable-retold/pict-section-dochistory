'use strict';

/**
 * DocHistoryModel - the pure, DOM-free half of pict-section-dochistory.
 *
 * A line differ (no dependency, so the section stays cheap to adopt), plus the small
 * presentation helpers the two views share. Everything here is a pure function over
 * plain data, so it unit-tests with no browser and a host can reuse it directly.
 *
 * @author Steven Velozo <steven@velozo.com>
 * @license MIT
 */

// The documented Source values a Docs Lake emits. An unknown value is not an error: it is
// shown as-is, so a host with its own vocabulary still renders sensibly.
const _SOURCE_LABELS =
{
	platform: 'Edited here',
	github: 'Pulled from the repository',
	merge: 'Merged from both sides',
	agent: 'Written by a tool',
	import: 'Imported'
};

function sourceLabel(pSource)
{
	let tmpSource = String(pSource || '').toLowerCase();
	return _SOURCE_LABELS[tmpSource] || (tmpSource || 'Changed');
}

// A stable css-safe suffix for a Source, so a theme can style the known kinds and anything
// unknown still lands on the neutral base class.
function sourceKind(pSource)
{
	let tmpSource = String(pSource || '').toLowerCase();
	return Object.prototype.hasOwnProperty.call(_SOURCE_LABELS, tmpSource) ? tmpSource : 'other';
}

function splitLines(pText)
{
	if (pText === null || pText === undefined) { return []; }
	let tmpText = String(pText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	let tmpLines = tmpText.split('\n');
	// A trailing newline is a terminator, not an empty final line.
	if (tmpLines.length && tmpLines[tmpLines.length - 1] === '') { tmpLines.pop(); }
	return tmpLines;
}

/**
 * A line diff between two texts, as an array of
 *   { Kind: 'same' | 'add' | 'del', Text, FromLine, ToLine }
 * in output order. Classic LCS over lines, which is what a person reading prose expects:
 * unchanged paragraphs stay put and only the touched lines are marked.
 *
 * The LCS table is O(n*m), so a guard falls back to a whole-file replace when a pair of
 * documents is large enough that the table would be the expensive part of rendering a diff.
 */
function diffLines(pFrom, pTo, pOptions)
{
	let tmpOptions = pOptions || {};
	let tmpMaxCells = Number(tmpOptions.MaxCells) || 4000000;
	let tmpA = splitLines(pFrom);
	let tmpB = splitLines(pTo);

	if ((tmpA.length + 1) * (tmpB.length + 1) > tmpMaxCells)
	{
		let tmpBig = [];
		for (let i = 0; i < tmpA.length; i++) { tmpBig.push({ Kind: 'del', Text: tmpA[i], FromLine: i + 1, ToLine: 0 }); }
		for (let j = 0; j < tmpB.length; j++) { tmpBig.push({ Kind: 'add', Text: tmpB[j], FromLine: 0, ToLine: j + 1 }); }
		return tmpBig;
	}

	// lcs[i][j] = length of the longest common subsequence of tmpA[i:] and tmpB[j:].
	let tmpLCS = new Array(tmpA.length + 1);
	for (let i = tmpA.length; i >= 0; i--)
	{
		tmpLCS[i] = tmpLCS[i] || new Array(tmpB.length + 1).fill(0);
		for (let j = tmpB.length - 1; j >= 0; j--)
		{
			if (i === tmpA.length) { tmpLCS[i][j] = 0; continue; }
			tmpLCS[i][j] = (tmpA[i] === tmpB[j])
				? (tmpLCS[i + 1][j + 1] + 1)
				: Math.max(tmpLCS[i + 1][j], tmpLCS[i][j + 1]);
		}
	}

	let tmpOut = [];
	let a = 0, b = 0;
	while (a < tmpA.length && b < tmpB.length)
	{
		if (tmpA[a] === tmpB[b]) { tmpOut.push({ Kind: 'same', Text: tmpA[a], FromLine: a + 1, ToLine: b + 1 }); a++; b++; }
		else if (tmpLCS[a + 1][b] >= tmpLCS[a][b + 1]) { tmpOut.push({ Kind: 'del', Text: tmpA[a], FromLine: a + 1, ToLine: 0 }); a++; }
		else { tmpOut.push({ Kind: 'add', Text: tmpB[b], FromLine: 0, ToLine: b + 1 }); b++; }
	}
	while (a < tmpA.length) { tmpOut.push({ Kind: 'del', Text: tmpA[a], FromLine: a + 1, ToLine: 0 }); a++; }
	while (b < tmpB.length) { tmpOut.push({ Kind: 'add', Text: tmpB[b], FromLine: 0, ToLine: b + 1 }); b++; }
	return tmpOut;
}

// Added / removed counts for a diff, for the "+3 -1" summary above a diff.
function diffStats(pDiff)
{
	let tmpStats = { Added: 0, Removed: 0, Unchanged: 0 };
	(pDiff || []).forEach((pRow) =>
	{
		if (pRow.Kind === 'add') { tmpStats.Added++; }
		else if (pRow.Kind === 'del') { tmpStats.Removed++; }
		else { tmpStats.Unchanged++; }
	});
	return tmpStats;
}

/**
 * Collapse long runs of unchanged lines, keeping pContext lines either side of every change
 * (the "..." gaps a diff view uses). Returns rows plus { Kind: 'gap', Skipped } markers.
 * pContext of 0 or a negative value means "do not collapse".
 */
function collapseUnchanged(pDiff, pContext)
{
	let tmpDiff = pDiff || [];
	let tmpContext = Number(pContext);
	if (!(tmpContext > 0)) { return tmpDiff.slice(); }

	let tmpKeep = new Array(tmpDiff.length).fill(false);
	for (let i = 0; i < tmpDiff.length; i++)
	{
		if (tmpDiff[i].Kind === 'same') { continue; }
		for (let j = Math.max(0, i - tmpContext); j <= Math.min(tmpDiff.length - 1, i + tmpContext); j++) { tmpKeep[j] = true; }
	}

	let tmpOut = [];
	let tmpSkipped = 0;
	for (let i = 0; i < tmpDiff.length; i++)
	{
		if (tmpKeep[i])
		{
			if (tmpSkipped) { tmpOut.push({ Kind: 'gap', Skipped: tmpSkipped }); tmpSkipped = 0; }
			tmpOut.push(tmpDiff[i]);
		}
		else { tmpSkipped++; }
	}
	if (tmpSkipped) { tmpOut.push({ Kind: 'gap', Skipped: tmpSkipped }); }
	return tmpOut;
}

// "3 minutes ago" / "yesterday" / a plain date once it stops being useful as an interval.
// pNow is injectable so this is testable without freezing the clock.
function relativeDate(pDate, pNow)
{
	if (!pDate) { return ''; }
	let tmpThen = new Date(pDate);
	if (isNaN(tmpThen.getTime())) { return String(pDate); }
	let tmpNow = pNow ? new Date(pNow) : new Date();
	let tmpSeconds = Math.floor((tmpNow.getTime() - tmpThen.getTime()) / 1000);
	if (tmpSeconds < 45) { return 'just now'; }
	if (tmpSeconds < 90) { return 'a minute ago'; }
	let tmpMinutes = Math.floor(tmpSeconds / 60);
	if (tmpMinutes < 60) { return tmpMinutes + ' minutes ago'; }
	let tmpHours = Math.floor(tmpMinutes / 60);
	if (tmpHours < 24) { return tmpHours + (tmpHours === 1 ? ' hour ago' : ' hours ago'); }
	let tmpDays = Math.floor(tmpHours / 24);
	if (tmpDays === 1) { return 'yesterday'; }
	if (tmpDays < 30) { return tmpDays + ' days ago'; }
	return tmpThen.toISOString().slice(0, 10);
}

// A short, human handle for a version. Commit hashes are content addresses, not something
// anyone should have to read, so only the leading characters are ever shown.
function shortCommit(pCommit, pLength)
{
	return String(pCommit || '').slice(0, Number(pLength) || 7);
}

// Escape for safe interpolation into a template. The views build HTML strings, and a
// document's own text (an author's prose, a commit message) must never become markup.
function escapeHTML(pText)
{
	return String((pText === null || pText === undefined) ? '' : pText)
		.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

module.exports = {
	diffLines: diffLines,
	diffStats: diffStats,
	collapseUnchanged: collapseUnchanged,
	splitLines: splitLines,
	sourceLabel: sourceLabel,
	sourceKind: sourceKind,
	relativeDate: relativeDate,
	shortCommit: shortCommit,
	escapeHTML: escapeHTML
};
