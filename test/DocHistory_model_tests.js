'use strict';

/**
 * DocHistoryModel tests. The line differ is the part everything else rests on: a wrong diff
 * silently misrepresents what somebody changed, which is worse than showing nothing.
 */

const Chai = require('chai');
const Expect = Chai.expect;

const libModel = require('../source/DocHistoryModel.js');

function kinds(pDiff) { return pDiff.map((pRow) => pRow.Kind).join(''); }
function texts(pDiff, pKind) { return pDiff.filter((pRow) => pRow.Kind === pKind).map((pRow) => pRow.Text); }

suite('DocHistoryModel — diffLines', function ()
{
	test('identical text is all unchanged', function ()
	{
		let tmpDiff = libModel.diffLines('a\nb\nc\n', 'a\nb\nc\n');
		Expect(kinds(tmpDiff)).to.equal('samesamesame');
		Expect(libModel.diffStats(tmpDiff)).to.deep.equal({ Added: 0, Removed: 0, Unchanged: 3 });
	});

	test('a changed line is one removal and one addition, in place', function ()
	{
		let tmpDiff = libModel.diffLines('a\nb\nc\n', 'a\nB\nc\n');
		Expect(kinds(tmpDiff)).to.equal('samedeladdsame');
		Expect(texts(tmpDiff, 'del')).to.deep.equal(['b']);
		Expect(texts(tmpDiff, 'add')).to.deep.equal(['B']);
	});

	test('an insertion does not shift the surrounding lines into changes', function ()
	{
		let tmpDiff = libModel.diffLines('a\nc\n', 'a\nb\nc\n');
		Expect(libModel.diffStats(tmpDiff)).to.deep.equal({ Added: 1, Removed: 0, Unchanged: 2 });
		Expect(texts(tmpDiff, 'add')).to.deep.equal(['b']);
	});

	test('line numbers point at the right side, and only that side', function ()
	{
		let tmpDiff = libModel.diffLines('a\nb\n', 'a\nB\n');
		let tmpDel = tmpDiff.filter((pRow) => pRow.Kind === 'del')[0];
		let tmpAdd = tmpDiff.filter((pRow) => pRow.Kind === 'add')[0];
		Expect(tmpDel.FromLine).to.equal(2);
		Expect(tmpDel.ToLine).to.equal(0);
		Expect(tmpAdd.ToLine).to.equal(2);
		Expect(tmpAdd.FromLine).to.equal(0);
	});

	test('a first version (no previous text) is all additions', function ()
	{
		let tmpDiff = libModel.diffLines(null, 'a\nb\n');
		Expect(kinds(tmpDiff)).to.equal('addadd');
	});

	test('a deleted document is all removals', function ()
	{
		let tmpDiff = libModel.diffLines('a\nb\n', null);
		Expect(kinds(tmpDiff)).to.equal('deldel');
	});

	test('CRLF text does not read as every line changed', function ()
	{
		let tmpDiff = libModel.diffLines('a\r\nb\r\n', 'a\nb\n');
		Expect(libModel.diffStats(tmpDiff)).to.deep.equal({ Added: 0, Removed: 0, Unchanged: 2 });
	});

	test('a trailing newline is a terminator, not an extra blank line', function ()
	{
		Expect(libModel.splitLines('a\nb\n')).to.deep.equal(['a', 'b']);
		Expect(libModel.splitLines('a\nb')).to.deep.equal(['a', 'b']);
		// A genuinely blank last line is kept.
		Expect(libModel.splitLines('a\n\n')).to.deep.equal(['a', '']);
	});

	test('an oversized pair falls back to a whole-file replace rather than hanging', function ()
	{
		let tmpBig = new Array(400).fill('x').join('\n');
		let tmpDiff = libModel.diffLines(tmpBig, tmpBig.replace('x', 'y'), { MaxCells: 100 });
		let tmpStats = libModel.diffStats(tmpDiff);
		Expect(tmpStats.Unchanged).to.equal(0);
		Expect(tmpStats.Added).to.equal(400);
		Expect(tmpStats.Removed).to.equal(400);
	});
});

