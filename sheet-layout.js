/*
 * Inserts and deletes cells, rows and columns in one sheet, and moves everything that
 * points at them: formulas, merged cells, charts, validation rules, highlights and filters.
 *
 * SheetLayout.change(sheet, { axis, at, count, remove, from, to }) returns null, or a
 * message for the student when the change is not possible. The sheet is then unchanged.
 *   axis    'row' moves cells down or up, 'col' moves them right or left
 *   at      the first row (or column) that is inserted or deleted
 *   from/to the columns (or rows) that move; leave them out to move whole rows or columns
 */
window.SheetLayout = (() => {
    // Where the span first..last ends up, or null when all of it is deleted
    function moveSpan(first, last, { at, count, remove }) {
        if (!remove) return [first >= at ? first + count : first, last >= at ? last + count : last];
        const end = at + count;
        const start = first < at ? first : Math.max(at, first - count);
        const stop = last < at ? last : last < end ? at - 1 : last - count;
        return stop < start ? null : [start, stop];
    }

    // Moves a range { startRow, endRow, startCol, endCol }. One that only partly lies in the moving columns or rows stays.
    function moveRange(range, change) {
        const down = change.axis === 'row';
        const [first, last] = down ? [range.startRow, range.endRow] : [range.startCol, range.endCol];
        const [side, otherSide] = down ? [range.startCol, range.endCol] : [range.startRow, range.endRow];
        if (side < change.from || otherSide > change.to) return range;
        const span = moveSpan(first, last, change);
        if (!span) return null;
        return down ? { ...range, startRow: span[0], endRow: span[1] } : { ...range, startCol: span[0], endCol: span[1] };
    }

    const emptyCell = () => ({ value: '', raw: '', style: {}, format: 'general' });
    const isFilled = (cell) => cell && cell.raw !== '' && cell.raw !== undefined;

    // Changes the length of a list from one place on, and keeps the list as long as it was
    function splice(list, { at, count, remove }, blank) {
        const size = list.length;
        if (remove) list.splice(at, count);
        else list.splice(at, 0, ...Array.from({ length: count }, blank));
        while (list.length < size) list.push(blank());
        list.length = size;
    }

    function problem(sheet, change) {
        const { axis, at, count, remove, from, to } = change;
        const down = axis === 'row';
        const size = down ? sheet.cells.length : sheet.cells[0].length;
        const cellAt = (along, side) => down ? sheet.cells[along][side] : sheet.cells[side][along];
        if (!remove) {
            for (let along = Math.max(at, size - count); along < size; along++) {
                for (let side = from; side <= to; side++) {
                    if (isFilled(cellAt(along, side))) return 'There is no room: the last ' + (down ? 'rows' : 'columns') + ' of the sheet have data in them.';
                }
            }
        }
        const cutsMerge = sheet.merges.some(({ s, e }) => {
            const [last, side, otherSide] = down ? [e.r, s.c, e.c] : [e.c, s.r, e.r];
            return last >= at && side <= to && otherSide >= from && (side < from || otherSide > to);
        });
        return cutsMerge ? 'Split the merged cells first.' : null;
    }

    function change(sheet, request) {
        const down = request.axis === 'row';
        const whole = request.from === undefined;
        const sides = down ? sheet.cells[0].length : sheet.cells.length;
        const move = whole ? { ...request, from: 0, to: sides - 1 } : request;
        const message = problem(sheet, move);
        if (message) return message;

        if (whole && down) {
            const width = sheet.cells[0].length;
            splice(sheet.cells, move, () => Array.from({ length: width }, emptyCell));
        } else if (down) {
            for (let col = move.from; col <= move.to; col++) {
                const column = sheet.cells.map(row => row[col]);
                splice(column, move, emptyCell);
                column.forEach((cell, row) => { sheet.cells[row][col] = cell; });
            }
        } else {
            for (let row = move.from; row <= move.to; row++) splice(sheet.cells[row], move, emptyCell);
        }

        const moved = (range) => moveRange(range, move);
        for (const row of sheet.cells) {
            for (const cell of row) {
                if (typeof cell.raw === 'string' && cell.raw.startsWith('=')) cell.raw = FormulaEngine.mapRanges(cell.raw, moved);
            }
        }

        sheet.merges = sheet.merges.flatMap(({ s, e }) => {
            const range = moved({ startRow: s.r, endRow: e.r, startCol: s.c, endCol: e.c });
            if (!range || (range.startRow === range.endRow && range.startCol === range.endCol)) return [];
            return [{ s: { r: range.startRow, c: range.startCol }, e: { r: range.endRow, c: range.endCol } }];
        });

        sheet.validationRules = Object.fromEntries(Object.entries(sheet.validationRules || {}).flatMap(([key, rule]) => {
            const [row, col] = key.split(',').map(Number);
            const range = moved({ startRow: row, endRow: row, startCol: col, endCol: col });
            return range ? [[`${range.startRow},${range.startCol}`, rule]] : [];
        }));

        // Highlights over deleted cells go; a chart stays, so the student can choose new cells for it
        const movedText = (text) => FormulaEngine.mapRanges('=' + text, moved).slice(1);
        sheet.condFormatting = (sheet.condFormatting || []).map(item => ({ ...item, rangeStr: movedText(item.rangeStr) }))
            .filter(item => item.rangeStr !== '#REF!');
        for (const chart of sheet.charts || []) {
            const range = movedText(chart.rangeStr);
            if (range !== '#REF!') chart.rangeStr = range;
        }

        if (whole) {
            const sizes = down ? sheet.rowHeights : sheet.colWidths;
            const usual = sizes[sizes.length - 1];
            splice(sizes, move, () => usual);
            if (!down) sheet.filters = (sheet.filters || []).flatMap(col => moveSpan(col, col, move)?.slice(0, 1) ?? []);
        }
        return null;
    }

    return { change };
})();