suite('DocHistoryModel — collapseUnchanged', function ()
{
	test('keeps context either side of a change and gaps the rest', function ()
	{
		let tmpFrom = new Array(30).fill(0).map((pV, pI) => 'line' + pI).join('\n');
		let tmpTo = tmpFrom.replace('line15', 'line15 CHANGED');
		let tmpRows = libModel.collapseUnchanged(libModel.diffLines(tmpFrom, tmpTo), 2);
		// The change plus 2 lines of context either side, with a gap before and after.
		Expect(tmpRows.filter((pRow) => pRow.Kind === 'gap').length).to.equal(2);
		Expect(tmpRows.filter((pRow) => pRow.Kind === 'add').length).to.equal(1);
		Expect(tmpRows.filter((pRow) => pRow.Kind === 'del').length).to.equal(1);
		Expect(tmpRows.filter((pRow) => pRow.Kind === 'same').length).to.equal(4);
	});

	test('a gap reports how many lines it stands in for', function ()
	{
		let tmpFrom = new Array(20).fill(0).map((pV, pI) => 'l' + pI).join('\n');
		let tmpTo = tmpFrom.replace('l19', 'l19 CHANGED');
		let tmpRows = libModel.collapseUnchanged(libModel.diffLines(tmpFrom, tmpTo), 1);
		let tmpGap = tmpRows.filter((pRow) => pRow.Kind === 'gap')[0];
		Expect(tmpGap.Skipped).to.equal(18);
	});

	test('zero context leaves the diff whole', function ()
	{
		let tmpDiff = libModel.diffLines('a\nb\nc\n', 'a\nB\nc\n');
		Expect(libModel.collapseUnchanged(tmpDiff, 0)).to.have.length(tmpDiff.length);
	});
});

suite('DocHistoryModel — presentation helpers', function ()
{
	test('the documented sources read as words, and an unknown one is shown as given', function ()
	{
		Expect(libModel.sourceLabel('platform')).to.equal('Edited here');
		Expect(libModel.sourceLabel('github')).to.equal('Pulled from the repository');
		Expect(libModel.sourceLabel('merge')).to.equal('Merged from both sides');
		Expect(libModel.sourceLabel('somethingelse')).to.equal('somethingelse');
		Expect(libModel.sourceKind('somethingelse')).to.equal('other');
		Expect(libModel.sourceKind('merge')).to.equal('merge');
	});

	test('relative dates are readable, and an unparseable one is passed through', function ()
	{
		let tmpNow = '2026-08-18T12:00:00Z';
		Expect(libModel.relativeDate('2026-08-18T11:58:00Z', tmpNow)).to.equal('2 minutes ago');
		Expect(libModel.relativeDate('2026-08-18T09:00:00Z', tmpNow)).to.equal('3 hours ago');
		Expect(libModel.relativeDate('2026-08-17T12:00:00Z', tmpNow)).to.equal('yesterday');
		Expect(libModel.relativeDate('2026-01-01T12:00:00Z', tmpNow)).to.equal('2026-01-01');
		Expect(libModel.relativeDate('')).to.equal('');
		Expect(libModel.relativeDate('not a date')).to.equal('not a date');
	});

	test('an author prose string can never become markup', function ()
	{
		Expect(libModel.escapeHTML('<script>alert(1)</script>')).to.equal('&lt;script&gt;alert(1)&lt;/script&gt;');
		Expect(libModel.escapeHTML('a & b "c"')).to.equal('a &amp; b &quot;c&quot;');
		Expect(libModel.escapeHTML(null)).to.equal('');
	});

	test('a commit is only ever shown short', function ()
	{
		Expect(libModel.shortCommit('0123456789abcdef')).to.equal('0123456');
		Expect(libModel.shortCommit('0123456789abcdef', 10)).to.equal('0123456789');
		Expect(libModel.shortCommit('')).to.equal('');
	});
});
